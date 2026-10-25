#pragma once

#include <cstdint>
#include "UiPalette.generated.h"
#include <string>

namespace anyvia::display {

enum class DisplaySkin { Night, Mist, Matrix };

struct DisplayPalette {
    std::uint32_t bg = ui::dark_canvas;
    std::uint32_t card = ui::dark_surface;
    std::uint32_t line = ui::dark_border;
    std::uint32_t ink = ui::dark_text;
    std::uint32_t secondary = ui::dark_text;
    std::uint32_t meta = ui::dark_muted;
    std::uint32_t quiet = ui::dark_faint;
    std::uint32_t accent = ui::dark_action;
    std::uint32_t on_accent = ui::dark_on_action;
    std::uint32_t button_fill = ui::dark_selection;
    std::uint32_t button_text = ui::dark_on_selection;
    std::uint32_t amber = ui::dark_warning;
    std::uint32_t danger = ui::dark_error;
    std::uint32_t track = ui::dark_inset;
    std::uint32_t wave = ui::dark_action;
    int radius = 16;
};

DisplaySkin skin_from_id(const std::string& id);
const char* skin_id(DisplaySkin skin);
const char* skin_title(DisplaySkin skin);
DisplayPalette display_palette(DisplaySkin skin, bool console = false);

}  // namespace anyvia::display
