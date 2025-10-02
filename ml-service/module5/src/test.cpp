#include <algorithm>
#include <cmath>
#include <iostream>
#include <numeric>
#include <onnxruntime_cxx_api.h>
#include <vector>


double mean(const std::vector<double>& v) {
    return v.empty() ? 0.0 : std::accumulate(v.begin(), v.end(), 0.0) / static_cast<double>(v.size());
}

double sample_std(const std::vector<double>& v, double m) {
    if (v.size() < 2) return 0.0;
    double acc = 0.0;
    for (double x : v) acc += (x - m) * (x - m);
    return std::sqrt(acc / static_cast<double>(v.size() - 1));
}

double quantile_linear(std::vector<double> v, double q) {
    if (v.empty()) return 0.0;
    if (q <= 0.0) {
        return *std::min_element(v.begin(), v.end());
    } else if (q >= 1.0) {
        return *std::max_element(v.begin(), v.end());
    }
    std::sort(v.begin(), v.end());
    double idx = q * (static_cast<double>(v.size()) - 1.0);
    std::size_t lo = static_cast<std::size_t>(std::floor(idx));
    std::size_t hi = static_cast<std::size_t>(std::ceil(idx));
    double w = idx - static_cast<double>(lo);
    return v[lo] * (1.0 - w) + v[hi] * w;
}

double corr(const std::vector<double>& a, const std::vector<double>& b) {
    if (a.size() != b.size() || a.size() < 2) return 0.0;
    double ma = mean(a), mb = mean(b);
    double sa = sample_std(a, ma), sb = sample_std(b, mb);
    if (sa == 0.0 || sb == 0.0) return 0.0;
    double acc = 0.0;
    for (std::size_t i = 0; i < a.size(); ++i) acc += (a[i] - ma) * (b[i] - mb);
    return acc / (sa * sb * static_cast<double>(a.size() - 1));
}


std::vector<float> window_features(const std::vector<double>& fhr,
                                   const std::vector<double>& uc) {
    std::vector<float> feats;
    feats.reserve(15);
    auto add_stats = [&](const std::vector<double>& s) {
        double m = mean(s);
        feats.push_back(static_cast<float>(m));
        feats.push_back(static_cast<float>(sample_std(s, m)));
        auto [mn_it, mx_it] = std::minmax_element(s.begin(), s.end());
        feats.push_back(static_cast<float>((s.empty() ? 0.0 : *mn_it)));
        feats.push_back(static_cast<float>((s.empty() ? 0.0 : *mx_it)));
        feats.push_back(static_cast<float>(quantile_linear(s, 0.25)));
        feats.push_back(static_cast<float>(quantile_linear(s, 0.75)));
    };

    add_stats(fhr);
    add_stats(uc);

    std::vector<double> diff;
    if (fhr.size() >= 2) {
        diff.reserve(fhr.size() - 1);
        for (std::size_t i = 1; i < fhr.size(); ++i) diff.push_back(fhr[i] - fhr[i - 1]);
    }
    double dmean = mean(diff);
    double dstd  = sample_std(diff, dmean);

    feats.push_back(static_cast<float>(dstd)); 
    feats.push_back(static_cast<float>(dmean));

    feats.push_back(static_cast<float>(corr(fhr, uc)));

    return feats;
}


int main() {
    std::vector<double> fhr = {140.0, 141.5, 142.0, 141.0, 140.5, 139.0, 138.5};
    std::vector<double> uc  = {12.0, 15.0, 20.0, 18.0, 22.0, 25.0, 21.0};

    std::vector<float> features = window_features(fhr, uc);

    Ort::Env env{ORT_LOGGING_LEVEL_WARNING, "demo"};
    Ort::SessionOptions opts;
    Ort::Session session{
        env,
        "/home/sevenineone/rnd/projects/lct25/artifacts/catboost_low_ph_20251001003742.onnx",
        opts
    };

    Ort::MemoryInfo mem = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);

    std::vector<int64_t> input_shape{1, static_cast<int64_t>(features.size())};
    Ort::Value input_tensor = Ort::Value::CreateTensor<float>(
        mem,
        features.data(),
        features.size(),
        input_shape.data(),
        input_shape.size()
    );

    Ort::AllocatorWithDefaultOptions allocator;
    Ort::AllocatedStringPtr in_name  = session.GetInputNameAllocated(0, allocator);
    Ort::AllocatedStringPtr out_name = session.GetOutputNameAllocated(0, allocator);
    const char* input_names[]  = { in_name.get() };
    const char* output_names[] = { out_name.get() };

    // Run inference
    auto outputs = session.Run(Ort::RunOptions{nullptr},
                               input_names,  &input_tensor, 1,
                               output_names, 1);

    const float* logits = outputs.front().GetTensorData<float>();
    std::cout << "ONNX output: " << logits[0] << std::endl;
    return 0;
}
