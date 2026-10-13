#pragma once

namespace anyvia::display {

class AdjustmentKeyMode {
public:
    static constexpr int display_ms = 4000;

    void press(int direction, bool visible, bool brightness) {
        modes_[direction > 0 ? 1 : 0] = visible ? (brightness ? 1 : 0) : -1;
    }

    bool brightness(int direction, bool long_press) const {
        const int mode = modes_[direction > 0 ? 1 : 0];
        return mode < 0 ? long_press : mode == 1;
    }

private:
    int modes_[2] = {-1, -1};
};

}  // namespace anyvia::display
