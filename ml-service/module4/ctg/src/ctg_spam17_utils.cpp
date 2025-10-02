#include "ctg_spam17_utils.hpp"
#include <iostream>
#include <filesystem>
#include <fstream>
#include <matio.h>
#include <Eigen/Dense>
#include <limits>

using json = nlohmann::json;
namespace fs = std::filesystem;

CTGSeries load_spam17_ctg(const std::string& file_path) {
    mat_t *mf = Mat_Open(file_path.c_str(), MAT_ACC_RDONLY);
    if (!mf) throw CTGInputError("Не удалось открыть файл " + file_path);

    auto read_double_array = [&](const char* name)->Eigen::VectorXd {
        matvar_t *var = Mat_VarRead(mf, name);
        if (!var) return Eigen::VectorXd();
        size_t n = 1;
        for (int i = 0; i < var->rank; ++i) n *= var->dims[i];
        if (n == 0 || var->data == nullptr) { Mat_VarFree(var); return Eigen::VectorXd(); }

        Eigen::VectorXd v(n);
        if (var->class_type == MAT_C_CELL) {
            matvar_t *cell0 = Mat_VarGetCell(var, 0);
            if (cell0 && cell0->data != nullptr) {
                if (cell0->data_type == MAT_T_DOUBLE) {
                    double *data = static_cast<double*>(cell0->data);
                    for (size_t i = 0; i < n; ++i) v[i] = data[i];
                    Mat_VarFree(var);
                    return v;
                }
            }
        }
        if (var->class_type == MAT_C_STRUCT) {
            matvar_t *fld = Mat_VarGetStructFieldByName(var, NULL, 0);
            if (fld && fld->data != nullptr) {
                if (fld->data_type == MAT_T_DOUBLE) {
                    double *data = static_cast<double*>(fld->data);
                    for (size_t i = 0; i < n; ++i) v[i] = data[i];
                    Mat_VarFree(var);
                    return v;
                }
            }
        }

        switch (var->data_type) {
            case MAT_T_DOUBLE: {
                double *data = static_cast<double*>(var->data);
                for (size_t i = 0; i < n; ++i) v[i] = data[i];
                break;
            }
            case MAT_T_SINGLE: {
                float *data = static_cast<float*>(var->data);
                for (size_t i = 0; i < n; ++i) v[i] = static_cast<double>(data[i]);
                break;
            }
            case MAT_T_INT32: {
                int32_t *data = static_cast<int32_t*>(var->data);
                for (size_t i = 0; i < n; ++i) v[i] = static_cast<double>(data[i]);
                break;
            }
            case MAT_T_INT16: {
                int16_t *data = static_cast<int16_t*>(var->data);
                for (size_t i = 0; i < n; ++i) v[i] = static_cast<double>(data[i]);
                break;
            }
            case MAT_T_UINT16: {
                uint16_t *data = static_cast<uint16_t*>(var->data);
                for (size_t i = 0; i < n; ++i) v[i] = static_cast<double>(data[i]);
                break;
            }
            case MAT_T_UINT8: {
                uint8_t *data = static_cast<uint8_t*>(var->data);
                for (size_t i = 0; i < n; ++i) v[i] = static_cast<double>(data[i]);
                break;
            }
            case MAT_T_INT8: {
                int8_t *data = static_cast<int8_t*>(var->data);
                for (size_t i = 0; i < n; ++i) v[i] = static_cast<double>(data[i]);
                break;
            }
            case MAT_T_UINT32: {
                uint32_t *data = static_cast<uint32_t*>(var->data);
                for (size_t i = 0; i < n; ++i) v[i] = static_cast<double>(data[i]);
                break;
            }
            default: {
                Mat_VarFree(var);
                return Eigen::VectorXd();
            }
        }

        Mat_VarFree(var);
        return v;
    };

    double fs = 4.0;
    for (auto key : {"Fs", "fs", "sampling_rate"}) {
        Eigen::VectorXd vv = read_double_array(key);
        if (vv.size() > 0) { fs = vv[0]; break; }
    }

    auto best_array = [&](std::vector<std::string> hints)->Eigen::VectorXd{
        for (auto &k : hints) {
            Eigen::VectorXd v = read_double_array(k.c_str());
            if (v.size() > 100) return v;
        }
        return {};
    };

    Eigen::VectorXd fhr = best_array({"fhr", "FHR"});
    Eigen::VectorXd uc  = best_array({"toco", "TOCO", "uc", "UC"});

    if (fhr.size() == 0) { Mat_Close(mf); throw CTGInputError("В файле не найден FHR-ряд: " + file_path); }

    int min_len = (uc.size() > 0) ? std::min((int)fhr.size(), (int)uc.size()) : (int)fhr.size();
    fhr.conservativeResize(min_len);
    if (uc.size() > 0) uc.conservativeResize(min_len);

    Eigen::VectorXd t = Eigen::VectorXd::LinSpaced(min_len, 0, (min_len - 1) / fs);

    Mat_Close(mf);

    try {
        int finite_before = 0;
        for (int i = 0; i < fhr.size(); ++i) if (std::isfinite(fhr[i])) ++finite_before;
        for (int i = 0; i < fhr.size(); ++i) if (!std::isfinite(fhr[i])) fhr[i] = std::numeric_limits<double>::quiet_NaN();
        Eigen::VectorXd fhr_range = fhr;
        for (int i = 0; i < fhr_range.size(); ++i) {
            double v = fhr_range[i];
            if (std::isfinite(v) && (v < 50.0 || v > 220.0)) fhr_range[i] = std::numeric_limits<double>::quiet_NaN();
        }
        int finite_after_range = 0;
        for (int i = 0; i < fhr_range.size(); ++i) if (std::isfinite(fhr_range[i])) ++finite_after_range;
    } catch(...) {}

    return CTGSeries{
        .t = t,
        .fhr = fhr,
        .uc = (uc.size() > 0 ? std::optional<Eigen::VectorXd>(uc) : std::nullopt),
        .fs = fs,
        .mhr = std::nullopt,
        .uc_is_iupc = false
    };
}

AnalysisResult analyze_spam17_file(const std::string& file_path,
                                   double ga_weeks,
                                   bool show_plots) {
    CTGSeries ctg = load_spam17_ctg(file_path);
    AnalysisResult result = analyze_ctg(ctg, ga_weeks);
    return result;
}

json batch_analyze_spam17(const std::string& data_dir,
                          const std::string& pattern,
                          int max_files) {
    json results = json::array();
    int count = 0;

    for (auto& entry : fs::directory_iterator(data_dir)) {
        if (count >= max_files) break;
        if (!entry.is_regular_file()) continue;
        if (entry.path().extension() != ".mat") continue;

        std::cout << "\nОбработка: " << entry.path().filename().string() << "\n";

        try {
            CTGSeries ctg = load_spam17_ctg(entry.path().string());
            AnalysisResult analysis = analyze_ctg(ctg);
            const auto& s = analysis.summary;

            json row;
            row["file"] = entry.path().filename().string();
            row["duration_min"] = (ctg.t[ctg.t.size() - 1] - ctg.t[0]) / 60.0;
            row["baseline_bpm"] = s.baseline_bpm;
            row["baseline_label"] = to_string(s.baseline_label);
            row["variability_state"] = to_string(s.variability_state);
            row["decels_label"] = to_string(s.decels_label);
            row["contractions_label"] = to_string(s.contractions_label);
            row["nice_overall"] = to_string(s.nice_overall);
            row["nichd_overall"] = to_string(s.nichd_overall);
            row["repetitive_fraction"] = s.repetitive_fraction;
            row["n_accelerations"] = analysis.accelerations.size();
            row["n_decelerations"] = analysis.decelerations.size();
            row["n_contractions"] = analysis.uc_segments.size();
            row["n_sinusoidal"] = analysis.sinusoidal.size();
            row["tachysystole_nice"] = !analysis.tachysystole.empty();
            row["hypertonus"] = !analysis.hypertonus.empty();
            row["mhr_artifact"] = !analysis.mhr_artifact.empty();

            results.push_back(row);
        } catch (std::exception& e) {
            json row;
            row["file"] = entry.path().filename().string();
            row["error"] = e.what();
            results.push_back(row);
        }

        ++count;
    }

    return results;
}

void print_category_explainer() {
    std::cout
        << "Ленты категорий — цвета:\n"
        << "  NICE: green=normal, orange=suspicious, red=pathological.\n"
        << "  ACOG/NICHD: green=Category I, orange=Category II, red=Category III.\n"
        << "Критерии: NICE — pathological при любом red или ≥2 amber; ACOG — Cat III при отсутствииющей вариабельности с "
        << "recurrent late/variable или брадикардии, либо синусоида; Cat I — 110–160 и умеренная вариабельность без recurrent late/variable.\n";
}
