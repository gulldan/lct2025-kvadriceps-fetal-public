#include "ctg_cycling.hpp"

std::vector<CyclingEpisode> detect_cycling(
    const std::vector<MinuteVariability>& minute_vars,
    double min_cycle_s
) {
    std::vector<CyclingEpisode> out;
    if (minute_vars.empty()) return out;

    int n = static_cast<int>(minute_vars.size());
    std::vector<double> t0(n);
    std::vector<double> vv(n);
    for (int i = 0; i < n; ++i) {
        t0[i] = minute_vars[i].start_s;
        vv[i] = minute_vars[i].var_bpm;
    }

    std::vector<bool> low(n, false), normal(n, false);
    for (int i = 0; i < n; ++i) {
        if (std::isfinite(vv[i])) {
            low[i] = vv[i] < 5.0;
            normal[i] = vv[i] >= 5.0 && vv[i] <= 25.0;
        }
    }

    auto seg_low = label_segments(low);
    auto seg_norm = label_segments(normal);

    for (auto [l_s, l_e] : seg_low) {
        auto it_n = std::find_if(seg_norm.begin(), seg_norm.end(),
                                 [l_e](const std::pair<int,int>& n){ return n.first >= l_e; });
        if (it_n == seg_norm.end()) continue;
        auto [n_s, n_e] = *it_n;

        auto it_l2 = std::find_if(seg_low.begin(), seg_low.end(),
                                  [n_e](const std::pair<int,int>& l2){ return l2.first >= n_e; });
        if (it_l2 == seg_low.end()) continue;
        auto [l2_s, l2_e] = *it_l2;

        double dur1 = t0[l_e - 1] - t0[l_s];
        double dur2 = t0[n_e - 1] - t0[n_s];
        double dur3 = t0[l2_e - 1] - t0[l2_s];
        if (dur1 >= min_cycle_s && dur2 >= min_cycle_s && dur3 >= min_cycle_s) {
            CyclingEpisode ce; ce.start_s = t0[l_s]; ce.end_s = t0[l2_e - 1]; ce.label = "cycling";
            out.push_back(ce);
        }
    }

    return out;
}
