#include "session/Recovery.h"

namespace anyvia::display {

RecoveryAction decide_recovery(Failure failure) {
    switch (failure) {
        case Failure::Network:
            return RecoveryAction{true, true, false, false};
        case Failure::RateLimited:
            return RecoveryAction{true, false, false, false};
        case Failure::Paused:
            return RecoveryAction{true, true, false, false};
        case Failure::AuthChanged:
            return RecoveryAction{true, true, false, true};
        case Failure::Resync:
            return RecoveryAction{true, false, false, true};
        case Failure::Forbidden:
            return RecoveryAction{true, false, false, false};
        case Failure::Revoked:
            return RecoveryAction{false, true, true, true};
    }
    return RecoveryAction{};
}

}  // namespace anyvia::display
