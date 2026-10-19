"""Compile the real network error handler to check business errors versus auth revocation."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest


class ErrorAuthenticationTest(unittest.TestCase):
    def test_only_authentication_failures_clear_connection(self):
        source = (Path(__file__).resolve().parents[1] / 'main/octo_network.c').read_text()
        start = source.index('static void handle_server_error(')
        handler = source[start:source.index('\nstatic void handle_message_locked(', start)]
        harness = r'''
#include <assert.h>
#include <stdbool.h>
#include <string.h>
#include <stddef.h>
typedef struct { const char *code, *error; } cJSON;
static bool s_authenticated, displayed_connected, voice_error;
static unsigned invalidations, cancellations, publications;
static int s_voice, s_voice_mutex;
static struct { int kind; char code[8]; } s_voice_event;
#define OAC_EVENT_FAILED 2
#define portMAX_DELAY 0
#define TAG "test"
#define ESP_LOGW(...) ((void)0)
#define ESP_LOGE(...) ((void)0)
static const char *json_string(const cJSON *m,const char *key) { return !strcmp(key,"code")?m->code:m->error; }
static void invalidate_projection(void) { s_authenticated=false; ++invalidations; }
static void xSemaphoreTake(int mutex,int delay) { (void)mutex;(void)delay; }
static void xSemaphoreGive(int mutex) { (void)mutex; }
static bool oac_handle_error(int *client,const char *error,void *event) { (void)client;(void)error;(void)event;return voice_error; }
static void voice_cancel_stream(void) { ++cancellations; }
static void voice_publish(void) { ++publications; }
static void octo_ui_set_status(const char *text,bool connected) { assert(text&&text[0]);displayed_connected=connected; }
#define strlcpy test_strlcpy
static size_t test_strlcpy(char *dest,const char *src,size_t size) { size_t n=strlen(src);if(size){size_t k=n<size?n:size-1;memcpy(dest,src,k);dest[k]=0;}return n; }
'''
        cases = r'''
static void check(const char *code,const char *error,bool connected,bool expected) {
 s_authenticated=connected; displayed_connected=!expected; invalidations=0;
 cJSON message={code,error}; handle_server_error(&message);
 assert(s_authenticated==expected && displayed_connected==expected);
 assert((invalidations>0)==(connected&&!expected));
}
int main(void) {
 check(NULL,"设备入口仅支持查询与读态",true,true);
 check("unavailable","语音识别服务未配置",true,true);
 check("authorization_changed","授权已变化",true,false);
 check("device_revoked","设备已撤销",true,false);
 check("auth_failed","认证拒绝",true,false);
 check(NULL,"设备认证失败",true,false);
 check(NULL,"普通业务错误",false,false);
 voice_error=true; s_voice_event.kind=OAC_EVENT_FAILED;
 check(NULL,"当前语音请求失败",true,true);
 assert(cancellations==1 && publications==1);
 return 0;
}
'''
        with tempfile.TemporaryDirectory(prefix='passport-auth-') as directory:
            path = Path(directory) / 'check.c'
            path.write_text(harness + handler + cases)
            binary = Path(directory) / 'check'
            subprocess.run([os.environ.get('CC', 'cc'), '-std=c11', '-Wall', '-Wextra', '-Werror',
                            '-fsanitize=address,undefined', str(path), '-o', str(binary)], check=True)
            subprocess.run([str(binary)], check=True)


if __name__ == '__main__':
    unittest.main()
