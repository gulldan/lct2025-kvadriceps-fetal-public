#include "patternnet.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <filesystem>
#include <fstream>
#include <limits>
#include <numeric>
#include <stdexcept>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>

using json = nlohmann::json;

namespace {

bool file_exists(const std::string& path) {
    std::error_code ec;
    return std::filesystem::exists(path, ec);
}

float percentile95(const std::vector<float>& v) {
    std::vector<float> filtered;
    filtered.reserve(v.size());
    for (float x : v) {
        if (std::isfinite(x)) {
            filtered.push_back(x);
        }
    }
    if (filtered.empty()) {
        return 1.0f;
    }
    const size_t n = filtered.size();
    const size_t k = std::min(n - 1, static_cast<size_t>(std::floor(0.95 * static_cast<double>(n - 1))));
    std::nth_element(filtered.begin(), filtered.begin() + static_cast<std::ptrdiff_t>(k), filtered.end());
    float p = filtered[k];
    if (!std::isfinite(p) || p <= 0.f) {
        p = 1.0f;
    }
    return p;
}

std::vector<float> prepare_input(const std::vector<float>& fhr,
                                 const std::vector<float>& uc,
                                 int minutes,
                                 float fs) {
    const int required = static_cast<int>(minutes * 60 * fs);
    if (static_cast<int>(fhr.size()) < required || static_cast<int>(uc.size()) < required) {
        throw std::runtime_error("not enough samples for context window");
    }

    std::vector<float> fx(required);
    std::vector<float> ux(required);

    std::copy(fhr.end() - required, fhr.end(), fx.begin());
    std::copy(uc.end() - required, uc.end(), ux.begin());

    for (auto& x : fx) {
        if (!std::isfinite(x)) {
            x = 0.f;
        }
        x = std::min(210.f, std::max(50.f, x));
    }

    const float p95 = percentile95(ux);
    for (auto& u : ux) {
        if (!std::isfinite(u)) {
            u = 0.f;
        }
        const float denom = std::max(p95, 1e-6f);
        u = std::clamp(u / denom, 0.f, 1.f);
    }

    std::vector<float> input(static_cast<size_t>(2 * required));
    std::copy(fx.begin(), fx.end(), input.begin());
    std::copy(ux.begin(), ux.end(), input.begin() + required);
    return input;
}

void sigmoid_inplace(std::vector<float>& v) {
    for (auto& x : v) {
        x = 1.f / (1.f + std::exp(-x));
    }
}

void cummax_over_horizons(std::vector<float>& probs, int H, int P) {
    for (int pattern = 0; pattern < P; ++pattern) {
        float mx = probs[0 * P + pattern];
        for (int horizon = 0; horizon < H; ++horizon) {
            const int idx = horizon * P + pattern;
            mx = std::max(mx, probs[idx]);
            probs[idx] = mx;
        }
    }
}

void apply_thresholds(const Thresholds& th,
                      const std::vector<float>& probs,
                      std::vector<uint8_t>& flags) {
    const size_t count = probs.size();
    flags.resize(count);
    if (th.per_cell && th.tau.size() == count) {
        for (size_t i = 0; i < count; ++i) {
            flags[i] = (probs[i] >= th.tau[i]) ? 1 : 0;
        }
    } else {
        for (size_t i = 0; i < count; ++i) {
            flags[i] = (probs[i] >= th.global_tau) ? 1 : 0;
        }
    }
}

} // namespace

Manifest load_manifest(const std::string& path) {
    std::ifstream f(path);
    if (!f) {
        throw std::runtime_error("manifest not found: " + path);
    }

    json j;
    f >> j;

    Manifest m;
    m.manifest_path = path;
    const std::filesystem::path manifest_abs = std::filesystem::absolute(path);
    m.manifest_dir = manifest_abs.parent_path().string();

    m.fs = j.at("fs").get<float>();
    if (j.contains("horizons")) {
        m.horizons = j.at("horizons").get<std::vector<int>>();
    }
    if (j.contains("patterns")) {
        m.patterns = j.at("patterns").get<std::vector<std::string>>();
    }
    if (j.contains("input_name")) {
        m.input_name = j.at("input_name").get<std::string>();
    }
    if (j.contains("output_name")) {
        m.output_name = j.at("output_name").get<std::string>();
    }

    const auto& onnx_map = j.at("onnx_files");
    for (auto it = onnx_map.begin(); it != onnx_map.end(); ++it) {
        const int minutes = std::stoi(it.key());
        std::filesystem::path onnx_path = it.value().get<std::string>();
        if (!onnx_path.is_absolute()) {
            onnx_path = manifest_abs.parent_path() / onnx_path;
        }
        onnx_path = onnx_path.lexically_normal();
        m.onnx_by_min[minutes] = onnx_path.string();
    }

    return m;
}

Thresholds load_thresholds(const std::string& path, int H, int P) {
    Thresholds th;
    if (path.empty() || !file_exists(path)) {
        th.per_cell = false;
        th.global_tau = 0.5f;
        return th;
    }

    std::ifstream f(path);
    if (!f) {
        throw std::runtime_error("calibration not found: " + path);
    }

    json j;
    f >> j;

    if (j.is_array()) {
        std::vector<float> flat;
        for (const auto& row : j) {
            for (const auto& value : row) {
                flat.push_back(value.get<float>());
            }
        }
        if (static_cast<int>(flat.size()) != H * P) {
            throw std::runtime_error("calibration array must be HxP");
        }
        th.tau = std::move(flat);
        th.per_cell = true;
    } else if (j.is_object()) {
        if (j.contains("global_tau")) {
            th.global_tau = j.at("global_tau").get<float>();
        }
        th.per_cell = false;
    } else {
        th.per_cell = false;
    }

    return th;
}

PatternNetRunner::PatternNetRunner(const std::string& manifest_path,
                                   const std::string& calibration_path)
    : env_(ORT_LOGGING_LEVEL_WARNING, "module5"),
      manifest_(load_manifest(manifest_path)) {
    session_options_.SetIntraOpNumThreads(1);
    const int H = static_cast<int>(manifest_.horizons.size());
    const int P = static_cast<int>(manifest_.patterns.size());
    thresholds_ = load_thresholds(calibration_path, H, P);
}

int64_t PatternNetRunner::context_samples(int minutes) const {
    return static_cast<int64_t>(minutes * 60 * manifest_.fs);
}

Ort::Session& PatternNetRunner::ensure_session(int minutes) {
    auto it = sessions_.find(minutes);
    if (it != sessions_.end()) {
        return *it->second;
    }
    if (!manifest_.onnx_by_min.count(minutes)) {
        throw std::runtime_error("no ONNX for minutes=" + std::to_string(minutes));
    }
    const std::string& onnx_path = manifest_.onnx_by_min.at(minutes);
    if (!file_exists(onnx_path)) {
        throw std::runtime_error("onnx file not found: " + onnx_path);
    }
    auto session = std::make_unique<Ort::Session>(env_, onnx_path.c_str(), session_options_);
    Ort::Session& ref = *session;
    sessions_.emplace(minutes, std::move(session));
    return ref;
}

InferenceResult PatternNetRunner::run(int minutes,
                                      const std::vector<float>& fhr,
                                      const std::vector<float>& uc,
                                      bool apply_cummax) {
    if (!manifest_.onnx_by_min.count(minutes)) {
        throw std::runtime_error("no ONNX for minutes=" + std::to_string(minutes));
    }

    std::vector<float> input = prepare_input(fhr, uc, minutes, manifest_.fs);
    const int64_t T_ctx = context_samples(minutes);
    const int H = static_cast<int>(manifest_.horizons.size());
    const int P = static_cast<int>(manifest_.patterns.size());

    Ort::Session& session = ensure_session(minutes);

    std::array<int64_t, 3> in_shape{1, 2, T_ctx};
    Ort::MemoryInfo mem_info = Ort::MemoryInfo::CreateCpu(OrtDeviceAllocator, OrtMemTypeCPU);
    Ort::Value in_tensor = Ort::Value::CreateTensor<float>(mem_info,
        input.data(), static_cast<size_t>(input.size()), in_shape.data(), in_shape.size());

    const char* input_name = manifest_.input_name.c_str();
    const char* output_name = manifest_.output_name.c_str();
    const char* input_names[] = {input_name};
    const char* output_names[] = {output_name};

    auto outputs = session.Run(Ort::RunOptions{nullptr},
                               input_names, &in_tensor, 1,
                               output_names, 1);

    auto& out = outputs.front();
    std::vector<int64_t> out_shape = out.GetTensorTypeAndShapeInfo().GetShape();
    if (out_shape.size() != 3 || out_shape[1] != H || out_shape[2] != P) {
        throw std::runtime_error("unexpected output shape");
    }

    float* logits_ptr = out.GetTensorMutableData<float>();
    std::vector<float> logits(static_cast<size_t>(H * P));
    std::copy(logits_ptr, logits_ptr + logits.size(), logits.begin());

    std::vector<float> probs = logits;
    sigmoid_inplace(probs);
    if (apply_cummax) {
        cummax_over_horizons(probs, H, P);
    }

    std::vector<uint8_t> flags;
    apply_thresholds(thresholds_, probs, flags);

    return {std::move(logits), std::move(probs), std::move(flags)};
}
