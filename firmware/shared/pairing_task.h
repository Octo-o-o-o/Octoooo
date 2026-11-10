#pragma once

#include "pairing_control.h"

/* Only the network action task calls step(). UI and WebSocket callbacks may
 * concurrently update the atomics. The operations are intentionally injected
 * so the same control flow can be checked without an ESP or live gateway. */
typedef struct {
    octo_pairing_control_t *control;
    atomic_bool *begun;
    atomic_bool *finished;
    bool stopped;
} octo_pairing_task_t;

typedef struct {
    bool (*stop)(void *context); /* true only when the socket task has stopped */
    void (*clear_projection)(void *context);
    bool (*start)(void *context);
    bool (*has_token)(void *context);
    void (*cancelled)(void *context, bool approval_saved);
    void (*cancel_failed)(void *context);
    void (*retry_failed)(void *context);
} octo_pairing_task_ops_t;

static inline void octo_pairing_task_step(octo_pairing_task_t *task,
                                           const octo_pairing_task_ops_t *ops,
                                           void *context)
{
    octo_pairing_control_t *p = task->control;
    /* The pinned WebSocket client sets its run flag inside the worker; a
     * stop between start() and BEGIN could otherwise race initialization. */
    if (atomic_load(&p->cancel_pending) &&
        (task->stopped || atomic_load(task->begun) || atomic_load(task->finished)) &&
        octo_pairing_take_cancel(p)) {
        if (!task->stopped) {
            if (!ops->stop(context)) {
                atomic_store(&p->cancel_requested, false);
                ops->cancel_failed(context);
                return;
            }
            task->stopped = true;
            ops->clear_projection(context);
        }
        ops->cancelled(context, octo_pairing_stopped(p, ops->has_token(context)));
    }
    if (!octo_pairing_take_retry(p)) return;
    if (!task->stopped) { ops->cancel_failed(context); return; }
    octo_pairing_begin_retry(p);
    if (atomic_load(&p->cancel_pending)) {
        atomic_store(&p->cancel_requested, true);
        return;
    }
    atomic_store(task->begun, false);
    atomic_store(task->finished, false);
    if (!ops->start(context)) {
        atomic_store(&p->cancel_requested, true);
        atomic_store(&p->retry_auth, false);
        if (!atomic_load(&p->cancel_pending)) ops->retry_failed(context);
        return;
    }
    task->stopped = false;
}
