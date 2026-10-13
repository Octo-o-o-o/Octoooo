#include "session/Credentials.h"

#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>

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

void write_private(const std::filesystem::path& file, const std::string& body) {
    std::filesystem::create_directories(file.parent_path());
    const auto tmp = file.string() + ".tmp";
    const int fd = ::open(tmp.c_str(), O_WRONLY | O_CREAT | O_TRUNC, S_IRUSR | S_IWUSR);
    if (fd < 0) throw std::runtime_error("credentials temp open failed");
    const auto wrote = ::write(fd, body.data(), body.size());
    ::fchmod(fd, S_IRUSR | S_IWUSR);
    ::close(fd);
    if (wrote != static_cast<ssize_t>(body.size())) {
        ::unlink(tmp.c_str());
        throw std::runtime_error("credentials temp write failed");
    }
    std::filesystem::rename(tmp, file);
    ::chmod(file.c_str(), S_IRUSR | S_IWUSR);
}

}  // namespace

std::optional<Credentials> load_credentials(const std::filesystem::path& file) {
    if (!std::filesystem::exists(file)) return std::nullopt;
    std::ifstream in(file);
    std::ostringstream buf;
    buf << in.rdbuf();
    Credentials creds;
    creds.endpoint = json_string(buf.str(), "endpoint");
    creds.device_id = json_string(buf.str(), "device_id");
    creds.token = json_string(buf.str(), "token");
    if (creds.endpoint.empty() || creds.device_id.empty() || creds.token.empty()) return std::nullopt;
    return creds;
}

void save_credentials(const std::filesystem::path& file, const Credentials& creds) {
    if (creds.endpoint.find('"') != std::string::npos || creds.device_id.find('"') != std::string::npos ||
        creds.token.find('"') != std::string::npos) {
        throw std::runtime_error("credentials contain quotes");
    }
    std::ostringstream json;
    json << "{\"endpoint\":\"" << creds.endpoint << "\",\"device_id\":\"" << creds.device_id
         << "\",\"token\":\"" << creds.token << "\"}\n";
    write_private(file, json.str());
}

void clear_credentials(const std::filesystem::path& file) {
    std::error_code err;
    std::filesystem::remove(file, err);
}

}  // namespace anyvia::display
