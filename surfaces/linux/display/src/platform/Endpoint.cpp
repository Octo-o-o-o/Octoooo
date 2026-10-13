#include "platform/Endpoint.h"

#include <cctype>
#include <sstream>

namespace anyvia::display {
namespace {

bool parse_ipv4(std::string_view host, int out[4]) {
    int part = 0;
    int value = 0;
    bool digit = false;
    for (size_t i = 0; i <= host.size(); ++i) {
        if (i < host.size() && std::isdigit(static_cast<unsigned char>(host[i]))) {
            value = value * 10 + (host[i] - '0');
            if (value > 255) return false;
            digit = true;
            continue;
        }
        if (!digit || part >= 4) return false;
        out[part++] = value;
        value = 0;
        digit = false;
        if (i == host.size()) return part == 4;
        if (host[i] != '.') return false;
    }
    return false;
}

bool is_rfc1918(std::string_view host) {
    int oct[4] = {0, 0, 0, 0};
    if (!parse_ipv4(host, oct)) return false;
    if (oct[0] == 10) return true;
    if (oct[0] == 172 && oct[1] >= 16 && oct[1] <= 31) return true;
    return oct[0] == 192 && oct[1] == 168;
}

bool looks_hostname(std::string_view host) {
    if (host.empty() || host.front() == '.' || host.back() == '.') return false;
    bool letter = false;
    for (char c : host) {
        const auto u = static_cast<unsigned char>(c);
        if (std::isalpha(u)) letter = true;
        else if (!std::isdigit(u) && c != '.' && c != '-') return false;
    }
    return letter;
}

}  // namespace

std::string Endpoint::ws_url() const {
    const char* ws = scheme == "https" ? "wss" : "ws";
    std::ostringstream out;
    out << ws << "://" << host << ":" << port << "/ws";
    return out.str();
}

std::optional<Endpoint> parse_endpoint(std::string_view text, EndpointError* err) {
    const auto fail = [&](EndpointError code) -> std::optional<Endpoint> {
        if (err) *err = code;
        return std::nullopt;
    };
    if (text.empty()) return fail(EndpointError::empty);
    if (text.find('@') != std::string_view::npos) return fail(EndpointError::has_userinfo);
    if (text.find('?') != std::string_view::npos) return fail(EndpointError::has_query);
    if (text.find('#') != std::string_view::npos) return fail(EndpointError::has_fragment);
    const auto sep = text.find("://");
    if (sep == std::string_view::npos) return fail(EndpointError::bad_scheme);
    const auto scheme = std::string(text.substr(0, sep));
    if (scheme != "http" && scheme != "https") return fail(EndpointError::bad_scheme);
    auto rest = text.substr(sep + 3);
    std::string path;
    const auto slash = rest.find('/');
    if (slash != std::string_view::npos) {
        path = std::string(rest.substr(slash));
        rest = rest.substr(0, slash);
    }
    if (!path.empty() && path != "/") return fail(EndpointError::bad_path);
    if (rest.empty()) return fail(EndpointError::bad_host);
    std::string host;
    int port = scheme == "https" ? 443 : 80;
    const auto colon = rest.rfind(':');
    if (colon != std::string_view::npos) {
        host = std::string(rest.substr(0, colon));
        const auto port_text = rest.substr(colon + 1);
        if (port_text.empty()) return fail(EndpointError::bad_port);
        int value = 0;
        for (char c : port_text) {
            if (!std::isdigit(static_cast<unsigned char>(c))) return fail(EndpointError::bad_port);
            value = value * 10 + (c - '0');
            if (value > 65535) return fail(EndpointError::bad_port);
        }
        if (value < 1) return fail(EndpointError::bad_port);
        port = value;
    } else {
        host = std::string(rest);
    }
    if (host.empty()) return fail(EndpointError::bad_host);
    if (scheme == "http") {
        if (!is_rfc1918(host)) return fail(EndpointError::not_rfc1918);
    } else if (!looks_hostname(host)) {
        int oct[4] = {0, 0, 0, 0};
        if (!parse_ipv4(host, oct)) return fail(EndpointError::bad_host);
    }
    if (err) *err = EndpointError::empty;
    return Endpoint{scheme, host, port};
}

}  // namespace anyvia::display
