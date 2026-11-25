"""Compile the production invalidation function with deterministic UI/queue seams."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest


class InvalidationTests(unittest.TestCase):
    def test_idle_disconnect_and_interrupted_rounds(self):
        source = (Path(__file__).resolve().parents[1] / 'main/octo_assistant_ui.c').read_text(encoding='utf-8')
        start = source.index('void octo_assistant_ui_invalidate(void)')
        end = source.index('\n}\n', start) + 3
        function = source[start:end]
        harness = r'''
#include <assert.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>
enum { A_READY, A_RECORDING, A_DRAFT, A_SUBMITTING, A_FAILED };
static void *s_panel = (void *)1, *s_reply, *s_transcript, *s_draft, *s_target_btn;
static bool s_open, s_round_cancelled, s_target_chosen, s_catalog_loaded, s_pending_live, pending, s_picker_open,s_appending;
static void show_picker(void){}
static int s_phase_id, s_target, s_project_count, s_session_count, stopped;
static char s_projects[64], s_sessions[64], s_record_project[64], s_record_session[40], s_project_session[40];
static struct { bool received; } s_status;
static char s_status_error[160],s_catalog_error[160];
static void copy_text(char *out,size_t size,const char *value){snprintf(out,size,"%s",value);}
static const char *detail;
static bool bsp_display_lock(int timeout) { (void)timeout; return true; }
static void bsp_display_unlock(void) {}
static void stop_queue_poll(void) { ++stopped; }
static void lv_label_set_text(void *object, const char *text) { (void)object; assert(text[0] == 0); }
static void lv_textarea_set_text(void *object, const char *text) { (void)object; assert(text[0] == 0); }
static void button_text(void *object, const char *text) { (void)object; assert(text[0] != 0); }
static bool octo_network_agent_pending(void) { return pending; }
static void set_phase(int phase, const char *message) { s_phase_id = phase; detail = message; }
'''
        cases = r'''
static void run_case(bool open, int phase, bool has_pending, int expected) {
    s_open = open; s_phase_id = phase; pending = has_pending; s_appending = true;
    s_target = 3; s_target_chosen = s_catalog_loaded = true;
    s_status.received=true;
    s_project_count = s_session_count = 2;
    memset(s_projects, 1, sizeof(s_projects)); memset(s_sessions, 1, sizeof(s_sessions));
    memset(s_record_project, 1, sizeof(s_record_project));
    strcpy(s_record_session, "private"); strcpy(s_project_session, "private");
    int before = stopped;
    octo_assistant_ui_invalidate();
    assert(stopped == before + 1 && !s_appending);
    assert(s_phase_id == expected);
    assert(s_pending_live == has_pending && pending == has_pending);
    assert(s_round_cancelled == (open && phase != A_READY));
    assert(s_target == -1 && !s_target_chosen && !s_catalog_loaded);
    assert(!s_status.received&&s_status_error[0]);
    assert(s_project_count == 0 && s_session_count == 0);
    for (size_t i = 0; i < sizeof(s_projects); ++i) assert(!s_projects[i] && !s_sessions[i] && !s_record_project[i]);
    assert(!s_record_session[0] && !s_project_session[0]);
    assert((detail != NULL) == (expected == A_FAILED));
}
int main(void) {
    run_case(true, A_READY, false, A_READY);
    run_case(false, A_READY, false, A_READY);
    run_case(true, A_RECORDING, false, A_FAILED);
    run_case(true, A_DRAFT, false, A_FAILED);
    run_case(true, A_SUBMITTING, false, A_FAILED);
    run_case(true, A_READY, true, A_FAILED);
    run_case(false, A_READY, true, A_FAILED);
    return 0;
}
'''
        with tempfile.TemporaryDirectory(prefix='anyvia-invalidation-') as temporary:
            directory = Path(temporary)
            unit = directory / 'invalidation.c'
            binary = directory / 'invalidation'
            unit.write_text(harness + function + cases, encoding='utf-8')
            subprocess.run([os.environ.get('CC', 'cc'), '-std=c11', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', str(unit), '-o', str(binary)], check=True, timeout=30)
            subprocess.run([str(binary)], check=True, timeout=10)


if __name__ == '__main__':
    unittest.main()
