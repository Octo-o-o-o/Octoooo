#include "identity/Identity.h"

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

#include <cctype>
#include <cstdio>
#include <fstream>
#include <random>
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

std::string random_uuid() {
    std::random_device rd;
    std::uniform_int_distribution<int> dist(0, 255);
    unsigned char bytes[16];
    for (auto& byte : bytes) byte = static_cast<unsigned char>(dist(rd));
    bytes[6] = static_cast<unsigned char>((bytes[6] & 0x0f) | 0x40);
    bytes[8] = static_cast<unsigned char>((bytes[8] & 0x3f) | 0x80);
    char out[37];
    std::snprintf(
        out,
        sizeof(out),
        "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]);
    return out;
}

void write_private(const std::filesystem::path& file, const std::string& body) {
    std::filesystem::create_directories(file.parent_path());
    const auto tmp = file.string() + ".tmp";
    const int fd = ::open(tmp.c_str(), O_WRONLY | O_CREAT | O_TRUNC, S_IRUSR | S_IWUSR);
    if (fd < 0) throw std::runtime_error("identity temp open failed");
    const auto wrote = ::write(fd, body.data(), body.size());
    ::fchmod(fd, S_IRUSR | S_IWUSR);
    ::close(fd);
    if (wrote != static_cast<ssize_t>(body.size())) {
        ::unlink(tmp.c_str());
        throw std::runtime_error("identity temp write failed");
    }
    std::filesystem::rename(tmp, file);
    ::chmod(file.c_str(), S_IRUSR | S_IWUSR);
}

}  // namespace

bool is_display_id(std::string_view id) {
    constexpr std::string_view prefix = "display-";
    if (id.size() != prefix.size() + 36 || id.substr(0, prefix.size()) != prefix) return false;
    const auto uuid = id.substr(prefix.size());
    for (size_t i = 0; i < uuid.size(); ++i) {
        const char c = uuid[i];
        if (i == 8 || i == 13 || i == 18 || i == 23) {
            if (c != '-') return false;
        } else if (!std::isxdigit(static_cast<unsigned char>(c))) {
            return false;
        }
    }
    return true;
}

Identity load_or_create_identity(const std::filesystem::path& file) {
    if (std::filesystem::exists(file)) {
        std::ifstream in(file);
        std::ostringstream buf;
        buf << in.rdbuf();
        Identity identity;
        identity.device_id = json_string(buf.str(), "device_id");
        const auto label = json_string(buf.str(), "label");
        if (!label.empty()) identity.label = label;
        if (!is_display_id(identity.device_id)) throw std::runtime_error("stored identity is not display-*");
        return identity;
    }
    Identity identity;
    identity.device_id = "display-" + random_uuid();
    std::ostringstream json;
    json << "{\"device_id\":\"" << identity.device_id
         << "\",\"label\":\"" << identity.label
         << "\",\"form_factor\":\"" << identity.form_factor
         << "\",\"occasion\":\"" << identity.occasion
         << "\",\"mobility\":\"" << identity.mobility
         << "\",\"presentation_cap\":\"" << identity.presentation_cap
         << "\",\"auth_class\":\"" << identity.auth_class << "\"}\n";
    write_private(file, json.str());
    return identity;
}

}  // namespace anyvia::display
