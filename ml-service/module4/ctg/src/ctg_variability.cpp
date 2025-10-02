#include "ctg_variability.hpp"
#include "python_math_port.hpp"
#include "ctg_types.hpp"
#include <Eigen/Dense>
#include <vector>
#include <utility> 
#include <cmath>
#include <algorithm>

std::vector<MinuteVariability> minute_variability(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>& uc_segments,
    const std::vector<std::pair<int,int>>& acc_segments,
    const std::vector<std::pair<int,int>>& dec_segments,
    double skip_frac_threshold,
    double pad_s
) {
    ensure_inputs(ctg);

    Eigen::VectorXd y = smooth_median(ctg.fhr, ctg.fs, 3.0);
    int n = y.size();
    std::vector<bool> bad(n, false);
    int pad = seconds_to_samples(pad_s, ctg.fs);

    std::vector<std::vector<std::pair<int,int>>> seg_lists = {uc_segments, acc_segments, dec_segments};
    for (auto& segs : seg_lists) {
        if (!segs.empty()) {
            std::vector<std::pair<int,int>> grown = grow_segments(segs, n, pad);
            std::vector<bool> mask = mask_from_segments(n, grown);
            for (int i = 0; i < n; ++i) bad[i] = bad[i] || mask[i];
        }
    }

    int win = seconds_to_samples(60.0, ctg.fs);
    std::vector<MinuteVariability> out;
    for (int s = 0; s <= n - win; s += win) {
        int e = s + win;
        int bad_count = 0;
        for (int i = s; i < e; ++i) if (bad[i]) bad_count++;
        double frac_bad = double(bad_count) / win;

        if (frac_bad > skip_frac_threshold) {
            out.push_back({ctg.t(s), ctg.t(e-1), std::numeric_limits<double>::quiet_NaN()});
        } else {
            Eigen::VectorXd seg = safe_segment(y, s, win, "minute_variability");
            if (seg.size() == 0) {
                out.push_back({ctg.t(s), ctg.t(e-1), std::numeric_limits<double>::quiet_NaN()});
            } else {
                double var_bpm = seg.maxCoeff() - seg.minCoeff();
                out.push_back({ctg.t(s), ctg.t(e-1), var_bpm});
            }
        }
    }

    return out;
}

std::vector<VariabilityEpisode> variability_episodes(
    const std::vector<MinuteVariability>& minute_vars,
    double low_thr_bpm,
    double high_thr_bpm
) {
    int n = static_cast<int>(minute_vars.size());
    std::vector<bool> is_low(n, false);
    std::vector<bool> is_high(n, false);

    for (int i = 0; i < n; ++i) {
        double var = minute_vars[i].var_bpm;
        if (std::isfinite(var)) {
            if (var < low_thr_bpm) is_low[i] = true;
            if (var > high_thr_bpm) is_high[i] = true;
        }
    }

    std::vector<VariabilityEpisode> out;

    auto make_episodes = [&](const std::vector<bool>& mask, VarEpisodeLabel label) {
        auto segs = label_segments(mask);
        for (auto [s, e] : segs) {
            double st = minute_vars[s].start_s;
            double en = minute_vars[e-1].end_s;
            out.push_back({st, en, en - st, label});
        }
    };

    make_episodes(is_low, VarEpisodeLabel::LowVar);
    make_episodes(is_high, VarEpisodeLabel::HighVar);

    return out;
}

std::vector<SinusoidalEpisode> detect_sinusoidal(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    std::pair<double,double> band,
    double min_dur_s
) {
    ensure_inputs(ctg);

    Eigen::VectorXd y = ctg.fhr - baseline;
    int min_needed = seconds_to_samples(5*60.0, ctg.fs);
    if (y.size() < min_needed) return {};

    Eigen::VectorXd banded = ctg::iirfiltfilt_cheby2_bandpass(y, ctg.fs, band.first, band.second);

    int win  = seconds_to_samples(60.0, ctg.fs);
    int step = seconds_to_samples(30.0, ctg.fs);
    std::vector<std::pair<int,int>> cands;

    for (int i = 0; i + win <= y.size(); i += step) {
        Eigen::VectorXd seg = safe_segment(banded, i, win, "sinusoidal_window");
        if (seg.size() == 0) {
            continue;
        }
        double amp_pp = seg.maxCoeff() - seg.minCoeff();
        Eigen::VectorXd dev_seg = safe_segment(y, i, win, "sinusoidal_dev");
        double max_dev = dev_seg.size() > 0 ? dev_seg.cwiseAbs().maxCoeff() : 0.0;

        if (amp_pp / 2.0 >= 10.0 && max_dev <= 30.0) {
            cands.emplace_back(i, i + win);
        }
    }

    auto merged = merge_segments(cands, seconds_to_samples(10.0, ctg.fs));

    std::vector<SinusoidalEpisode> out;
    for (auto [s,e] : merged) {
        double dur = ctg.t(e-1) - ctg.t(s);
        if (dur >= min_dur_s) {
            Eigen::VectorXd seg = safe_segment(banded, s, e - s, "sinusoidal_merge");
            if (seg.size() == 0) {
                continue;
            }
            double amp_half = (seg.maxCoeff() - seg.minCoeff()) / 2.0;
            out.push_back({ctg.t(s), ctg.t(e-1), dur, amp_half});
        }
    }

    return out;
}

std::vector<HighVarEpisode> detect_high_variability(
    const std::vector<MinuteVariability>& minute_vars
) {
    std::vector<bool> is_high(minute_vars.size(), false);
    for (size_t i = 0; i < minute_vars.size(); ++i) {
        if (std::isfinite(minute_vars[i].var_bpm) && minute_vars[i].var_bpm > 25.0)
            is_high[i] = true;
    }

    std::vector<HighVarEpisode> out;
    auto segs = label_segments(is_high);
    for (auto [s,e] : segs) {
        double st = minute_vars[s].start_s;
        double en = minute_vars[e-1].end_s;
        double dur = en - st;
        HighVarLabel label;
        if (dur > 1800.0) label = HighVarLabel::Saltatory;
        else if (dur >= 60.0) label = HighVarLabel::ZigZag;
        else label = HighVarLabel::MarkedShort;
        out.push_back({st, en, dur, label});
    }
    return out;
}

std::vector<std::tuple<double,double,double>> detect_pseudosinusoidal(
    const std::vector<SinusoidalEpisode>& sinusoidal_eps,
    const std::vector<Acceleration>& accels
) {
    std::vector<std::tuple<double,double,double>> out;
    for (auto& s : sinusoidal_eps) {
        bool has_accel = false;
        for (auto& a : accels) {
            if (a.start_s < s.end_s && a.end_s > s.start_s) {
                has_accel = true;
                break;
            }
        }
        if (has_accel) {
            out.push_back({s.start_s, s.end_s, s.dur_s});
        }
    }
    return out;
}
