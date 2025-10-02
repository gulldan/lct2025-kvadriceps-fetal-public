#include "ctg_mhr_artefact.hpp"
#include <Eigen/Dense>
#include <vector>
#include <tuple>
#include <cmath>
#include <numeric>
#include <limits>
#include <iostream>

std::vector<MHRArtefactSegment> maternal_hr_artefact(
    const CTGSeries& ctg,
    double max_diff_bpm,
    double min_overlap_s,
    double min_corr
) {
    std::vector<MHRArtefactSegment> out;

    if (!ctg.mhr.has_value() || ctg.mhr->size() == 0) return out;

    Eigen::VectorXd mhr = ctg.mhr.value();
    Eigen::VectorXd diff = (ctg.fhr - mhr).cwiseAbs();

    std::vector<bool> mask(diff.size());
    for (int i = 0; i < diff.size(); ++i) mask[i] = diff(i) <= max_diff_bpm;

    auto segs = label_segments(mask);
    int win = seconds_to_samples(30.0, ctg.fs);

    for (auto [s, e] : segs) {
        double dur = ctg.t(e - 1) - ctg.t(s);
        if (dur < min_overlap_s) continue;

        Eigen::VectorXd a = safe_segment(ctg.fhr, s, e - s, "mhr_artefact_fhr");
        Eigen::VectorXd b = safe_segment(mhr, s, e - s, "mhr_artefact_mhr");
        if (a.size() == 0 || b.size() == 0) {
            std::cerr << "[MHRArtefact][WARN] skipping empty window s=" << s << " e=" << e << std::endl;
            continue;
        }
        double corr = std::numeric_limits<double>::quiet_NaN();

        if (a.size() >= win) {
            double mean_a = a.mean();
            double mean_b = b.mean();
            double num = ((a.array() - mean_a) * (b.array() - mean_b)).sum();
            double den = std::sqrt(((a.array() - mean_a).square().sum()) * ((b.array() - mean_b).square().sum()));
            if (den != 0.0) corr = num / den;
        }

        if (std::isnan(corr) || corr >= min_corr) {
            Eigen::VectorXd diff_seg = safe_segment(diff, s, e - s, "mhr_artefact_diff");
            if (diff_seg.size() == 0) {
                continue;
            }
            double mean_diff = diff_seg.mean();
            out.push_back({ctg.t(s), ctg.t(e - 1), dur, mean_diff, corr});
        }
    }

    return out;
}
