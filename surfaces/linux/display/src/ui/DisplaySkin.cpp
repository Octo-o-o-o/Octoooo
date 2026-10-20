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
        p.bg = 0xF4F1E8;
        p.card = 0xE9ECE3;
        p.line = 0x849178;
        p.ink = 0x252B22;
        p.secondary = 0x4F5C46;
        p.meta = 0x5D6B54;
        p.quiet = 0x5D6B54;
        p.accent = 0x536849;
        p.on_accent = 0xF4F1E8;
        p.button_fill = 0xD9E2CF;
        p.button_text = 0x536849;
        p.amber = 0x785523;
        p.danger = 0x943F34;
        p.track = 0xDCE2D4;
        p.wave = 0x536849;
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
