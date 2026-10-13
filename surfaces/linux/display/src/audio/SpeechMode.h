#pragma once

#include <cstring>

namespace anyvia::display {

enum class SpeechSourceMode { None, Direct, Gateway };

// 空来源走网关，由服务端开关默认关闭。direct 必须显式打开，并且已有 key。
// 残留 key 不再自动选 direct，也不把 gateway 模式关掉。
inline SpeechSourceMode select_speech_mode(const char* source, bool has_key) {
    if (source != nullptr && std::strcmp(source, "direct") == 0) {
        return has_key ? SpeechSourceMode::Direct : SpeechSourceMode::None;
    }
    if (source == nullptr || source[0] == '\0' || std::strcmp(source, "gateway") == 0) return SpeechSourceMode::Gateway;
    return SpeechSourceMode::None;
}

inline const char* sprite_pose(double position_ms, double hop_ms, const double* values, int count, bool mouth, bool playing) {
    if (!mouth) return "idle";
    if (!playing || values == nullptr || count <= 0 || hop_ms <= 0) return "mouth_closed";
    int index = static_cast<int>(position_ms / hop_ms);
    if (index < 0) index = 0;
    if (index >= count) index = count - 1;
    const double energy = values[index];
    if (energy > 0.18) return "mouth_open";
    if (energy > 0.06) return "mouth_half";
    return "mouth_closed";
}

} // namespace anyvia::display
