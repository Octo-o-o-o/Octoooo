#pragma once

#include <filesystem>
#include <string>
#include <string_view>

namespace anyvia::display {

struct Identity {
    std::string device_id;
    std::string label = "Anyvia 智慧屏 Linux";
    std::string form_factor = "ambient";
    std::string occasion = "mixed";
    std::string mobility = "fixed";
    std::string presentation_cap = "full";
    std::string auth_class = "weak";
};

bool is_display_id(std::string_view id);
Identity load_or_create_identity(const std::filesystem::path& file);

}  // namespace anyvia::display
