#include "sync/DisplayAmbient.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <sstream>

namespace anyvia::display {
namespace {

bool allowed_name_char(unsigned char ch) {
    return std::isalnum(ch) || ch == '-' || ch == '_' || ch == '.' || ch == ' ';
}

bool media_name(const std::string& name, const char* const* suffixes, int count) {
    if (name.empty() || name[0] == '.' || name.find('/') != std::string::npos || name.size() > 160) {
        return false;
    }
    std::string lower = name;
    std::transform(lower.begin(), lower.end(), lower.begin(), [](unsigned char ch) {
        return static_cast<char>(std::tolower(ch));
    });
    for (int i = 0; i < count; ++i) {
        const std::string suffix = suffixes[i];
        if (lower.size() >= suffix.size() && lower.compare(lower.size() - suffix.size(), suffix.size(), suffix) == 0) {
            return true;
        }
    }
    return false;
}

}  // namespace

std::string idle_label(int sec) {
    if (sec == 30) return "30秒";
    if (sec == 90) return "90秒";
    if (sec == 0) return "常亮";
    return "60秒";
}

int cycle_idle(int sec) {
    int index = 1;
    for (int i = 0; i < 4; ++i) {
        if (kIdleOptions[i] == sec) {
            index = i;
            break;
        }
    }
    return kIdleOptions[(index + 1) % 4];
}

int clamp_volume(int value) {
    if (value < 0) return 0;
    if (value > kVolumeMax) return kVolumeMax;
    return value;
}

bool is_library_name(const std::string& name) {
    if (name.empty() || name[0] == '.' || name.find('/') != std::string::npos || name.size() > 80) {
        return false;
    }
    return std::all_of(name.begin(), name.end(), [](char ch) {
        return allowed_name_char(static_cast<unsigned char>(ch));
    });
}

bool is_photo_name(const std::string& name) {
    static const char* suffixes[] = {".jpg", ".jpeg", ".png", ".webp"};
    return media_name(name, suffixes, 4);
}

bool is_track_name(const std::string& name) {
    static const char* suffixes[] = {".wav", ".mp3", ".m4a", ".aac", ".ogg", ".flac"};
    return media_name(name, suffixes, 6);
}

std::string track_title(const std::string& name) {
    const auto dot = name.find_last_of('.');
    if (dot == std::string::npos || dot == 0) return name;
    return name.substr(0, dot);
}

std::string weather_word(int code) {
    if (code == 0 || code == 1) return "晴";
    if (code == 2) return "多云";
    if (code == 3) return "阴";
    if (code == 45 || code == 48) return "雾";
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "雨";
    if ((code >= 71 && code <= 77) || code == 85 || code == 86) return "雪";
    if (code >= 95 && code <= 99) return "雷";
    return "风";
}

std::string weather_text(int code, double temp) {
    if (!std::isfinite(temp)) return {};
    std::ostringstream out;
    out << weather_word(code) << ' ' << static_cast<int>(std::lround(temp)) << "度";
    return out.str();
}

std::string join_meta(const std::vector<std::string>& parts) {
    std::string out;
    for (const auto& part : parts) {
        auto begin = part.find_first_not_of(" \t\n\r");
        if (begin == std::string::npos) continue;
        auto end = part.find_last_not_of(" \t\n\r");
        const auto piece = part.substr(begin, end - begin + 1);
        if (piece.empty()) continue;
        if (!out.empty()) out += " · ";
        out += piece;
    }
    return out;
}

}  // namespace anyvia::display
