#pragma once

#include <optional>
#include <string>
#include <string_view>

namespace anyvia::display {

enum class EndpointError {
    empty,
    bad_scheme,
    bad_host,
    not_rfc1918,
    has_userinfo,
    has_query,
    has_fragment,
    bad_path,
    bad_port,
};

struct Endpoint {
    std::string scheme;
    std::string host;
    int port = 0;
    std::string ws_url() const;
};

std::optional<Endpoint> parse_endpoint(std::string_view text, EndpointError* err = nullptr);

}  // namespace anyvia::display
