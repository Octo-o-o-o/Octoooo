#pragma once

#include <cstdint>
#include <string>

namespace anyvia::display {

enum class DisplaySkin { Night, Mist, Matrix };

struct DisplayPalette {
    std::uint32_t bg = 0x070b12;
    std::uint32_t card = 0x0d1520;
    std::uint32_t line = 0x1a2430;
    std::uint32_t ink = 0xeaf7ff;
    std::uint32_t secondary = 0xc5d5e0;
    std::uint32_t meta = 0x6a7f8c;
    std::uint32_t quiet = 0x3d4a55;
    std::uint32_t accent = 0x52e5ea;
    std::uint32_t on_accent = 0x041014;
    std::uint32_t button_fill = 0x0a2a2e;
    std::uint32_t button_text = 0x52e5ea;
    std::uint32_t amber = 0xffcb70;
    std::uint32_t danger = 0xff84b5;
    std::uint32_t track = 0x0a1018;
    std::uint32_t wave = 0xa4dbd4;
    int radius = 18;
};

DisplaySkin skin_from_id(const std::string& id);
const char* skin_id(DisplaySkin skin);
const char* skin_title(DisplaySkin skin);
DisplayPalette display_palette(DisplaySkin skin);

}  // namespace anyvia::display
