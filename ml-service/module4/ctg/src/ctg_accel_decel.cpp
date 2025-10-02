#include "ctg_accel_decel.hpp"
#include "ctg_utils.hpp"
#include <Eigen/Dense>
#include <vector>
#include <algorithm>
#include <optional>
#include <cmath>
#include <map>
#include <limits>
#include <iostream>

inline void sanitize_dev(Eigen::VectorXd& dev) {
    for (int i = 0; i < dev.size(); i++) {
        if (!std::isfinite(dev(i))) dev(i) = 0.0;
    }
}
std::vector<Acceleration> detect_accelerations(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    std::optional<double> ga_weeks = 39.0,
    bool use_slope_filter = false
) {
    Eigen::VectorXd dev = ctg.fhr - baseline;
    sanitize_dev(dev);

    bool mature = (!ga_weeks.has_value() || ga_weeks.value() >= 32.0);
    double amp_thr = mature ? 15.0 : 10.0;
    double dur_min = mature ? 15.0 : 10.0;

    std::vector<bool> mask(dev.size());
    for (int i = 0; i < dev.size(); i++) mask[i] = dev(i) >= amp_thr;

    auto segs = label_segments(mask);
    std::vector<Acceleration> out;

    for (auto [s, e] : segs) {
        if (e <= s) continue;
        if (!valid_index_range(s, e, static_cast<int>(dev.size()))) {
            std::cerr << "[AccelDetect][WARN] skipping invalid segment s=" << s
                      << " e=" << e << " size=" << dev.size() << std::endl;
            continue;
        }
        double start = ctg.t(s), end = ctg.t(e - 1), dur = end - start;
        if (dur < dur_min || dur >= 600.0) continue;

        Eigen::VectorXd dev_seg = safe_segment(dev, s, e - s, "accel_dev");
        if (dev_seg.size() == 0) continue;
        if (!(dev_seg.array().isFinite().all())) continue;
        int loc = s + std::distance(dev_seg.data(),
                                    std::max_element(dev_seg.data(), dev_seg.data() + dev_seg.size()));
        double onset_to_peak = ctg.t(loc) - start;

        if (!use_slope_filter || onset_to_peak <= 30.0) {
            double amp = dev_seg.maxCoeff();
            if (!std::isfinite(amp)) continue;
            out.push_back({start, end, dur, amp, dur >= 120.0, onset_to_peak});
        }
    }
    return out;
}

std::vector<Deceleration> detect_decelerations(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    const std::vector<std::pair<int,int>>& uc_segments
) {
    Eigen::VectorXd dev = ctg.fhr - baseline;
    sanitize_dev(dev);

    std::vector<bool> mask(dev.size());
    for (int i = 0; i < dev.size(); i++) mask[i] = dev(i) <= -15.0;

    auto segs = label_segments(mask);
    std::vector<Deceleration> out;

    for (auto [s, e] : segs) {
        if (e <= s) continue;
        if (!valid_index_range(s, e, static_cast<int>(dev.size()))) {
            std::cerr << "[DecelDetect][WARN] skipping invalid segment s=" << s
                      << " e=" << e << " size=" << dev.size() << std::endl;
            continue;
        }
        double start = ctg.t(s), end = ctg.t(e - 1), dur = end - start;
        if (dur < 15.0) continue;

        Eigen::VectorXd dev_seg = safe_segment(dev, s, e - s, "decel_dev");
        if (dev_seg.size() == 0) continue;
        if (!(dev_seg.array().isFinite().all())) continue;
        int nadir_i = s + std::distance(dev_seg.data(),
                                        std::min_element(dev_seg.data(), dev_seg.data() + dev_seg.size()));
        double amp = std::abs(dev_seg.minCoeff());
        if (!std::isfinite(amp)) continue;
        double onset_to_nadir = ctg.t(nadir_i) - start;
        bool gradual = onset_to_nadir >= 30.0;

        int post_e = std::min<int>(ctg.fhr.size(), e + seconds_to_samples(30.0, ctg.fs));
        if (post_e < e) {
            post_e = e;
        }

        double overshoot = 0.0;
        if (post_e > e) {
            Eigen::VectorXd fhr_seg = safe_segment(ctg.fhr, e, post_e - e, "decel_overshoot_fhr");
            Eigen::VectorXd base_seg = safe_segment(baseline, e, post_e - e, "decel_overshoot_base");
            if (fhr_seg.size() == 0 || base_seg.size() == 0 || fhr_seg.size() != base_seg.size()) {
                std::cerr << "[DecelDetect][WARN] overshoot segments mismatch e=" << e
                          << " post_e=" << post_e << " fhr_len=" << fhr_seg.size()
                          << " base_len=" << base_seg.size() << std::endl;
            } else {
                overshoot = (fhr_seg - base_seg).maxCoeff();
            }
        }

        int ret_idx = post_e - 1;
        for (int i = nadir_i; i < post_e && i < dev.size(); i++) {
            if (std::abs(dev(i)) < 5.0) { ret_idx = i; break; }
        }
        ret_idx = std::clamp(ret_idx, 0, static_cast<int>(ctg.t.size() - 1));
        double slow_return = ctg.t(ret_idx) - ctg.t(nadir_i);

        DecelClass cls = DecelClass::Undetermined;
        for (auto [us, ue] : uc_segments) {
            if (!ctg.uc.has_value()) {
                break;
            }
            if (!valid_index_range(us, ue, static_cast<int>(ctg.t.size())) ||
                !valid_index_range(us, ue, static_cast<int>(ctg.uc->size()))) {
                std::cerr << "[DecelDetect][WARN] skipping UC segment us=" << us
                          << " ue=" << ue << " size=" << ctg.t.size() << std::endl;
                continue;
            }
            if (ue <= us) {
                std::cerr << "[DecelDetect][WARN] empty UC segment us=" << us
                          << " ue=" << ue << std::endl;
                continue;
            }
            if (!(ue <= s || us >= e)) {
                int peak_i = us + std::distance(ctg.uc->data() + us,
                                                std::max_element(ctg.uc->data() + us, ctg.uc->data() + ue));
                double peak_t = ctg.t(peak_i);
                double nadir_t = ctg.t(nadir_i);
                double end_uc_t = ctg.t(ue - 1);

                if (!gradual) cls = DecelClass::Variable;
                else if (std::abs(nadir_t - peak_t) <= 10.0) cls = DecelClass::Early;
                else if (nadir_t > peak_t && end > end_uc_t) cls = DecelClass::Late;
                else cls = DecelClass::Variable;
                break;
            }
        }
        if (cls == DecelClass::Undetermined) cls = gradual ? DecelClass::Undetermined : DecelClass::Variable;

        bool prolonged = dur >= 120.0 && dur < 600.0;
        bool baseline_change = dur >= 600.0;

        Eigen::VectorXd neg_dev = -dev_seg.cwiseMin(0.0);
        double tda = 0.0;
        Eigen::VectorXd t_seg = safe_segment(ctg.t, s, e - s, "decel_t_segment");
        if (t_seg.size() == 0) {
            std::cerr << "[DecelDetect][WARN] skipping TDA integration s=" << s
                      << " e=" << e << " size=" << ctg.t.size() << std::endl;
        } else {
            tda = trapz(neg_dev, t_seg);
        }

        out.push_back({start, end, dur, amp, onset_to_nadir, cls,
                       prolonged, baseline_change, tda, overshoot, slow_return});
    }

    return out;
}

double repetitive_fraction(
    const std::vector<Deceleration>& decels,
    const std::vector<std::pair<int,int>>& uc_segments,
    const Eigen::VectorXd& t
){
    if(uc_segments.empty()) return 0.0;
    int count = 0;
    for(auto [us, ue] : uc_segments){
        if (!valid_index_range(us, ue, static_cast<int>(t.size()))) {
            std::cerr << "[DecelDetect][WARN] invalid UC range in repetitive_fraction us="
                      << us << " ue=" << ue << " size=" << t.size() << std::endl;
            continue;
        }
        double ut0 = t(us), ut1 = t(ue - 1);
        bool flag = false;
        for(auto& d: decels){
            if(d.start_s < ut1 && d.end_s > ut0){ flag = true; break; }
        }
        if(flag) count++;
    }
    return static_cast<double>(count) / uc_segments.size();
}

std::vector<std::map<std::string,double>> complicated_variable_flags(
    const std::vector<Deceleration>& decels
){
    std::vector<std::map<std::string,double>> rows;
    for(auto& d: decels){
        if(d.cls != DecelClass::Variable) continue;
        rows.push_back({
            {"start_s", d.start_s}, {"end_s", d.end_s}, {"dur_s", d.dur_s},
            {"amp_bpm", d.amp_bpm}, {"tda", d.tda_area_bpm_s},
            {"slow_return_flag", d.slow_return_s>20.0?1.0:0.0},
            {"overshoot_flag", d.overshoot_bpm>10.0?1.0:0.0},
            {"long_flag", d.dur_s>60.0?1.0:0.0},
            {"deep_flag", d.amp_bpm>45.0?1.0:0.0}
        });
    }
    return rows;
}
