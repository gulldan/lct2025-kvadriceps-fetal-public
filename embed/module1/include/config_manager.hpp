#pragma once
#include "config.pb.h"
#include <string>

class ConfigManager {
public:
    static fetal::AppConfig load(const std::string& path);
    static fetal::AppConfig default_config();
};
