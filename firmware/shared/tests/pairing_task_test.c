#include <assert.h>
#include <stdio.h>
#include "../pairing_task.h"

typedef struct {
    octo_pairing_control_t *control;
    unsigned stops, clears, starts, cancelled, cancel_failed, retry_failed;
    bool stop_ok, start_ok, token, saved_at_cancel, approve_during_stop, cancel_during_start;
} fake_t;

static bool stop(void *ctx)
{
    fake_t *f = ctx; ++f->stops;
    if (f->approve_during_stop) { f->token = true; octo_pairing_save_receipt(f->control); }
    return f->stop_ok;
}
static void clear(void *ctx) { ++((fake_t *)ctx)->clears; }
static bool start(void *ctx)
{
    fake_t *f = ctx; ++f->starts;
    if (f->cancel_during_start) octo_pairing_request_cancel(f->control);
    return f->start_ok;
}
static bool has_token(void *ctx) { return ((fake_t *)ctx)->token; }
static void cancelled(void *ctx, bool saved) { fake_t *f = ctx; ++f->cancelled; f->saved_at_cancel = saved; }
static void cancel_failed(void *ctx) { ++((fake_t *)ctx)->cancel_failed; }
static void retry_failed(void *ctx) { ++((fake_t *)ctx)->retry_failed; }
static const octo_pairing_task_ops_t ops = {
    stop, clear, start, has_token, cancelled, cancel_failed, retry_failed,
};

int main(void)
{
    octo_pairing_control_t p = {0};
    atomic_bool begun = false, finished = false;
    octo_pairing_task_t task = { &p, &begun, &finished, false };
    fake_t f = { .control = &p, .stop_ok = true, .start_ok = true, .approve_during_stop = true };

    octo_pairing_request_cancel(&p);
    octo_pairing_task_step(&task, &ops, &f);
    assert(f.stops == 0 && atomic_load(&p.cancel_pending)); /* worker not started yet */
    atomic_store(&begun, true);
    octo_pairing_task_step(&task, &ops, &f);
    assert(task.stopped && f.stops == 1 && f.clears == 1 && f.cancelled == 1 && f.saved_at_cancel);
    assert(!octo_pairing_authenticated(&p));

    f.start_ok = false; octo_pairing_request_retry(&p);
    octo_pairing_task_step(&task, &ops, &f);
    assert(task.stopped && f.retry_failed == 1 && atomic_load(&p.cancel_requested));

    f.start_ok = true; f.cancel_during_start = true; octo_pairing_request_retry(&p);
    octo_pairing_task_step(&task, &ops, &f);
    assert(!task.stopped && atomic_load(&p.cancel_pending));
    octo_pairing_task_step(&task, &ops, &f);
    assert(f.stops == 1); /* do not stop a worker before its BEGIN */
    atomic_store(&begun, true); f.approve_during_stop = false;
    octo_pairing_task_step(&task, &ops, &f);
    assert(task.stopped && f.stops == 2 && f.cancelled == 2 && f.saved_at_cancel);

    f.cancel_during_start = false; octo_pairing_request_retry(&p);
    octo_pairing_task_step(&task, &ops, &f);
    assert(!task.stopped && octo_pairing_authenticated(&p));
    octo_pairing_acknowledge(&p);
    assert(!octo_pairing_authenticated(&p));
    atomic_store(&begun, true); f.stop_ok = false; octo_pairing_request_cancel(&p);
    octo_pairing_task_step(&task, &ops, &f);
    assert(!task.stopped && f.cancel_failed == 1 && !atomic_load(&p.cancel_requested));
    puts("PASS: task start/stop, approval race, failed retry and cancellation during startup");
    return 0;
}
