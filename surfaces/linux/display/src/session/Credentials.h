#pragma once

#include <filesystem>
#include <optional>
#include <string>

namespace anyvia::display {

struct Credentials {
    std::string endpoint;
    std::string device_id;
    std::string token;
};

std::optional<Credentials> load_credentials(const std::filesystem::path& file);
void save_credentials(const std::filesystem::path& file, const Credentials& creds);
void clear_credentials(const std::filesystem::path& file);

}  // namespace anyvia::display
