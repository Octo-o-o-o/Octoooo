#pragma once

#include <cstdint>

namespace anyvia::display {

class VolumeKeyGesture {
public:
    enum class Action { None, Volume, Brightness };

    void press(std::int64_t now) {
        if (down_) return;
        down_ = true;
        held_ = false;
        next_ = now + 700;
    }

    Action tick(std::int64_t now) {
        if (!down_ || now < next_) return Action::None;
        held_ = true;
        next_ = now + 180;
        return Action::Brightness;
    }

    Action release(std::int64_t now) {
        if (!down_) return Action::None;
        const auto action = tick(now);
        down_ = false;
        return held_ ? action : Action::Volume;
    }

    void reset() { down_ = false; held_ = false; }

private:
    bool down_ = false;
    bool held_ = false;
    std::int64_t next_ = 0;
};

}  // namespace anyvia::display
