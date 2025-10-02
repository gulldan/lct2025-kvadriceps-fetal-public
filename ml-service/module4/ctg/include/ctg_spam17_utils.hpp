#pragma once

#include <string>
#include <vector>
#include <optional>
#include <stdexcept>
#include <nlohmann/json.hpp>
#include "ctg_types.hpp"
#include "ctg_analysis.hpp"

CTGSeries load_spam17_ctg(const std::string& file_path);

AnalysisResult analyze_spam17_file(const std::string& file_path,
                                   double ga_weeks = 39.0,
                                   bool show_plots = true);

nlohmann::json batch_analyze_spam17(const std::string& data_dir,
                                    const std::string& pattern = "*.mat",
                                    int max_files = 10);

void print_category_explainer();
