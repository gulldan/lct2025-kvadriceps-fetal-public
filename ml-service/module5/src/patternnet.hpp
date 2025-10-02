#pragma once

#include <cstdint>
#include <map>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

#include <onnxruntime_cxx_api.h>

struct Manifest {
    float fs{4.0f};
    std::map<int, std::string> onnx_by_min;
    std::vector<int> horizons;
    std::vector<std::string> patterns;
    std::string input_name{"input"};
    std::string output_name{"logits"};
    std::string manifest_path;
    std::string manifest_dir;
};

struct Thresholds {
    std::vector<float> tau;
    float global_tau{0.5f};
    bool per_cell{false};
};

struct InferenceResult {
    std::vector<float> logits;
    std::vector<float> probs;
    std::vector<uint8_t> flags;
};

Manifest load_manifest(const std::string& path);
Thresholds load_thresholds(const std::string& path, int H, int P);

class PatternNetRunner {
public:
    PatternNetRunner(const std::string& manifest_path,
                     const std::string& calibration_path = "");

    const Manifest& manifest() const { return manifest_; }

    int64_t context_samples(int minutes) const;

    InferenceResult run(int minutes,
                        const std::vector<float>& fhr,
                        const std::vector<float>& uc,
                        bool apply_cummax);

private:
    Ort::Session& ensure_session(int minutes);

    Ort::Env env_;
    Ort::SessionOptions session_options_;
    Manifest manifest_;
    Thresholds thresholds_;
    std::unordered_map<int, std::unique_ptr<Ort::Session>> sessions_;
};
