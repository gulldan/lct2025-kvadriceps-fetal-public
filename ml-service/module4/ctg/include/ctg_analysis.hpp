#pragma once
#include <vector>
#include <nlohmann/json.hpp>
#include "ctg_types.hpp"

inline void to_json(nlohmann::json& j, const Acceleration& a) {
    j = nlohmann::json{{"start_s", a.start_s}, {"end_s", a.end_s}, {"dur_s", a.dur_s}, {"amp_bpm", a.amp_bpm}, {"prolonged", a.prolonged}};
}

inline void to_json(nlohmann::json& j, const Deceleration& d) {
    j = nlohmann::json{{"start_s", d.start_s}, {"end_s", d.end_s}, {"dur_s", d.dur_s}, {"amp_bpm", d.amp_bpm}, {"onset_to_nadir_s", d.onset_to_nadir_s}, {"cls", static_cast<int>(d.cls)}};
}

inline void to_json(nlohmann::json& j, const MinuteVariability& m) {
    j = nlohmann::json{{"start_s", m.start_s}, {"end_s", m.end_s}, {"var_bpm", m.var_bpm}};
}

inline void to_json(nlohmann::json& j, const VariabilityEpisode& e) {
    j = nlohmann::json{{"start_s", e.start_s}, {"end_s", e.end_s}, {"dur_s", e.dur_s}, {"label", static_cast<int>(e.label)}};
}

inline void to_json(nlohmann::json& j, const HighVarEpisode& h) {
    j = nlohmann::json{{"start_s", h.start_s}, {"end_s", h.end_s}, {"dur_s", h.dur_s}, {"label", static_cast<int>(h.label)}};
}

inline void to_json(nlohmann::json& j, const BaselineAbnormalEpisode& b) {
    j = nlohmann::json{{"start_s", b.start_s}, {"end_s", b.end_s}, {"dur_s", b.dur_s}, {"baseline_bpm_median", b.baseline_bpm_median}, {"kind", static_cast<int>(b.kind)}};
}

inline void to_json(nlohmann::json& j, const AnalysisSummary& s) {
    j = nlohmann::json{{"baseline_bpm", s.baseline_bpm}, {"baseline_label", static_cast<int>(s.baseline_label)}, {"variability_state", static_cast<int>(s.variability_state)}, {"decels_label", static_cast<int>(s.decels_label)}, {"contractions_label", static_cast<int>(s.contractions_label)}, {"nice_overall", static_cast<int>(s.nice_overall)}, {"nichd_overall", static_cast<int>(s.nichd_overall)}, {"repetitive_fraction", s.repetitive_fraction}};
}

inline void to_json(nlohmann::json& j, const AnalysisResult& r) {
    j["baseline"] = std::vector<double>(r.baseline.data(), r.baseline.data() + r.baseline.size());
    j["uc_segments"] = r.uc_segments;

    j["accelerations"] = nlohmann::json::array();
    for (const auto& a : r.accelerations) j["accelerations"].push_back(a);

    j["decelerations"] = nlohmann::json::array();
    for (const auto& d : r.decelerations) j["decelerations"].push_back(d);

    j["minute_var"] = nlohmann::json::array();
    for (const auto& m : r.minute_var) j["minute_var"].push_back(m);

    j["variability_episodes"] = nlohmann::json::array();
    for (const auto& ve : r.variability_episodes) j["variability_episodes"].push_back(ve);

    j["high_variability"] = nlohmann::json::array();
    for (const auto& hv : r.high_variability) j["high_variability"].push_back(hv);

    j["sinusoidal"] = nlohmann::json::array();
    for (const auto& s2 : r.sinusoidal) j["sinusoidal"].push_back({{"start_s", s2.start_s}, {"end_s", s2.end_s}, {"dur_s", s2.dur_s}, {"amp_half_bpm", s2.amp_half_bpm}});

    j["baseline_abnormal"] = nlohmann::json::array();
    for (const auto& ba : r.baseline_abnormal) j["baseline_abnormal"].push_back(ba);

    j["summary"] = r.summary;
}

inline std::string to_string(LabelColor c) {
    switch (c) {
        case LabelColor::White: return "white";
        case LabelColor::Amber: return "amber";
        case LabelColor::Red: return "red";
    }
    return "";
}

inline std::string to_string(VariabilityState v) {
    switch (v) {
        case VariabilityState::Moderate: return "moderate";
        case VariabilityState::MinimalAbsent: return "minimal/absent";
        case VariabilityState::Marked: return "marked";
    }
    return "";
}

inline std::string to_string(NiceOverall n) {
    switch (n) {
        case NiceOverall::Normal: return "normal";
        case NiceOverall::Suspicious: return "suspicious";
        case NiceOverall::Pathological: return "pathological";
    }
    return "";
}

inline std::string to_string(NichdOverall n) {
    switch (n) {
        case NichdOverall::CategoryI: return "Category I";
        case NichdOverall::CategoryII: return "Category II";
        case NichdOverall::CategoryIII: return "Category III";
    }
    return "";
}

using ctg_to_string_label = decltype(to_string(std::declval<LabelColor>()));

AnalysisResult analyze_ctg(const CTGSeries& ctg, double ga_weeks = 39.0, bool debug = false);
