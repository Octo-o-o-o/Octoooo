#pragma once

#include <string>
#include <vector>

namespace anyvia::display {

struct PairingDecision {
    bool daily_ok = false;
    bool has_reply = false;
};

PairingDecision inspect_scopes(const std::vector<std::string>& scopes);

}  // namespace anyvia::display
