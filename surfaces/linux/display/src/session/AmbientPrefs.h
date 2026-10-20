#pragma once

#include <filesystem>
#include <string>
#include <vector>

#include "sync/DisplayAmbient.h"
#include "ui/DisplaySkin.h"

namespace anyvia::display {

struct AmbientPrefs {
    DisplaySkin skin = DisplaySkin::Night;
    std::string style = "simple";
    int idle_sec = kIdleDefault;
    bool photos = true;
    bool wake_chime = true;
    std::string hitl_chime = "bell";
    int volume = kVolumeDefault;
    std::string folder = kFilterAll;
    bool shuffle = false;
    bool want_play = false;
    bool minimal = false;
    // 待机页背景预设：photos / none / tide / drift / orbit / chimes / lanterns / loop，与照片轮播互斥，详见 ui/StandbyMotion.h。
    std::string motion = "photos";
    // 字体大小档位：-1 紧凑 / 0 默认 / +1~+3 放大。
    int font_step = 0;
    // 页面配置：order 存用户排过的页面 id（空 = 注册表默认顺序）；
    // hidden 存被反选的页面 id。新页面不在 order 中时按注册表顺序补尾。
    std::vector<std::string> page_order;
    std::vector<std::string> page_hidden;
};

AmbientPrefs load_ambient_prefs(const std::filesystem::path& file);
void save_ambient_prefs(const std::filesystem::path& file, const AmbientPrefs& prefs);

}  // namespace anyvia::display
