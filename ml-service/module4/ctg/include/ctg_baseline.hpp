#pragma once
#include "ctg_types.hpp"
#include "ctg_utils.hpp"
#include <vector>
#include <map>
#include <string>
#include <cmath>
#include <optional>

Eigen::VectorXd estimate_baseline(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>* acc_segments = nullptr,
    const std::vector<std::pair<int,int>>* dec_segments = nullptr,
    const std::vector<std::pair<int,int>>* uc_segments = nullptr,
    double mask_pad_s = 20.0,
    bool round_to_5bpm = true
);

inline std::string baseline_category_nice(double bpm);

LabelColor baseline_category_label(double bpm);

std::vector<std::map<std::string,std::string>> baseline_windows(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    double window_s = 600.0,
    double step_s = 60.0
);

std::vector<std::map<std::string,std::string>> baseline_shift_events(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    double compare_window_s = 3600.0,
    double delta_bpm = 20.0,
    double step_s = 60.0
);
