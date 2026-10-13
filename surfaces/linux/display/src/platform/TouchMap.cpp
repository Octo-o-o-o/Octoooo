#include "platform/TouchMap.h"

namespace anyvia::display {
namespace {

int scale(int value, int in_min, int in_max, int out_size) {
    if (out_size <= 1 || in_max <= in_min) return 0;
    if (value < in_min) value = in_min;
    if (value > in_max) value = in_max;
    return static_cast<int>((static_cast<long long>(value - in_min) * (out_size - 1)) / (in_max - in_min));
}

}  // namespace

Point TouchMap::map(int raw_x, int raw_y) const {
    int axis_x = raw_x;
    int axis_y = raw_y;
    int x_min = abs_x_min;
    int x_max = abs_x_max;
    int y_min = abs_y_min;
    int y_max = abs_y_max;
    if (swap_xy) {
        axis_x = raw_y;
        axis_y = raw_x;
        x_min = abs_y_min;
        x_max = abs_y_max;
        y_min = abs_x_min;
        y_max = abs_x_max;
    }
    int x = scale(axis_x, x_min, x_max, fb_width);
    int y = scale(axis_y, y_min, y_max, fb_height);
    if (invert_x && fb_width > 0) x = fb_width - 1 - x;
    if (invert_y && fb_height > 0) y = fb_height - 1 - y;
    return {x, y};
}

}  // namespace anyvia::display
