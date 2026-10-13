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
    if (skin == DisplaySkin::Mist) return "晨雾纸感";
    if (skin == DisplaySkin::Matrix) return "点阵独白";
    return "夜海星轨";
}

DisplayPalette display_palette(DisplaySkin skin) {
    if (skin == DisplaySkin::Mist) {
        DisplayPalette p;
        p.bg = 0xf4f1ea;
        p.card = 0xfffcf7;
        p.line = 0xe4dfd3;
        p.ink = 0x1b1e24;
        p.secondary = 0x3a3f48;
        p.meta = 0x6b7078;
        p.quiet = 0x9a9488;
        p.accent = 0x3aa99f;
        p.on_accent = 0xf4f1ea;
        p.button_fill = 0xd5ede9;
        p.button_text = 0x1a5c56;
        p.amber = 0xd9a441;
        p.danger = 0xe2708f;
        p.track = 0xede9e0;
        p.wave = 0x257c73;
        p.radius = 20;
        return p;
    }
    if (skin == DisplaySkin::Matrix) {
        DisplayPalette p;
        p.bg = 0x000000;
        p.card = 0x0a0a0a;
        p.line = 0x2a2a2a;
        p.ink = 0xf2f2f2;
        p.secondary = 0xc8c8c8;
        p.meta = 0x6e6e6e;
        p.quiet = 0x3a3a3a;
        p.accent = 0xe0332b;
        p.on_accent = 0xf2f2f2;
        p.button_fill = 0x2a0a0a;
        p.button_text = 0xe0332b;
        p.amber = 0xe0332b;
        p.danger = 0xe0332b;
        p.track = 0x141414;
        p.wave = 0xe0332b;
        p.radius = 4;
        return p;
    }
    return DisplayPalette{};
}

}  // namespace anyvia::display
