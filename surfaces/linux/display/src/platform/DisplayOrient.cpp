#include "platform/DisplayOrient.h"

namespace anyvia::display {
namespace {

int scale(int value, int in_min, int in_max, int out_size) {
    if (out_size <= 1 || in_max <= in_min) return 0;
    if (value < in_min) value = in_min;
    if (value > in_max) value = in_max;
    return static_cast<int>((static_cast<long long>(value - in_min) * (out_size - 1)) / (in_max - in_min));
}

}  // namespace

int DisplayOrient::logical_width() const {
    if (turn == ScreenTurn::cw90 || turn == ScreenTurn::cw270) return fb_height;
    return fb_width;
}

int DisplayOrient::logical_height() const {
    if (turn == ScreenTurn::cw90 || turn == ScreenTurn::cw270) return fb_width;
    return fb_height;
}

Point DisplayOrient::fb_from_logical(int lx, int ly) const {
    switch (turn) {
        case ScreenTurn::cw90:
            return {fb_width - 1 - ly, lx};
        case ScreenTurn::cw180:
            return {fb_width - 1 - lx, fb_height - 1 - ly};
        case ScreenTurn::cw270:
            return {ly, fb_height - 1 - lx};
        case ScreenTurn::none:
        default:
            return {lx, ly};
    }
}

Point DisplayOrient::logical_from_fb(int fx, int fy) const {
    switch (turn) {
        case ScreenTurn::cw90:
            return {fy, fb_width - 1 - fx};
        case ScreenTurn::cw180:
            return {fb_width - 1 - fx, fb_height - 1 - fy};
        case ScreenTurn::cw270:
            return {fb_height - 1 - fy, fx};
        case ScreenTurn::none:
        default:
            return {fx, fy};
    }
}

Point DisplayOrient::logical_from_pointer(int wx, int wy) const {
    const int x_max = fb_width > 0 ? fb_width - 1 : 0;
    const int y_max = fb_height > 0 ? fb_height - 1 : 0;
    return {scale(wx, 0, x_max, logical_width()), scale(wy, 0, y_max, logical_height())};
}

}  // namespace anyvia::display
