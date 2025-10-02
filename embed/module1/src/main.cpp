#include "grpc_client.hpp"
#include "serial_reader.hpp"
#include "parser.hpp"
#include "config_manager.hpp"

#include <thread>
#include <atomic>
#include <csignal>
#include <vector>
#include <memory>
#include <chrono>
#include <iostream>

std::atomic<bool> stop_flag{false};

void sigint_handler(int) {
    stop_flag = true;
}

double compute_sps(const std::vector<fetal::Sample>& samples) {
    if (samples.size() < 2) return 0.0;
    double sum_dt = 0.0;
    for (size_t i = 1; i < samples.size(); ++i)
        sum_dt += samples[i].time_sec() - samples[i - 1].time_sec();
    double avg_dt = sum_dt / (samples.size() - 1);
    return (avg_dt > 0.0) ? 1.0 / avg_dt : 0.0;
}

double warmup_and_estimate_sps(SerialReader& reader) {
    std::vector<fetal::Sample> bpm_samples;
    std::vector<fetal::Sample> uterus_samples;
    std::atomic<bool> enough{false};

    reader.run_loop([&](const std::string& line) {
        auto opt = parse_line_to_sample(line);
        if (!opt) return;

        fetal::Sample s = *opt;
        if (s.channel() == fetal::Sample::BPM && bpm_samples.size() < 5)
            bpm_samples.push_back(s);
        else if (s.channel() == fetal::Sample::UTERUS && uterus_samples.size() < 5)
            uterus_samples.push_back(s);

        if ((bpm_samples.size() >= 5 || uterus_samples.size() >= 5) && !enough) {
            enough = true;
            reader.stop();
        }
    });

    if (bpm_samples.empty() && uterus_samples.empty()) {
        throw std::runtime_error("No samples received");
    }

    double avg_sps = 0.0;
    int count = 0;
    if (!bpm_samples.empty()) { avg_sps += compute_sps(bpm_samples); count++; }
    if (!uterus_samples.empty()) { avg_sps += compute_sps(uterus_samples); count++; }

    if (count == 0) throw std::runtime_error("Not enough samples to estimate SPS");

    avg_sps /= count;

    std::cout << "BPM SPS = "
              << (bpm_samples.empty() ? 0.0 : compute_sps(bpm_samples))
              << ", UTERUS SPS = "
              << (uterus_samples.empty() ? 0.0 : compute_sps(uterus_samples))
              << ", avg = " << avg_sps << std::endl;

    return avg_sps;
}

int main(int argc, char** argv) {
    signal(SIGINT, sigint_handler);

    try {
        std::string config_path = (argc > 1) ? argv[1] : "config.json";
        auto cfg = ConfigManager::load(config_path);

        SerialReader reader(cfg.serial_port(), cfg.baud_rate());
        if (!reader.open()) {
            std::cerr << "Failed to open serial port" << std::endl;
            return 1;
        }

        double avg_sps = warmup_and_estimate_sps(reader);

        std::string device_id = "Fetal monitor";

        struct TargetClient {
            std::unique_ptr<GrpcClient> client;
            bool required;
        };

        std::vector<TargetClient> targets;
        targets.push_back({
            std::make_unique<GrpcClient>(cfg.backend(), device_id, avg_sps, cfg.use_tls()),
            true
        });
        if (!cfg.collector().empty()) {
            targets.push_back({
                std::make_unique<GrpcClient>(cfg.collector(), device_id, avg_sps, cfg.collector_use_tls()),
                false
            });
        }

        bool have_active = false;
        for (auto& target : targets) {
            if (!target.client) {
                continue;
            }
            int attempts = 0;
            bool connected = false;
            while (attempts < 5) {
                auto result = target.client->connect();
                if (result == GrpcClient::ConnectResult::Ok) {
                    connected = true;
                    break;
                }
                std::cerr << "[Module1] Waiting for gRPC server "
                          << target.client->address() << " (attempt " << (attempts + 1)
                          << "/5)" << std::endl;
                std::this_thread::sleep_for(std::chrono::seconds(1));
                ++attempts;
            }

            if (!connected) {
                if (target.required) {
                    std::cerr << "[Module1] Failed to connect to required endpoint "
                              << target.client->address() << std::endl;
                    return 1;
                }
                std::cerr << "[Module1] Optional endpoint unavailable: "
                          << target.client->address() << std::endl;
                target.client.reset();
            } else {
                have_active = true;
            }
        }

        if (!have_active) {
            std::cerr << "[Module1] No active gRPC targets available, exiting." << std::endl;
            return 1;
        }

        std::thread reader_thread([&]() {
            reader.run_loop([&](const std::string& line) {
                auto opt = parse_line_to_sample(line);
                if (!opt) {
                    return;
                }

                bool sent_any = false;
                for (auto& target : targets) {
                    if (!target.client) {
                        continue;
                    }
                    if (target.client->send_sample(*opt)) {
                        sent_any = true;
                    } else {
                        std::cerr << "[Module1] Queue full for "
                                  << target.client->address() << ", dropping sample" << std::endl;
                    }
                }

                if (!sent_any) {
                    // All queues are full; drop silently (already logged per target).
                }
            });
        });
        while (!stop_flag) {
            std::this_thread::sleep_for(std::chrono::milliseconds(100));
        }
        reader.stop();
        reader_thread.join();
        for (auto& target : targets) {
            if (target.client) {
                target.client->shutdown();
            }
        }

    } catch (const std::exception& ex) {
        std::cerr << "Fatal error: " << ex.what() << std::endl;
        return 1;
    }

    return 0;
}
