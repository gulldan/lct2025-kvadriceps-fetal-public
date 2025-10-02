#include "grpc_server.hpp"

#include <algorithm>
#include <cmath>
#include <fstream>
#include <iostream>
#include <optional>
#include <stdexcept>
#include <utility>
#include <sstream>

#include <grpcpp/create_channel.h>
#include <nlohmann/json.hpp>

namespace {

std::string read_file(const std::string& path) {
    std::ifstream f(path, std::ios::binary);
    if (!f) {
        throw std::runtime_error("failed to read file: " + path);
    }
    return std::string((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
}

double vec_mean(const std::vector<double>& v) {
    if (v.empty()) return 0.0;
    double acc = 0.0;
    for (double value : v) acc += value;
    return acc / static_cast<double>(v.size());
}

double vec_std_sample(const std::vector<double>& v, double m) {
    if (v.size() < 2) return 0.0;
    double acc = 0.0;
    for (double value : v) {
        const double d = value - m;
        acc += d * d;
    }
    return std::sqrt(acc / static_cast<double>(v.size() - 1));
}

double vec_quantile(std::vector<double> v, double q) {
    if (v.empty()) return 0.0;
    if (q <= 0.0) return *std::min_element(v.begin(), v.end());
    if (q >= 1.0) return *std::max_element(v.begin(), v.end());
    std::sort(v.begin(), v.end());
    double idx = q * (static_cast<double>(v.size()) - 1.0);
    std::size_t lo = static_cast<std::size_t>(std::floor(idx));
    std::size_t hi = static_cast<std::size_t>(std::ceil(idx));
    double w = idx - static_cast<double>(lo);
    return v[lo] * (1.0 - w) + v[hi] * w;
}

double vec_corr(const std::vector<double>& a, const std::vector<double>& b) {
    if (a.size() != b.size() || a.size() < 2) return 0.0;
    const double ma = vec_mean(a);
    const double mb = vec_mean(b);
    const double sa = vec_std_sample(a, ma);
    const double sb = vec_std_sample(b, mb);
    if (sa == 0.0 || sb == 0.0) return 0.0;
    double acc = 0.0;
    for (std::size_t i = 0; i < a.size(); ++i) {
        acc += (a[i] - ma) * (b[i] - mb);
    }
    return acc / (sa * sb * static_cast<double>(a.size() - 1));
}

} // namespace

Module5Service::Module5Service(PatternNetRunner& runner,
                               int minutes,
                               bool apply_cummax,
                               double inference_interval_sec,
                               std::string collector_address,
                               std::string catboost_dir)
    : runner_(runner),
      minutes_(minutes),
      apply_cummax_(apply_cummax),
      inference_interval_sec_(inference_interval_sec),
      collector_address_(std::move(collector_address)) {
    if (minutes_ <= 0) {
        throw std::invalid_argument("minutes must be positive");
    }
    if (inference_interval_sec_ < 0.0) {
        throw std::invalid_argument("inference interval must be non-negative");
    }

    if (!collector_address_.empty()) {
        auto channel = grpc::CreateChannel(collector_address_, grpc::InsecureChannelCredentials());
        auto stub = fetal::InferenceCollector::NewStub(std::move(channel));
        if (stub) {
            fetal::CollectorHandshakeRequest request;
            request.set_client_id("module5");
            const auto& manifest = runner_.manifest();
            if (!manifest.manifest_path.empty()) {
                request.set_info(manifest.manifest_path);
            }

            grpc::ClientContext ctx;
            fetal::CollectorHandshakeResponse response;
            auto status = stub->Handshake(&ctx, request, &response);
            if (!status.ok()) {
                if (status.error_code() == grpc::StatusCode::UNIMPLEMENTED) {
                    std::cout << "[Collector] handshake unsupported by collector, continuing" << std::endl;
                    collector_stub_ = std::move(stub);
                } else {
                    std::cerr << "[Collector][ERR] handshake failed: " << status.error_message() << std::endl;
                }
            } else if (!response.ok()) {
                std::cerr << "[Collector][ERR] handshake rejected: " << response.message() << std::endl;
            } else {
                std::cout << "[Collector] enabled at " << collector_address_;
                if (!response.message().empty()) {
                    std::cout << " (" << response.message() << ")";
                }
                std::cout << std::endl;
                collector_stub_ = std::move(stub);
            }
        }
    }

    if (!catboost_dir.empty()) {
        try {
            catboost_runner_ = std::make_unique<CatboostRunner>(catboost_dir);
            if (catboost_runner_ && catboost_runner_->empty()) {
                catboost_runner_.reset();
            } else if (catboost_runner_) {
                const auto models = catboost_runner_->available_models();
                if (!models.empty()) {
                    std::cout << "[Catboost] loaded models:";
                    for (const auto& key : models) {
                        std::cout << ' ' << key;
                    }
                    std::cout << std::endl;
                }
            }
        } catch (const std::exception& ex) {
            std::cerr << "[Catboost][ERR] " << ex.what() << std::endl;
        }
    }
}

void Module5Service::append_sample(std::deque<float>& buffer, float value) const {
    const int capacity = buffer_capacity_samples_ > 0 ? buffer_capacity_samples_ : required_samples_;
    if (capacity <= 0) {
        return;
    }
    buffer.push_back(value);
    while (static_cast<int>(buffer.size()) > capacity) {
        buffer.pop_front();
    }
}

int Module5Service::resample_and_append(std::deque<float>& buffer,
                                        ResampleState& state,
                                        double time_sec,
                                        float value,
                                        double& last_emit_time) {
    const double eps = 1e-6;

    if (!state.enabled) {
        append_sample(buffer, value);
        last_emit_time = time_sec;
        return 1;
    }

    if (state.target_dt <= 0.0) {
        append_sample(buffer, value);
        last_emit_time = time_sec;
        return 1;
    }

    if (!state.initialized) {
        state.initialized = true;
        state.last_time = time_sec;
        state.last_value = value;
        state.next_time = time_sec + state.target_dt;
        append_sample(buffer, value);
        last_emit_time = time_sec;
        return 1;
    }

    if (time_sec < state.last_time - eps) {
        state.last_time = time_sec;
        state.last_value = value;
        return 0;
    }

    int produced = 0;
    while (state.next_time <= time_sec + eps) {
        double denom = time_sec - state.last_time;
        float interp_value;
        if (denom <= eps) {
            interp_value = value;
        } else {
            double alpha = (state.next_time - state.last_time) / denom;
            alpha = std::clamp(alpha, 0.0, 1.0);
            interp_value = static_cast<float>(state.last_value + (value - state.last_value) * alpha);
        }
        append_sample(buffer, interp_value);
        last_emit_time = state.next_time;
        state.next_time += state.target_dt;
        ++produced;
    }

    state.last_time = time_sec;
    state.last_value = value;

    return produced;
}

bool Module5Service::buffers_ready() const {
    return handshake_received_ &&
           static_cast<int>(fhr_buffer_.size()) >= required_samples_ &&
           static_cast<int>(uc_buffer_.size()) >= required_samples_;
}

void Module5Service::log_buffer_status(double reference_time) {
    if (required_samples_ <= 0) {
        return;
    }

    if (!std::isnan(last_buffer_log_time_) && (reference_time - last_buffer_log_time_) < 60.0) {
        return;
    }

    const std::size_t fill_samples = std::min(fhr_buffer_.size(), uc_buffer_.size());
    if (fill_samples == 0) {
        last_buffer_log_time_ = std::isnan(last_buffer_log_time_) ? reference_time : last_buffer_log_time_;
        return;
    }

    const double fill_ratio = std::clamp(static_cast<double>(fill_samples) / static_cast<double>(required_samples_), 0.0, 1.0);
    const double total_minutes = static_cast<double>(minutes_);
    const double filled_minutes = total_minutes * fill_ratio;
    const int percent = static_cast<int>(std::round(fill_ratio * 100.0));

    std::cout << "[Buffer] t=" << reference_time
              << "s fill=" << percent << "% ("
              << filled_minutes << "/" << total_minutes << " min)" << std::endl;

    last_buffer_log_time_ = reference_time;
}

std::vector<float> Module5Service::build_catboost_features(const std::vector<float>& fhr_window,
                                                           const std::vector<float>& uc_window) const {
    std::vector<float> feats;
    if (fhr_window.size() != uc_window.size() || fhr_window.empty()) {
        return feats;
    }

    std::vector<double> fhr(fhr_window.begin(), fhr_window.end());
    std::vector<double> uc(uc_window.begin(), uc_window.end());

    feats.reserve(15);

    auto add_stats = [&](const std::vector<double>& series) {
        const double mean = vec_mean(series);
        feats.push_back(static_cast<float>(mean));
        feats.push_back(static_cast<float>(vec_std_sample(series, mean)));
        const auto [mn_it, mx_it] = std::minmax_element(series.begin(), series.end());
        feats.push_back(series.empty() ? 0.0f : static_cast<float>(*mn_it));
        feats.push_back(series.empty() ? 0.0f : static_cast<float>(*mx_it));
        feats.push_back(static_cast<float>(vec_quantile(series, 0.25)));
        feats.push_back(static_cast<float>(vec_quantile(series, 0.75)));
    };

    add_stats(fhr);
    add_stats(uc);

    std::vector<double> diff;
    if (fhr.size() >= 2) {
        diff.reserve(fhr.size() - 1);
        for (std::size_t i = 1; i < fhr.size(); ++i) {
            diff.push_back(fhr[i] - fhr[i - 1]);
        }
    }
    const double diff_mean = vec_mean(diff);
    feats.push_back(static_cast<float>(vec_std_sample(diff, diff_mean)));
    feats.push_back(static_cast<float>(diff_mean));

    feats.push_back(static_cast<float>(vec_corr(fhr, uc)));

    return feats;
}

bool Module5Service::prepare_window_locked(int context_minutes,
                                           std::vector<float>& fhr_window,
                                           std::vector<float>& uc_window,
                                           double& inference_time,
                                           std::string& reason) {
    if (!handshake_received_) {
        reason = "handshake not completed";
        return false;
    }
    if (required_samples_ <= 0) {
        reason = "invalid buffer length";
        return false;
    }

    if (context_minutes <= 0) {
        reason = "context must be positive";
        return false;
    }
    if (context_minutes > max_context_minutes_) {
        reason = "context exceeds supported maximum";
        return false;
    }

    const auto sample_count = runner_.context_samples(context_minutes);
    if (sample_count <= 0) {
        reason = "invalid context length";
        return false;
    }

    const std::size_t needed = static_cast<std::size_t>(sample_count);
    const std::size_t fill_samples = std::min(fhr_buffer_.size(), uc_buffer_.size());
    if (fill_samples < needed) {
        std::ostringstream oss;
        const double ratio = needed > 0
            ? static_cast<double>(fill_samples) / static_cast<double>(needed)
            : 0.0;
        oss << "buffer not ready (" << fill_samples << "/" << needed
            << " samples, " << static_cast<int>(std::round(ratio * 100.0)) << "%)";
        reason = oss.str();
        return false;
    }

    fhr_window.assign(fhr_buffer_.end() - needed, fhr_buffer_.end());
    uc_window.assign(uc_buffer_.end() - needed, uc_buffer_.end());

    const double last_fhr = last_resampled_fhr_time_;
    const double last_uc = last_resampled_uc_time_;
    inference_time = std::max(last_fhr, last_uc);
    if (!std::isfinite(inference_time)) {
        inference_time = 0.0;
    }

    return true;
}

void Module5Service::run_inference(int model_minutes,
                                   int context_minutes,
                                   double inference_time,
                                   const std::vector<float>& fhr_window,
                                   const std::vector<float>& uc_window,
                                   const char* origin) {
    try {
        const auto result = runner_.run(model_minutes, fhr_window, uc_window, apply_cummax_);
        const Manifest& manifest = runner_.manifest();
        const int H = static_cast<int>(manifest.horizons.size());
        const int P = static_cast<int>(manifest.patterns.size());

        nlohmann::json payload;
        payload["origin"] = origin;
        payload["inference_time_s"] = inference_time;
        payload["window_minutes"] = model_minutes;
        payload["context_minutes"] = context_minutes;

        const auto idx = [P](int h, int p) { return h * P + p; };

        nlohmann::json probs = nlohmann::json::array();
        for (int hi = 0; hi < H; ++hi) {
            const int horizon = manifest.horizons[hi];
            for (int pj = 0; pj < P; ++pj) {
                const float prob = result.probs[idx(hi, pj)];
                const bool flag = result.flags[idx(hi, pj)] != 0;
                probs.push_back({
                    {"pattern", manifest.patterns[pj]},
                    {"horizon_min", horizon},
                    {"probability", prob},
                    {"flagged", flag}
                });
            }
        }
        payload["probabilities"] = std::move(probs);

        nlohmann::json first_hit = nlohmann::json::object();
        for (int pj = 0; pj < P; ++pj) {
            std::optional<int> horizon_hit;
            for (int hi = 0; hi < H; ++hi) {
                if (result.flags[idx(hi, pj)]) {
                    horizon_hit = manifest.horizons[hi];
                    break;
                }
            }
            if (horizon_hit.has_value()) {
                first_hit[manifest.patterns[pj]] = horizon_hit.value();
            } else {
                first_hit[manifest.patterns[pj]] = nullptr;
            }
        }
        payload["first_hit_minutes"] = std::move(first_hit);

        std::cout << "[Inference] " << payload.dump() << std::endl;

        publish_inference(inference_time, manifest, result);
    } catch (const std::exception& ex) {
        std::cerr << "[Inference][ERR] " << ex.what() << std::endl;
    }
}

grpc::Status Module5Service::Handshake(grpc::ServerContext*,
                                       const fetal::HandshakeRequest* request,
                                       fetal::HandshakeResponse* response) {
    std::lock_guard<std::mutex> lock(mutex_);

    const Manifest& manifest = runner_.manifest();
    samp_per_sec_ = request->samp_per_sec();
    model_fs_ = manifest.fs;
    max_context_minutes_ = minutes_;
    for (const auto& entry : manifest.onnx_by_min) {
        max_context_minutes_ = std::max(max_context_minutes_, entry.first);
    }
    required_samples_ = static_cast<int>(runner_.context_samples(minutes_));
    buffer_capacity_samples_ = static_cast<int>(runner_.context_samples(max_context_minutes_));
    if (buffer_capacity_samples_ <= 0) {
        buffer_capacity_samples_ = required_samples_;
    }
    handshake_received_ = true;
    fhr_buffer_.clear();
    uc_buffer_.clear();
    last_infer_time_sec_ = -std::numeric_limits<double>::infinity();
    last_resampled_fhr_time_ = -std::numeric_limits<double>::infinity();
    last_resampled_uc_time_ = -std::numeric_limits<double>::infinity();

    resample_enabled_ = (model_fs_ > 0.0) && (std::fabs(samp_per_sec_ - model_fs_) > 1e-3);
    device_id_ = request->device_id();
    protocol_ = request->protocol();
    const double target_dt = (model_fs_ > 0.0) ? 1.0 / model_fs_ : 0.0;
    fhr_resampler_ = {};
    uc_resampler_ = {};
    fhr_resampler_.enabled = resample_enabled_;
    uc_resampler_.enabled = resample_enabled_;
    fhr_resampler_.target_dt = target_dt;
    uc_resampler_.target_dt = target_dt;
    last_buffer_log_time_ = std::numeric_limits<double>::quiet_NaN();

    std::cout << "[Handshake] device='" << device_id_
              << "' protocol='" << protocol_
              << "' samp_per_sec=" << samp_per_sec_
              << " model_fs=" << model_fs_
              << " required_samples=" << required_samples_
              << std::endl;

    if (resample_enabled_) {
        std::cout << "[Handshake] WARNING: input fs does not match model fs" << std::endl;
        std::cout << "[Handshake] enabling linear resampling to " << model_fs_ << " Hz" << std::endl;
    }

    response->set_ok(true);
    response->set_message("module5 ready");
    return grpc::Status::OK;
}

grpc::Status Module5Service::ForceInference(grpc::ServerContext*,
                                            const fetal::ForceInferenceRequest* request,
                                            fetal::ForceInferenceResponse* response) {
    int requested_minutes = request->window_minutes();
    if (requested_minutes <= 0) {
        requested_minutes = minutes_;
    }

    std::vector<float> fhr_window;
    std::vector<float> uc_window;
    double inference_time = 0.0;
    std::string reason;

    int context_minutes = request->context_minutes() > 0
        ? request->context_minutes()
        : requested_minutes;
    if (context_minutes < requested_minutes) {
        context_minutes = requested_minutes;
    }

    {
        std::unique_lock<std::mutex> lock(mutex_);
        const auto& manifest = runner_.manifest();
        if (!manifest.onnx_by_min.count(requested_minutes)) {
            reason = "no ONNX for requested window";
            response->set_accepted(false);
            response->set_message(reason);
            return grpc::Status::OK;
        }
        if (!prepare_window_locked(context_minutes, fhr_window, uc_window, inference_time, reason)) {
            response->set_accepted(false);
            response->set_message(reason);
            return grpc::Status::OK;
        }
    }

    std::cout << "[ForceInference] manual request (window=" << requested_minutes
              << "m, context=" << context_minutes << "m)" << std::endl;

    run_inference(requested_minutes, context_minutes, inference_time, fhr_window, uc_window, "manual");
    response->set_accepted(true);
    response->set_message("inference executed");
    return grpc::Status::OK;
}

grpc::Status Module5Service::CatboostInference(grpc::ServerContext*,
                                               const fetal::CatboostInferenceRequest* request,
                                               fetal::CatboostInferenceResponse* response) {
    if (!catboost_runner_ || catboost_runner_->empty()) {
        response->set_accepted(false);
        response->set_message("catboost models not configured");
        return grpc::Status::OK;
    }

    std::vector<std::string> requested_models;
    requested_models.reserve(request->model_keys_size());
    for (const auto& key : request->model_keys()) {
        if (!catboost_runner_->has_model(key)) {
            response->set_accepted(false);
            response->set_message("unknown model: " + key);
            return grpc::Status::OK;
        }
        requested_models.push_back(key);
    }

    int context_minutes = request->context_minutes() > 0 ? request->context_minutes() : minutes_;
    if (context_minutes < 1) {
        context_minutes = minutes_;
    }
    if (context_minutes < minutes_) {
        context_minutes = minutes_;
    }

    std::vector<float> fhr_window;
    std::vector<float> uc_window;
    double inference_time = 0.0;
    std::string reason;

    {
        std::unique_lock<std::mutex> lock(mutex_);
        if (!prepare_window_locked(context_minutes, fhr_window, uc_window, inference_time, reason)) {
            response->set_accepted(false);
            response->set_message(reason);
            return grpc::Status::OK;
        }
    }

    const std::vector<float> features = build_catboost_features(fhr_window, uc_window);
    if (features.empty()) {
        response->set_accepted(false);
        response->set_message("insufficient data for catboost features");
        return grpc::Status::OK;
    }

    std::vector<CatboostRunner::Score> scores;
    try {
        scores = catboost_runner_->run(features, requested_models);
    } catch (const std::exception& ex) {
        response->set_accepted(false);
        response->set_message(ex.what());
        return grpc::Status::OK;
    }

    nlohmann::json payload;
    payload["origin"] = "catboost";
    payload["inference_time_s"] = inference_time;
    payload["context_minutes"] = context_minutes;

    nlohmann::json result_array = nlohmann::json::array();
    for (const auto& score : scores) {
        auto* out = response->add_scores();
        out->set_model_key(score.model_key);
        out->set_probability(score.probability);
        out->set_raw_score(score.raw_score);

        nlohmann::json item;
        item["model_key"] = score.model_key;
        item["probability"] = score.probability;
        item["raw_score"] = score.raw_score;
        result_array.push_back(std::move(item));
    }

    payload["scores"] = std::move(result_array);
    std::cout << "[CatboostInference] " << payload.dump() << std::endl;

    response->set_accepted(true);
    response->set_message("inference executed");
    return grpc::Status::OK;
}

grpc::Status Module5Service::SendSamples(grpc::ServerContext*,
                                        grpc::ServerReader<fetal::Sample>* reader,
                                        fetal::Ack*) {
    fetal::Sample sample;
    while (reader->Read(&sample)) {
        std::unique_lock<std::mutex> lock(mutex_);
        if (!handshake_received_) {
            continue;
        }

        const float value = static_cast<float>(sample.value());
        int produced = 0;
        if (sample.channel() == fetal::Sample::BPM) {
            produced = resample_and_append(fhr_buffer_,
                                           fhr_resampler_,
                                           sample.time_sec(),
                                           value,
                                           last_resampled_fhr_time_);
            if (produced > 0) {
                const double reference_time = resample_enabled_ ? last_resampled_fhr_time_ : sample.time_sec();
                log_buffer_status(reference_time);
            }
        } else if (sample.channel() == fetal::Sample::UTERUS) {
            produced = resample_and_append(uc_buffer_,
                                           uc_resampler_,
                                           sample.time_sec(),
                                           value,
                                           last_resampled_uc_time_);
            if (produced > 0) {
                const double reference_time = resample_enabled_ ? last_resampled_uc_time_ : sample.time_sec();
                log_buffer_status(reference_time);
            }
        }
        // ignore unknown channels silently
    }

    return grpc::Status::OK;
}

Module5Server::Module5Server(Module5Service* service,
                             int port,
                             bool use_tls,
                             std::string cert_path,
                             std::string key_path)
    : service_(service),
      port_(port),
      use_tls_(use_tls),
      cert_path_(std::move(cert_path)),
      key_path_(std::move(key_path)) {}

void Module5Server::run() {
    const std::string address = "0.0.0.0:" + std::to_string(port_);
    grpc::ServerBuilder builder;

    if (use_tls_) {
        grpc::SslServerCredentialsOptions::PemKeyCertPair key_cert;
        key_cert.private_key = read_file(key_path_);
        key_cert.cert_chain = read_file(cert_path_);

        grpc::SslServerCredentialsOptions ssl_opts;
        ssl_opts.pem_key_cert_pairs.push_back(key_cert);
        auto creds = grpc::SslServerCredentials(ssl_opts);
        builder.AddListeningPort(address, creds);
        std::cout << "module5 gRPC server listening on " << address << " (TLS)" << std::endl;
    } else {
        builder.AddListeningPort(address, grpc::InsecureServerCredentials());
        std::cout << "module5 gRPC server listening on " << address << " (insecure)" << std::endl;
    }

    builder.RegisterService(service_);
    std::unique_ptr<grpc::Server> server(builder.BuildAndStart());
    server->Wait();
}
void Module5Service::publish_inference(double inference_time,
                                       const Manifest& manifest,
                                       const InferenceResult& result) {
    if (!collector_stub_) {
        return;
    }

    fetal::InferenceReport report;
    report.set_device_id(device_id_);
    report.set_inference_time_sec(inference_time);
    report.set_window_minutes(minutes_);
    report.set_sample_rate(model_fs_);

    const int H = static_cast<int>(manifest.horizons.size());
    const int P = static_cast<int>(manifest.patterns.size());
    const auto idx = [P](int h, int p) { return h * P + p; };

    for (int h = 0; h < H; ++h) {
        const int horizon = manifest.horizons[h];
        for (int p = 0; p < P; ++p) {
            fetal::PatternProbability* entry = report.add_results();
            entry->set_pattern(manifest.patterns[p]);
            entry->set_horizon_min(horizon);
            entry->set_probability(result.probs[idx(h, p)]);
            entry->set_flagged(result.flags[idx(h, p)] != 0);
        }
    }

    grpc::ClientContext ctx;
    fetal::InferenceAck ack;
    auto status = collector_stub_->Report(&ctx, report, &ack);
    if (!status.ok()) {
        std::cerr << "[Collector][ERR] " << status.error_message() << std::endl;
        return;
    }
    if (!ack.accepted()) {
        std::cerr << "[Collector] rejected inference: " << ack.message() << std::endl;
    }
}
