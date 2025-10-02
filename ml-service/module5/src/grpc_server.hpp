#pragma once

#include <atomic>
#include <deque>
#include <limits>
#include <mutex>
#include <string>
#include <vector>

#include <memory>

#include <grpcpp/grpcpp.h>

#include "fetal.grpc.pb.h"
#include "patternnet.hpp"
#include "catboost_runner.hpp"

class Module5Service final : public fetal::FetalStream::Service {
public:
    Module5Service(PatternNetRunner& runner,
                   int minutes,
                   bool apply_cummax,
                   double inference_interval_sec,
                   std::string collector_address,
                   std::string catboost_dir);

    grpc::Status Handshake(grpc::ServerContext* context,
                           const fetal::HandshakeRequest* request,
                           fetal::HandshakeResponse* response) override;

    grpc::Status SendSamples(grpc::ServerContext* context,
                             grpc::ServerReader<fetal::Sample>* reader,
                             fetal::Ack* ack) override;

    grpc::Status ForceInference(grpc::ServerContext* context,
                                const fetal::ForceInferenceRequest* request,
                                fetal::ForceInferenceResponse* response) override;

    grpc::Status CatboostInference(grpc::ServerContext* context,
                                   const fetal::CatboostInferenceRequest* request,
                                   fetal::CatboostInferenceResponse* response) override;

private:
    struct ResampleState {
        bool enabled{false};
        bool initialized{false};
        double target_dt{0.0};
        double last_time{0.0};
        float last_value{0.0f};
        double next_time{0.0};
    };

    void append_sample(std::deque<float>& buffer, float value) const;
    int resample_and_append(std::deque<float>& buffer,
                            ResampleState& state,
                            double time_sec,
                            float value,
                            double& last_emit_time);
    bool prepare_window_locked(int context_minutes,
                               std::vector<float>& fhr_window,
                               std::vector<float>& uc_window,
                               double& inference_time,
                               std::string& reason);
    void run_inference(int model_minutes,
                       int context_minutes,
                       double inference_time,
                       const std::vector<float>& fhr_window,
                       const std::vector<float>& uc_window,
                       const char* origin);
    void publish_inference(double inference_time,
                           const Manifest& manifest,
                           const InferenceResult& result);
    bool buffers_ready() const;
    void log_buffer_status(double reference_time);
    std::vector<float> build_catboost_features(const std::vector<float>& fhr_window,
                                               const std::vector<float>& uc_window) const;

    PatternNetRunner& runner_;
    const int minutes_;
    const bool apply_cummax_;
    const double inference_interval_sec_;
    const std::string collector_address_;

    mutable std::mutex mutex_;
    double samp_per_sec_{0.0};
    double model_fs_{0.0};
    bool resample_enabled_{false};
    bool handshake_received_{false};
    std::string device_id_;
    std::string protocol_;
    int required_samples_{0};
    std::deque<float> fhr_buffer_;
    std::deque<float> uc_buffer_;
    int buffer_capacity_samples_{0};
    int max_context_minutes_{0};
    double last_infer_time_sec_{-std::numeric_limits<double>::infinity()};
    ResampleState fhr_resampler_{};
    ResampleState uc_resampler_{};
    double last_resampled_fhr_time_{-std::numeric_limits<double>::infinity()};
    double last_resampled_uc_time_{-std::numeric_limits<double>::infinity()};
    double last_buffer_log_time_{std::numeric_limits<double>::quiet_NaN()};

    std::unique_ptr<CatboostRunner> catboost_runner_;

    std::unique_ptr<fetal::InferenceCollector::Stub> collector_stub_;
};

class Module5Server {
public:
    Module5Server(Module5Service* service,
                  int port,
                  bool use_tls,
                  std::string cert_path,
                  std::string key_path);

    void run();

private:
    Module5Service* service_;
    int port_;
    bool use_tls_;
    std::string cert_path_;
    std::string key_path_;
};
