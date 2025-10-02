#include "ctg_baseline_abnormal.hpp"
#include <Eigen/Dense>
#include <vector>
#include <algorithm>
#include <numeric>
#include <limits>
#include "ctg_baseline.hpp"

inline BaselineKind classify_baseline(double bpm, const std::string& label) {
    if (label == "red" && bpm > 160.0) return BaselineKind::Tachycardia;
    if (label == "red" && bpm < 100.0) return BaselineKind::Bradycardia;
    if (label == "amber" && bpm >= 100.0 && bpm < 110.0) return BaselineKind::Amber_100_109;
    throw std::invalid_argument("No valid baseline kind");
}

std::vector<BaselineAbnormalEpisode> baseline_abnormal_episodes(
    const CTGSeries& ctg,
    const Eigen::VectorXd& baseline,
    double window_s,
    double step_s
) {
    std::vector<BaselineAbnormalEpisode> out;

    auto dfw = baseline_windows(ctg, baseline, window_s, step_s);
    int n = static_cast<int>(dfw.size());

    int i = 0;
    while (i < n) {
        try {
            auto &row = dfw[i];
            double baseline_bpm = std::stod(row.at("baseline_bpm"));
            std::string label = row.at("label");
            BaselineKind k = classify_baseline(baseline_bpm, label);
            double start = std::stod(row.at("start_s"));
            std::vector<double> vals = { baseline_bpm };
            int j = i + 1;
            while (j < n) {
                double jbpm = std::stod(dfw[j].at("baseline_bpm"));
                std::string jlabel = dfw[j].at("label");
                if (classify_baseline(jbpm, jlabel) != k) break;
                vals.push_back(jbpm);
                j++;
            }
            double end = std::stod(dfw[j - 1].at("end_s"));
            double dur = end - start;

            std::nth_element(vals.begin(), vals.begin() + vals.size()/2, vals.end());
            double median_bpm = vals[vals.size()/2];
            if (vals.size() % 2 == 0) {
                std::nth_element(vals.begin(), vals.begin() + vals.size()/2 - 1, vals.end());
                median_bpm = (median_bpm + vals[vals.size()/2 - 1]) / 2.0;
            }

            out.push_back({start, end, dur, median_bpm, k});
            i = j;
        } catch (const std::exception&) {
            i++;
        }
    }

    return out;
}
