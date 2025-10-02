#include <string>
#include <unordered_map>
#include <vector>
#include <tuple>
#include <cmath>
#include <iomanip>
#include <sstream>
#include <fstream>
#include <filesystem>
#include <algorithm>
#include <limits>
#include "ctg_analysis.hpp"
#include "ctg_uc.hpp"
#include "ctg_baseline.hpp"
#include "ctg_accel_decel.hpp"
#include "ctg_variability.hpp"
#include "ctg_utils.hpp"
#include "ctg_classification.hpp"
#include "ctg_mhr_artefact.hpp"
#include "ctg_cycling.hpp"
#include "ctg_baseline_abnormal.hpp"

const std::unordered_map<std::string, std::string> COLORS = {
    {"FHR", "#1f77b4"},
    {"Baseline", "#ff7f0e"},
    {"acceleration", "#2ca02c"},
    {"deceleration", "#d62728"},
    {"early", "#1f77b4"},
    {"late", "#ff7f0e"},
    {"variable", "#9467bd"},
    {"prolonged_deceleration", "#8c564b"},
    {">=10min_decel", "#6b4f5b"},
    {"variability_low", "#e377c2"},
    {"variability_high", "#bcbd22"},
    {"bradycardia", "#a50f15"},
    {"tachycardia", "#08519c"},
    {"sinusoidal", "#17becf"},
    {"pseudosinusoidal", "#9edae5"},
    {"zigzag", "#636363"},
    {"saltatory", "#ef8d32"},
    {"marked_short", "#c7af3a"},
    {"UC_contraction", "#8d6e63"},
    {"tachysystole", "#fb6a4a"},
    {"hypertonus", "#cb181d"},
    {"UC_cluster", "#a6bddb"},
    {"MVU", "#2c7fb8"},
    {"MHR_artifact", "#aaaaaa"},
    {"cycling", "#f0e442"},
    {"baseline_shift", "#756bb1"},
    {"NICE_pathological", "#a50f15"},
    {"NICE_suspicious", "#fd8d3c"},
    {"NICE_normal", "#31a354"},
    {"ACOG_Category_III", "#a50f15"},
    {"ACOG_Category_II", "#fd8d3c"},
    {"ACOG_Category_I", "#31a354"}
};

inline std::pair<VariabilityState, LabelColor> summarize_variability(
    const std::vector<VariabilityEpisode>& eps
) {
    // Map episode labels (LowVar/HighVar) to a summary state
    if (eps.empty()) return {VariabilityState::Moderate, LabelColor::White};
    VariabilityState worst = VariabilityState::Moderate;
    for (const auto &e : eps) {
        if (e.label == VarEpisodeLabel::LowVar) worst = std::max(worst, VariabilityState::MinimalAbsent);
        else if (e.label == VarEpisodeLabel::HighVar) worst = std::max(worst, VariabilityState::Marked);
    }
    LabelColor color = LabelColor::White;
    if (worst == VariabilityState::MinimalAbsent) color = LabelColor::Red;
    else if (worst == VariabilityState::Marked) color = LabelColor::Amber;
    return {worst, color};
}


inline LabelColor summarize_decels(
    const std::vector<Deceleration>& decs,
    const std::vector<std::pair<int,int>>& /*uc_segs*/, 
    const Eigen::VectorXd& /*t*/
) {
    for (const auto &d : decs) {
        if (d.prolonged || d.baseline_change) return LabelColor::Red;
        if (d.cls == DecelClass::Late || d.cls == DecelClass::Variable) return LabelColor::Amber;
    }
    return LabelColor::White;
}

inline std::vector<Deceleration> filter_decs(
    const std::vector<Deceleration>& decs,
    DecelClass kind
) {
    std::vector<Deceleration> out;
    for (const auto &d : decs) if (d.cls == kind) out.push_back(d);
    return out;
}

inline std::string format_event_label(const std::string& kind, double duration_s = NAN, double amp_bpm = NAN) {
    std::ostringstream ss;
    ss << kind;
    if (!std::isnan(duration_s) && !std::isnan(amp_bpm)) {
        ss << "\nΔ=" << std::round(amp_bpm) << " bpm  t=" << static_cast<int>(duration_s) << " s";
    } else if (!std::isnan(duration_s)) {
        ss << "\nt=" << static_cast<int>(duration_s) << " s";
    } else if (!std::isnan(amp_bpm)) {
        ss << "\nΔ=" << std::round(amp_bpm) << " bpm";
    }
    return ss.str();
}

inline std::string format_time_mmss(double x) {
    int s = static_cast<int>(x);
    int m = s / 60;
    s = s % 60;
    std::ostringstream ss;
    ss << std::setw(2) << std::setfill('0') << m << ":" 
       << std::setw(2) << std::setfill('0') << s;
    return ss.str();
}

AnalysisResult analyze_ctg(const CTGSeries& ctg, double ga_weeks, bool debug) {
    ensure_inputs(ctg);

    auto uc_segs = detect_uc_segments(ctg);
    auto tachy_df = tachysystole_table(ctg, uc_segs);
    auto hyper_df = hypertonus_from_uc(ctg, uc_segs);
    auto clusters_df = cluster_triplet_contractions(ctg, uc_segs);
    auto mvu_df = montevideo_units(ctg);

    auto baseline0 = estimate_baseline(ctg, nullptr, nullptr, &uc_segs);
    auto accs0 = detect_accelerations(ctg, baseline0, ga_weeks, false);
    auto dec0 = detect_decelerations(ctg, baseline0, uc_segs);
    std::vector<std::pair<int,int>> acc_segments, dec_segments;
    for (const auto& a : accs0)
        acc_segments.emplace_back(seconds_to_samples(a.start_s - ctg.t[0], ctg.fs), seconds_to_samples(a.end_s - ctg.t[0], ctg.fs));
    for (const auto& d : dec0)
        dec_segments.emplace_back(seconds_to_samples(d.start_s - ctg.t[0], ctg.fs), seconds_to_samples(d.end_s - ctg.t[0], ctg.fs));
    auto baseline = estimate_baseline(ctg, &acc_segments, &dec_segments, &uc_segs);

    auto accs = detect_accelerations(ctg, baseline, ga_weeks, false);
    auto decs = detect_decelerations(ctg, baseline, uc_segs);

    std::vector<std::pair<int,int>> acc_segments_refined;
    std::vector<std::pair<int,int>> dec_segments_refined;
    acc_segments_refined.reserve(accs.size());
    dec_segments_refined.reserve(decs.size());
    for (const auto& a : accs) {
        int s = seconds_to_samples(a.start_s - ctg.t[0], ctg.fs);
        int e = seconds_to_samples(a.end_s - ctg.t[0], ctg.fs);
        acc_segments_refined.emplace_back(s, e);
    }
    for (const auto& d : decs) {
        int s = seconds_to_samples(d.start_s - ctg.t[0], ctg.fs);
        int e = seconds_to_samples(d.end_s - ctg.t[0], ctg.fs);
        dec_segments_refined.emplace_back(s, e);
    }

    auto mv = minute_variability(ctg, uc_segs, acc_segments_refined, dec_segments_refined);
    auto var_eps = variability_episodes(mv);
    auto highvar = detect_high_variability(mv);

    auto sinus = detect_sinusoidal(ctg, baseline);
    std::vector<std::map<std::string,std::string>> pseudo;
    for (const auto& tup : detect_pseudosinusoidal(sinus, accs)) {
        const double start = std::get<0>(tup);
        const double end = std::get<1>(tup);
        const double dur = std::get<2>(tup);
        pseudo.push_back({
            {"start_s", std::to_string(start)},
            {"end_s", std::to_string(end)},
            {"dur_s", std::to_string(dur)}
        });
    }

    auto dfw = baseline_windows(ctg, baseline);
    auto abn_base = baseline_abnormal_episodes(ctg, baseline);
    auto shift_df = baseline_shift_events(ctg, baseline);

    auto cycling = detect_cycling(mv);

    auto mhr_art = maternal_hr_artefact(ctg);

    int tail = seconds_to_samples(600.0, ctg.fs);
    tail = std::clamp(tail, 0, static_cast<int>(baseline.size()));
    double baseline_tail = std::numeric_limits<double>::quiet_NaN();
    if (tail > 0) {
        Eigen::VectorXd tail_vec = safe_segment(baseline, baseline.size() - tail, tail, "analysis_baseline_tail");
        if (tail_vec.size() > 0) {
            baseline_tail = median_in_range(tail_vec);
        }
    }
    if (!std::isfinite(baseline_tail)) {
        baseline_tail = median_in_range(baseline);
    }
    auto baseline_label = baseline_category_label(baseline_tail);

    LabelColor variability_label = LabelColor::White;
    VariabilityState variability_state = VariabilityState::Moderate;
    bool low_long = false, low_mid = false, high_long = false, high_mid = false;
    for (const auto& ep : var_eps) {
        if (ep.label == VarEpisodeLabel::LowVar && ep.dur_s > 50 * 60) low_long = true;
        if (ep.label == VarEpisodeLabel::LowVar && ep.dur_s >= 30 * 60 && ep.dur_s <= 50 * 60) low_mid = true;
        if (ep.label == VarEpisodeLabel::HighVar && ep.dur_s > 25 * 60) high_long = true;
        if (ep.label == VarEpisodeLabel::HighVar && ep.dur_s >= 15 * 60 && ep.dur_s <= 25 * 60) high_mid = true;
    }
    if (low_long || high_long) {
        variability_label = LabelColor::Red;
        variability_state = low_long ? VariabilityState::MinimalAbsent : VariabilityState::Marked;
    } else if (low_mid || high_mid) {
        variability_label = LabelColor::Amber;
        variability_state = low_mid ? VariabilityState::MinimalAbsent : VariabilityState::Marked;
    }

    LabelColor decels_label = LabelColor::White;
    bool has_red_decel = false;
    for (const auto& d : decs) {
        if (d.dur_s >= 180.0 || d.baseline_change) has_red_decel = true;
    }
    if (has_red_decel) {
        decels_label = LabelColor::Red;
    } else {
        double rep_all = repetitive_fraction(decs, uc_segs, ctg.t);
        bool has_late_or_var = false;
        for (const auto& d : decs) {
            if (d.cls == DecelClass::Late || d.cls == DecelClass::Variable) has_late_or_var = true;
        }
        if (rep_all > 0.5 && has_late_or_var) decels_label = LabelColor::Amber;
    }

    LabelColor contractions_label = LabelColor::White;
    if ((!tachy_df.empty() && std::any_of(tachy_df.begin(), tachy_df.end(), 
            [](const auto& row) { return row.at("tachysystole_nice") == "true"; })) || (!hyper_df.empty())) {
        contractions_label = LabelColor::Amber;
    }

    auto nice_overall = classify_nice(contractions_label, baseline_label, variability_label, decels_label);
    auto nichd_overall = classify_nichd(
        baseline_tail,
        variability_state,
        repetitive_fraction(filter_decs(decs, DecelClass::Late), uc_segs, ctg.t) > 0.5,
        repetitive_fraction(filter_decs(decs, DecelClass::Variable), uc_segs, ctg.t) > 0.5,
        baseline_tail < 110.0,
        !sinus.empty()
    );

    AnalysisSummary summary{
        baseline_tail,
        baseline_label,
        variability_state,
        decels_label,
        contractions_label,
        nice_overall,
        nichd_overall,
        repetitive_fraction(decs, uc_segs, ctg.t)
    };

    return AnalysisResult{
        baseline,
        uc_segs,
        accs,
        decs,
        mv,
        var_eps,
        highvar,
        sinus,
        pseudo,
        tachy_df,
        hyper_df,
        clusters_df,
        mvu_df,
        mhr_art,
        dfw,
        abn_base,
        shift_df,
        cycling,
        summary
    };
}
