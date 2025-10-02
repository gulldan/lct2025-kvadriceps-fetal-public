#include "config_manager.hpp"
#include <google/protobuf/util/json_util.h>
#include <cstdlib>
#include <cctype>
#include <fstream>
#include <iostream>

fetal::AppConfig ConfigManager::load(const std::string& path) {
    fetal::AppConfig config = default_config();

    std::ifstream ifs(path);
    if (!ifs.is_open()) {
        std::cerr << "[Config] Could not open " << path << ", using defaults." << std::endl;
        return config;
    }

    std::string json((std::istreambuf_iterator<char>(ifs)), std::istreambuf_iterator<char>());

    auto status = google::protobuf::util::JsonStringToMessage(json, &config);
    if (!status.ok()) {
        std::cerr << "[Config] Failed to parse JSON: " << status.message() << std::endl;
    }

    auto resolve_backend = []() -> std::string {
        if (const char* env_addr = std::getenv("MODULE1_BACKEND")) {
            if (*env_addr != '\0') {
                return env_addr;
            }
        }
        if (const char* env_address = std::getenv("MODULE4_ADDRESS")) {
            if (*env_address != '\0') {
                return env_address;
            }
        }
        const char* host = std::getenv("MODULE4_HOST");
        const char* port = std::getenv("MODULE4_PORT");
        if (host && *host) {
            std::string backend(host);
            backend += ':';
            backend += (port && *port) ? port : "50053";
            return backend;
        }
        return "module4:50053";
    };

    auto resolve_collector = []() -> std::string {
        if (const char* env_addr = std::getenv("MODULE1_COLLECTOR")) {
            if (*env_addr != '\0') {
                return env_addr;
            }
        }
        if (const char* env_address = std::getenv("MODULE3_ADDRESS")) {
            if (*env_address != '\0') {
                return env_address;
            }
        }
        const char* host = std::getenv("MODULE3_HOST");
        const char* port = std::getenv("MODULE3_PORT");
        if (host && *host) {
            std::string collector(host);
            collector += ':';
            collector += (port && *port) ? port : "50052";
            return collector;
        }
        return "module3:50052";
    };

    config.set_backend(resolve_backend());
    config.set_collector(resolve_collector());

    if (const char* env_col_tls = std::getenv("MODULE1_COLLECTOR_USE_TLS")) {
        std::string value(env_col_tls);
        for (auto& ch : value) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        if (value == "1" || value == "true" || value == "yes" || value == "on") {
            config.set_collector_use_tls(true);
        } else if (value == "0" || value == "false" || value == "no" || value == "off") {
            config.set_collector_use_tls(false);
        }
    }

    if (const char* env_tls = std::getenv("MODULE1_USE_TLS")) {
        std::string value(env_tls);
        for (auto& ch : value) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        if (value == "1" || value == "true" || value == "yes" || value == "on") {
            config.set_use_tls(true);
        } else if (value == "0" || value == "false" || value == "no" || value == "off") {
            config.set_use_tls(false);
        }
    }

    return config;
}

fetal::AppConfig ConfigManager::default_config() {
    fetal::AppConfig cfg;
    cfg.set_serial_port("/dev/ttyS0");
    cfg.set_baud_rate(1200);
    cfg.set_enable_serial(true);
    cfg.set_enable_tcp(false);
    cfg.set_tcp_port(9000);

    auto resolve_backend = []() -> std::string {
        if (const char* env_addr = std::getenv("MODULE1_BACKEND")) {
            if (*env_addr != '\0') {
                return env_addr;
            }
        }
        if (const char* env_address = std::getenv("MODULE4_ADDRESS")) {
            if (*env_address != '\0') {
                return env_address;
            }
        }
        const char* host = std::getenv("MODULE4_HOST");
        const char* port = std::getenv("MODULE4_PORT");
        if (host && *host) {
            std::string backend(host);
            backend += ':';
            backend += (port && *port) ? port : "50053";
            return backend;
        }
        return "module4:50053";
    };

    auto resolve_collector = []() -> std::string {
        if (const char* env_addr = std::getenv("MODULE1_COLLECTOR")) {
            if (*env_addr != '\0') {
                return env_addr;
            }
        }
        if (const char* env_address = std::getenv("MODULE3_ADDRESS")) {
            if (*env_address != '\0') {
                return env_address;
            }
        }
        const char* host = std::getenv("MODULE3_HOST");
        const char* port = std::getenv("MODULE3_PORT");
        if (host && *host) {
            std::string collector(host);
            collector += ':';
            collector += (port && *port) ? port : "50052";
            return collector;
        }
        return "module3:50052";
    };

    cfg.set_backend(resolve_backend());
    cfg.set_collector(resolve_collector());

    const char* env_tls = std::getenv("MODULE1_USE_TLS");
    if (env_tls) {
        std::string value(env_tls);
        for (auto& ch : value) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        if (value == "1" || value == "true" || value == "yes" || value == "on") {
            cfg.set_use_tls(true);
        } else if (value == "0" || value == "false" || value == "no" || value == "off") {
            cfg.set_use_tls(false);
        } else {
            cfg.set_use_tls(false);
        }
    } else {
        cfg.set_use_tls(false);
    }

    if (const char* env_col_tls = std::getenv("MODULE1_COLLECTOR_USE_TLS")) {
        std::string value(env_col_tls);
        for (auto& ch : value) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        if (value == "1" || value == "true" || value == "yes" || value == "on") {
            cfg.set_collector_use_tls(true);
        } else if (value == "0" || value == "false" || value == "no" || value == "off") {
            cfg.set_collector_use_tls(false);
        } else {
            cfg.set_collector_use_tls(false);
        }
    } else {
        cfg.set_collector_use_tls(false);
    }

    return cfg;
}
