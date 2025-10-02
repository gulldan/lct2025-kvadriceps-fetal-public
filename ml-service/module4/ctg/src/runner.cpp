#include <iostream>
#include <fstream>
#include <cmath>
#include <limits>
#include <nlohmann/json.hpp>
#include <filesystem>
#include "ctg_spam17_utils.hpp"
#include "ctg_utils.hpp"

static inline std::string baseline_category_nice_local(double bpm) {
    if (bpm >= 110.0 && bpm <= 160.0) return "white";
    if (bpm < 100.0 || bpm > 160.0) return "red";
    return "amber";
}
#include <iomanip>

int main(int argc, char** argv) {
    if (argc < 2) {
        std::cerr << "Usage: ctg_runner <file.mat> [ga_weeks]\n";
        return 2;
    }
    std::string path = argv[1];
    double ga = 39.0;
    bool debug = false;
    if (argc >= 3) {
        for (int i=2;i<argc;++i) {
            std::string a = argv[i];
            if (a == "--debug" || a == "-d") {
                debug = true;
            } else {
                try {
                    ga = std::stod(a);
                } catch (const std::exception &ex) {
                    std::cerr << "Warning: cannot parse ga_weeks from '" << a << "' - using default " << ga << "\n";
                }
            }
        }
    }

    try {
        CTGSeries ctg = load_spam17_ctg(path);
        double duration_sec = ctg.t.size() ? (ctg.t[ctg.t.size()-1] - ctg.t[0]) : 0.0;
        std::cout << "Анализ файла: " << path << "\n";
        std::cout << std::string(50, '=') << "\n";
        std::cout << "Длительность записи: " << std::fixed << std::setprecision(1) << duration_sec << " сек (" << std::fixed << std::setprecision(1) << (duration_sec/60.0) << " мин)\n";
        std::cout << "Частота дискретизации: " << ctg.fs << " Гц\n";
        std::cout << "Размер FHR: " << static_cast<int>(ctg.fhr.size()) << " отсчетов\n";
        std::cout << "UC доступен: " << (ctg.uc.has_value() ? "Да" : "Нет") << "\n\n";

    AnalysisResult res = analyze_ctg(ctg, ga, debug);
        const auto& s = res.summary;

        std::cout << "СВОДКА АНАЛИЗА:\n";
        std::cout << "Бейзлайн: " << std::fixed << std::setprecision(1) << s.baseline_bpm << " bpm (" << to_string(s.baseline_label) << ")\n";
        std::cout << "Вариабельность: " << to_string(s.variability_state) << " (NICE=" << to_string(s.nice_overall) << ")\n";
        std::cout << "Децелерации: " << to_string(s.decels_label) << "; Recurrent: " << std::fixed << std::setprecision(1) << (s.repetitive_fraction*100.0) << "%\n";
        std::cout << "Схватки: " << to_string(s.contractions_label) << "; ACOG/NICHD: " << to_string(s.nichd_overall) << "\n";

        if (!res.tachysystole.empty()) {
            bool any_nice = false;
            for (const auto& row : res.tachysystole) {
                auto it = row.find("tachysystole_nice");
                if (it != row.end() && it->second == "true") {  
                    any_nice = true;
                    break;
                }
            }
            if (any_nice) std::cout << "⚠️  Обнаружена тахисистолия (NICE)\n";
        }

        if (!res.tachysystole.empty()) {
            bool any_acog = false;
            for (const auto& row : res.tachysystole) {
                auto it = row.find("tachysystole_acog");
                if (it != row.end() && it->second == "true") {
                    any_acog = true;
                    break;
                }
            }
            if (any_acog) std::cout << "⚠️  Обнаружена тахисистолия (ACOG)\n";
        }

        if (!res.hypertonus.empty()) std::cout << "⚠️  Обнаружен гипертонус\n";
        if (!res.mhr_artifact.empty()) std::cout << "⚠️  Возможен артефакт материнской ЧСС\n";

    if (debug) {
        std::filesystem::create_directories("/app/out_debug");

        {
            std::ofstream f("/app/out_debug/uc_segments.txt");
            for (auto [s, e] : res.uc_segments)
                f << s << " " << e << "\n";
        }

        // Tachysystole
        {
            std::ofstream f("/app/out_debug/tachysystole.txt");
            for (const auto &row : res.tachysystole) {
                bool first = true;
                for (const auto &kv : row) {
                    if (!first) f << " ";
                    f << kv.first << ":" << kv.second;
                    first = false;
                }
                f << "\n";
            }
        }

        // Акцелерации
        {
            std::ofstream f("/app/out_debug/accs.txt");
            for (const auto &a : res.accelerations)
                f << a.start_s << " " << a.end_s << " " << a.dur_s << " " << a.amp_bpm << "\n";
        }

        // Децелерации
        {
            std::ofstream f("/app/out_debug/decs.txt");
            for (const auto &d : res.decelerations)
                f << d.start_s << " " << d.end_s << " " << d.dur_s << " " << d.amp_bpm << "\n";
        }

        // Baseline
        {
            std::ofstream f("/app/out_debug/baseline.txt");
            for (int i = 0; i < res.baseline.size(); ++i)
                f << res.baseline[i] << "\n";
        }

        // Minute variability
        {
            std::ofstream f("/app/out_debug/minute_var.txt");
            for (const auto &m : res.minute_var)
                f << m.start_s << " " << m.end_s << " " << m.var_bpm << "\n";
        }
    }


        return 0;
    } catch (std::exception &e) {
        std::cerr << "Error: " << e.what() << std::endl;
        return 3;
    }
}
