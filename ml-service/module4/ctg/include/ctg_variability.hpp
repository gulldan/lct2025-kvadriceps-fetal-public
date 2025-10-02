#pragma once

#include <vector>
#include <utility>
#include <Eigen/Dense>
#include "ctg_types.hpp"
#include "ctg_utils.hpp"

std::vector<MinuteVariability> minute_variability(
    const CTGSeries& ctg,
    const std::vector<std::pair<int,int>>& uc_segments = {},
    const std::vector<std::pair<int,int>>& acc_segments = {},
    const std::vector<std::pair<int,int>>& dec_segments = {},
    double skip_frac_threshold = 0.2,
    double pad_s = 10.0
);

std::vector<VariabilityEpisode> variability_episodes(
    const std::vector<MinuteVariability>& minute_vars,
    double low_thr_bpm = 5.0,
    double high_thr_bpm = 25.0
);

std::vector<SinusoidalEpisode> detect_sinusoidal(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    std::pair<double,double> band = {0.05, 0.09},
    double min_dur_s = 1200.0
);

std::vector<HighVarEpisode> detect_high_variability(const std::vector<MinuteVariability>& minute_vars);

std::vector<std::tuple<double,double,double>> detect_pseudosinusoidal(
    const std::vector<SinusoidalEpisode>& sinusoidal_eps,
    const std::vector<Acceleration>& accels
);
