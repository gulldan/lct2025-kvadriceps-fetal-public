#include "parser.hpp"
#include <sstream>
#include <optional>

template<typename T>
inline T min_max_norm(T v, T low, T high) {
    return v < low ? low : (v > high ? high : v);
}

std::optional<fetal::Sample> parse_line_to_sample(const std::string& line) {
    std::istringstream ss(line);
    std::string tstr, vstr, chstr;

    if (!std::getline(ss, tstr, ',')) return std::nullopt;
    if (!std::getline(ss, vstr, ',')) return std::nullopt;
    if (!std::getline(ss, chstr)) return std::nullopt;

    try {
        double t = std::stod(tstr);
        double v = std::stod(vstr);

        fetal::Sample s;
        s.set_time_sec(t);

        if (chstr == "bpm" || chstr == "BPM") {
            s.set_value(v);
            s.set_channel(fetal::Sample::BPM);
        } else if (chstr == "uterus") {
            // double normalized = min_max_norm(v / 200.0, 0.0, 100.0);
            // s.set_value(normalized);
            s.set_value(v);
            s.set_channel(fetal::Sample::UTERUS);
        } else {
            return std::nullopt;
        }

        return s;
    } catch (...) {
        return std::nullopt;
    }
}
