#pragma once

#include <deque>
#include <limits>
#include <mutex>
#include <optional>
#include <string>
#include <vector>
#include <memory>
#include <filesystem>

#include <grpcpp/grpcpp.h>

#include "fetal.grpc.pb.h"
#include "ctg_analysis.hpp"

class Module4Service final : public fetal::FetalStream::Service {
public:
    Module4Service(double window_minutes,
                   double analysis_interval_sec,
                   double ga_weeks,
                   std::string collector_address = {});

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

    bool prepare_analysis_locked(std::vector<float>& fhr_window,
                                 std::vector<float>& uc_window,
                                 double& window_start,
                                 double& analysis_time);

    void run_analysis(const std::vector<float>& fhr_window,
                      const std::vector<float>& uc_window,
                      double window_start,
                      double analysis_time);

    struct ArtifactData {
        std::string name;
        std::string mime_type;
        std::string content;
    };

    void publish_analysis(double analysis_time,
                          const std::vector<ArtifactData>& artifacts);

    std::vector<ArtifactData> build_artifacts(const CTGSeries& ctg,
                                              const AnalysisResult& result,
                                              double window_start,
                                              double analysis_time);

    std::string build_text_summary(const CTGSeries& ctg,
                                   const AnalysisResult& result,
                                   double window_start,
                                   double analysis_time) const;

    std::filesystem::path ensure_analysis_directory(double analysis_time) const;

    bool buffers_ready() const;
    void log_buffer_status(double reference_time);

    const double window_minutes_;
    const double analysis_interval_sec_;
    const double ga_weeks_;

    std::string collector_address_;
    std::unique_ptr<fetal::InferenceCollector::Stub> collector_stub_;
    std::filesystem::path output_root_;

    mutable std::mutex mutex_;
    bool handshake_received_{false};
    double samp_per_sec_{0.0};
    double model_fs_{0.0};
    bool resample_enabled_{false};
    int required_samples_{0};
    std::deque<float> fhr_buffer_;
    std::deque<float> uc_buffer_;
    ResampleState fhr_resampler_{};
    ResampleState uc_resampler_{};
    double last_resampled_fhr_time_{std::numeric_limits<double>::quiet_NaN()};
    double last_resampled_uc_time_{std::numeric_limits<double>::quiet_NaN()};
    double last_analysis_time_{-std::numeric_limits<double>::infinity()};
    double last_buffer_log_time_{std::numeric_limits<double>::quiet_NaN()};
    std::string device_id_;
    std::string protocol_;
};
