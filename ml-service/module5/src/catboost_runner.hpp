#pragma once

#include <onnxruntime_cxx_api.h>

#include <filesystem>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

class CatboostRunner {
public:
    struct Score {
        std::string model_key;
        double raw_score;
        double probability;
    };

    struct Model {
        std::string key;
        std::unique_ptr<Ort::Session> session;
        std::vector<int64_t> input_shape;
        ONNXTensorElementDataType element_type{ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT};
        ONNXTensorElementDataType output_element_type{ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT};
        std::string input_name;
        std::string output_name;
        int64_t expected_feature_count{-1};
    };

    CatboostRunner();
    explicit CatboostRunner(const std::filesystem::path& models_dir);

    bool empty() const;
    bool has_model(const std::string& key) const;
    std::vector<std::string> available_models() const;

    std::vector<Score> run(const std::vector<float>& features,
                           const std::vector<std::string>& model_keys) const;

private:
    Ort::Env env_{ORT_LOGGING_LEVEL_WARNING, "catboost"};
    Ort::SessionOptions session_options_;
    std::unordered_map<std::string, Model> models_;

    void load_from_directory(const std::filesystem::path& models_dir);
    Model load_single_model(const std::filesystem::path& path);
    static std::string derive_key(const std::filesystem::path& path);
};
