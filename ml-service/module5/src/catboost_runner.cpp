#include "catboost_runner.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

std::string element_type_name(ONNXTensorElementDataType type) {
    switch (type) {
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UNDEFINED: return "undefined";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT: return "float";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8: return "uint8";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT8: return "int8";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT16: return "uint16";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT16: return "int16";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32: return "int32";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64: return "int64";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_STRING: return "string";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_BOOL: return "bool";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16: return "float16";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE: return "double";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT32: return "uint32";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT64: return "uint64";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_COMPLEX64: return "complex64";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_COMPLEX128: return "complex128";
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_BFLOAT16: return "bfloat16";
        default: return "unknown(" + std::to_string(static_cast<int>(type)) + ")";
    }
}

std::size_t element_size_bytes(ONNXTensorElementDataType type) {
    switch (type) {
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT:
            return sizeof(float);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32:
            return sizeof(std::int32_t);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT32:
            return sizeof(std::uint32_t);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE:
            return sizeof(double);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64:
            return sizeof(std::int64_t);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT64:
            return sizeof(std::uint64_t);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8:
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT8:
            return sizeof(std::uint8_t);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_BOOL:
            return sizeof(bool);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT16:
            return sizeof(std::uint16_t);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT16:
            return sizeof(std::int16_t);
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16:
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_BFLOAT16:
            return sizeof(std::uint16_t);
        default:
            throw std::runtime_error("unsupported ONNX tensor element size for type " + element_type_name(type));
    }
}

template <typename T>
void cast_copy(const std::vector<float>& src, T* dst) {
    std::transform(src.begin(), src.end(), dst, [](float value) { return static_cast<T>(value); });
}

uint16_t float_to_half_bits(float value) {
    union {
        float f;
        std::uint32_t u;
    } in{};
    in.f = value;

    const std::uint32_t sign = (in.u >> 16) & 0x8000u;
    std::uint32_t mantissa = in.u & 0x007fffffu;
    const std::uint32_t exp_field = (in.u >> 23) & 0xffu;

    if (exp_field == 0xffu) {
        if (mantissa == 0) {
            return static_cast<uint16_t>(sign | 0x7c00u);
        }
        const std::uint16_t payload = static_cast<std::uint16_t>((mantissa >> 13) | 0x0200u);
        return static_cast<uint16_t>(sign | 0x7c00u | payload);
    }

    int exp = static_cast<int>(exp_field) - 127;
    if (exp > 15) {
        return static_cast<uint16_t>(sign | 0x7c00u);
    }
    if (exp < -14) {
        if (exp < -24) {
            return static_cast<uint16_t>(sign);
        }
        mantissa |= 0x00800000u;
        const int shift = -exp - 14;
        const std::uint16_t half_mantissa = static_cast<std::uint16_t>(mantissa >> (shift + 13));
        return static_cast<uint16_t>(sign | half_mantissa);
    }

    const std::uint16_t half_exp = static_cast<std::uint16_t>((exp + 15) << 10);
    const std::uint16_t half_mantissa = static_cast<std::uint16_t>(mantissa >> 13);
    return static_cast<uint16_t>(sign | half_exp | half_mantissa);
}

void fill_input_buffer(const std::vector<float>& features,
                       ONNXTensorElementDataType type,
                       std::vector<std::uint8_t>& storage) {
    const std::size_t expected_size = element_size_bytes(type) * features.size();
    storage.resize(expected_size);

    switch (type) {
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT:
            cast_copy(features, reinterpret_cast<float*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE:
            cast_copy(features, reinterpret_cast<double*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16: {
            auto* dst = reinterpret_cast<std::uint16_t*>(storage.data());
            for (std::size_t i = 0; i < features.size(); ++i) {
                dst[i] = float_to_half_bits(features[i]);
            }
            break;
        }
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_BFLOAT16: {
            auto* dst = reinterpret_cast<std::uint16_t*>(storage.data());
            for (std::size_t i = 0; i < features.size(); ++i) {
                const float value = features[i];
                union {
                    float f;
                    std::uint32_t u;
                } bits{};
                bits.f = value;
                dst[i] = static_cast<std::uint16_t>(bits.u >> 16);
            }
            break;
        }
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT64:
            cast_copy(features, reinterpret_cast<std::int64_t*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT32:
            cast_copy(features, reinterpret_cast<std::int32_t*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT16:
            cast_copy(features, reinterpret_cast<std::int16_t*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_INT8:
            cast_copy(features, reinterpret_cast<std::int8_t*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT64:
            cast_copy(features, reinterpret_cast<std::uint64_t*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT32:
            cast_copy(features, reinterpret_cast<std::uint32_t*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT16:
            cast_copy(features, reinterpret_cast<std::uint16_t*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_UINT8:
            cast_copy(features, reinterpret_cast<std::uint8_t*>(storage.data()));
            break;
        case ONNX_TENSOR_ELEMENT_DATA_TYPE_BOOL:
            cast_copy(features, reinterpret_cast<bool*>(storage.data()));
            break;
        default:
            throw std::runtime_error("unsupported input element type " + element_type_name(type));
    }
}

std::vector<int64_t> resolved_shape(const std::vector<int64_t>& template_shape,
                                    std::size_t feature_count) {
    std::vector<int64_t> shape = template_shape;
    if (shape.empty()) {
        shape = {1, static_cast<int64_t>(feature_count)};
        return shape;
    }
    for (std::size_t i = 0; i < shape.size(); ++i) {
        if (shape[i] == -1) {
            shape[i] = (i + 1 == shape.size()) ? static_cast<int64_t>(feature_count) : 1;
        }
    }
    if (shape.size() == 1) {
        shape.push_back(static_cast<int64_t>(feature_count));
    }
    if (shape.size() >= 2) {
        shape[0] = 1;
    }
    return shape;
}

std::vector<std::string> sorted_keys(const std::unordered_map<std::string, CatboostRunner::Model>& models) {
    std::vector<std::string> keys;
    keys.reserve(models.size());
    for (const auto& kv : models) {
        keys.push_back(kv.first);
    }
    std::sort(keys.begin(), keys.end());
    return keys;
}

} // namespace

CatboostRunner::CatboostRunner() {
    session_options_.SetIntraOpNumThreads(1);
    session_options_.SetGraphOptimizationLevel(GraphOptimizationLevel::ORT_ENABLE_EXTENDED);
}

CatboostRunner::CatboostRunner(const std::filesystem::path& models_dir) : CatboostRunner() {
    load_from_directory(models_dir);
}

bool CatboostRunner::empty() const {
    return models_.empty();
}

bool CatboostRunner::has_model(const std::string& key) const {
    return models_.find(key) != models_.end();
}

std::vector<std::string> CatboostRunner::available_models() const {
    return sorted_keys(models_);
}

std::vector<CatboostRunner::Score> CatboostRunner::run(const std::vector<float>& features,
                                                       const std::vector<std::string>& model_keys) const {
    if (features.empty()) {
        throw std::runtime_error("catboost features vector is empty");
    }
    if (models_.empty()) {
        throw std::runtime_error("catboost models are not loaded");
    }

    std::vector<std::string> keys = model_keys;
    if (keys.empty()) {
        keys = available_models();
    }

    Ort::MemoryInfo mem_info = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
    Ort::AllocatorWithDefaultOptions allocator;

    std::vector<Score> scores;
    scores.reserve(keys.size());

    for (const auto& key : keys) {
        auto it = models_.find(key);
        if (it == models_.end()) {
            throw std::runtime_error("unknown catboost model: " + key);
        }
        const Model& model = it->second;

        if (model.expected_feature_count > 0 &&
            static_cast<int64_t>(features.size()) != model.expected_feature_count) {
            std::cerr << "[Catboost][WARN] feature size " << features.size()
                      << " differs from expected " << model.expected_feature_count
                      << " for model " << key << ". Continuing." << std::endl;
        }

        std::vector<int64_t> input_shape = resolved_shape(model.input_shape, features.size());

        std::vector<std::uint8_t> input_storage;
        fill_input_buffer(features, model.element_type, input_storage);

        Ort::Value input_tensor = Ort::Value::CreateTensor(
            mem_info,
            input_storage.data(),
            input_storage.size(),
            input_shape.data(),
            input_shape.size(),
            model.element_type);

        const char* input_names[] = { model.input_name.c_str() };
        const char* output_names[] = { model.output_name.c_str() };

        auto outputs = model.session->Run(Ort::RunOptions{nullptr},
                                          input_names, &input_tensor, 1,
                                          output_names, 1);

        if (outputs.empty()) {
            throw std::runtime_error("catboost model returned no outputs");
        }

        const auto& out = outputs.front();
        const auto out_info = out.GetTensorTypeAndShapeInfo();
        auto out_type = out_info.GetElementType();
        double raw_score = 0.0;
        if (out_type == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT) {
            raw_score = static_cast<double>(out.GetTensorData<float>()[0]);
        } else if (out_type == ONNX_TENSOR_ELEMENT_DATA_TYPE_DOUBLE) {
            raw_score = out.GetTensorData<double>()[0];
        } else {
            throw std::runtime_error("unsupported output element type (" +
                                     element_type_name(out_type) +
                                     ") for model " + key);
        }

        double probability = raw_score;
        if (raw_score < 0.0 || raw_score > 1.0) {
            probability = 1.0 / (1.0 + std::exp(-raw_score));
        }

        scores.push_back(Score{key, raw_score, probability});
    }

    return scores;
}

void CatboostRunner::load_from_directory(const std::filesystem::path& models_dir) {
    if (models_dir.empty()) {
        return;
    }
    if (!std::filesystem::exists(models_dir)) {
        return;
    }

    for (const auto& entry : std::filesystem::directory_iterator(models_dir)) {
        if (!entry.is_regular_file()) {
            continue;
        }
        const auto& path = entry.path();
        if (path.extension() != ".onnx") {
            continue;
        }
        const std::string key = derive_key(path);
        if (key.empty()) {
            continue;
        }
        try {
            auto model = load_single_model(path);
            model.key = key;
            models_.emplace(key, std::move(model));
        } catch (const std::exception& ex) {
            std::cerr << "[Catboost][WARN] failed to load " << path << ": " << ex.what() << std::endl;
        }
    }
}

CatboostRunner::Model CatboostRunner::load_single_model(const std::filesystem::path& path) {
    Model model;
    model.session = std::make_unique<Ort::Session>(env_, path.c_str(), session_options_);

    Ort::AllocatorWithDefaultOptions allocator;
    {
        Ort::AllocatedStringPtr name = model.session->GetInputNameAllocated(0, allocator);
        model.input_name = name.get();
    }
    {
        Ort::AllocatedStringPtr name = model.session->GetOutputNameAllocated(0, allocator);
        model.output_name = name.get();
    }

    try {
        auto input_info = model.session->GetInputTypeInfo(0).GetTensorTypeAndShapeInfo();
        model.element_type = input_info.GetElementType();
        try {
            model.input_shape = input_info.GetShape();
            if (model.input_shape.size() >= 2) {
                const int64_t last_dim = model.input_shape.back();
                if (last_dim > 0 && last_dim <= 10000) {
                    model.expected_feature_count = last_dim;
                }
                if (last_dim <= 0 || last_dim > 10000) {
                    model.input_shape.back() = -1; // treat as dynamic
                }
            }
        } catch (const Ort::Exception& ex) {
            std::cerr << "[Catboost][WARN] unable to read input shape for "
                      << path << ": " << ex.what() << std::endl;
        } catch (const std::exception& ex) {
            std::cerr << "[Catboost][WARN] unable to read input shape for "
                      << path << ": " << ex.what() << std::endl;
        }
    } catch (const Ort::Exception& ex) {
        std::cerr << "[Catboost][WARN] unable to inspect input metadata for "
                  << path << ": " << ex.what() << std::endl;
    }

    try {
        auto output_info = model.session->GetOutputTypeInfo(0).GetTensorTypeAndShapeInfo();
        model.output_element_type = output_info.GetElementType();
    } catch (const Ort::Exception& ex) {
        std::cerr << "[Catboost][WARN] unable to inspect output metadata for "
                  << path << ": " << ex.what() << std::endl;
    }

    return model;
}

std::string CatboostRunner::derive_key(const std::filesystem::path& path) {
    const std::string filename = path.filename().string();
    if (filename.rfind("catboost_", 0) != 0) {
        return {};
    }
    std::string key = filename.substr(std::string("catboost_").size());
    const auto pos = key.rfind('.');
    if (pos != std::string::npos) {
        key = key.substr(0, pos);
    }
    return key;
}
