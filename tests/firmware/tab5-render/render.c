/* Real LVGL widget tree; only the physical display/audio/SD boundary is stubbed. */
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "../../../firmware/tab5/main/octo_ui.c"
static uint8_t pixels[1280*720*3], draw[1280*720*3];
static unsigned actions[16];
static void flush(lv_display_t *d,const lv_area_t *a,uint8_t *p) {
    for(int y=a->y1;y<=a->y2;y++) memcpy(pixels+(y*1280+a->x1)*3,p+(y-a->y1)*(a->x2-a->x1+1)*3,(a->x2-a->x1+1)*3);
    lv_display_flush_ready(d);
}
lv_display_t *bsp_display_start(void) { lv_init();lv_display_t *d=lv_display_create(1280,720);lv_display_set_color_format(d,LV_COLOR_FORMAT_RGB888);lv_display_set_buffers(d,draw,NULL,sizeof(draw),LV_DISPLAY_RENDER_MODE_FULL);lv_display_set_flush_cb(d,flush);return d; }
void bsp_display_rotate(lv_display_t *d,lv_display_rotation_t r) {(void)d;(void)r;}
bool bsp_display_lock(uint32_t n){(void)n;return true;}
void bsp_display_unlock(void){}
esp_err_t bsp_display_backlight_on(void){return ESP_OK;}
bool octo_audio_is_recording(void){return false;}
esp_err_t octo_audio_start(const char *id){(void)id;return ESP_FAIL;}
void octo_audio_stop(void){}
void octo_bgm_on_foreground(bool v){(void)v;}
bool octo_bgm_available(void){return false;}
void octo_bgm_get_status(octo_bgm_status_t *s){memset(s,0,sizeof(*s));}
void octo_bgm_toggle_play(void){}
void octo_bgm_prev_folder(void){}
void octo_bgm_next_folder(void){}
void octo_bgm_volume_down(void){}
void octo_bgm_volume_up(void){}
void octo_chime_play(void){}
bool octo_photos_available(void){return false;}
void octo_photos_set_active(bool a){(void)a;}
bool octo_photos_take_frame(const uint8_t **p,uint32_t *g){(void)p;(void)g;return false;}
static void action(octo_ui_action_t a,const char *id,const char *text){(void)id;(void)text;actions[a]++;}
static void save(const char *dir,const char *name) {
    lv_obj_update_layout(lv_screen_active());lv_refr_now(NULL);
    char path[1024];snprintf(path,sizeof(path),"%s/%s.ppm",dir,name);FILE *f=fopen(path,"wb");assert(f);fprintf(f,"P6\n1280 720\n255\n");
    for(size_t i=0;i<1280*720;i++){uint8_t rgb[3]={pixels[3*i+2],pixels[3*i+1],pixels[3*i]};fwrite(rgb,1,3,f);}assert(fclose(f)==0);
}
int main(int argc,char **argv){
    assert(argc==2);assert(octo_ui_start(action)==ESP_OK);
    char name[40];octo_quota_window_t naming={.window_minutes=10080};quota_window_name(&naming,name,sizeof(name));assert(strcmp(name,"7 天")==0);
    strcpy(naming.title,"5h");naming.window_minutes=0;quota_window_name(&naming,name,sizeof(name));assert(strcmp(name,"5h")==0);
    octo_ui_show_pairing("123456","2026-09-13T06:00:00Z");save(argv[1],"pairing");
    octo_ui_set_status("授权记录 1–16 / 100 · 当前页",true);
    char ids[16][40];octo_ui_activity_summary_t list[16];for(int i=0;i<16;i++){snprintf(ids[i],sizeof(ids[i]),"00000000-0000-4000-8000-%012d",i+1);list[i]=(octo_ui_activity_summary_t){.id=ids[i],.title="合成事项等待查看",.created_at="2026-09-13T04:20:00Z"};}
    octo_ui_return_to_list(list,16);lv_obj_send_event(s_nav_inbox_button,LV_EVENT_CLICKED,NULL);save(argv[1],"page-16");
    octo_ui_observation_t observations[2]={ {.text="来源观察 · 空闲 · 2026-09-13T04:20:00Z"}, {.text="订阅用量 · Codex 5h · 132%"} };
    octo_ui_show_history_page(NULL,0);octo_ui_observations_update(observations,2);save(argv[1],"observations");
    octo_quota_snapshot_t q={.sampler_configured=true,.account_count=1};strcpy(q.generated_at,"2026-09-13T04:20:00Z");strcpy(q.accounts[0].provider,"Codex");strcpy(q.accounts[0].account,"fixture-account");strcpy(q.accounts[0].label,"合成账号");q.accounts[0].window_count=2;
    strcpy(q.accounts[0].windows[0].title,"5 小时");q.accounts[0].windows[0].has_value=true;q.accounts[0].windows[0].used_percent=132;strcpy(q.accounts[0].windows[0].sampled_at,"2026-09-13T04:20:00Z");
    strcpy(q.accounts[0].windows[1].title,"7 天");q.accounts[0].windows[1].stale=true;
    octo_ui_quota_update(&q);lv_obj_send_event(s_nav_usage_button,LV_EVENT_CLICKED,NULL);save(argv[1],"usage-132-unknown");
    octo_ui_show_detail(list[0].id,"合成事项等待查看","打开详情不会自动已读，来源任务状态保持不变。",list[0].created_at);save(argv[1],"detail");
    assert(actions[OCTO_UI_ACTION_READ]==0 && actions[OCTO_UI_ACTION_DISMISS]==0);
    lv_obj_send_event(s_read_button,LV_EVENT_CLICKED,NULL);assert(actions[OCTO_UI_ACTION_READ]==1);
    octo_ui_restore_action(OCTO_UI_ACTION_READ,"合成确认");
    lv_obj_send_event(s_dismiss_button,LV_EVENT_CLICKED,NULL);assert(actions[OCTO_UI_ACTION_DISMISS]==1);
    octo_ui_show_empty();octo_ui_observations_update(NULL,0);memset(&q,0,sizeof(q));octo_ui_quota_update(&q);octo_ui_set_status("授权失效 · 内容已清除",false);save(argv[1],"revoked");
    puts("PASS: real LVGL layouts; no automatic read/dismiss; hardware stubs only");lv_deinit();return 0;
}
