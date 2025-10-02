#pragma once
#include <vector>
#include <map>
#include <string>
#include <optional>
#include <stdexcept>
#include <Eigen/Dense>

struct CTGSeries {
    Eigen::VectorXd t;
    Eigen::VectorXd fhr;
    std::optional<Eigen::VectorXd> uc;
    double fs;
    std::optional<Eigen::VectorXd> mhr;
    bool uc_is_iupc = false;
};

struct CTGInputError : public std::runtime_error {
    using std::runtime_error::runtime_error;
};

struct Acceleration {
    double start_s;
    double end_s;
    double dur_s;
    double amp_bpm;
    bool prolonged;
    double onset_to_peak_s;
};

enum class DecelClass { Early, Late, Variable, Undetermined };

struct Deceleration {
    double start_s;
    double end_s;
    double dur_s;
    double amp_bpm;
    double onset_to_nadir_s;
    DecelClass cls;
    bool prolonged;
    bool baseline_change;
    double tda_area_bpm_s;
    double overshoot_bpm;
    double slow_return_s;
};

struct MinuteVariability {
    double start_s;
    double end_s;
    double var_bpm;
};

enum class VarEpisodeLabel { LowVar, HighVar };

struct VariabilityEpisode {
    double start_s;
    double end_s;
    double dur_s;
    VarEpisodeLabel label;
};

struct SinusoidalEpisode {
    double start_s;
    double end_s;
    double dur_s;
    double amp_half_bpm;
};

enum class HighVarLabel { MarkedShort, ZigZag, Saltatory };

struct HighVarEpisode {
    double start_s;
    double end_s;
    double dur_s;
    HighVarLabel label;
};

enum class BaselineKind { Tachycardia, Bradycardia, Amber_100_109 };

struct BaselineAbnormalEpisode {
    double start_s;
    double end_s;
    double dur_s;
    double baseline_bpm_median;
    BaselineKind kind;
};

enum class LabelColor { White, Amber, Red };
enum class VariabilityState { Moderate, MinimalAbsent, Marked };
enum class NiceOverall { Normal, Suspicious, Pathological };
enum class NichdOverall { CategoryI, CategoryII, CategoryIII };

struct MHRArtefactSegment {
    double start_s;
    double end_s;
    double dur_s;
    double mean_abs_diff;
    double corr;
};

struct CyclingEpisode {
    double start_s;
    double end_s;
    std::string label;
};

struct AnalysisSummary {
    double baseline_bpm;
    LabelColor baseline_label;
    VariabilityState variability_state;
    LabelColor decels_label;
    LabelColor contractions_label;
    NiceOverall nice_overall;
    NichdOverall nichd_overall;
    double repetitive_fraction;
};

struct AnalysisResult {
    Eigen::VectorXd baseline;
    std::vector<std::pair<int,int>> uc_segments;
    std::vector<Acceleration> accelerations;
    std::vector<Deceleration> decelerations;
    std::vector<MinuteVariability> minute_var;
    std::vector<VariabilityEpisode> variability_episodes;
    std::vector<HighVarEpisode> high_variability;
    std::vector<SinusoidalEpisode> sinusoidal;

    std::vector<std::map<std::string,std::string>> pseudosinusoidal;
    std::vector<std::map<std::string,std::string>> tachysystole;
    std::vector<std::map<std::string,std::string>> hypertonus;
    std::vector<std::map<std::string,std::string>> contraction_clusters;
    std::vector<std::map<std::string,std::string>> montevideo_units;
    std::vector<MHRArtefactSegment> mhr_artifact;
    std::vector<std::map<std::string,std::string>> baseline_windows;
    std::vector<BaselineAbnormalEpisode> baseline_abnormal;
    std::vector<std::map<std::string,std::string>> baseline_shift;
    std::vector<CyclingEpisode> cycling;

    AnalysisSummary summary;
};
