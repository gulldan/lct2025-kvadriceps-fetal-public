#pragma once
#include <string>
#include <optional>
#include "fetal.pb.h"

std::optional<fetal::Sample> parse_line_to_sample(const std::string& line);
