#pragma once

namespace anyvia::display {

struct Point {
    int x = 0;
    int y = 0;
};

// Raw evdev ABS -> framebuffer pixels. Swap/invert describe the
// device-to-fb relation only; page rotation is applied after this.
struct TouchMap {
    int abs_x_min = 0;
    int abs_x_max = 0;
    int abs_y_min = 0;
    int abs_y_max = 0;
    int fb_width = 0;
    int fb_height = 0;
    bool swap_xy = false;
    bool invert_x = false;
    bool invert_y = false;

    Point map(int raw_x, int raw_y) const;
};

}  // namespace anyvia::display
