#include "ui/DisplaySkin.h"

namespace anyvia::display {

DisplaySkin skin_from_id(const std::string& id) {
    if (id == "mist") return DisplaySkin::Mist;
    if (id == "matrix") return DisplaySkin::Matrix;
    return DisplaySkin::Night;
}

const char* skin_id(DisplaySkin skin) {
    if (skin == DisplaySkin::Mist) return "mist";
    if (skin == DisplaySkin::Matrix) return "matrix";
    return "night";
}

const char* skin_title(DisplaySkin skin) {
    if (skin == DisplaySkin::Mist) return "浅色";
    if (skin == DisplaySkin::Matrix) return "高对比";
    return "深色";
}

static DisplayPalette base_palette(DisplaySkin skin) {
    if (skin == DisplaySkin::Mist) {
        DisplayPalette p;
        p.bg = ui::light_canvas;
        p.card = ui::light_surface;
        p.line = ui::light_border;
        p.ink = ui::light_text;
        p.secondary = ui::light_text;
        p.meta = ui::light_muted;
        p.quiet = ui::light_faint;
        p.accent = ui::light_action;
        p.on_accent = ui::light_on_action;
        p.button_fill = ui::light_selection;
        p.button_text = ui::light_on_selection;
        p.amber = ui::light_warning;
        p.danger = ui::light_error;
        p.track = ui::light_inset;
        p.wave = ui::light_action;
        p.radius = 16;
        return p;
    }
    if (skin == DisplaySkin::Matrix) {
        DisplayPalette p;
        p.bg = 0x000000;
        p.card = 0x101010;
        p.line = 0xFFFFFF;
        p.ink = 0xf2f2f2;
        p.secondary = 0xc8c8c8;
        p.meta = 0xD9D9D9;
        p.quiet = 0xD9D9D9;
        p.accent = 0xF09C98;
        p.on_accent = 0x000000;
        p.button_fill = 0x362020;
        p.button_text = 0xF09C98;
        p.amber = 0xF09C98;
        p.danger = 0xF09C98;
        p.track = 0x141414;
        p.wave = 0xF09C98;
        p.radius = 16;
        return p;
    }
    return DisplayPalette{};
}

DisplayPalette display_palette(DisplaySkin skin,bool console){
    auto p=base_palette(skin);if(!console)return p;
    if(skin==DisplaySkin::Night){p.bg=0x101B20;p.card=0x17262C;p.line=0x34494D;p.ink=0xE9F0DB;p.secondary=0xCFDCCE;p.meta=p.quiet=0xB4C5BB;p.accent=0xD5E5BF;p.on_accent=0x14241D;p.button_fill=0x2D4439;p.button_text=p.accent;p.track=0x21343B;p.wave=p.accent;}
    p.radius=0;return p;
}
}  // namespace anyvia::display
