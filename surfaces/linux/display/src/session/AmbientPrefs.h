#pragma once

#include <filesystem>
#include <string>

#include "sync/DisplayAmbient.h"
#include "ui/DisplaySkin.h"

namespace anyvia::display {

struct AmbientPrefs {
    DisplaySkin skin = DisplaySkin::Night;
    int idle_sec = kIdleDefault;
    bool photos = true;
    bool wake_chime = true;
    std::string hitl_chime = "bell";
    int volume = kVolumeDefault;
    std::string folder = kFilterAll;
    bool shuffle = false;
    bool want_play = false;
    bool minimal = false;
    // 字体大小档位：-1 紧凑 / 0 默认 / +1~+3 放大。
    int font_step = 0;
};

AmbientPrefs load_ambient_prefs(const std::filesystem::path& file);
void save_ambient_prefs(const std::filesystem::path& file, const AmbientPrefs& prefs);

}  // namespace anyvia::display
