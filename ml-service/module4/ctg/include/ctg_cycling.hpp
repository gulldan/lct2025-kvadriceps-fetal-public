#pragma once
#include <vector>
#include <string>
#include "ctg_types.hpp"
#include "ctg_utils.hpp"

std::vector<CyclingEpisode> detect_cycling(
    const std::vector<MinuteVariability>& minute_vars,
    double min_cycle_s = 20.0 * 60.0
);
