#include "ctg_uc.hpp"
#include "ctg_utils.hpp"
#include <Eigen/Dense>
#include <vector>
#include <stdexcept>
#include <cmath>
#include <algorithm>
#include <deque>

std::vector<std::pair<int,int>> detect_uc_segments(
    const CTGSeries& ctg,
    double min_distance_s,
    double min_width_s,
    double prominence,
    double smooth_sigma_s
) {
    ensure_inputs(ctg);
    if (!ctg.uc.has_value()) return {};

    double sigma = std::max(0.5, smooth_sigma_s * ctg.fs);
    Eigen::VectorXd uc_sm = gaussian_smooth(ctg.uc.value(), sigma, true);

    const int n = static_cast<int>(uc_sm.size());
    if (n < 3) return {};

    const int distance = std::max(1, static_cast<int>(std::round(min_distance_s * ctg.fs)));
    const double width_required = std::max(1.0, std::round(min_width_s * ctg.fs));

    std::vector<int> candidates;
    candidates.reserve(n / distance + 1);

    int i = 1;
    while (i < n - 1) {
        if (!std::isfinite(uc_sm[i])) {
            ++i;
            continue;
        }
        if (uc_sm[i] > uc_sm[i - 1] && uc_sm[i] >= uc_sm[i + 1]) {
            int plateau_start = i;
            int plateau_end = i;
            while (plateau_end + 1 < n && std::fabs(uc_sm[plateau_end + 1] - uc_sm[i]) < 1e-9) {
                ++plateau_end;
            }
            int peak_idx = (plateau_start + plateau_end) / 2;
            candidates.push_back(peak_idx);
            i = plateau_end + 1;
        } else {
            ++i;
        }
    }

    if (candidates.empty()) return {};

    std::vector<int> order = candidates;
    std::sort(order.begin(), order.end(), [&](int a, int b) {
        if (uc_sm[a] == uc_sm[b]) return a < b;
        return uc_sm[a] > uc_sm[b];
    });

    std::vector<int> peaks;
    for (int idx : order) {
        bool far_enough = true;
        for (int existing : peaks) {
            if (std::abs(existing - idx) < distance) {
                far_enough = false;
                break;
            }
        }
        if (far_enough) peaks.push_back(idx);
    }
    std::sort(peaks.begin(), peaks.end());

    std::vector<std::pair<int,int>> segments;
    segments.reserve(peaks.size());

    for (int peak : peaks) {
        double peak_val = uc_sm[peak];
        if (!std::isfinite(peak_val)) continue;

        double left_min = peak_val;
        double right_min = peak_val;

        for (int j = peak - 1; j >= 0; --j) {
            if (!std::isfinite(uc_sm[j])) continue;
            if (uc_sm[j] > peak_val) break;
            if (uc_sm[j] < left_min) left_min = uc_sm[j];
        }
        for (int j = peak + 1; j < n; ++j) {
            if (!std::isfinite(uc_sm[j])) continue;
            if (uc_sm[j] > peak_val) break;
            if (uc_sm[j] < right_min) right_min = uc_sm[j];
        }

        double base = std::max(left_min, right_min);
        double prom_val = peak_val - base;
        if (prom_val < prominence) continue;

        double half_height = peak_val - prom_val / 2.0;

        int left_idx = peak;
        while (left_idx > 0 && uc_sm[left_idx] > half_height) --left_idx;
        double left_ip = static_cast<double>(left_idx);
        if (left_idx < peak) {
            double y0 = uc_sm[left_idx];
            double y1 = uc_sm[left_idx + 1];
            if (std::isfinite(y0) && std::isfinite(y1) && y1 != y0) {
                double frac = (half_height - y0) / (y1 - y0);
                left_ip = left_idx + std::clamp(frac, 0.0, 1.0);
            }
        }

        int right_idx = peak;
        while (right_idx < n - 1 && uc_sm[right_idx] > half_height) ++right_idx;
        double right_ip = static_cast<double>(right_idx);
        if (right_idx > peak) {
            double y0 = uc_sm[right_idx];
            double y1 = uc_sm[right_idx - 1];
            if (std::isfinite(y0) && std::isfinite(y1) && y1 != y0) {
                double frac = (half_height - y0) / (y1 - y0);
                right_ip = right_idx - std::clamp(frac, 0.0, 1.0);
            }
        }

        double width = right_ip - left_ip;
        if (width < width_required) continue;

        int start = std::max(0, static_cast<int>(std::floor(left_ip)));
        int end = std::min(n, static_cast<int>(std::ceil(right_ip)));
        if (end <= start) continue;
        segments.emplace_back(start, end);
    }

    if (segments.empty()) return segments;

    std::sort(segments.begin(), segments.end());
    segments = merge_segments(segments, 0);
    return segments;
}

std::vector<std::map<std::string,std::string>> tachysystole_table(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>& uc_segments,
    double window_s,
    double step_s
) {
    ensure_inputs(ctg);
    std::vector<std::map<std::string,std::string>> rows;
    if (uc_segments.empty()) return rows;

    const double start_time = ctg.t[0];
    const double end_time = ctg.t[ctg.t.size() - 1];
    std::vector<double> starts;
    for (double t = start_time; t <= end_time - window_s + 1e-9; t += step_s) {
        starts.push_back(t);
    }

    int k = std::max(1, static_cast<int>(std::round(30 * 60.0 / step_s)));
    std::deque<int> history;

    for (double start : starts) {
        double end = start + window_s;

        int count = 0;
        for (const auto& seg : uc_segments) {
            double seg_start = ctg.t[seg.first];
            double seg_end = ctg.t[seg.second - 1];
            if (!(seg_end <= start || seg_start >= end)) {
                ++count;
            }
        }

        history.push_back(count);
        if (history.size() > static_cast<size_t>(k)) history.pop_front();

        double rolling_mean = std::numeric_limits<double>::quiet_NaN();
        if (history.size() == static_cast<size_t>(k)) {
            rolling_mean = std::accumulate(history.begin(), history.end(), 0.0) / static_cast<double>(k);
        }

        std::map<std::string,std::string> row;
        row["start_s"]          = std::to_string(start);
        row["end_s"]            = std::to_string(end);
        row["contractions"]     = std::to_string(count);
        row["rolling_mean_30m"] = std::isnan(rolling_mean) ? "nan" : std::to_string(rolling_mean);
        row["tachysystole_acog"] = (!std::isnan(rolling_mean) && rolling_mean > 5.0) ? "true" : "false";
        row["tachysystole_nice"] = (count >= 5) ? "true" : "false";
        rows.push_back(row);
    }
    return rows;
}

std::vector<std::map<std::string,std::string>> hypertonus_from_uc(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>& uc_segments,
    double min_contraction_s
) {
    ensure_inputs(ctg);
    std::vector<std::map<std::string,std::string>> rows;

    for (auto [start, end] : uc_segments) {
        double dur = ctg.t[end-1] - ctg.t[start];
        if (dur >= min_contraction_s) {
            std::map<std::string,std::string> row;
            row["start_s"] = std::to_string(ctg.t[start]);
            row["end_s"] = std::to_string(ctg.t[end-1]);
            row["dur_s"] = std::to_string(dur);
            row["type"] = "hypertonus";
            rows.push_back(row);
        }
    }
    return rows;
}

std::vector<std::map<std::string,std::string>> cluster_triplet_contractions(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>& uc_segments,
    double max_gap_s
) {
    ensure_inputs(ctg);
    std::vector<std::map<std::string,std::string>> rows;
    if (uc_segments.empty()) return rows;

    std::vector<std::vector<std::pair<int,int>>> groups;
    std::vector<std::pair<int,int>> cur_group = {uc_segments[0]};

    for (size_t i = 1; i < uc_segments.size(); ++i) {
        double gap = ctg.t[uc_segments[i].first] - ctg.t[cur_group.back().second - 1];
        if (gap <= max_gap_s) {
            cur_group.push_back(uc_segments[i]);
        } else {
            if (cur_group.size() >= 2 && cur_group.size() <= 3) groups.push_back(cur_group);
            cur_group = {uc_segments[i]};
        }
    }
    if (cur_group.size() >= 2 && cur_group.size() <= 3) groups.push_back(cur_group);

    for (auto& g : groups) {
        std::map<std::string,std::string> row;
        row["start_s"] = std::to_string(ctg.t[g.front().first]);
        row["end_s"] = std::to_string(ctg.t[g.back().second-1]);
        row["n"] = std::to_string(g.size());
        rows.push_back(row);
    }
    return rows;
}

std::vector<std::map<std::string,std::string>> montevideo_units(
    const CTGSeries& ctg,
    double window_s,
    double step_s
) {
    ensure_inputs(ctg);
    std::vector<std::map<std::string,std::string>> rows;

    if (!ctg.uc.has_value() || !ctg.uc_is_iupc) return rows;

    int win = seconds_to_samples(window_s, ctg.fs);
    int step = seconds_to_samples(step_s, ctg.fs);

    double baseline_tone = percentile(ctg.uc.value(), 10.0);

    for (int s = 0; s + win <= ctg.uc->size(); s += step) {
        int e = s + win;
        Eigen::VectorXd seg = (ctg.uc->segment(s, win).array() - baseline_tone).cwiseMax(0.0);
        double mvu = trapz(seg, 1.0 / ctg.fs) / 60.0;

        std::map<std::string,std::string> row;
        row["start_s"] = std::to_string(ctg.t[s]);
        row["end_s"] = std::to_string(ctg.t[e-1]);
        row["mvu"] = std::to_string(mvu);
        rows.push_back(row);
    }
    return rows;
}
