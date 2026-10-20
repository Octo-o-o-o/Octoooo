"""Exercise production HTTP status/catalog handling, including stale connection epochs."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest


class ReadinessTests(unittest.TestCase):
    def test_http_failures_never_become_verified_empty_catalogs(self):
        source = (Path(__file__).resolve().parents[1] / 'main/octo_network.c').read_text(encoding='utf-8')
        functions = []
        for signature in ['static void assistant_request_status(void)\n{', 'static void agent_fetch_catalog(void)\n{']:
            start = source.index(signature)
            functions.append(source[start:source.index('\n}\n', start) + 3])
        harness = r'''
#include <assert.h>
#include <stdbool.h>
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#define OCTO_AGENT_PROJECT_MAX 8
#define OCTO_AGENT_SESSION_MAX 8
#define OCTO_AUDIO_MAX_DURATION_MS 180000
#define portMAX_DELAY 0
#define ESP_LOGI(...) ((void)0)
#define ESP_LOGW(...) ((void)0)
typedef struct { bool object, arrays; } cJSON;
typedef struct { char id[40],name[56],provider[24],revision[80]; } octo_agent_project_t;
typedef struct { char id[40],title[80]; } octo_agent_session_t;
static struct { struct { bool received,stt_configured,voice_input; } status; bool status_pending; char status_request_id[37]; } s_assistant;
static int s_assistant_event,s_assistant_mutex,s_projection_mutex;
static bool s_authenticated;
static atomic_uint s_agent_epoch;
static cJSON response,array={.arrays=true};
static int http_status,invalidations,unavailable,catalogs,status_events;
static bool change_epoch;
static void new_uuid_v4(char out[37]){strcpy(out,"00000000-0000-4000-8000-000000000001");}
static void xSemaphoreTake(int lock,int wait){(void)lock;(void)wait;}
static void xSemaphoreGive(int lock){(void)lock;}
static int oac_build_status(void *client,char *out,size_t size,const char *id,unsigned duration,bool streaming){
 (void)client;(void)out;(void)size;(void)duration;(void)streaming;
 strcpy(s_assistant.status_request_id,id);s_assistant.status_pending=true;return 1;
}
static cJSON *agent_http_json(bool post,const char *path,const char *body,int *status){
 (void)post;(void)path;(void)body;*status=http_status;if(change_epoch)atomic_fetch_add(&s_agent_epoch,1);return &response;
}
static bool cJSON_IsObject(const cJSON *json){return json&&json->object;}
static bool cJSON_IsArray(const cJSON *json){return json&&json->arrays;}
static cJSON *cJSON_GetObjectItemCaseSensitive(const cJSON *json,const char *key){(void)key;return json&&json->arrays?&array:NULL;}
static void *cJSON_AddStringToObject(cJSON *json,const char *key,const char *value){(void)key;(void)value;return json;}
static bool oac_handle_message(void *client,const cJSON *json,void *event){(void)client;(void)json;(void)event;s_assistant.status.received=true;return true;}
static void cJSON_Delete(cJSON *json){(void)json;}
static void clear_projection_locked(bool disconnected){assert(disconnected);s_authenticated=false;invalidations++;atomic_fetch_add(&s_agent_epoch,1);}
static void octo_assistant_ui_status_unavailable(const char *message){assert(message&&message[0]);unavailable++;}
static void octo_ui_set_status(const char *message,bool online){assert(message&&message[0]&&!online);}
static void octo_assistant_ui_event(const void *event,const void *status){(void)event;(void)status;status_events++;}
static void octo_assistant_ui_catalog(const octo_agent_project_t *projects,unsigned pc,const octo_agent_session_t *sessions,unsigned sc,const char *note){
 assert(pc==0&&sc==0);if(projects&&sessions){assert(!note);catalogs++;}else{assert(note&&note[0]);unavailable++;}
}
static const char *json_string(const cJSON *json,const char *key){(void)json;(void)key;return NULL;}
static void copy_json_string(char *out,size_t size,const cJSON *json,const char *key){(void)json;(void)key;if(size)out[0]=0;}
#define cJSON_ArrayForEach(element,list) for((element)=NULL;(element)!=NULL;(element)=NULL)
static void reset(int status,bool object,bool arrays){
 http_status=status;response=(cJSON){object,arrays};s_authenticated=true;change_epoch=false;
 invalidations=unavailable=catalogs=status_events=0;s_assistant.status.received=true;
}
'''
        cases = r'''
int main(void){
 for(int i=0;i<2;i++){
   reset(i?403:401,true,false);assistant_request_status();assert(invalidations==1&&!s_authenticated&&status_events==0&&unavailable==1);
   reset(i?403:401,true,false);agent_fetch_catalog();assert(invalidations==1&&!s_authenticated&&catalogs==0);
 }
 for(int i=0;i<3;i++){
   reset(i==0?0:i==1?500:200,i!=0,false);agent_fetch_catalog();assert(catalogs==0&&unavailable==1&&invalidations==0);
 }
 reset(0,false,false);assistant_request_status();assert(!s_assistant.status.received&&!s_assistant.status_pending&&unavailable==1);
 reset(200,true,true);assistant_request_status();assert(status_events==1&&unavailable==0);
 reset(200,true,true);agent_fetch_catalog();assert(catalogs==1&&unavailable==0);
 reset(200,true,true);change_epoch=true;agent_fetch_catalog();assert(catalogs==0&&unavailable==0&&invalidations==0);
 reset(200,true,true);change_epoch=true;assistant_request_status();assert(status_events==0&&unavailable==0&&invalidations==0);
 puts("PASS: HTTP 401/403 invalidate before audio, transport/invalid payload stay unknown, verified empty is distinct, stale epochs ignored");return 0;
}
'''
        with tempfile.TemporaryDirectory(prefix='anyvia-readiness-') as temporary:
            unit = Path(temporary) / 'readiness.c'
            binary = Path(temporary) / 'readiness'
            unit.write_text(harness + '\n'.join(functions) + cases, encoding='utf-8')
            subprocess.run([os.environ.get('CC', 'cc'), '-std=c11', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', str(unit), '-o', str(binary)], check=True, timeout=30)
            subprocess.run([str(binary)], check=True, timeout=10)


if __name__ == '__main__':
    unittest.main()
