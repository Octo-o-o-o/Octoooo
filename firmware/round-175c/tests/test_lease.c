#include "mini_protocol.h"
#include <assert.h>
int main(void) {
    mini_frame_header_t h = {.privacy_epoch = 7, .deadline_ms = 9000};
    assert(mini_frame_authorized(&h, false, 7, 8999));
    assert(!mini_frame_authorized(&h, false, 7, 9000));
    assert(!mini_frame_authorized(&h, false, 7, 9100));
    assert(!mini_frame_authorized(&h, true, 7, 8000));
    assert(!mini_frame_authorized(&h, false, 9, 8000));
    h.deadline_ms = UINT64_MAX;
    assert(!mini_frame_authorized(&h, false, 7, 8000));
    return 0;
}
