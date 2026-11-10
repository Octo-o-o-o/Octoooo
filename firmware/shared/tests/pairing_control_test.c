#include <assert.h>
#include <stdio.h>
#include "../pairing_control.h"

int main(void)
{
    octo_pairing_control_t p = {0};
    assert(!octo_pairing_authenticated(&p)); /* Ordinary reconnect is not a new pairing. */
    octo_pairing_save_receipt(&p);
    assert(octo_pairing_authenticated(&p));
    assert(octo_pairing_authenticated(&p)); /* Reconnect retains an unacknowledged success. */
    octo_pairing_acknowledge(&p);
    assert(!octo_pairing_authenticated(&p));

    octo_pairing_request_cancel(&p);
    assert(octo_pairing_take_cancel(&p) && !octo_pairing_take_cancel(&p));
    octo_pairing_save_receipt(&p); /* Approval arrived as cancellation began. */
    assert(!octo_pairing_authenticated(&p));
    octo_pairing_request_retry(&p);
    octo_pairing_request_cancel(&p); /* A new cancellation supersedes a queued retry. */
    assert(!octo_pairing_take_retry(&p) && octo_pairing_take_cancel(&p));
    assert(octo_pairing_stopped(&p, false)); /* Preserve and disclose the saved approval. */
    octo_pairing_request_retry(&p);
    assert(octo_pairing_take_retry(&p) && !octo_pairing_take_retry(&p));
    octo_pairing_begin_retry(&p);
    assert(octo_pairing_authenticated(&p));
    octo_pairing_acknowledge(&p);
    assert(!octo_pairing_authenticated(&p));
    puts("PASS: pairing cancellation, approval race, reconnect and acknowledgement");
    return 0;
}
