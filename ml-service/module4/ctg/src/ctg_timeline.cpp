#include <vector>
#include <tuple>
#include <string>
#include <algorithm>
#include <cmath>
#include "ctg_types.hpp"
#include "ctg_baseline.hpp"
#include "ctg_classification.hpp"
#include "ctg_utils.hpp"
#include "ctg_analysis.hpp"

inline std::vector<std::tuple<double,double,std::string>> nice_timeline(
    const CTGSeries& ctg,
    const AnalysisResult& result,
    double window_s = 600.0
) {
    std::vector<std::tuple<double,double,std::string>> out;
    double t0 = ctg.t[0];
    double t1 = ctg.t[ctg.t.size()-1];

    std::vector<std::pair<double,double>> low_minutes;
    std::vector<std::pair<double,double>> high_minutes;
    for (const auto& mv : result.minute_var) {
        if (std::isfinite(mv.var_bpm)) {
            if (mv.var_bpm < 5.0) low_minutes.emplace_back(mv.start_s, mv.end_s);
            else if (mv.var_bpm > 25.0) high_minutes.emplace_back(mv.start_s, mv.end_s);
        }
    }

    auto windows = window_iter(t0, t1, window_s, window_s);
    for (auto [w0, w1] : windows) {
        int i0 = std::max(0, seconds_to_samples(w0 - t0, ctg.fs));
        int i1 = std::min(static_cast<int>(ctg.fhr.size()), seconds_to_samples(w1 - t0, ctg.fs));

        std::vector<double> segment(result.baseline.begin() + i0, result.baseline.begin() + i1);
        double bmed = NAN;
        if (!segment.empty()) {
            std::sort(segment.begin(), segment.end());
            size_t n = segment.size();
            bmed = n % 2 == 0 ? (segment[n/2-1]+segment[n/2])/2.0 : segment[n/2];
        }
    LabelColor b_label = baseline_category_label(bmed);

        double low_overlap = 0.0, high_overlap = 0.0;
        for (auto [a,b] : low_minutes) low_overlap += overlap(w0,w1,a,b);
        for (auto [a,b] : high_minutes) high_overlap += overlap(w0,w1,a,b);

        LabelColor v_label = LabelColor::White;
        if (low_overlap >= 0.5*(w1-w0) || high_overlap >= 0.5*(w1-w0)) v_label = LabelColor::Red;
        else if (low_overlap >= 0.2*(w1-w0) || high_overlap >= 0.2*(w1-w0)) v_label = LabelColor::Amber;

        LabelColor d_label = LabelColor::White;
        std::vector<Deceleration> in_window_decs;
        for (auto& d : result.decelerations)
            if (!(d.end_s <= w0 || d.start_s >= w1))
                in_window_decs.push_back(d);

        bool has_long = false;
        for (auto& d : in_window_decs)
            if (d.end_s - d.start_s >= 180.0) has_long = true;
        if (has_long) d_label = LabelColor::Red;
        else {
            std::vector<std::pair<int,int>> uc_in;
            for (auto [us, ue] : result.uc_segments)
                if (!(ctg.t[ue-1]<=w0 || ctg.t[us]>=w1))
                    uc_in.emplace_back(us, ue);

            if (!uc_in.empty()) {
                std::vector<bool> flags;
                for (auto [us, ue] : uc_in) {
                    double ut0 = ctg.t[us], ut1 = ctg.t[ue-1];
                    bool f = false;
                    for (auto& d : in_window_decs)
                        if ((d.cls==DecelClass::Late || d.cls==DecelClass::Variable) && d.start_s < ut1 && d.end_s > ut0)
                            f = true;
                    flags.push_back(f);
                }
                if (!flags.empty() && std::count(flags.begin(), flags.end(), true) > 0.5*flags.size())
                    d_label = LabelColor::Amber;
            }
        }

        LabelColor c_label = LabelColor::White;
        if (!result.tachysystole.empty() || !result.hypertonus.empty())
            c_label = LabelColor::Amber;

    std::string overall = to_string(classify_nice(c_label, b_label, v_label, d_label));
    out.emplace_back(w0, w1, "NICE_" + overall);
    }
    return out;
}

inline std::vector<std::tuple<double,double,std::string>> nichd_timeline(
    const CTGSeries& ctg,
    const AnalysisResult& result,
    double window_s = 600.0
) {
    std::vector<std::tuple<double,double,std::string>> out;
    double t0 = ctg.t[0];
    double t1 = ctg.t[ctg.t.size()-1];

    std::vector<std::tuple<double,double,double>> minutes;
    for (auto& mv : result.minute_var)
        if (std::isfinite(mv.var_bpm))
            minutes.emplace_back(mv.start_s, mv.end_s, mv.var_bpm);

    auto windows = window_iter(t0, t1, window_s, window_s);
    for (auto [w0, w1] : windows) {
        int i0 = std::max(0, seconds_to_samples(w0 - t0, ctg.fs));
        int i1 = std::min(static_cast<int>(ctg.fhr.size()), seconds_to_samples(w1 - t0, ctg.fs));

        std::vector<double> segment(result.baseline.begin() + i0, result.baseline.begin() + i1);
        double bmed = NAN;
        if (!segment.empty()) {
            std::sort(segment.begin(), segment.end());
            size_t n = segment.size();
            bmed = n % 2 == 0 ? (segment[n/2-1]+segment[n/2])/2.0 : segment[n/2];
        }

        std::vector<double> vals;
        for (auto [a,b,v] : minutes) if (!(b<=w0 || a>=w1)) vals.push_back(v);

        VariabilityState var_state = VariabilityState::Moderate;
        if (!vals.empty()) {
            std::sort(vals.begin(), vals.end());
            double med = vals[vals.size()/2];
            if (med < 2.0) var_state = VariabilityState::MinimalAbsent;
            else if (med > 25.0) var_state = VariabilityState::Marked;
        }

        std::vector<Deceleration> in_window_decs;
        for (auto& d : result.decelerations)
            if (!(d.end_s <= w0 || d.start_s >= w1)) in_window_decs.push_back(d);

        std::vector<std::pair<int,int>> uc_in;
        for (auto [us, ue] : result.uc_segments)
            if (!(ctg.t[ue-1]<=w0 || ctg.t[us]>=w1)) uc_in.emplace_back(us, ue);

        auto frac = [&](DecelClass kind) -> double {
            if (uc_in.empty()) return 0.0;
            int cnt = 0;
            for (auto [us, ue] : uc_in) {
                double ut0 = ctg.t[us], ut1 = ctg.t[ue-1];
                for (auto& d : in_window_decs)
                    if (d.cls==kind && d.start_s < ut1 && d.end_s > ut0) { cnt++; break; }
            }
            return cnt / static_cast<double>(uc_in.size());
        };
        bool late_rec = frac(DecelClass::Late) > 0.5;
        bool var_rec  = frac(DecelClass::Variable) > 0.5;
        bool brady = bmed < 110.0;
        bool has_sinus = false;
        for (const auto& s : result.sinusoidal) {
            if (!(s.end_s <= w0 || s.start_s >= w1)) {
                has_sinus = true;
                break;
            }
        }

    std::string cat = to_string(classify_nichd(bmed, var_state, late_rec, var_rec, brady, has_sinus));
    for (auto& c : cat) if (c==' ') c='_';
    out.emplace_back(w0, w1, "ACOG_" + cat);
    }
    return out;
}
