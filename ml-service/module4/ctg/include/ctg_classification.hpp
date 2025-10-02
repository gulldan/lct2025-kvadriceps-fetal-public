#pragma once
#include <string>
#include <array>
#include <algorithm>
#include "ctg_types.hpp"

inline NiceOverall classify_nice(LabelColor contractions, LabelColor baseline,
                                 LabelColor variability, LabelColor decels)
{
    std::array<LabelColor, 4> vals = {contractions, baseline, variability, decels};
    int amber_count = 0;
    for (auto v : vals) {
        if (v == LabelColor::Red) return NiceOverall::Pathological;
        if (v == LabelColor::Amber) amber_count++;
    }
    if (amber_count >= 2) return NiceOverall::Pathological;

    bool all_white = std::all_of(vals.begin(), vals.end(), [](LabelColor v){ return v == LabelColor::White; });
    if (all_white) return NiceOverall::Normal;

    return NiceOverall::Suspicious;
}

inline NichdOverall classify_nichd(double baseline_bpm,
                                   VariabilityState variability_state,
                                   bool late_recurrent,
                                   bool variable_recurrent,
                                   bool bradycardia,
                                   bool has_sinusoidal)
{
    if (has_sinusoidal) return NichdOverall::CategoryIII;
    if (variability_state == VariabilityState::MinimalAbsent &&
        (late_recurrent || variable_recurrent || bradycardia))
    {
        return NichdOverall::CategoryIII;
    }
    if (baseline_bpm >= 110.0 && baseline_bpm <= 160.0 &&
        variability_state == VariabilityState::Moderate &&
        !(late_recurrent || variable_recurrent))
    {
        return NichdOverall::CategoryI;
    }
    return NichdOverall::CategoryII;
}
