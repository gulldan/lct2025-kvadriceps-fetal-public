#include "ctg_baseline.hpp"
#include "ctg_utils.hpp"
#include <Eigen/Dense>
#include <numeric>
#include <iostream>
#include <algorithm>
#include <limits>
#include <filesystem>
#include <fstream>

inline std::string baseline_category_nice(double bpm) {
    if (bpm >= 110.0 && bpm <= 160.0) return "white";
    if (bpm < 100.0 || bpm > 160.0) return "red";
    return "amber";
}

LabelColor baseline_category_label(double bpm) {
    if (bpm >= 110.0 && bpm <= 160.0) return LabelColor::White;
    if (bpm < 100.0 || bpm > 160.0) return LabelColor::Red;
    return LabelColor::Amber;
}

Eigen::VectorXd estimate_baseline(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>* acc_segments,
    const std::vector<std::pair<int,int>>* dec_segments,
    const std::vector<std::pair<int,int>>* uc_segments,
    double mask_pad_s,
    bool round_to_5bpm
) {
    ensure_inputs(ctg);

    Eigen::VectorXd y = smooth_median(ctg.fhr, ctg.fs, 3.0);
    int n = y.size();
    for(int i = 0; i < n; ++i) {
        if (!std::isfinite(y[i]) || y[i] < 50.0 || y[i] > 210.0) {
            y[i] = std::numeric_limits<double>::quiet_NaN();
        }
    }
    Eigen::Array<bool, Eigen::Dynamic, 1> bad = Eigen::Array<bool, Eigen::Dynamic, 1>::Constant(n, false);
    int pad = seconds_to_samples(mask_pad_s, ctg.fs);
    auto mask_segs = [&](const std::vector<std::pair<int,int>>* segs) {
        if (!segs) return;
        auto grown = grow_segments(*segs, n, pad);
        auto m = mask_from_segments(n, grown);
        for (int i=0;i<n;i++) bad(i) |= m[i];
    };
    mask_segs(acc_segments);
    mask_segs(dec_segments);
    mask_segs(uc_segments);

    Eigen::Array<bool, Eigen::Dynamic, 1> good = y.array().isFinite() && !bad;

    int numtaps = std::max(31, seconds_to_samples(30.0, ctg.fs) | 1);
    Eigen::VectorXd base0;
    if (n <= 3 * numtaps + 1) {
        base0 = y;
    } else {
        Eigen::VectorXd b = firwin(numtaps, 0.005, ctg.fs);
        int padlen = std::min<int>(3 * b.size(), n - 1);
        base0 = filtfilt_with_padlen(b, Eigen::VectorXd::Ones(1), y, padlen);
    }

    for (int i=0;i<n;i++) {
        if (!good[i]) base0[i] = std::numeric_limits<double>::quiet_NaN();
    }

    Eigen::VectorXd baseline;
    if ((base0.array().isFinite()).any()) {
        baseline = interpolate_nan(ctg.t, base0);
    } else {
        baseline = y;
    }

    if (round_to_5bpm) {
        baseline = ((baseline.array() / 5.0).round() * 5.0).matrix();
    }

    return baseline;
}

std::vector<std::map<std::string,std::string>> baseline_windows(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    double window_s,
    double step_s
) {
    ensure_inputs(ctg);
    int n = baseline.size();
    int win = seconds_to_samples(window_s, ctg.fs);
    int step = seconds_to_samples(step_s, ctg.fs);

    std::vector<std::map<std::string,std::string>> rows;

    for (int s = 0; s + win <= n; s += step) {
        int e = s + win;
        Eigen::VectorXd segment = safe_segment(baseline, s, win, "baseline_windows");
        if (segment.size() == 0) {
            std::cerr << "[Baseline][WARN] skipping window s=" << s << " win=" << win << std::endl;
            continue;
        }
        double bmed = nanmedian(segment);
        rows.push_back({
            {"start_s", std::to_string(ctg.t[s])},
            {"end_s", std::to_string(ctg.t[e-1])},
            {"baseline_bpm", std::to_string(bmed)},
            {"label", baseline_category_nice(bmed)}
        });
    }
    return rows;
}

std::vector<std::map<std::string,std::string>> baseline_shift_events(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    double compare_window_s,
    double delta_bpm,
    double step_s
) {
    ensure_inputs(ctg);
    int win = seconds_to_samples(compare_window_s, ctg.fs);
    int step = seconds_to_samples(step_s, ctg.fs);
    int n = baseline.size();
    std::vector<std::pair<int,int>> segs;

    if (win <=0 || win > n) return {};

    for (int i = win; i < n; i += step) {
        Eigen::VectorXd prev_seg = safe_segment(baseline, i - win, win, "baseline_shift_prev");
        int cur_len = std::min(win, n - i);
        Eigen::VectorXd cur_seg;
        if (cur_len > 0) {
            cur_seg = safe_segment(baseline, i, cur_len, "baseline_shift_cur");
        }
        double prev = nanmedian(prev_seg);
        double cur = nanmedian(cur_seg);
        if (std::isfinite(prev) && std::isfinite(cur) && std::abs(cur-prev) >= delta_bpm) {
            segs.emplace_back(i, std::min(i+step, n));
        }
    }

    segs = merge_segments(segs, step);

    std::vector<std::map<std::string,std::string>> rows;
    for (auto [s,e]: segs) {
        Eigen::VectorXd prev_seg = safe_segment(baseline, std::max(0, s - win), win, "baseline_shift_prev_merge");
        int cur_len = std::min(win, n - e);
        Eigen::VectorXd cur_seg;
        if (cur_len > 0) {
            cur_seg = safe_segment(baseline, e, cur_len, "baseline_shift_cur_merge");
        }
        double prev = nanmedian(prev_seg);
        double cur = nanmedian(cur_seg);
        if (std::isfinite(prev) && std::isfinite(cur)) {
            rows.push_back({
                {"start_s", std::to_string(ctg.t[s])},
                {"end_s", std::to_string(ctg.t[e-1])},
                {"delta_bpm", std::to_string(cur-prev)}
            });
        }
    }
    return rows;
}
