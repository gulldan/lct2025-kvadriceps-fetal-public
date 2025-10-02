#pragma once
#include <vector>
#include <string>
#include <Eigen/Dense>
#include "ctg_types.hpp"

std::vector<BaselineAbnormalEpisode> baseline_abnormal_episodes(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    double window_s = 600.0,
    double step_s = 60.0
);
