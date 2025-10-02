#pragma once
#include "ctg_types.hpp"   
#include "ctg_utils.hpp"
#include <vector>
#include <string>

std::vector<Acceleration> detect_accelerations(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    std::optional<double> ga_weeks,
    bool use_slope_filter
);

std::vector<Deceleration> detect_decelerations(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    const std::vector<std::pair<int,int>>& uc_segments = {}
);

double repetitive_fraction(
    const std::vector<Deceleration>& decels,
    const std::vector<std::pair<int,int>>& uc_segments,
    const Eigen::VectorXd& t
);

std::vector<std::map<std::string,double>> complicated_variable_flags(
    const std::vector<Deceleration>& decels
);
