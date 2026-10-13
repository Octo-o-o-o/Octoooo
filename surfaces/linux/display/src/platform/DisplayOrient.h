#pragma once

#include "platform/TouchMap.h"

namespace anyvia::display {

// How the logical UI (desk landscape 1280x800) sits on the portrait fb.
// Kernel/sysfs rotate stays 0; this is application compensation only.
enum class ScreenTurn { none, cw90, cw180, cw270 };

struct DisplayOrient {
    int fb_width = 0;
    int fb_height = 0;
    ScreenTurn turn = ScreenTurn::none;

    int logical_width() const;
    int logical_height() const;
    Point fb_from_logical(int lx, int ly) const;
    Point logical_from_fb(int fx, int fy) const;
    // Qt linuxfb/evdev on GM800 follows the desk, not fb scan order.
    Point logical_from_pointer(int wx, int wy) const;
};

}  // namespace anyvia::display
