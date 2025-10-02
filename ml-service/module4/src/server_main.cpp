#include "grpc_server.hpp"

#include <cstdlib>
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <string>

namespace {

std::string read_file(const std::string& path) {
    std::ifstream f(path, std::ios::binary);
    if (!f) {
        throw std::runtime_error("failed to read file: " + path);
    }
    return std::string((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
}

struct Args {
    int port{50053};
    double window_minutes{2.0};
    double interval_sec{60.0};
    double ga_weeks{39.0};
    bool use_tls{false};
    std::string tls_cert{"/app/server_certs/server.crt"};
    std::string tls_key{"/app/server_certs/server.key"};
    std::string collector_address;
};

Args parse_args(int argc, char** argv) {
    Args args;
    for (int i = 1; i < argc; ++i) {
        std::string token = argv[i];
        auto next = [&](const char* name) -> std::string {
            if (i + 1 >= argc) {
                throw std::runtime_error(std::string("missing value for ") + name);
            }
            return argv[++i];
        };

        if (token == "--port") {
            args.port = std::stoi(next("--port"));
        } else if (token == "--window-minutes") {
            args.window_minutes = std::stod(next("--window-minutes"));
        } else if (token == "--interval-sec") {
            args.interval_sec = std::stod(next("--interval-sec"));
        } else if (token == "--ga-weeks") {
            args.ga_weeks = std::stod(next("--ga-weeks"));
        } else if (token == "--tls") {
            args.use_tls = true;
        } else if (token == "--tls-cert") {
            args.tls_cert = next("--tls-cert");
        } else if (token == "--tls-key") {
            args.tls_key = next("--tls-key");
        } else if (token == "--collector") {
            args.collector_address = next("--collector");
        } else if (token == "-h" || token == "--help") {
            std::cout << "Usage: module4_server [options]\n"
                      << "  --port <port>            Listening port (default 50053)\n"
                      << "  --window-minutes <m>    Analysis window in minutes (default 2)\n"
                      << "  --interval-sec <s>      Reporting interval in seconds (default 60)\n"
                      << "  --ga-weeks <w>          Gestational age in weeks (default 39)\n"
                      << "  --collector <addr>      gRPC collector address (module3)\n"
                      << "  --tls                   Enable TLS (requires cert/key)\n"
                      << "  --tls-cert <path>       TLS certificate path\n"
                      << "  --tls-key <path>        TLS private key path\n";
            std::exit(0);
        }
    }

    if (args.window_minutes <= 0.0) {
        throw std::runtime_error("window must be positive");
    }
    if (args.interval_sec <= 0.0) {
        throw std::runtime_error("interval must be positive");
    }
    if (args.ga_weeks <= 0.0) {
        throw std::runtime_error("ga_weeks must be positive");
    }

    return args;
}

} // namespace

int main(int argc, char** argv) {
    try {
        const Args args = parse_args(argc, argv);
        Module4Service service(args.window_minutes, args.interval_sec, args.ga_weeks, args.collector_address);

        grpc::ServerBuilder builder;
        const std::string address = "0.0.0.0:" + std::to_string(args.port);

        if (args.use_tls) {
            grpc::SslServerCredentialsOptions::PemKeyCertPair key_cert;
            key_cert.private_key = read_file(args.tls_key);
            key_cert.cert_chain = read_file(args.tls_cert);

            grpc::SslServerCredentialsOptions ssl_opts;
            ssl_opts.pem_key_cert_pairs.push_back(key_cert);
            auto creds = grpc::SslServerCredentials(ssl_opts);
            builder.AddListeningPort(address, creds);
            std::cout << "module4 gRPC server listening on " << address << " (TLS)" << std::endl;
        } else {
            builder.AddListeningPort(address, grpc::InsecureServerCredentials());
            std::cout << "module4 gRPC server listening on " << address << " (insecure)" << std::endl;
        }

        builder.RegisterService(&service);

        std::unique_ptr<grpc::Server> server(builder.BuildAndStart());
        server->Wait();
        return 0;
    } catch (const std::exception& ex) {
        std::cerr << "[ERR] " << ex.what() << "\n";
        return 1;
    }
}
