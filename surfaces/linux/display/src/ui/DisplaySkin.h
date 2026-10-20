#pragma once

#include <cstdint>
#include <string>

namespace anyvia::display {

enum class DisplaySkin { Night, Mist, Matrix };

struct DisplayPalette {
    std::uint32_t bg = 0x222520;
    std::uint32_t card = 0x2B2F29;
    std::uint32_t line = 0x50584B;
    std::uint32_t ink = 0xF2EEE5;
    std::uint32_t secondary = 0xC2C7BA;
    std::uint32_t meta = 0xA4AD9C;
    std::uint32_t quiet = 0xA4AD9C;
    std::uint32_t accent = 0xBBCBAA;
    std::uint32_t on_accent = 0x22291D;
    std::uint32_t button_fill = 0x394332;
    std::uint32_t button_text = 0xBBCBAA;
    std::uint32_t amber = 0xDFC298;
    std::uint32_t danger = 0xE0B0A6;
    std::uint32_t track = 0x343A31;
    std::uint32_t wave = 0xBBCBAA;
    int radius = 16;
};

DisplaySkin skin_from_id(const std::string& id);
const char* skin_id(DisplaySkin skin);
const char* skin_title(DisplaySkin skin);
DisplayPalette display_palette(DisplaySkin skin, bool console = false);

}  // namespace anyvia::display
