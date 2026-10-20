#include "session/AmbientPrefs.h"

#include "audio/HitlChime.h"
#include "ui/StandbyMotion.h"

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cctype>
#include <fstream>
#include <sstream>
#include <stdexcept>

namespace anyvia::display {
namespace {

std::string json_string(const std::string& json, const char* key) {
    const std::string needle = std::string("\"") + key + "\":\"";
    const auto start = json.find(needle);
    if (start == std::string::npos) return {};
    const auto from = start + needle.size();
    const auto end = json.find('"', from);
    if (end == std::string::npos) return {};
    return json.substr(from, end - from);
}

int json_int(const std::string& json, const char* key, int fallback) {
    const std::string needle = std::string("\"") + key + "\":";
    const auto start = json.find(needle);
    if (start == std::string::npos) return fallback;
    auto from = start + needle.size();
    while (from < json.size() && (json[from] == ' ' || json[from] == '\t')) from += 1;
    if (from >= json.size()) return fallback;
    bool neg = json[from] == '-';
    if (neg) from += 1;
    if (from >= json.size() || !std::isdigit(static_cast<unsigned char>(json[from]))) return fallback;
    int value = 0;
    while (from < json.size() && std::isdigit(static_cast<unsigned char>(json[from]))) {
        value = value * 10 + (json[from] - '0');
        from += 1;
    }
    return neg ? -value : value;
}

bool json_bool(const std::string& json, const char* key, bool fallback) {
    const std::string needle = std::string("\"") + key + "\":";
    const auto start = json.find(needle);
    if (start == std::string::npos) return fallback;
    const auto from = start + needle.size();
    if (json.compare(from, 4, "true") == 0) return true;
    if (json.compare(from, 5, "false") == 0) return false;
    return fallback;
}

std::vector<std::string> json_string_list(const std::string& json, const char* key) {
    const std::string needle = std::string("\"") + key + "\":[";
    const auto start = json.find(needle);
    if (start == std::string::npos) return {};
    auto cursor = start + needle.size();
    std::vector<std::string> out;
    while (cursor < json.size()) {
        while (cursor < json.size() &&
               (json[cursor] == ' ' || json[cursor] == '\t' || json[cursor] == '\n' || json[cursor] == '\r')) {
            cursor += 1;
        }
        if (cursor >= json.size() || json[cursor] == ']') break;
        if (json[cursor] != '"') break;
        const auto end = json.find('"', cursor + 1);
        if (end == std::string::npos) break;
        out.push_back(json.substr(cursor + 1, end - cursor - 1));
        cursor = end + 1;
        while (cursor < json.size() &&
               (json[cursor] == ' ' || json[cursor] == '\t' || json[cursor] == '\n' || json[cursor] == '\r')) {
            cursor += 1;
        }
        if (cursor < json.size() && json[cursor] == ',') {
            cursor += 1;
            continue;
        }
        break;
    }
    return out;
}

void write_string_list(std::ostringstream& json, const char* key, const std::vector<std::string>& items) {
    json << ",\"" << key << "\":[";
    bool first = true;
    for (const auto& item : items) {
        if (item.find('"') != std::string::npos) continue;
        if (!first) json << ",";
        first = false;
        json << "\"" << item << "\"";
    }
    json << "]";
}

void write_private(const std::filesystem::path& file, const std::string& body) {
    std::filesystem::create_directories(file.parent_path());
    const auto tmp = file.string() + ".tmp";
    const int fd = ::open(tmp.c_str(), O_WRONLY | O_CREAT | O_TRUNC, S_IRUSR | S_IWUSR);
    if (fd < 0) throw std::runtime_error("prefs temp open failed");
    const auto wrote = ::write(fd, body.data(), body.size());
    ::fchmod(fd, S_IRUSR | S_IWUSR);
    ::close(fd);
    if (wrote != static_cast<ssize_t>(body.size())) {
        ::unlink(tmp.c_str());
        throw std::runtime_error("prefs temp write failed");
    }
    std::filesystem::rename(tmp, file);
    ::chmod(file.c_str(), S_IRUSR | S_IWUSR);
}

}  // namespace

AmbientPrefs load_ambient_prefs(const std::filesystem::path& file) {
    AmbientPrefs prefs;
    if (!std::filesystem::exists(file)) return prefs;
    std::ifstream in(file);
    std::ostringstream buf;
    buf << in.rdbuf();
    const auto json = buf.str();
    prefs.skin = skin_from_id(json_string(json, "skin"));
    prefs.style = json_string(json,"style")=="console"?"console":"simple";
    prefs.idle_sec = json_int(json, "idle_sec", kIdleDefault);
    bool known_idle = false;
    for (int option : kIdleOptions) {
        if (option == prefs.idle_sec) known_idle = true;
    }
    if (!known_idle) prefs.idle_sec = kIdleDefault;
    prefs.photos = json_bool(json, "photos", true);
    prefs.wake_chime = json_bool(json, "wake_chime", true);
    const auto chime = json_string(json, "hitl_chime");
    prefs.hitl_chime = hitl_chime_known(chime) ? chime : "bell";
    prefs.volume = clamp_volume(json_int(json, "volume", kVolumeDefault));
    const auto folder = json_string(json, "folder");
    prefs.folder = folder.empty() ? kFilterAll : folder;
    prefs.shuffle = json_bool(json, "shuffle", false);
    prefs.want_play = json_bool(json, "want_play", false);
    prefs.minimal = json_bool(json, "minimal", false);
    if (json.find("\"motion\":") == std::string::npos) {
        // 旧配置没有 motion 字段：按照片开关推导预设，保持升级前行为。
        prefs.motion = prefs.photos ? "photos" : "none";
    } else {
        prefs.motion = motion_id(motion_from_id(json_string(json, "motion")));
    }
    const int font_step = json_int(json, "font_step", 0);
    prefs.font_step = font_step >= -1 && font_step <= 3 ? font_step : 0;
    prefs.page_order = json_string_list(json, "page_order");
    prefs.page_hidden = json_string_list(json, "page_hidden");
    return prefs;
}

void save_ambient_prefs(const std::filesystem::path& file, const AmbientPrefs& prefs) {
    if (prefs.folder.find('"') != std::string::npos || !hitl_chime_known(prefs.hitl_chime)) {
        throw std::runtime_error("prefs field invalid");
    }
    std::ostringstream json;
    json << "{\"style\":\"" << (prefs.style=="console"?"console":"simple") << "\",\"skin\":\"" << skin_id(prefs.skin) << "\",\"idle_sec\":" << prefs.idle_sec
         << ",\"photos\":" << (prefs.photos ? "true" : "false")
         << ",\"wake_chime\":" << (prefs.wake_chime ? "true" : "false")
         << ",\"hitl_chime\":\"" << prefs.hitl_chime << "\""
         << ",\"volume\":" << clamp_volume(prefs.volume)
         << ",\"folder\":\"" << prefs.folder << "\",\"shuffle\":" << (prefs.shuffle ? "true" : "false")
         << ",\"want_play\":" << (prefs.want_play ? "true" : "false")
         << ",\"minimal\":" << (prefs.minimal ? "true" : "false")
         << ",\"motion\":\"" << motion_id(motion_from_id(prefs.motion)) << "\""
         << ",\"font_step\":" << prefs.font_step;
    write_string_list(json, "page_order", prefs.page_order);
    write_string_list(json, "page_hidden", prefs.page_hidden);
    json << "}\n";
    write_private(file, json.str());
}

}  // namespace anyvia::display
