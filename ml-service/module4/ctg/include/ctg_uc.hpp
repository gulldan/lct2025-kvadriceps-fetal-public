#pragma once
#include "ctg_types.hpp"
#include "ctg_utils.hpp"
#include <vector>
#include <utility>
#include <map>
#include <algorithm>
#include <numeric>
#include <cmath>
#include <Eigen/Dense>

std::vector<std::pair<int,int>> detect_uc_segments(
    const CTGSeries& ctg,
    double min_distance_s = 90.0,
    double min_width_s = 45.0,
    double prominence = 1.0,
    double smooth_sigma_s = 2.0
);

std::vector<std::map<std::string,std::string>> tachysystole_table(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>& uc_segments,
    double window_s = 600.0,
    double step_s = 60.0
);

std::vector<std::map<std::string,std::string>> hypertonus_from_uc(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>& uc_segments,
    double min_contraction_s = 120.0
);

std::vector<std::map<std::string,std::string>> cluster_triplet_contractions(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>& uc_segments,
    double max_gap_s = 30.0
);

std::vector<std::map<std::string,std::string>> montevideo_units(
    const CTGSeries& ctg,
    double window_s = 600.0,
    double step_s = 60.0
);