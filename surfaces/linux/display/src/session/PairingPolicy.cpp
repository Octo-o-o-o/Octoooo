#include "session/PairingPolicy.h"

#include <algorithm>

namespace anyvia::display {

PairingDecision inspect_scopes(const std::vector<std::string>& scopes) {
    const auto has = [&](const char* scope) {
        return std::find(scopes.begin(), scopes.end(), scope) != scopes.end();
    };
    PairingDecision decision;
    decision.has_reply = has("reply:create");
    decision.daily_ok = has("activity:view") && has("activity:read") && has("quota:view") && !decision.has_reply;
    return decision;
}

}  // namespace anyvia::display
