#include "patternnet.hpp"

#include <algorithm>
#include <cctype>
#include <fstream>
#include <iostream>
#include <optional>
#include <sstream>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace {

std::vector<std::string> split_csv(const std::string& s, char delim = ',') {
    std::vector<std::string> out;
    std::stringstream ss(s);
    std::string item;
    while (std::getline(ss, item, delim)) {
        out.push_back(item);
    }
    return out;
}

std::pair<std::vector<float>, std::vector<float>> read_signals_csv(const std::string& path) {
    std::ifstream f(path);
    if (!f) {
        throw std::runtime_error("csv not found: " + path);
    }
    std::string line;
    if (!std::getline(f, line)) {
        throw std::runtime_error("empty csv: " + path);
    }

    const auto header = split_csv(line);
    int idx_fhr = -1;
    int idx_uc = -1;
    for (size_t i = 0; i < header.size(); ++i) {
        std::string col = header[i];
        std::transform(col.begin(), col.end(), col.begin(), [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
        if (col == "fhr") {
            idx_fhr = static_cast<int>(i);
        }
        if (col == "uc") {
            idx_uc = static_cast<int>(i);
        }
    }

    if (idx_fhr < 0 || idx_uc < 0) {
        throw std::runtime_error("CSV must have columns FHR and UC");
    }

    std::vector<float> fhr;
    std::vector<float> uc;
    while (std::getline(f, line)) {
        if (line.empty()) {
            continue;
        }
        const auto cols = split_csv(line);
        if (static_cast<int>(cols.size()) <= std::max(idx_fhr, idx_uc)) {
            continue;
        }
        try {
            fhr.push_back(std::stof(cols[idx_fhr]));
            uc.push_back(std::stof(cols[idx_uc]));
        } catch (...) {
            // ignore malformed rows
        }
    }

    if (fhr.empty() || uc.empty()) {
        throw std::runtime_error("no data in CSV");
    }

    return {fhr, uc};
}

struct Args {
    std::string manifest;
    std::string csv;
    std::string calib;
    int minutes{15};
    bool apply_cummax{false};
};

Args parse_args(int argc, char** argv) {
    Args a;
    for (int i = 1; i < argc; ++i) {
        std::string token = argv[i];
        auto next = [&](const char* name) -> std::string {
            if (i + 1 >= argc) {
                throw std::runtime_error(std::string("missing value for ") + name);
            }
            return argv[++i];
        };

        if (token == "--manifest") {
            a.manifest = next("--manifest");
        } else if (token == "--csv") {
            a.csv = next("--csv");
        } else if (token == "--minutes") {
            a.minutes = std::stoi(next("--minutes"));
        } else if (token == "--calib") {
            a.calib = next("--calib");
        } else if (token == "--apply-cummax") {
            a.apply_cummax = true;
        } else if (token == "-h" || token == "--help") {
            std::cout << "Usage: infer --manifest pack.json --csv signals.csv --minutes 15 [--apply-cummax] [--calib calibration.json]\n";
            std::exit(0);
        }
    }

    if (a.manifest.empty() || a.csv.empty()) {
        throw std::runtime_error("required: --manifest, --csv");
    }

    return a;
}

} // namespace

int main(int argc, char** argv) {
    try {
        const Args args = parse_args(argc, argv);
        PatternNetRunner runner(args.manifest, args.calib);

        const auto [fhr, uc] = read_signals_csv(args.csv);
        const auto result = runner.run(args.minutes, fhr, uc, args.apply_cummax);
        const Manifest& manifest = runner.manifest();

        const int H = static_cast<int>(manifest.horizons.size());
        const int P = static_cast<int>(manifest.patterns.size());
        const int64_t T_ctx = runner.context_samples(args.minutes);

        std::cout << "ONNX: " << manifest.onnx_by_min.at(args.minutes) << "\n";
        std::cout << "H=" << H << " horizons, P=" << P << " patterns, T_ctx=" << T_ctx << "\n";

        std::cout << "Horizons: ";
        for (int i = 0; i < H; ++i) {
            std::cout << manifest.horizons[i] << (i + 1 < H ? ", " : "\n");
        }

        std::cout << "Patterns: ";
        for (int j = 0; j < P; ++j) {
            std::cout << manifest.patterns[j] << (j + 1 < P ? ", " : "\n");
        }

        const auto idx = [P](int h, int p) { return h * P + p; };
        const auto it10 = std::find(manifest.horizons.begin(), manifest.horizons.end(), 10);
        if (it10 != manifest.horizons.end()) {
            const int hi = static_cast<int>(it10 - manifest.horizons.begin());
            std::cout << "\nProbabilities @ 10m:\n";
            for (int j = 0; j < P; ++j) {
                std::cout << "  " << manifest.patterns[j] << ": "
                          << result.probs[idx(hi, j)]
                          << "  flag=" << static_cast<int>(result.flags[idx(hi, j)]) << "\n";
            }
        }

        std::cout << "\nFirst-hit horizon per pattern (minutes or None):\n";
        for (int j = 0; j < P; ++j) {
            std::optional<int> first;
            for (int hi = 0; hi < H; ++hi) {
                if (result.flags[idx(hi, j)]) {
                    first = manifest.horizons[hi];
                    break;
                }
            }
            std::cout << "  " << manifest.patterns[j] << ": ";
            if (first.has_value()) {
                std::cout << *first << "m\n";
            } else {
                std::cout << "None\n";
            }
        }

        return 0;
    } catch (const std::exception& ex) {
        std::cerr << "[ERR] " << ex.what() << "\n";
        return 1;
    }
}
