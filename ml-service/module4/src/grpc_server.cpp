#include "grpc_server.hpp"

#include <algorithm>
#include <cstddef>
#include <cmath>
#include <cctype>
#include <cstdlib>
#include <ctime>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>

#include <Eigen/Dense>
#include <nlohmann/json.hpp>
#include <grpcpp/create_channel.h>

namespace {

constexpr double kEps = 1e-6;

std::string sanitize_token(const std::string& input) {
    std::string out;
    out.reserve(input.size());
    for (char ch : input) {
        if (std::isalnum(static_cast<unsigned char>(ch)) || ch == '-' || ch == '_' || ch == '.') {
            out.push_back(ch);
        } else {
            out.push_back('_');
        }
    }
    if (out.empty()) {
        out = "artifact";
    }
    return out;
}

std::string to_string_safe(LabelColor c) {
    return to_string(c);
}

std::string to_string_safe(VariabilityState v) {
    return to_string(v);
}

std::string to_string_safe(NiceOverall n) {
    return to_string(n);
}

std::string to_string_safe(NichdOverall n) {
    return to_string(n);
}

} // namespace

Module4Service::Module4Service(double window_minutes,
                               double analysis_interval_sec,
                               double ga_weeks,
                               std::string collector_address)
    : window_minutes_(window_minutes),
      analysis_interval_sec_(analysis_interval_sec),
      ga_weeks_(ga_weeks),
      collector_address_(std::move(collector_address)) {
    const char* output_env = std::getenv("ML_OUTPUT_DIR");
    if (output_env && *output_env) {
        output_root_ = output_env;
    } else {
        output_root_ = "/app/out_debug";
    }

    std::error_code ec;
    if (!output_root_.empty()) {
        std::filesystem::create_directories(output_root_, ec);
        if (ec) {
            std::cerr << "[Module4][WARN] failed to ensure output directory '" << output_root_.string()
                      << "': " << ec.message() << std::endl;
        }
    }

    if (!collector_address_.empty()) {
        auto channel = grpc::CreateChannel(collector_address_, grpc::InsecureChannelCredentials());
        auto stub = fetal::InferenceCollector::NewStub(std::move(channel));
        if (stub) {
            fetal::CollectorHandshakeRequest request;
            request.set_client_id("module4");
            request.set_info("ctg_analysis");

            grpc::ClientContext ctx;
            fetal::CollectorHandshakeResponse response;
            auto status = stub->Handshake(&ctx, request, &response);
            if (!status.ok()) {
                std::cerr << "[Module4][Collector][ERR] handshake failed: " << status.error_message() << std::endl;
            } else if (!response.ok()) {
                std::cerr << "[Module4][Collector][ERR] handshake rejected: " << response.message() << std::endl;
            } else {
                std::cout << "[Module4][Collector] enabled at " << collector_address_;
                if (!response.message().empty()) {
                    std::cout << " (" << response.message() << ")";
                }
                std::cout << std::endl;
                collector_stub_ = std::move(stub);
            }
        }
    }
}

grpc::Status Module4Service::Handshake(grpc::ServerContext*,
                                       const fetal::HandshakeRequest* request,
                                       fetal::HandshakeResponse* response) {
    std::lock_guard<std::mutex> lock(mutex_);

    device_id_ = request->device_id();
    protocol_ = request->protocol();
    samp_per_sec_ = request->samp_per_sec();
    model_fs_ = samp_per_sec_;

    if (model_fs_ <= 0.0) {
        response->set_ok(false);
        response->set_message("invalid sample rate");
        return grpc::Status::OK;
    }

    required_samples_ = static_cast<int>(std::round(window_minutes_ * 60.0 * model_fs_));
    if (required_samples_ <= 0) {
        response->set_ok(false);
        response->set_message("window too short");
        return grpc::Status::OK;
    }

    resample_enabled_ = true;
    const double target_dt = 1.0 / model_fs_;

    fhr_buffer_.clear();
    uc_buffer_.clear();
    fhr_resampler_ = {};
    uc_resampler_ = {};
    fhr_resampler_.enabled = resample_enabled_;
    uc_resampler_.enabled = resample_enabled_;
    fhr_resampler_.target_dt = target_dt;
    uc_resampler_.target_dt = target_dt;
    last_resampled_fhr_time_ = -std::numeric_limits<double>::infinity();
    last_resampled_uc_time_ = -std::numeric_limits<double>::infinity();
    last_analysis_time_ = -std::numeric_limits<double>::infinity();
    last_buffer_log_time_ = std::numeric_limits<double>::quiet_NaN();

    handshake_received_ = true;

    std::cout << "[Handshake] device='" << device_id_
              << "' protocol='" << protocol_
              << "' fs=" << samp_per_sec_
              << "Hz window_samples=" << required_samples_
              << std::endl;

    std::cout << "[Handshake] resampling to " << model_fs_ << " Hz" << std::endl;

    response->set_ok(true);
    response->set_message("module4 ready");
    return grpc::Status::OK;
}

grpc::Status Module4Service::SendSamples(grpc::ServerContext*,
                                         grpc::ServerReader<fetal::Sample>* reader,
                                         fetal::Ack*) {
    fetal::Sample sample;
    while (reader->Read(&sample)) {
        std::vector<float> fhr_window;
        std::vector<float> uc_window;
        double window_start = 0.0;
        double analysis_time = 0.0;
        bool should_run = false;

        {
            std::unique_lock<std::mutex> lock(mutex_);
            if (!handshake_received_) {
                continue;
            }

            const float value = static_cast<float>(sample.value());
            if (sample.channel() == fetal::Sample::BPM) {
                const int produced = resample_and_append(fhr_buffer_,
                                                        fhr_resampler_,
                                                        sample.time_sec(),
                                                        value,
                                                        last_resampled_fhr_time_);
                if (produced > 0) {
                    const double reference_time = resample_enabled_ ? last_resampled_fhr_time_ : sample.time_sec();
                    log_buffer_status(reference_time);
                    should_run = prepare_analysis_locked(fhr_window, uc_window, window_start, analysis_time);
                }
            } else if (sample.channel() == fetal::Sample::UTERUS) {
                const int produced = resample_and_append(uc_buffer_,
                                                        uc_resampler_,
                                                        sample.time_sec(),
                                                        value,
                                                        last_resampled_uc_time_);
                if (produced > 0) {
                    const double reference_time = resample_enabled_ ? last_resampled_uc_time_ : sample.time_sec();
                    log_buffer_status(reference_time);
                }
            }
        }

        if (should_run) {
            run_analysis(fhr_window, uc_window, window_start, analysis_time);
        }
    }

    return grpc::Status::OK;
}

grpc::Status Module4Service::ForceInference(grpc::ServerContext*,
                                            const fetal::ForceInferenceRequest*,
                                            fetal::ForceInferenceResponse* response) {
    response->set_accepted(false);
    response->set_message("manual inference not supported");
    return grpc::Status::OK;
}

grpc::Status Module4Service::CatboostInference(grpc::ServerContext*,
                                               const fetal::CatboostInferenceRequest*,
                                               fetal::CatboostInferenceResponse* response) {
    response->set_accepted(false);
    response->set_message("catboost not available");
    return grpc::Status::OK;
}

void Module4Service::append_sample(std::deque<float>& buffer, float value) const {
    if (required_samples_ <= 0) {
        return;
    }
    buffer.push_back(value);
    while (static_cast<int>(buffer.size()) > required_samples_) {
        buffer.pop_front();
    }
}

int Module4Service::resample_and_append(std::deque<float>& buffer,
                                        ResampleState& state,
                                        double time_sec,
                                        float value,
                                        double& last_emit_time) {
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

    if (time_sec < state.last_time - kEps) {
        state.last_time = time_sec;
        state.last_value = value;
        return 0;
    }

    int produced = 0;
    while (state.next_time <= time_sec + kEps) {
        const double denom = time_sec - state.last_time;
        float interp_value = value;
        if (denom > kEps) {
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

bool Module4Service::buffers_ready() const {
    return handshake_received_ &&
           static_cast<int>(fhr_buffer_.size()) >= required_samples_;
}

void Module4Service::log_buffer_status(double reference_time) {
    if (required_samples_ <= 0) {
        return;
    }
    if (!std::isnan(last_buffer_log_time_) && (reference_time - last_buffer_log_time_) < 60.0) {
        return;
    }

    const std::size_t fill_samples = fhr_buffer_.size();
    if (fill_samples == 0) {
        last_buffer_log_time_ = std::isnan(last_buffer_log_time_) ? reference_time : last_buffer_log_time_;
        return;
    }

    const double fill_ratio = std::clamp(static_cast<double>(fill_samples) / static_cast<double>(required_samples_), 0.0, 1.0);
    const double filled_minutes = window_minutes_ * fill_ratio;
    const int percent = static_cast<int>(std::round(fill_ratio * 100.0));

    std::cout << "[Buffer] t=" << reference_time
              << "s fill=" << percent << "% ("
              << filled_minutes << "/" << window_minutes_ << " min)" << std::endl;

    last_buffer_log_time_ = reference_time;
}

bool Module4Service::prepare_analysis_locked(std::vector<float>& fhr_window,
                                             std::vector<float>& uc_window,
                                             double& window_start,
                                             double& analysis_time) {
    if (!handshake_received_) {
        return false;
    }
    if (required_samples_ <= 0 || model_fs_ <= 0.0) {
        return false;
    }

    const std::size_t needed = static_cast<std::size_t>(required_samples_);
    if (fhr_buffer_.size() < needed) {
        return false;
    }

    const double latest_time = resample_enabled_ ? last_resampled_fhr_time_ : last_resampled_fhr_time_;
    if (!std::isfinite(latest_time)) {
        return false;
    }

    if (latest_time - last_analysis_time_ < analysis_interval_sec_ - kEps) {
        return false;
    }

    fhr_window.assign(fhr_buffer_.end() - static_cast<std::ptrdiff_t>(needed), fhr_buffer_.end());
    if (uc_buffer_.size() >= needed) {
        uc_window.assign(uc_buffer_.end() - static_cast<std::ptrdiff_t>(needed), uc_buffer_.end());
    } else {
        uc_window.clear();
    }

    analysis_time = latest_time;
    const double dt = 1.0 / model_fs_;
    window_start = analysis_time - (static_cast<double>(needed) - 1.0) * dt;

    last_analysis_time_ = analysis_time;
    return true;
}

void Module4Service::run_analysis(const std::vector<float>& fhr_window,
                                  const std::vector<float>& uc_window,
                                  double window_start,
                                  double analysis_time) {
    if (fhr_window.empty() || model_fs_ <= 0.0) {
        return;
    }

    const int n = static_cast<int>(fhr_window.size());

    Eigen::VectorXd t(n);
    Eigen::VectorXd fhr(n);
    for (int i = 0; i < n; ++i) {
        t[i] = window_start + static_cast<double>(i) / model_fs_;
        fhr[i] = static_cast<double>(fhr_window[static_cast<std::size_t>(i)]);
    }

    CTGSeries ctg;
    ctg.t = std::move(t);
    ctg.fhr = std::move(fhr);
    ctg.fs = model_fs_;

    if (!uc_window.empty() && static_cast<int>(uc_window.size()) == n) {
        Eigen::VectorXd uc(n);
        for (int i = 0; i < n; ++i) {
            uc[i] = static_cast<double>(uc_window[static_cast<std::size_t>(i)]);
        }
        ctg.uc = std::move(uc);
    }

    std::cout << "[Module4][Debug] run_analysis window=" << n
              << " fs=" << model_fs_
              << " uc_present=" << (ctg.uc.has_value() ? "true" : "false")
              << " ga_weeks=" << ga_weeks_ << std::endl;

    try {
        const AnalysisResult result = analyze_ctg(ctg, ga_weeks_, false);

        nlohmann::json summary;
        summary["baseline_bpm"] = result.summary.baseline_bpm;
        summary["baseline_label"] = to_string_safe(result.summary.baseline_label);
        summary["variability_state"] = to_string_safe(result.summary.variability_state);
        summary["decels_label"] = to_string_safe(result.summary.decels_label);
        summary["contractions_label"] = to_string_safe(result.summary.contractions_label);
        summary["nice_overall"] = to_string_safe(result.summary.nice_overall);
        summary["nichd_overall"] = to_string_safe(result.summary.nichd_overall);
        summary["repetitive_fraction"] = result.summary.repetitive_fraction;

        nlohmann::json payload;
        payload["origin"] = "module4";
        payload["device_id"] = device_id_;
        payload["protocol"] = protocol_;
        payload["analysis_time_s"] = analysis_time;
        payload["window_start_s"] = window_start;
        payload["window_minutes"] = window_minutes_;
        payload["fs_hz"] = model_fs_;
        payload["ga_weeks"] = ga_weeks_;
        payload["summary"] = std::move(summary);
        payload["accelerations"] = result.accelerations.size();
        payload["decelerations"] = result.decelerations.size();
        payload["tachysystole_events"] = result.tachysystole.size();
        payload["hypertonus_events"] = result.hypertonus.size();
        payload["baseline_abnormal_events"] = result.baseline_abnormal.size();

        std::cout << "[CTGAnalysis] " << payload.dump() << std::endl;

        const auto artifacts = build_artifacts(ctg, result, window_start, analysis_time);
        publish_analysis(analysis_time, artifacts);
    } catch (const std::exception& ex) {
        std::cerr << "[CTGAnalysis][ERR] " << ex.what() << std::endl;
    }
}

void Module4Service::publish_analysis(double analysis_time,
                                      const std::vector<ArtifactData>& artifacts) {
    if (!collector_stub_ || artifacts.empty()) {
        return;
    }

    fetal::InferenceReport report;
    if (!device_id_.empty()) {
        report.set_device_id(device_id_);
    }
    report.set_inference_time_sec(analysis_time);
    report.set_window_minutes(static_cast<int>(std::round(window_minutes_)));
    report.set_sample_rate(model_fs_);

    for (const auto& artifact : artifacts) {
        auto* out = report.add_artifacts();
        out->set_name(artifact.name);
        out->set_mime_type(artifact.mime_type);
        out->set_content(artifact.content);
    }

    grpc::ClientContext ctx;
    fetal::InferenceAck ack;
    auto status = collector_stub_->Report(&ctx, report, &ack);
    if (!status.ok()) {
        std::cerr << "[Module4][Collector][ERR] " << status.error_message() << std::endl;
        return;
    }
    if (!ack.accepted()) {
        std::cerr << "[Module4][Collector] rejected report: " << ack.message() << std::endl;
    }
}

std::string Module4Service::build_text_summary(const CTGSeries& ctg,
                                               const AnalysisResult& result,
                                               double window_start,
                                               double analysis_time) const {
    std::ostringstream oss;
    const double fs = ctg.fs;
    const double duration_sec = ctg.fhr.size() > 0 && fs > 0.0
        ? static_cast<double>(ctg.fhr.size()) / fs
        : 0.0;
    const double end_time = window_start + duration_sec;

    oss << "Анализ окна";
    if (!device_id_.empty()) {
        oss << " устройства " << device_id_;
    }
    oss << "\n";
    oss << std::string(50, '=') << "\n";
    oss << std::fixed << std::setprecision(1);
    oss << "Время анализа: " << analysis_time << " сек\n";
    oss << "Начало окна: " << window_start << " сек\n";
    oss << "Конец окна: " << end_time << " сек\n";
    oss << "Длительность окна: " << duration_sec << " сек (" << (duration_sec / 60.0) << " мин)\n";
    oss << "Частота дискретизации: " << fs << " Гц\n";
    oss << "Размер FHR: " << ctg.fhr.size() << " отсчетов\n";
    oss << "UC доступен: " << (ctg.uc.has_value() ? "Да" : "Нет") << "\n\n";

    oss << "СВОДКА АНАЛИЗА:\n";
    oss << "Бейзлайн: " << result.summary.baseline_bpm << " bpm (" << to_string_safe(result.summary.baseline_label) << ")\n";
    oss << "Вариабельность: " << to_string_safe(result.summary.variability_state)
        << " (NICE=" << to_string_safe(result.summary.nice_overall) << ")\n";
    oss << "Децелерации: " << to_string_safe(result.summary.decels_label)
        << "; Recurrent: " << std::setprecision(1) << (result.summary.repetitive_fraction * 100.0) << "%\n";
    oss << "Схватки: " << to_string_safe(result.summary.contractions_label)
        << "; ACOG/NICHD: " << to_string_safe(result.summary.nichd_overall) << "\n";

    if (!result.tachysystole.empty()) {
        bool any_nice = false;
        bool any_acog = false;
        for (const auto& row : result.tachysystole) {
            auto it_nice = row.find("tachysystole_nice");
            if (it_nice != row.end() && it_nice->second == "true") {
                any_nice = true;
            }
            auto it_acog = row.find("tachysystole_acog");
            if (it_acog != row.end() && it_acog->second == "true") {
                any_acog = true;
            }
        }
        if (any_nice) {
            oss << "⚠️  Обнаружена тахисистолия (NICE)\n";
        }
        if (any_acog) {
            oss << "⚠️  Обнаружена тахисистолия (ACOG)\n";
        }
    }
    if (!result.hypertonus.empty()) {
        oss << "⚠️  Обнаружен гипертонус\n";
    }
    if (!result.mhr_artifact.empty()) {
        oss << "⚠️  Возможен артефакт материнской ЧСС\n";
    }

    return oss.str();
}

std::filesystem::path Module4Service::ensure_analysis_directory(double analysis_time) const {
    if (output_root_.empty()) {
        return {};
    }

    std::ostringstream name;
    name << "analysis";
    if (!device_id_.empty()) {
        name << '_' << sanitize_token(device_id_);
    }
    name << '_' << static_cast<long long>(std::llround(analysis_time * 1000.0));

    std::filesystem::path dir = output_root_ / name.str();
    std::error_code ec;
    std::filesystem::create_directories(dir, ec);
    if (ec) {
        std::cerr << "[Module4][WARN] failed to create analysis directory '" << dir.string()
                  << "': " << ec.message() << std::endl;
        return {};
    }
    return dir;
}

std::vector<Module4Service::ArtifactData> Module4Service::build_artifacts(
    const CTGSeries& ctg,
    const AnalysisResult& result,
    double window_start,
    double analysis_time) {
    std::vector<ArtifactData> artifacts;
    const std::filesystem::path analysis_dir = ensure_analysis_directory(analysis_time);

    auto persist = [&](const std::string& name, const std::string& content) {
        if (analysis_dir.empty()) {
            return;
        }
        std::filesystem::path file_path = analysis_dir / sanitize_token(name);
        std::ofstream out(file_path);
        if (!out) {
            std::cerr << "[Module4][WARN] failed to write artifact '" << file_path.string() << "'" << std::endl;
            return;
        }
        out << content;
    };

    const std::string summary_text = build_text_summary(ctg, result, window_start, analysis_time);
    if (!summary_text.empty()) {
        artifacts.push_back({"summary.txt", "text/plain", summary_text});
        persist("summary.txt", summary_text);
    }

    auto add_json_artifact = [&](const std::string& name, const nlohmann::json& json) {
        std::string content = json.dump(2);
        artifacts.push_back({name, "application/json", content});
        persist(name, content);
    };

    nlohmann::json summary_json;
    summary_json["device_id"] = device_id_;
    summary_json["analysis_time_s"] = analysis_time;
    summary_json["window_start_s"] = window_start;
    summary_json["window_minutes"] = window_minutes_;
    summary_json["fs_hz"] = model_fs_;
    summary_json["ga_weeks"] = ga_weeks_;
    summary_json["summary"] = {
        {"baseline_bpm", result.summary.baseline_bpm},
        {"baseline_label", to_string_safe(result.summary.baseline_label)},
        {"variability_state", to_string_safe(result.summary.variability_state)},
        {"decels_label", to_string_safe(result.summary.decels_label)},
        {"contractions_label", to_string_safe(result.summary.contractions_label)},
        {"nice_overall", to_string_safe(result.summary.nice_overall)},
        {"nichd_overall", to_string_safe(result.summary.nichd_overall)},
        {"recurrent_fraction", result.summary.repetitive_fraction}
    };
    add_json_artifact("summary.json", summary_json);

    nlohmann::json uc_segments_json = nlohmann::json::array();
    for (const auto& seg : result.uc_segments) {
        uc_segments_json.push_back({{"start", seg.first}, {"end", seg.second}});
    }
    add_json_artifact("uc_segments.json", uc_segments_json);

    nlohmann::json tachy_json = nlohmann::json::array();
    for (const auto& row : result.tachysystole) {
        nlohmann::json item;
        for (const auto& kv : row) {
            item[kv.first] = kv.second;
        }
        tachy_json.push_back(std::move(item));
    }
    add_json_artifact("tachysystole.json", tachy_json);

    nlohmann::json hypertonus_json = nlohmann::json::array();
    for (const auto& row : result.hypertonus) {
        nlohmann::json item;
        for (const auto& kv : row) {
            item[kv.first] = kv.second;
        }
        hypertonus_json.push_back(std::move(item));
    }
    add_json_artifact("hypertonus.json", hypertonus_json);

    nlohmann::json acc_json = nlohmann::json::array();
    for (const auto& acc : result.accelerations) {
        acc_json.push_back(acc);
    }
    add_json_artifact("accelerations.json", acc_json);

    nlohmann::json dec_json = nlohmann::json::array();
    for (const auto& dec : result.decelerations) {
        nlohmann::json item = dec;
        item["cls_label"] = static_cast<int>(dec.cls);
        dec_json.push_back(std::move(item));
    }
    add_json_artifact("decelerations.json", dec_json);

    nlohmann::json baseline_json = nlohmann::json::array();
    for (int i = 0; i < result.baseline.size(); ++i) {
        baseline_json.push_back(result.baseline[i]);
    }
    add_json_artifact("baseline.json", baseline_json);

    nlohmann::json minute_var_json = nlohmann::json::array();
    for (const auto& mv : result.minute_var) {
        minute_var_json.push_back(mv);
    }
    add_json_artifact("minute_variability.json", minute_var_json);

    return artifacts;
}
