#pragma once

namespace anyvia::display {

enum class Failure {
    Network,
    RateLimited,
    Paused,
    AuthChanged,
    Resync,
    Forbidden,
    Revoked,
};

struct RecoveryAction {
    bool keep_credentials = false;
    bool clear_projection = false;
    bool re_pair = false;
    bool drop_cursor = false;
};

RecoveryAction decide_recovery(Failure failure);

}  // namespace anyvia::display
