#pragma once

#include <string>
#include <vector>

namespace anyvia::display {

struct HitlChime {
    const char* id;
    const char* label;
};

inline constexpr HitlChime kHitlChimes[] = {
    {"bell", "清铃"},
    {"drop", "水滴"},
    {"knock", "轻敲"},
    {"off", "关"},
};

bool hitl_chime_known(const std::string& id);
const char* hitl_chime_label(const std::string& id);
std::string cycle_hitl_chime(const std::string& id);
std::vector<unsigned char> synth_hitl_wav(const std::string& id);

}  // namespace anyvia::display
