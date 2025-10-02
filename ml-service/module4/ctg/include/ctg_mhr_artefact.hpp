#pragma once
#include <vector>
#include "ctg_types.hpp" 
#include "ctg_utils.hpp"

std::vector<MHRArtefactSegment> maternal_hr_artefact(
    const CTGSeries& ctg,
    double max_diff_bpm = 3.0,
    double min_overlap_s = 60.0,
    double min_corr = 0.95
);
