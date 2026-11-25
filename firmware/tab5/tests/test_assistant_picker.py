"""Exercise the production picker callback and the captured project data layout."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest

class PickerTests(unittest.TestCase):
    def test_catalog_refresh_preserves_identity_and_revision_not_index(self):
        root=Path(__file__).resolve().parents[1]
        source=(root/'main/octo_assistant_ui.c').read_text(encoding='utf8')
        start=source.index('void octo_assistant_ui_catalog(')
        function=source[start:source.index('\n}\n',start)+3]
        header=(root/'main/octo_assistant_ui.h').read_text(encoding='utf8')
        start=header.index('typedef struct {')
        end=header.index('} octo_agent_session_t;')+len('} octo_agent_session_t;')
        structure=header[start:end]
        harness=r'''
#include <assert.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#define OCTO_AGENT_PROJECT_MAX 8
#define OCTO_AGENT_SESSION_MAX 8
enum { A_READY,A_SUBMITTING };
static bool s_open=true,s_target_chosen,s_catalog_loaded,s_picker_open;
static int s_target=-1,s_phase_id=A_READY;
static unsigned s_project_count,s_session_count;
static char s_project_session[40],caption[80],s_catalog_error[160];
static void *s_target_btn,*s_support;
static bool bsp_display_lock(int n){(void)n;return true;}
static void bsp_display_unlock(void){}
static bool can_cancel_round(void){return false;}
static void copy_text(char *d,size_t n,const char *s){snprintf(d,n,"%s",s);}
static void lv_label_set_text(void *p,const char *s){(void)p;(void)s;}
static void button_text(void *p,const char *s){(void)p;copy_text(caption,sizeof(caption),s);}
static void show_picker(void){}
static void set_phase(int phase,const char *detail){(void)detail;s_phase_id=phase;}
'''
        globals=r'''
static octo_agent_project_t s_projects[8];
static octo_agent_session_t s_sessions[8];
static const char *target_label(void){return !s_target_chosen?"choose":s_target<0?"general":(unsigned)s_target<s_project_count?s_projects[s_target].name:s_sessions[s_target-s_project_count].title;}
'''
        cases=r'''
int main(void){
    octo_agent_project_t first[2]={ {.id="alpha",.name="Alpha",.revision="revision-A"},{.id="beta",.name="Beta",.revision="revision-B"} };
    octo_agent_session_t sessions[2]={ {.id="session-A",.title="Session A"},{.id="session-B",.title="Session B"} };
    octo_assistant_ui_catalog(first,2,sessions,2,NULL);
    assert(s_catalog_loaded && !s_target_chosen && !strcmp(caption,"choose"));
    s_target=0;s_target_chosen=true;
    octo_agent_project_t reordered[2]={first[1],first[0]};
    octo_assistant_ui_catalog(reordered,2,sessions,2,NULL);
    assert(s_target_chosen && s_target==1 && !strcmp(caption,"Alpha"));
    octo_assistant_ui_catalog(reordered,2,sessions,2,NULL);
    assert(s_target_chosen && s_target==1);
    strcpy(reordered[1].revision,"changed");
    octo_assistant_ui_catalog(reordered,2,sessions,2,NULL);
    assert(!s_target_chosen && s_target==-1);
    s_target=3;s_target_chosen=true;
    octo_agent_session_t reversed[2]={sessions[1],sessions[0]};
    octo_assistant_ui_catalog(reordered,1,reversed,2,NULL);
    assert(s_target_chosen && s_target==1 && !strcmp(caption,"Session B"));
    s_target=-1;s_target_chosen=true;
    octo_assistant_ui_catalog(first,2,sessions,2,NULL);
    assert(s_target_chosen && s_target==-1 && !strcmp(caption,"general"));
    return 0;
}
'''
        with tempfile.TemporaryDirectory() as tmp:
            c=Path(tmp)/'catalog.c';exe=Path(tmp)/'catalog'
            c.write_text(harness+structure+globals+function+cases)
            subprocess.run([os.environ.get('CC','cc'),'-std=c11','-Wall','-Wextra','-Werror','-fsanitize=address,undefined',str(c),'-o',str(exe)],check=True)
            subprocess.run([str(exe)],check=True)

    def test_touch_selection_restores_picker_and_full_fingerprint(self):
        root=Path(__file__).resolve().parents[1]
        source=(root/'main/octo_assistant_ui.c').read_text(encoding='utf8')
        start=source.index('static void picker_row_event(')
        callback=source[start:source.index('\n}\n',start)+3]
        header=(root/'main/octo_assistant_ui.h').read_text(encoding='utf8')
        end=header.index('} octo_agent_project_t;')+len('} octo_agent_project_t;')
        structure=header[header.rfind('typedef struct {',0,end):end]
        harness=r'''
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
typedef int lv_event_t;
static int picker, target;
static void *s_picker=&picker, *s_target_btn=&target;
static bool s_picker_open=true, picker_hidden=false, target_hidden=true,allow_selection=true;
static int layouts;
static void apply_layout(void){assert(!s_picker_open);++layouts;}
static intptr_t lv_event_get_user_data(lv_event_t *event) { return *event; }
static bool picker_select(int index) { assert(index==2);if(!allow_selection)return false;target_hidden=true;return true; }
static void hidden(void *object,bool value) { if(object==s_picker)picker_hidden=value;else if(object==s_target_btn)target_hidden=value; }
'''
        cases=r'''
int main(void) {
    lv_event_t event=2;picker_row_event(&event);
    assert(!s_picker_open && picker_hidden && !target_hidden && layouts==1);
    s_picker_open=true;picker_hidden=false;target_hidden=true;allow_selection=false;
    picker_row_event(&event);assert(s_picker_open&&!picker_hidden&&target_hidden);
    const char *revision="e0ea32d203dc10e7c651ba2532fe9e28356aaade9dfcaf63f5a88d8a65235390";
    octo_agent_project_t catalog={0},captured={0};
    snprintf(catalog.revision,sizeof(catalog.revision),"%s",revision);
    captured=catalog;memset(&catalog,0,sizeof(catalog));
    assert(!strcmp(captured.revision,revision));
    return 0;
}
'''
        with tempfile.TemporaryDirectory() as tmp:
            c=Path(tmp)/'picker.c';exe=Path(tmp)/'picker'
            c.write_text(harness+structure+callback+cases)
            subprocess.run([os.environ.get('CC','cc'),'-std=c11','-Wall','-Wextra','-Werror','-fsanitize=address,undefined',str(c),'-o',str(exe)],check=True)
            subprocess.run([str(exe)],check=True)

if __name__=='__main__':unittest.main()
