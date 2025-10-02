#include "grpc_server.hpp"
#include "patternnet.hpp"

#include <cstdlib>
#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <string>

namespace {

struct Args {
    std::string manifest;
    std::string calib;
    int minutes{15};
    int port{50051};
    bool apply_cummax{false};
    double inference_interval{60.0};
    bool use_tls{false};
    std::string tls_cert{"/app/server_certs/server.crt"};
    std::string tls_key{"/app/server_certs/server.key"};
    std::string collector_address;
    std::string catboost_dir;
};

Args parse_args(int argc, char** argv) {
    Args a;
    for (int i = 1; i < argc; ++i) {
        std::string token = argv[i];
        auto next = [&](const char* name) -> std::string {
            if (i + 1 >= argc) {
                throw std::runtime_error(std::string("missing value for ") + name);
            }
            return argv[++i];
        };

        if (token == "--manifest") {
            a.manifest = next("--manifest");
        } else if (token == "--calib") {
            a.calib = next("--calib");
        } else if (token == "--minutes") {
            a.minutes = std::stoi(next("--minutes"));
        } else if (token == "--port") {
            a.port = std::stoi(next("--port"));
        } else if (token == "--apply-cummax") {
            a.apply_cummax = true;
        } else if (token == "--interval-sec") {
            a.inference_interval = std::stod(next("--interval-sec"));
        } else if (token == "--tls") {
            a.use_tls = true;
        } else if (token == "--tls-cert") {
            a.tls_cert = next("--tls-cert");
        } else if (token == "--tls-key") {
            a.tls_key = next("--tls-key");
        } else if (token == "--collector") {
            a.collector_address = next("--collector");
        } else if (token == "--catboost-dir") {
            a.catboost_dir = next("--catboost-dir");
        } else if (token == "-h" || token == "--help") {
            std::cout << "Usage: module5_server --manifest pack.json [--calib calibration.json] [--minutes 15] [--apply-cummax] [--port 50051] [--interval-sec 60] [--collector host:port] [--tls --tls-cert path --tls-key path]\n";
            std::exit(0);
        }
    }

    if (a.manifest.empty()) {
        throw std::runtime_error("required: --manifest");
    }

    if (!a.use_tls) {
        a.tls_cert.clear();
        a.tls_key.clear();
    }

    if (a.catboost_dir.empty()) {
        std::filesystem::path manifest_path(a.manifest);
        a.catboost_dir = manifest_path.parent_path().string();
    }

    return a;
}

} // namespace

int main(int argc, char** argv) {
    try {
        const Args args = parse_args(argc, argv);
        PatternNetRunner runner(args.manifest, args.calib);
        Module5Service service(runner, args.minutes, args.apply_cummax, args.inference_interval, args.collector_address, args.catboost_dir);
        Module5Server server(&service, args.port, args.use_tls, args.tls_cert, args.tls_key);
        server.run();
        return 0;
    } catch (const std::exception& ex) {
        std::cerr << "[ERR] " << ex.what() << "\n";
        return 1;
    }
}
