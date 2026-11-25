/* Real LVGL widget tree; only the physical display/audio/SD boundary is stubbed. */
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "../../main/octo_ui.c"

void assistant_status_bounds_check(void);
static octo_device_status_t fixture_status = {true, false, 82, true, true, -52};
void octo_device_status_copy(octo_device_status_t *out) { *out = fixture_status; }
static uint8_t pixels[1280*720*3];
_Alignas(64) static uint8_t draw[1280*720*3];
static unsigned actions[16];
static void flush(lv_display_t *d,const lv_area_t *a,uint8_t *p) {
    for(int y=a->y1;y<=a->y2;y++)for(int x=a->x1;x<=a->x2;x++){uint16_t color=((uint16_t*)p)[(y-a->y1)*(a->x2-a->x1+1)+x-a->x1];uint8_t *q=pixels+(y*1280+x)*3;q[0]=(color&31)*255/31;q[1]=((color>>5)&63)*255/63;q[2]=((color>>11)&31)*255/31;}
    lv_display_flush_ready(d);
}
lv_display_t *bsp_display_start(void) { lv_init();lv_display_t *d=lv_display_create(1280,720);lv_display_set_color_format(d,LV_COLOR_FORMAT_RGB565);lv_display_set_buffers(d,draw,NULL,sizeof(draw),LV_DISPLAY_RENDER_MODE_FULL);lv_display_set_flush_cb(d,flush);return d; }
void bsp_display_rotate(lv_display_t *d,lv_display_rotation_t r) {(void)d;(void)r;}
bool bsp_display_lock(uint32_t n){(void)n;return true;}
void bsp_display_unlock(void){}
esp_err_t bsp_display_backlight_on(void){return ESP_OK;}
bool octo_audio_is_recording(void){return false;}
esp_err_t octo_audio_start(const char *id){(void)id;return ESP_FAIL;}
void octo_audio_stop(void){}
unsigned assistant_record_starts;
esp_err_t octo_audio_start_assistant(void){++assistant_record_starts;return ESP_OK;}
void octo_audio_cancel(void){}
bool octo_audio_is_assistant(void){return false;}
static unsigned assistant_status_requests,assistant_new_conversations,assistant_cancels,assistant_confirms;
void octo_network_assistant_request_status(void){++assistant_status_requests;}
void octo_network_assistant_new_conversation(void){++assistant_new_conversations;}
void octo_network_assistant_cancel(void){++assistant_cancels;}
void octo_network_assistant_confirm(bool accept){(void)accept;++assistant_confirms;}
static bool s_stub_bgm;
void octo_bgm_on_foreground(bool v){(void)v;}
bool octo_bgm_available(void){return s_stub_bgm;}
void octo_bgm_get_status(octo_bgm_status_t *s){
    memset(s,0,sizeof(*s));
    if(!s_stub_bgm)return;
    s->playing=true;
    s->volume=36;
    strcpy(s->folder,"jazz");
    strcpy(s->track,"01-morning.wav");
    strcpy(s->status,"循环播放");
}
void octo_bgm_toggle_play(void){}
void octo_bgm_prev_folder(void){}
void octo_bgm_next_folder(void){}
void octo_bgm_volume_down(void){}
void octo_bgm_volume_up(void){}
void octo_bgm_toggle_shuffle(void){}
void octo_chime_play(void){}
bool octo_photos_available(void){return true;}
static unsigned s_photos_activated;
void octo_photos_set_active(bool a){if(a)++s_photos_activated;}
bool octo_photos_take_frame(const uint8_t **p,uint32_t *g){(void)p;(void)g;return false;}
static bool s_stub_weather_empty;
bool octo_weather_copy(char *out,size_t out_size){
    if(out==NULL||out_size==0||s_stub_weather_empty)return false;
    snprintf(out,out_size,"晴 26度");
    return true;
}
static void action(octo_ui_action_t a,const char *id,const char *text){(void)id;(void)text;actions[a]++;}
static void save(const char *dir,const char *name) {
    lv_tick_inc(1000);lv_timer_handler();lv_obj_update_layout(lv_screen_active());lv_refr_now(NULL);
    assistant_status_bounds_check();
    unsigned status_pixels = 0;
    uint8_t *background = pixels + (30*1280+1180)*3;
    for (int y=30;y<82;y++) for(int x=1182;x<1234;x++)
        if(memcmp(pixels+(y*1280+x)*3,background,3)) ++status_pixels;
    assert(status_pixels > 80);
    char path[1024];snprintf(path,sizeof(path),"%s/%s.ppm",dir,name);FILE *f=fopen(path,"wb");assert(f);fprintf(f,"P6\n1280 720\n255\n");
    for(size_t i=0;i<1280*720;i++){uint8_t rgb[3]={pixels[3*i+2],pixels[3*i+1],pixels[3*i]};fwrite(rgb,1,3,f);}assert(fclose(f)==0);
}

int octo_audio_level(void){return 23;}
bool octo_keys_take(octo_key_event_t *e){(void)e;return false;}
void octo_network_agent_catalog(void){}
static unsigned test_submissions;
void octo_network_agent_submit(const char *p,const char *r,const char *s,const char *id,const char *t){(void)p;(void)r;(void)s;(void)id;(void)t;++test_submissions;}
void octo_network_agent_retry(void){assert(!"Capture cannot retry");}
bool octo_network_agent_pending(void){return false;}
void octo_network_agent_queue(void){}
bool octo_network_agent_listen(void){return false;}
void octo_network_agent_withdraw(void){assert(!"Capture cannot withdraw");}
void octo_speech_cancel(void){}
void octo_speech_set_ui_muted(bool m){(void)m;}
void octo_speech_on_reply(void){}
void oac_uuid4(char out[OAC_ID_LEN],const uint8_t *random){(void)random;snprintf(out,OAC_ID_LEN,"00000000-0000-4000-8000-000000000001");}
extern void capture_assistant_state(int phase);

extern void assistant_interaction_checks(void);
extern void assistant_readiness_checks(void);
int main(int argc,char **argv){
    if(argc==3){
        octo_theme_toggle_console();assert(octo_ui_start(action)==ESP_OK);
        assert(s_view==OCTO_VIEW_USAGE&&!octo_assistant_ui_is_open());
        octo_ui_open_settings();
        set_status_locked("未读筛选 · 授权记录 1–6 / 6 · 已到末页",true);
        save(argv[1],"console-cold-start");
        assert(octo_theme_console()&&lv_obj_get_width(s_nav)==144&&lv_obj_get_height(s_nav)==720);
        assert(lv_obj_has_flag(lv_obj_get_child(s_page_settings,0),LV_OBJ_FLAG_USER_4));
        assert(!strcmp(lv_label_get_text(s_brand_label),"Anyvia"));
        octo_ui_open_ambient();save(argv[1],"console-cold-standby");
        assert(s_photos_activated==0);
        puts("PASS: console restored at startup, left rail bounds and headings initialized");return 0;
    }
    assert(argc==2);assert(octo_ui_start(action)==ESP_OK);
    assert(s_view==OCTO_VIEW_USAGE&&!octo_assistant_ui_is_open());
    assert(lv_obj_get_width(s_nav)==144&&lv_obj_get_height(s_nav)==720);
    assert(lv_obj_get_child_count(s_nav_tabs)==3&&lv_obj_get_height(s_nav_usage_button)>=76);
    assert(lv_obj_get_height(s_rail_voice_button)==72&&lv_obj_get_child_count(s_rail_voice_button)==0);
    assert(lv_obj_get_height(s_header_ambient)==52);
    octo_ui_set_status("网关已连接",true);
    assert(!strcmp(lv_label_get_text(s_set_gateway_val),"已连接"));
    save(argv[1],"poster-before");
    uint8_t before[64*64*3];
    for(int y=0;y<64;y++)memcpy(before+y*64*3,pixels+((y+24)*1280+1176)*3,64*3);
    static uint16_t poster[96*96];for(unsigned i=0;i<96*96;i++)poster[i]=0xf81f;
    octo_ui_presentation_poster((const uint8_t*)poster,96,96);
    save(argv[1],"poster-after");
    unsigned changed=0;
    for(int y=0;y<64;y++)for(int x=0;x<64;x++)if(memcmp(before+(y*64+x)*3,pixels+((y+24)*1280+x+1176)*3,3))++changed;
    printf("POSTER_STATUS_CHANGED_PIXELS=%u\n",changed);
    if(changed>0)return 2;
    octo_ui_presentation_poster(NULL,0,0);

    octo_ui_set_view(OCTO_VIEW_LIST);
    assert(lv_obj_has_flag(s_hero,LV_OBJ_FLAG_HIDDEN));
    save(argv[1],"06-inbox-empty");
    octo_ui_set_view(OCTO_VIEW_USAGE);

    lv_obj_send_event(s_rail_voice_button,LV_EVENT_CLICKED,NULL);
    assert(s_view==OCTO_VIEW_VOICE&&octo_assistant_ui_is_open());
    save(argv[1],"01-voice");
    capture_assistant_state(100);save(argv[1],"02-targets");
    capture_assistant_state(1);save(argv[1],"03-recording");
    capture_assistant_state(11);save(argv[1],"04-draft");
    capture_assistant_state(5);save(argv[1],"05-result");
    capture_assistant_state(6);save(argv[1],"17-confirm");
    capture_assistant_state(8);save(argv[1],"18-voice-failed");
    assistant_interaction_checks();assert(test_submissions==1);
    assistant_readiness_checks();assert(test_submissions==1);
    octo_assistant_ui_set_root(false);
    octo_ui_assistant_closed();
    assert(s_view==OCTO_VIEW_USAGE&&!octo_assistant_ui_is_open());
    octo_ui_activity_summary_t list[3]={
      {.id="00000000-0000-4000-8000-000000000001",.title="等待你确认本轮结果",.created_at="2026-10-19T12:20:00Z"},
      {.id="00000000-0000-4000-8000-000000000002",.title="项目已经完成检查",.created_at="2026-10-19T11:54:00Z"},
      {.id="00000000-0000-4000-8000-000000000003",.title="新的回复已准备好",.created_at="2026-10-19T11:36:00Z"}};
    ingest_list(list,3);render_inbox();octo_ui_set_view(OCTO_VIEW_LIST);
    assert(!lv_obj_has_flag(s_hero,LV_OBJ_FLAG_HIDDEN));
    save(argv[1],"06-attention");
    octo_ui_open_personal();save(argv[1],"07-personal-empty");
    octo_summary_t personal={.authorized=true,.count=2,.total=2};
    strcpy(personal.cases[0].label,"核对跨设备交互方案");strcpy(personal.cases[0].state,"active");personal.cases[0].revision=3;
    strcpy(personal.cases[1].label,"阅读今天的设计反馈");strcpy(personal.cases[1].state,"waiting");personal.cases[1].revision=1;
    octo_ui_personal_update(&personal);save(argv[1],"07-personal");
    set_hidden(s_personal_panel,true);
    octo_quota_snapshot_t q={.sampler_configured=true,.account_count=2,.sampler_interval_ms=60000};strcpy(q.generated_at,"2026-10-19T12:20:00Z");
    for(int i=0;i<2;i++){
      strcpy(q.accounts[i].provider,i?"Claude":"Codex");strcpy(q.accounts[i].account,i?"demo-b":"demo-a");strcpy(q.accounts[i].label,i?"日常账号":"开发账号");q.accounts[i].window_count=2;
      for(int j=0;j<2;j++){octo_quota_window_t *w=&q.accounts[i].windows[j];strcpy(w->title,j?"7 天":"5 小时");w->has_value=true;w->used_percent=(i?24:48)+j*12;strcpy(w->sampled_at,"2026-10-19T12:20:00Z");strcpy(w->reset_description,j?"3 天后重置":"2 时 18 分后重置");}
    }
    octo_ui_quota_update(&q);octo_ui_set_view(OCTO_VIEW_USAGE);
    assert(lv_obj_has_flag(s_quota_pager,LV_OBJ_FLAG_HIDDEN)&&lv_obj_get_child_count(s_quota_list)==2);
    save(argv[1],"08-usage");
    q.accounts[0].windows[0].used_percent=132;q.accounts[0].windows[1].has_value=false;q.accounts[0].windows[1].stale=true;
    octo_ui_quota_update(&q);save(argv[1],"08-usage-unknown");
    q.account_count=3;strcpy(q.accounts[2].provider,"OpenCode");strcpy(q.accounts[2].account,"demo-c");strcpy(q.accounts[2].label,"备用账号");q.accounts[2].window_count=1;
    strcpy(q.accounts[2].windows[0].title,"5 小时");q.accounts[2].windows[0].has_value=true;q.accounts[2].windows[0].used_percent=19;strcpy(q.accounts[2].windows[0].sampled_at,"2026-10-19T12:20:00Z");strcpy(q.accounts[2].windows[0].reset_description,"4 时 10 分后重置");
    octo_ui_quota_update(&q);
    assert(!lv_obj_has_flag(s_quota_pager,LV_OBJ_FLAG_HIDDEN)&&lv_obj_get_child_count(s_quota_list)==2);
    lv_obj_update_layout(s_screen);
    lv_area_t pager_area;lv_obj_get_coords(s_quota_pager,&pager_area);
    assert(pager_area.x2<1160);
    lv_obj_send_event(s_quota_next_btn,LV_EVENT_CLICKED,NULL);
    assert(s_quota_page==1&&lv_obj_get_child_count(s_quota_list)==1);
    save(argv[1],"08b-usage-page2");
    lv_obj_send_event(s_quota_prev_btn,LV_EVENT_CLICKED,NULL);
    assert(s_quota_page==0&&lv_obj_get_child_count(s_quota_list)==2);
    octo_glance_t glance={.authorized=true,.configured=true,.count=1};strcpy(glance.sources[0].tool,"codex");
    for(int i=0;i<30;i++){octo_glance_day_t *d=&glance.sources[0].days[i];snprintf(d->date,11,"2026-10-%02d",i+1);d->tokens_known=d->cost_known=true;d->tokens=(uint64_t)(i%7+1)*180000;d->usd_micro=(uint64_t)(i%9+1)*231000;}
    octo_ui_consumption_update(&glance);octo_ui_set_view(OCTO_VIEW_CONSUMPTION);save(argv[1],"09-consumption");
    octo_ui_set_view(OCTO_VIEW_SETTINGS);
    assert(lv_obj_has_flag(s_set_item[SET_ROW_PHOTOS],LV_OBJ_FLAG_HIDDEN));
    save(argv[1],"10-settings");
    octo_ui_set_view(OCTO_VIEW_LIST);
    octo_ui_show_detail(list[0].id,list[0].title,"本轮已经完成，可以查看检查结果。\n这是主机布局验证的演示内容，不是真实个人事项。",list[0].created_at);
    assert(lv_obj_has_flag(s_meta_id_row,LV_OBJ_FLAG_HIDDEN));
    assert(lv_obj_get_child_count(s_footer)==2&&lv_obj_get_height(s_read_button)==76&&lv_obj_get_height(s_voice_reply_button)==76);
    save(argv[1],"11-detail");
    lv_obj_send_event(s_voice_reply_button,LV_EVENT_CLICKED,NULL);
    assert(s_view==OCTO_VIEW_VOICE&&octo_assistant_ui_is_open());
    octo_assistant_ui_set_root(false);
    octo_ui_assistant_closed();
    assert(s_view==OCTO_VIEW_LIST&&!octo_assistant_ui_is_open());
    octo_ui_show_detail(list[0].id,list[0].title,"本轮已经完成，可以查看检查结果。\n这是主机布局验证的演示内容，不是真实个人事项。",list[0].created_at);
    enter_input_view();save(argv[1],"12-reply");
    octo_ui_set_view(OCTO_VIEW_ABOUT);save(argv[1],"13-about");
    octo_ui_show_pairing("123456","2026-10-19T15:00:00Z");save(argv[1],"14-pairing");
    assert(s_pair_state==PAIR_WAITING && !lv_obj_has_flag(s_pair_cancel,LV_OBJ_FLAG_HIDDEN));
    lv_obj_send_event(s_pair_cancel,LV_EVENT_CLICKED,NULL);
    assert(s_pair_state==PAIR_CANCELLING && actions[OCTO_UI_ACTION_PAIR_CANCEL]==1);
    octo_ui_pairing_cancelled(false);save(argv[1],"14b-pairing-cancelled");
    assert(s_pair_state==PAIR_CANCELLED && !lv_obj_has_flag(s_pair_retry,LV_OBJ_FLAG_HIDDEN));
    lv_obj_send_event(s_pair_retry,LV_EVENT_CLICKED,NULL);
    assert(s_pair_state==PAIR_WAITING && actions[OCTO_UI_ACTION_PAIR_RETRY]==1);
    octo_ui_pairing_cancel_failed();
    assert(s_pair_state==PAIR_WAITING && s_pair_cancel_error);
    octo_ui_pairing_success();octo_ui_show_list(list,3);save(argv[1],"14c-pairing-success");
    assert(s_view==OCTO_VIEW_PAIRING && s_pair_state==PAIR_SUCCESS);
    octo_ui_set_status("连接中断",false);
    assert(!strcmp(lv_label_get_text(s_set_gateway_val),"等待重连"));
    assert(s_pair_state==PAIR_WAITING && !s_pair_has_code);
    octo_ui_pairing_success();
    lv_obj_send_event(s_pair_done,LV_EVENT_CLICKED,NULL);
    assert(s_view==coerce_view(OCTO_VIEW_USAGE) && actions[OCTO_UI_ACTION_PAIR_ACK]==1);
    puts("PASS: pairing wait, cancel, retry and explicit success confirmation");
    /* 62:38 Horizontal Braun Desk Chronometer, unsynced <2025 guard, E1/E2/E5, direct Inbox tap & Active-Work Hold. */
    octo_theme_start();
    while(octo_theme_skin()!=OCTO_SKIN_NIGHT){octo_theme_cycle_skin();}
    apply_theme();
    octo_ui_set_status("网关已连接",true);
    octo_ui_show_list(list,3);
    octo_ui_set_view(OCTO_VIEW_SETTINGS);

    /* Unsynced RTC (<2025) guard: "--:--" + "等待校时". */
    s_test_time_override=100;
    show_screensaver();
    save(argv[1],"15a-ambient-unsynced");
    assert(s_photos_activated==0);
    assert(!strcmp(s_saver_clock_str,"--:--"));
    assert(!strcmp(lv_label_get_text(s_ambient_date),"等待校时"));
    for(int d=0;d<4;d++){
        assert(lv_obj_has_flag(s_ambient_digits[d],LV_OBJ_FLAG_HIDDEN));
        assert(!lv_obj_has_flag(s_ambient_dashes[d],LV_OBJ_FLAG_HIDDEN));
    }

    /* Synced RTC (>=2025): 2026-11-16 22:00 UTC+8 + E2 waiting presence cue. */
    s_test_time_override=1794837600;
    refresh_timepiece(true);
    refresh_saver_badge();
    save(argv[1],"15-ambient");
    assert(!strcmp(s_saver_clock_str,"22:00"));
    for(int d=0;d<4;d++){
        assert(!lv_obj_has_flag(s_ambient_digits[d],LV_OBJ_FLAG_HIDDEN));
        assert(lv_obj_has_flag(s_ambient_dashes[d],LV_OBJ_FLAG_HIDDEN));
    }
    assert(!strcmp(lv_label_get_text(s_ambient_date),"11月16日 周一 · 晴 26度"));
    /* E2: waiting item in list[0] -> copper dot + "等待你确认 · 1", zero private title leaked. */
    assert(!lv_obj_has_flag(s_saver_badge_dot,LV_OBJ_FLAG_HIDDEN));
    assert(!strcmp(lv_label_get_text(s_saver_badge_label),"等待你确认 · 1"));
    assert(strstr(lv_label_get_text(s_saver_badge_label),"本轮结果")==NULL);

    /* Empty weather omits separator cleanly without dangling " · ". */
    s_stub_weather_empty=true;
    refresh_timepiece(true);
    assert(!strcmp(lv_label_get_text(s_ambient_date),"11月16日 周一"));
    assert(strstr(lv_label_get_text(s_ambient_date),"·")==NULL);
    s_stub_weather_empty=false;
    refresh_timepiece(true);

    /* 62:38 Horizontal geometry, #262321 OctoDesk warm charcoal canvas, top-right (1209,56) clear, >=68% negative space. */
    lv_obj_update_layout(s_screen);
    assert((lv_color_to_u32(lv_obj_get_style_bg_color(s_saver,LV_PART_MAIN))&0xffffff)==0x262321);
    assert(lv_obj_has_flag(s_saver_usage,LV_OBJ_FLAG_HIDDEN));
    assert(lv_obj_has_flag(s_saver_nowplaying,LV_OBJ_FLAG_HIDDEN));
    lv_area_t left_zone,div_zone,right_zone,date_zone,badge_zone;
    lv_obj_get_coords(s_timepiece,&left_zone);
    lv_obj_get_coords(s_saver_divider,&div_zone);
    lv_obj_get_coords(s_saver_right,&right_zone);
    lv_obj_get_coords(s_ambient_date,&date_zone);
    lv_obj_get_coords(s_saver_badge,&badge_zone);
    assert(left_zone.x1>=76&&left_zone.x2<=760&&left_zone.y1>120);
    assert(div_zone.x1==780&&lv_obj_get_width(s_saver_divider)==2);
    assert(right_zone.x1>=800&&right_zone.x2<=1180&&right_zone.y1>120);
    assert(date_zone.x1>=800&&date_zone.x2<=1180&&date_zone.y1>120);
    assert(badge_zone.x1>=800&&badge_zone.x2<=1180&&lv_obj_get_height(s_saver_badge)>=64);
    unsigned bg_match=0,left_ink=0,right_ink=0;
    const uint8_t *bg_ref=pixels+(10*1280+10)*3;
    for(int y=0;y<720;y++){
        for(int x=0;x<1280;x++){
            const uint8_t *px=pixels+(y*1280+x)*3;
            if(!memcmp(px,bg_ref,3))++bg_match;
            else if(x>=76&&x<=760&&y>=280&&y<=440)++left_ink;
            else if(x>=800&&x<=1180&&y>=280&&y<=440)++right_ink;
        }
    }
    assert(bg_match*100 >= 1280*720*68);
    assert(left_ink>1500 && right_ink>400);

    /* E1 unread (no waiting items): "2 项待查看". */
    ingest_list(&list[1],2);
    assert(!lv_obj_has_flag(s_saver_badge_dot,LV_OBJ_FLAG_HIDDEN));
    assert(!strcmp(lv_label_get_text(s_saver_badge_label),"2 项待查看"));

    /* Direct tap on s_saver_badge jumps straight from standby (over Settings) to OCTO_VIEW_LIST ("事项")! */
    assert(s_saver_shown && s_last_root_view==OCTO_VIEW_SETTINGS);
    lv_obj_send_event(s_saver_badge,LV_EVENT_CLICKED,NULL);
    assert(!s_saver_shown && lv_obj_has_flag(s_saver,LV_OBJ_FLAG_HIDDEN) && s_view==OCTO_VIEW_LIST);
    save(argv[1],"15-ambient-navigation");

    /* Quiet state ("Anyvia · 安静") & blank tap wakes to s_last_root_view. */
    ingest_list(NULL,0);
    octo_ui_set_view(OCTO_VIEW_SETTINGS);
    show_screensaver();
    assert(lv_obj_has_flag(s_saver_badge_dot,LV_OBJ_FLAG_HIDDEN));
    assert(!strcmp(lv_label_get_text(s_saver_badge_label),"Anyvia · 安静"));
    lv_obj_send_event(s_saver,LV_EVENT_CLICKED,NULL);
    assert(!s_saver_shown && s_view==OCTO_VIEW_SETTINGS);

    /* E5 paired disconnect ("等待重连", 0ms zero unread leaked) & revocation ("Anyvia", cache wiped). */
    ingest_list(list,3);
    show_screensaver();
    octo_ui_set_status("连接中断",false);
    assert(lv_obj_has_flag(s_saver_badge_dot,LV_OBJ_FLAG_HIDDEN));
    assert(!strcmp(lv_label_get_text(s_saver_badge_label),"等待重连"));
    octo_ui_set_authenticated(false,false);
    assert(s_cache_count==0 && lv_obj_has_flag(s_saver_badge_dot,LV_OBJ_FLAG_HIDDEN));
    assert(!strcmp(lv_label_get_text(s_saver_badge_label),"Anyvia"));
    /* Unpaired standby wake routes to pairing when pairing code is active. */
    hide_screensaver();
    octo_ui_show_pairing("654321","2026-11-16T15:00:00Z");
    show_screensaver();
    lv_obj_send_event(s_saver,LV_EVENT_CLICKED,NULL);
    assert(!s_saver_shown && s_view==OCTO_VIEW_PAIRING);
    /* Active-Work Hold: pairing in progress never auto-enters screensaver. */
    for(int t=0;t<120;t++)clock_timer(NULL);
    assert(!s_saver_shown && s_view==OCTO_VIEW_PAIRING);

    /* Restore authenticated session + list. */
    octo_ui_pairing_success();
    lv_obj_send_event(s_pair_done,LV_EVENT_CLICKED,NULL);
    octo_ui_set_status("网关已连接",true);
    ingest_list(list,3);

    /* Layout editor remains functional when explicitly opened. */
    octo_ui_open_ambient_editor();save(argv[1],"16-ambient-editor");
    unsigned clock_pixels=0;for(int y=200;y<350;y++)for(int x=400;x<900;x++)if(memcmp(pixels+3*(y*1280+x),pixels+3*(200*1280+400),3))++clock_pixels;
    assert(clock_pixels>1000);
    hide_screensaver();

    /* Active-Work Hold: Voice assistant open (ready/recording/draft/confirm) never auto-sleeps. */
    octo_ui_open_voice();
    const int hold_phases[]={0,1,11,6};
    for(unsigned hp=0;hp<sizeof(hold_phases)/sizeof(hold_phases[0]);hp++){
        capture_assistant_state(hold_phases[hp]);
        for(int t=0;t<120;t++)clock_timer(NULL);
        assert(!s_saver_shown && s_view==OCTO_VIEW_VOICE);
    }
    capture_assistant_state(0);show_screensaver();
    for(int refresh=0;refresh<3;refresh++){
        capture_assistant_state(0);
        assert(lv_obj_get_index(s_nav)<lv_obj_get_index(s_saver));
    }
    save(argv[1],"22-ambient-after-voice-refresh");
    lv_obj_send_event(s_saver_badge,LV_EVENT_CLICKED,NULL);save(argv[1],"23-ambient-tap-visible");
    assert(!s_saver_shown && s_view==OCTO_VIEW_LIST);
    show_screensaver();capture_assistant_state(0);
    assert(lv_obj_get_index(s_nav)<lv_obj_get_index(s_saver));
    save(argv[1],"24-ambient-tap-hidden");
    hide_screensaver();octo_ui_focus_navigation(true);
    assert(!lv_obj_has_flag(s_nav,LV_OBJ_FLAG_HIDDEN)&&lv_obj_get_index(s_nav)>lv_obj_get_index(s_saver));
    puts("PASS: 62:38 horizontal chronometer, <2025 guard, E1/E2/E5 presence, direct Inbox tap & Active-Work Hold");
    for(int skin=0;skin<3;skin++){
        octo_theme_cycle_skin();apply_theme();
        assert(lv_color_eq(lv_obj_get_style_text_color(lv_obj_get_child(s_page_settings,0),0),COLOR_INK));
        octo_ui_open_voice();capture_assistant_state(11);
        char theme_name[40];snprintf(theme_name,sizeof(theme_name),"19-keyboard-theme-%d",skin);save(argv[1],theme_name);
    }
    octo_ui_set_console(true);assert(octo_theme_console());assert(lv_obj_get_style_radius(s_header_ambient,0)==0);
    const octo_view_t console_views[]={OCTO_VIEW_LIST,OCTO_VIEW_USAGE,OCTO_VIEW_CONSUMPTION,OCTO_VIEW_SETTINGS,OCTO_VIEW_ABOUT};
    const char *console_names[]={"console-reminders","console-usage","console-consumption","console-settings","console-about"};
    for(int i=0;i<5;i++){octo_ui_set_view(console_views[i]);save(argv[1],console_names[i]);}
    octo_ui_open_personal();save(argv[1],"console-personal");octo_ui_open_voice();
    const int phases[]={0,100,1,11,5,6,8};const char *phase_names[]={"console-voice","console-picker","console-recording","console-draft","console-result","console-confirm","console-failed"};
    for(int i=0;i<7;i++){capture_assistant_state(phases[i]);save(argv[1],phase_names[i]);}
    capture_assistant_state(0);show_screensaver();save(argv[1],"console-standby");lv_obj_send_event(s_saver,LV_EVENT_CLICKED,NULL);save(argv[1],"console-navigation");
    octo_ui_open_ambient_editor();save(argv[1],"console-editor");hide_screensaver();
    for(int skin=0;skin<3;skin++){octo_theme_cycle_skin();apply_theme();octo_ui_open_settings();char name[64];snprintf(name,sizeof(name),"console-palette-%d",skin);save(argv[1],name);}
    octo_ui_set_console(false);assert(!octo_theme_console());octo_ui_open_settings();save(argv[1],"simple-restored");
    octo_theme_cycle_font_step();octo_theme_cycle_font_step();octo_theme_cycle_font_step();apply_font_step_live();
    octo_ui_open_settings();save(argv[1],"20-settings-largest");octo_ui_open_voice();capture_assistant_state(5);save(argv[1],"21-result-largest");
    
    const octo_device_status_t variants[] = {
        {true,false,100,true,true,-52}, {true,false,20,true,true,-62},
        {true,false,10,true,true,-80}, {true,false,0,true,false,0},
        {true,true,64,true,true,-52}, {false,false,0,true,false,0},
        {false,false,0,false,false,0}
    };
    const char *variant_names[] = {"full", "low", "critical", "empty-offline", "charging", "no-battery-offline", "unknown"};
    for(int style=0;style<2;style++) {
        octo_ui_set_console(style);
        for(int skin=0;skin<3;skin++) {
            for(unsigned v=0;v<sizeof(variants)/sizeof(variants[0]);v++) {
                fixture_status=variants[v];
                octo_ui_open_settings();
                char name[80];snprintf(name,sizeof(name),"status-%d-%d-%s",style,skin,variant_names[v]);
                save(argv[1],name);
            }
            octo_theme_cycle_skin();apply_theme();
        }
    }
    fixture_status=(octo_device_status_t){true,false,82,true,true,-52};
    octo_ui_open_settings();save(argv[1],"final-header");
    lv_obj_update_layout(s_screen);
    lv_area_t rail_area,button_area;
    lv_obj_get_coords(s_nav,&rail_area);lv_obj_get_coords(s_header_ambient,&button_area);
    assert(rail_area.x1==0&&rail_area.x2==143&&button_area.x2<144);
    octo_ui_set_view(OCTO_VIEW_ABOUT);
    lv_obj_update_layout(s_screen);
    lv_area_t status_area,clock_area;
    lv_obj_get_coords(s_status,&status_area);lv_obj_get_coords(s_header_time,&clock_area);
    assert(status_area.x2 < clock_area.x1 && clock_area.x2 < 1160);
    puts("PASS: fusion glyph visible across all page snapshots, state/skin/style matrix and header/rail bounds");
    assert(!actions[OCTO_UI_ACTION_READ]&&!actions[OCTO_UI_ACTION_DISMISS]);
    puts("PASS: actual production LVGL trees; synthetic host fixtures; no network or device actions.");
    return 0;
}


