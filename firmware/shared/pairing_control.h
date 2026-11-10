#pragma once

#include <stdbool.h>
#include <stdatomic.h>

/* Shared between the UI, WebSocket callback and network action task. A saved
 * approval is never erased by cancellation. Socket stop/start must occur on
 * the action task, not on the WebSocket callback or LVGL thread. */
typedef struct {
    atomic_bool cancel_requested;
    atomic_bool cancel_pending;
    atomic_bool retry_requested;
    atomic_bool receipt_saved;
    atomic_bool retry_auth;
    atomic_bool confirmation_pending;
} octo_pairing_control_t;

static inline void octo_pairing_request_cancel(octo_pairing_control_t *p)
{
    atomic_store(&p->retry_requested, false);
    atomic_store(&p->cancel_requested, true);
    atomic_store(&p->cancel_pending, true);
}

static inline bool octo_pairing_take_cancel(octo_pairing_control_t *p)
{
    return atomic_exchange(&p->cancel_pending, false);
}

static inline void octo_pairing_request_retry(octo_pairing_control_t *p)
{
    atomic_store(&p->retry_requested, true);
}

static inline bool octo_pairing_take_retry(octo_pairing_control_t *p)
{
    return atomic_exchange(&p->retry_requested, false);
}

static inline void octo_pairing_begin_retry(octo_pairing_control_t *p)
{
    atomic_store(&p->retry_auth, true);
    atomic_store(&p->cancel_requested, false);
}

static inline void octo_pairing_save_receipt(octo_pairing_control_t *p)
{
    atomic_store(&p->receipt_saved, true);
}

static inline bool octo_pairing_authenticated(octo_pairing_control_t *p)
{
    if (atomic_load(&p->cancel_requested)) return false;
    const bool receipt = atomic_exchange(&p->receipt_saved, false);
    const bool retry = atomic_exchange(&p->retry_auth, false);
    const bool show = receipt || retry || atomic_load(&p->confirmation_pending);
    if (show) atomic_store(&p->confirmation_pending, true);
    return show;
}

/* Call only after the socket task has stopped, so an in-flight receipt can no
 * longer race with this snapshot. A concurrent gateway approval may still
 * exist remotely even when no local receipt arrived. */
static inline bool octo_pairing_stopped(octo_pairing_control_t *p, bool has_saved_token)
{
    const bool receipt = atomic_exchange(&p->receipt_saved, false);
    const bool confirmation = atomic_exchange(&p->confirmation_pending, false);
    atomic_store(&p->retry_auth, false);
    return receipt || confirmation || has_saved_token;
}

static inline void octo_pairing_acknowledge(octo_pairing_control_t *p)
{
    atomic_store(&p->confirmation_pending, false);
}
