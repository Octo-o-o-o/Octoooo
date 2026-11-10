#include <assert.h>
#include <stdlib.h>
#include <math.h>
#include "../main/octo_ui.c"
#include "../main/octo_adpcm.h"
static unsigned char queue_data[8][sizeof(passport_key_t)];
static size_t qread, qwrite;
QueueHandle_t xQueueCreate(size_t count, size_t size) { assert(count == 8 && size == sizeof(passport_key_t)); return queue_data; }
int xQueueSend(QueueHandle_t q, const void *item, int timeout) { (void)q; (void)timeout; assert(qwrite-qread<8); memcpy(queue_data[qwrite++%8],item,sizeof(passport_key_t));return pdTRUE; }
int xQueueReceive(QueueHandle_t q, void *item, int timeout) { (void)q;(void)timeout; if(qread==qwrite) return 0;memcpy(item,queue_data[qread++%8],sizeof(passport_key_t));return pdTRUE; }
esp_err_t bsp_display_init(void) { return ESP_OK; }
static void flush(lv_display_t *display, const lv_area_t *area, uint8_t *pixels) { (void)area;(void)pixels;lv_display_flush_ready(display); }
lv_display_t *bsp_lvgl_init(void) { lv_init(); lv_display_t *d=lv_display_create(240,320);static uint8_t buffer[240*20*2];lv_display_set_buffers(d,buffer,NULL,sizeof(buffer),LV_DISPLAY_RENDER_MODE_PARTIAL);lv_display_set_flush_cb(d,flush); return d; }
bool bsp_lvgl_lock(int timeout) { (void)timeout; return true; }
void bsp_lvgl_unlock(void) {}
static uint8_t observed_backlight;
void bsp_display_backlight(uint8_t percent) { observed_backlight = percent; }
esp_err_t bsp_button_init(bsp_btn_cb_t cb, void *ctx) { (void)cb;(void)ctx;return ESP_OK; }
static unsigned sound_plays, sound_stops, sound_completed;
static bool sound_running;
bool octo_sound_is_playing(void) { return sound_running; }
uint32_t octo_sound_completed(void) { return sound_completed; }
void octo_sound_play(void) { ++sound_plays; }
void octo_sound_stop(void) { ++sound_stops; sound_running=false; }
static int mic_test_level;
void octo_sound_mic_start(void) {mic_test_level=0;}
void octo_sound_mic_stop(void) {}
int octo_sound_mic_level(void) {return mic_test_level;}
/* 网络层替身：只记录 UI 发出的请求，事件由测试按真实协议阶段注入（仅自动化）。 */
static unsigned voice_starts, voice_releases, voice_cancels, voice_confirms, voice_status_requests;
static bool voice_start_ok = true, last_new_conversation, last_confirm_accept;
bool octo_voice_start(bool fresh) { ++voice_starts; last_new_conversation = fresh; return voice_start_ok; }
void octo_voice_release(void) { ++voice_releases; }
void octo_voice_cancel(void) { ++voice_cancels; }
void octo_voice_confirm(bool accept) { ++voice_confirms; last_confirm_accept = accept; }
void octo_voice_request_status(void) { ++voice_status_requests; }
static bool speech_ui_muted;
static unsigned speech_cancels, result_listens;
void passport_speech_cancel(void) { ++speech_cancels; }
void passport_speech_set_ui_muted(bool muted) { speech_ui_muted = muted; }
static unsigned agent_submits, agent_retries;
static bool agent_pending;
static char submitted_draft[OAC_TEXT_MAX], submitted_session[40];
void octo_voice_agent_catalog(void) {}
void octo_voice_agent_queue(void) {}
bool octo_voice_agent_listen(void) { ++result_listens; return true; }
void octo_voice_agent_retry(void) { ++agent_retries; }
bool octo_voice_agent_pending(void) { return agent_pending; }
void octo_voice_agent_submit(const char *project, const char *revision, const char *session, const char *text) {
 (void)revision; assert((project && project[0]) != (session && session[0]));
 ++agent_submits; agent_pending=true;
 snprintf(submitted_draft,sizeof(submitted_draft),"%s",text);
 snprintf(submitted_session,sizeof(submitted_session),"%s",session ? session : "");
}
static oac_status_t voice_ready = { .received = true, .supported = true, .stt_configured = true, .voice_input = true,
                                    .assistant_query = true, .activity_actions = true, .audio_compatible = true };
static const char *const LONG_REPLY =
 "当前有 3 项任务正在进行：\n1. 来源任务 · Claude Code · 3 分钟前\n2. 来源任务 · Codex · 刚刚\n3. 来源任务 · Claude Code · 12 分钟前\n"
 "另有 1 项最后一次观测是进行中，但观测已过期，现在无法确认：\n4. 来源任务 · Codex · 2 小时前\n"
 "还有 2 项在等你处理，可以说“需要我处理的任务”。\n查询范围：本设备已授权的来源任务观测，共 9 个任务。\n"
 "另有 58 条未读事项（事项不是任务，可以说“查看未读事项”）。";
static int submitted, last_action;
static unsigned personal_reads;
static unsigned pair_actions[3];
static void action(octo_ui_action_t a, const char *id, const char *text) { (void)text;if(a==OCTO_UI_ACTION_PERSONAL_REFRESH){assert(id==NULL);++personal_reads;return;}if(a>=OCTO_UI_ACTION_PAIR_CANCEL&&a<=OCTO_UI_ACTION_PAIR_ACK){assert(id==NULL);++pair_actions[a-OCTO_UI_ACTION_PAIR_CANCEL];return;}assert(id&&strlen(id)==36);last_action=a;++submitted; }
static void press(bsp_btn_t button, bsp_btn_ev_t event) { on_key(button,event,NULL);tick(NULL);lv_obj_update_layout(lv_screen_active()); }
static void deliver(oac_event_kind_t kind, const char *code, const char *text) {
 static oac_event_t ev;memset(&ev,0,sizeof(ev));ev.kind=kind;
 snprintf(ev.code,sizeof(ev.code),"%s",code);snprintf(ev.text,sizeof(ev.text),"%s",text);
 if(kind==OAC_EVENT_CONFIRM){strcpy(ev.options[0],"确认标为已读");strcpy(ev.options[1],"取消");ev.option_count=2;}
 octo_ui_assistant_event(&ev,&voice_ready);tick(NULL);lv_obj_update_layout(lv_screen_active());
}
static void shot(const char *name) {
 tick(NULL);
 if(page==VOICE||page==HISTORY){lv_obj_update_layout(voice_root);lv_area_t b,f;lv_obj_get_coords(voice_body,&b);lv_obj_get_coords(voice_footer,&f);if(b.y2>=f.y1)fprintf(stderr,"voice overflow %s skin=%u body=%d footer=%d\n",name,cfg.skin,(int)b.y2,(int)f.y1);assert(b.y2<f.y1&&f.y2<320);
  if(page==VOICE&&voice_phase==V_CHOICE){lv_area_t c0,c1;lv_obj_get_coords(voice_choices[0],&c0);lv_obj_get_coords(voice_choices[1],&c1);assert(b.y2<c0.y1&&c0.y2<c1.y1&&c1.y2<f.y1);}
  if(page==VOICE&&voice_phase==V_REPLY){lv_point_t size;lv_text_get_size(&size,lv_label_get_text(voice_body),&lv_font_passport_16,0,lv_obj_get_style_text_line_space(voice_body,0),204,LV_TEXT_FLAG_NONE);if(size.y>lv_obj_get_height(voice_body))fprintf(stderr,"reply page overflow %s h=%d\n",name,(int)size.y);assert(size.y<=lv_obj_get_height(voice_body));}}
 if(page==ABOUT_DEV){lv_obj_update_layout(dev_root);lv_area_t h,c,l;lv_obj_get_coords(dev_hint,&h);lv_obj_get_coords(dev_qr_card,&c);lv_obj_get_coords(dev_links,&l);assert(c.y2<=256&&c.x1>=0&&c.x2<=240&&l.y1>=c.y2&&h.y2<312&&h.y1>l.y2);}
 lv_obj_update_layout(lv_screen_active());
 lv_area_t a;lv_obj_get_coords(hint_label,&a);if(a.y2>=312)fprintf(stderr,"footer %s y2=%d text=%s\n",name,(int)a.y2,lv_label_get_text(hint_label));assert(a.y2 < 312);
 if(page==QUOTA_DETAIL && !lv_obj_has_flag(hero_label,LV_OBJ_FLAG_HIDDEN)){lv_area_t h,m,b;lv_obj_get_coords(hero_label,&h);lv_obj_get_coords(meter,&m);lv_obj_get_coords(body_label,&b);assert(h.y2<m.y1&&m.y2<b.y1);}
 if(!lv_obj_has_flag(wait_panel,LV_OBJ_FLAG_HIDDEN)){lv_area_t p,t;lv_obj_get_coords(wait_panel,&p);lv_obj_get_coords(wait_text,&t);assert(t.x1>=p.x1&&t.x2<=p.x2&&t.y2<=p.y2&&p.y2<312);}
#ifdef PASSPORT_MEMORY_CHECK
 (void)name;
 lv_refr_now(NULL);
 lv_mem_monitor_t memory;lv_mem_monitor(&memory);
 printf("Memory render: %s free=%zu largest=%zu\n",name,memory.free_size,memory.free_biggest_size);
#else
 lv_draw_buf_t *buf=lv_snapshot_take(lv_screen_active(),LV_COLOR_FORMAT_RGB888);assert(buf);
 char file[128];snprintf(file,sizeof(file),"%s.ppm",name);FILE *f=fopen(file,"wb");assert(f);fprintf(f,"P6\n240 320\n255\n");
 for(int y=0;y<320;++y)for(int x=0;x<240;++x){uint8_t *b=buf->data+y*buf->header.stride+x*3;uint8_t rgb[]={b[2],b[1],b[0]};fwrite(rgb,1,3,f);}fclose(f);lv_draw_buf_destroy(buf);
#endif
}
static void font_check_file(const char *path, const lv_font_t *font) {
 FILE *f=fopen(path,"rb");assert(f);int c;unsigned checked=0,missing=0;
 while((c=fgetc(f))!=EOF) {
  uint32_t cp=(unsigned)c;unsigned more=0;
  if(cp>=0xf0){cp&=7;more=3;}else if(cp>=0xe0){cp&=15;more=2;}else if(cp>=0xc0){cp&=31;more=1;}
  while(more--){int next=fgetc(f);assert(next!=EOF);cp=(cp<<6)|((unsigned)next&63);}
  lv_font_glyph_dsc_t d; if(!lv_font_get_glyph_dsc(font,&d,cp,0)){fprintf(stderr,"missing U+%04X\n",(unsigned)cp);++missing;}++checked;
 }
 fclose(f);printf("Font coverage: %u checked, %u missing\n",checked,missing);assert(!missing);
}
int main(void) {
 setvbuf(stdout,NULL,_IONBF,0);
 assert(octo_ui_start(action)==ESP_OK);cfg.sleep=1;
 uint8_t poster_test[8] = {0xff,0xff,0,0,0,0xf8,0xe0,7};
 octo_ui_presentation_poster(poster_test,2,2);
 assert(presentation_pixels!=poster_test && memcmp(presentation_pixels,poster_test,8)==0);
 assert(!lv_obj_has_flag(presentation_image,LV_OBJ_FLAG_HIDDEN));
 lv_refr_now(NULL);
 octo_ui_presentation_poster(NULL,0,0);
 assert(presentation_pixels==NULL && lv_obj_has_flag(presentation_image,LV_OBJ_FLAG_HIDDEN));
 assert(page==BADGE&&observed_backlight==0&&reveal_active);
 assert(wake_sound_pending&&music_idle_armed&&sound_plays==0);
 lv_tick_inc(300);tick(NULL);assert(observed_backlight>0&&observed_backlight<65);
 lv_tick_inc(199);tick(NULL);assert(sound_plays==0&&wake_sound_pending);
 lv_tick_inc(1);tick(NULL);assert(sound_plays==1&&!wake_sound_pending);
 sound_running=true;
 lv_tick_inc(100);tick(NULL);assert(sound_plays==1&&music_idle_armed);
 ++sound_completed;sound_running=false;tick(NULL);assert(sound_plays==2&&final_replay_started&&idle_stage==0);
 sound_running=true;tick(NULL);assert(sound_plays==2);
 ++sound_completed;sound_running=false;tick(NULL);assert(!music_idle_armed&&idle_stage==1);
 cfg.sleep=0;idle_stage=0;last_input_tick=lv_tick_get();
 puts("PASS: boot waits 500ms, plays once, replays once, then dims without user input");
 lv_tick_inc(2200);tick(NULL);assert(observed_backlight==65&&!reveal_active&&page==BADGE);
 font_check_file("../main/font-characters.txt",&lv_font_passport_16);
 font_check_file("../main/small-font-characters.txt",&lv_font_passport_small);
 shot("01-connecting");octo_ui_show_pairing("123456","2026-09-12T12:00:00Z");shot("02-pairing");
  octo_ui_pairing_success();octo_ui_set_status("已安全连接",true);assert(render_pending);tick(NULL);
  assert(!render_pending&&page==PAIR&&pair_state==PAIR_SUCCESS);
  press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==VOICE);
  press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==ITEMS);
  press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE);press(BSP_BTN_DOWN,BSP_BTN_CLICK);
 octo_quota_snapshot_t q={.sampler_configured=true,.account_count=1};
 strcpy(q.accounts[0].provider,"Codex");strcpy(q.accounts[0].label,"主账号");strcpy(q.accounts[0].account,"account-1");q.accounts[0].window_count=2;
 q.accounts[0].windows[0].window_minutes=300;q.accounts[0].windows[0].has_value=true;q.accounts[0].windows[0].used_percent=38;strcpy(q.accounts[0].windows[0].resets_at,"2026-09-12T20:00:00Z");
 q.accounts[0].windows[1].window_minutes=10080;q.accounts[0].windows[1].stale=true;
 octo_ui_quota_update(&q);shot("03-quota");press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==QUOTA_DETAIL);shot("03b-quota-detail");press(BSP_BTN_DOWN,BSP_BTN_CLICK);shot("04-unknown-stale");
 press(BSP_BTN_OK,BSP_BTN_CLICK);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==ITEMS);shot("05-empty");
 octo_ui_activity_summary_t item={"12345678-1234-4234-8234-123456789012","需要你确认的任务","2026-09-12T11:00:00Z"};octo_ui_show_list(&item,1);shot("06-item");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(last_action==OCTO_UI_ACTION_OPEN);
 octo_ui_show_detail(item.id,item.title,"这是一条合成测试事项。\n\n请核对任务内容，然后选择标为已读、关闭或固定回复。\n\n支持上下滚动查看完整内容。",item.created_at);shot("07-detail");
 press(BSP_BTN_OK,BSP_BTN_DOUBLE);shot("08-actions");int previous=submitted;press(BSP_BTN_OK,BSP_BTN_CLICK);assert(submitted==previous);shot("09-confirm");press(BSP_BTN_UP,BSP_BTN_CLICK);assert(submitted==previous&&page==ACTIONS);press(BSP_BTN_OK,BSP_BTN_CLICK);press(BSP_BTN_OK,BSP_BTN_CLICK);assert(submitted==previous+1&&last_action==OCTO_UI_ACTION_READ);octo_ui_action_confirmed(OCTO_UI_ACTION_READ,item.id);
 notice=NOTICE_NONE;page=ACTIONS;action_index=2;render();shot("10-reply");press(BSP_BTN_OK,BSP_BTN_CLICK);shot("11-reply-confirm");
 octo_ui_show_list(NULL,0);assert(page==ITEMS);shot("12-removed");
 static char huge[17000];memset(huge,'x',sizeof(huge)-1);octo_ui_show_detail(item.id,"超长事项",huge,item.created_at);assert(detail_truncated);press(BSP_BTN_OK,BSP_BTN_DOUBLE);assert(page==DETAIL);shot("13-long-content");
 octo_ui_set_status("网关断开，正在重连",false);assert(!online);shot("14-offline");
 page=QUOTA; q.sampler_configured=false;octo_ui_quota_update(&q);shot("15-unconfigured");
 q.sampler_configured=true;q.account_count=0;octo_ui_quota_update(&q);shot("16-waiting-sample");
 q.account_count=1;window_index=0;q.accounts[0].windows[0].used_percent=100;copy_text(q.accounts[0].label,"很长的中文账号名称用于检查滚动与数字互不遮挡",sizeof(q.accounts[0].label));octo_ui_quota_update(&q);shot("17-full-long-label");
 page=QUOTA;online=true;account_index=0;
 const char *providers[]={"Codex","Claude","Gemini","DeepSeek"};
 memset(&q,0,sizeof(q));q.sampler_configured=true;q.account_count=4;
 for(size_t i=0;i<4;++i){strcpy(q.accounts[i].provider,providers[i]);snprintf(q.accounts[i].account,sizeof(q.accounts[i].account),"account-%zu",i);strcpy(q.accounts[i].label,"主账号");q.accounts[i].window_count=2;q.accounts[i].windows[0].has_value=i!=3;q.accounts[i].windows[0].used_percent=12+i*28;q.accounts[i].windows[0].window_minutes=300;q.accounts[i].windows[1].has_value=true;q.accounts[i].windows[1].used_percent=5+i*13;q.accounts[i].windows[1].window_minutes=10080;}
 q.accounts[3].windows[1].has_value=false;
 octo_ui_quota_update(&q);shot("18-four-sources");
 for(size_t i=0;i<4;++i){assert(!lv_obj_has_flag(dial_root[i],LV_OBJ_FLAG_HIDDEN));lv_area_t arc;lv_obj_get_coords(dial_arc[i],&arc);assert(lv_obj_has_flag(dial_arc[i],LV_OBJ_FLAG_HIDDEN));lv_area_t b;lv_obj_get_coords(dial_root[i],&b);assert(b.y2<312&&b.x2<240);lv_area_t v;lv_obj_get_coords(dial_value[i],&v);assert(v.y2<=b.y2);lv_obj_get_coords(dial_name[i],&v);assert(v.y2<=b.y2);}
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==QUOTA_DETAIL);press(BSP_BTN_DOWN,BSP_BTN_CLICK);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(account_index==1&&window_index==0);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(account_index==1&&window_index==1);press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==QUOTA);shot("19-select-source");
 q.accounts[0].windows[0].stale=true;q.accounts[0].windows[0].used_percent=99;assert(overview_window(&q.accounts[0])==1);
 q.accounts[0].windows[1].stale=true;assert(overview_window(&q.accounts[0])==0);octo_ui_quota_update(&q);shot("20-old-window");
 q.account_count=8;for(size_t i=4;i<8;++i){q.accounts[i]=q.accounts[i-4];snprintf(q.accounts[i].account,sizeof(q.accounts[i].account),"account-%zu",i);}
 octo_ui_quota_update(&q);account_index=3;page=QUOTA_DETAIL;window_index=1;press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(account_index==4);press(BSP_BTN_OK,BSP_BTN_CLICK);shot("21-second-page");
 q.account_count=2;octo_ui_quota_update(&q);assert(account_index==0);shot("22-two-sources");
 q.account_count=3;octo_ui_quota_update(&q);shot("23-three-sources");
 q.account_count=0;octo_ui_quota_update(&q);assert(account_index==0);press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==QUOTA);shot("24-sources-removed");
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==BADGE);shot("27-badge");
 lv_point_t name_size;lv_text_get_size(&name_size,"WangYixiao",&lv_font_passport_16,0,0,1000,LV_TEXT_FLAG_NONE);assert(name_size.x<=216);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==SETTINGS);shot("25-about");
 press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA);shot("26-clean-home");assert(!lv_obj_has_flag(hint_label,LV_OBJ_FLAG_HIDDEN));
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==ITEMS);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==CONSUMPTION);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==SETTINGS);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==CONSUMPTION);
 for(int i=0;i<7;++i)press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==QUOTA);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==BADGE);
 octo_ui_activity_summary_t list[2]={item,{"22345678-1234-4234-8234-123456789012","第二条事项","2026-09-12T12:00:00Z"}};
 octo_ui_show_list(list,1);assert(page==ITEMS);press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==QUOTA);
 octo_ui_show_list(list,1);assert(page==QUOTA);
 octo_ui_show_list(list,2);assert(page==ITEMS&&selected==1);
 octo_ui_show_detail(list[1].id,list[1].title,"第二条详情",list[1].created_at);
 unsigned before_scroll=submitted;press(BSP_BTN_UP,BSP_BTN_CLICK);assert(selected==1&&submitted==before_scroll&&page==DETAIL);
 octo_ui_show_detail(item.id,item.title,"第一条详情",item.created_at);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==ITEMS);
 octo_ui_show_detail(item.id,item.title,"第一条详情",item.created_at);
 octo_ui_show_list(list,1);octo_ui_show_list(list,2);assert(page==DETAIL);
 press(BSP_BTN_OK,BSP_BTN_DOUBLE);assert(page==ACTIONS);press(BSP_BTN_OK,BSP_BTN_DOUBLE);assert(page==DETAIL);
 pending_action.active=false;notice=NOTICE_NONE;
 page=QUOTA;quota_seen=false;authenticated=false;startup_tick=lv_tick_get();render();wait_tick(NULL);assert(wait_mode==0);
 lv_tick_inc(299);wait_tick(NULL);assert(wait_mode==0);
 lv_tick_inc(1);wait_tick(NULL);assert(wait_mode==1);shot("28-connect-wait");
 authenticated=true;wait_tick(NULL);assert(wait_mode==2);shot("29-sync-wait");
 lv_tick_inc(15000);wait_tick(NULL);assert(wait_mode==8);shot("30-sync-slow");
 quota_seen=true;wait_tick(NULL);assert(wait_mode==0);
 octo_ui_show_detail(item.id,item.title,"等待状态测试",item.created_at);
 page=CONFIRM;action_index=2;int sent_before=submitted;press(BSP_BTN_OK,BSP_BTN_CLICK);
 assert(pending_action.active&&submitted==sent_before+1&&wait_mode==0);
 press(BSP_BTN_OK,BSP_BTN_DOUBLE);assert(page==DETAIL&&submitted==sent_before+1);
 lv_tick_inc(300);wait_tick(NULL);assert(wait_mode==3);shot("31-send-wait");
 octo_ui_action_confirmed(OCTO_UI_ACTION_READ,item.id);assert(pending_action.active);
 octo_ui_action_confirmed(OCTO_UI_ACTION_REPLY,list[1].id);assert(pending_action.active);
 octo_ui_show_list(list,2);assert(pending_action.active);
 lv_tick_inc(12000);wait_tick(NULL);assert(wait_mode==4&&pending_action.active);shot("32-unconfirmed");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==ITEMS&&pending_action.active);
 octo_ui_track_reply(item.id,"32345678-1234-4234-8234-123456789012");
 octo_ui_reply_confirmed(item.id,"42345678-1234-4234-8234-123456789012");assert(pending_action.active);
 octo_ui_reply_confirmed(item.id,"32345678-1234-4234-8234-123456789012");wait_tick(NULL);assert(!pending_action.active&&wait_mode==5);shot("33-confirmed");
 lv_tick_inc(1800);wait_tick(NULL);assert(wait_mode==0);
 octo_ui_show_detail(item.id,item.title,"失败测试",item.created_at);page=CONFIRM;action_index=0;press(BSP_BTN_OK,BSP_BTN_CLICK);
 octo_ui_action_failed(OCTO_UI_ACTION_READ,"队列已满",false);wait_tick(NULL);assert(!pending_action.active&&wait_mode==6);shot("34-unsent");
 page=CONFIRM;press(BSP_BTN_OK,BSP_BTN_CLICK);octo_ui_action_failed(OCTO_UI_ACTION_READ,"连接中断",true);lv_tick_inc(300);wait_tick(NULL);assert(pending_action.active&&wait_mode==4);
 page=BADGE;wait_tick(NULL);assert(wait_mode==0);
 pending_action.active=false;notice=NOTICE_NONE;online=true;
 memset(&q,0,sizeof(q));q.sampler_configured=true;q.account_count=1;
 strcpy(q.accounts[0].provider,"Codex");strcpy(q.accounts[0].label,"主账号");
 octo_ui_quota_update(&q);page=QUOTA_DETAIL;render();shot("35-no-window");
 strcpy(q.accounts[0].provider,"MMMMMMMMMMMMMMMMMMMMMMM");q.accounts[0].window_count=1;q.accounts[0].windows[0].has_value=true;q.accounts[0].windows[0].used_percent=100;
 copy_text(q.accounts[0].label,"很长的中文账号名称用于检查滚动与数字互不遮挡",sizeof(q.accounts[0].label));
 octo_ui_quota_update(&q);shot("36-long-provider");
 octo_ui_show_detail(item.id,"这是一条较长的事项标题，用于核验确认页面的换行、留白以及操作提示不会相互遮挡。","确认页检查",item.created_at);
 page=CONFIRM;action_index=1;render();shot("37-long-confirm");

 last_input_tick=lv_tick_get();page=BADGE;render();
 const int battery_cases[]={100,58,20,0,-1,255};
 for(unsigned i=0;i<6;++i){
   octo_ui_battery_update(battery_cases[i]);tick(NULL);
   char battery_shot[48];snprintf(battery_shot,sizeof(battery_shot),"battery-%d",battery_cases[i]);shot(battery_shot);
   if(battery_cases[i]<0||battery_cases[i]>100) assert(!strcmp(lv_label_get_text(battery_label),"--"));
   if(battery_cases[i]==0) assert(!strcmp(lv_label_get_text(battery_label),"0%"));
   lv_area_t b;lv_obj_get_coords(battery_tip,&b);assert(b.x2<224&&b.y1>=20&&b.y2<44);
 }

 lv_tick_inc(44999);tick(NULL);assert(idle_stage==0);
 lv_tick_inc(1);tick(NULL);assert(idle_stage==1);
 lv_tick_inc(1600);tick(NULL);assert(observed_backlight==12);
 lv_tick_inc(88400);tick(NULL);assert(idle_stage==2&&observed_backlight==0);
 unsigned sleeping_refreshes=completed_refreshes;
 octo_ui_quota_update(&q);octo_ui_show_list(NULL,0);tick(NULL);
 lv_tick_inc(1000);lv_timer_handler();
 assert(completed_refreshes==sleeping_refreshes&&render_pending&&page==BADGE);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(idle_stage==0&&page==BADGE&&observed_backlight==0&&reveal_active&&!render_pending);
 lv_tick_inc(1850);tick(NULL);assert(observed_backlight==65);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA);
 page=CONFIRM;action_index=0;int sleep_sent=submitted;
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-135000;tick(NULL);
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==CONFIRM&&submitted==sleep_sent&&idle_stage==0);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-135000;tick(NULL);
 press(BSP_BTN_OK,BSP_BTN_PRESS);assert(idle_stage==0&&page==CONFIRM);
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==CONFIRM&&submitted==sleep_sent);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-135000;tick(NULL);
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_DOUBLE);
 assert(page==CONFIRM&&submitted==sleep_sent);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;reveal_active=false;last_input_tick=lv_tick_get()-45000;tick(NULL);press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==ACTIONS&&observed_backlight==65);
 last_input_tick=UINT32_MAX-100;idle_stage=0;
 /* Unsigned elapsed time remains correct across the system tick rollover. */
 uint32_t saved_tick=lv_tick_get();lv_tick_inc(UINT32_MAX-saved_tick+151);tick(NULL);assert(idle_stage==0);

 last_input_tick=lv_tick_get();idle_stage=0;pending_action.active=false;notice=NOTICE_NONE;online=true;
 q.account_count=4;for(unsigned i=0;i<4;++i){q.accounts[i]=q.accounts[0];q.accounts[i].window_count=1;q.accounts[i].windows[0].has_value=true;q.accounts[i].windows[0].used_percent=20+i*20;}
 octo_ui_quota_update(&q);octo_ui_battery_update(100);
 for(int scene=0;scene<8;++scene){
   page=(page_t)scene;motion_page=-1;render();
   for(int frame=0;frame<4;++frame){
     lv_tick_inc(frame?400:80);motion_tick();
     char name[48];snprintf(name,sizeof(name),"motion-%d-%d",scene,frame);shot(name);
   }
   if(page==BADGE){
     lv_area_t shell,txt;lv_obj_get_coords(battery_shell,&shell);lv_obj_get_coords(battery_label,&txt);
     assert(txt.x1>shell.x2&&txt.x2<240&&txt.y1>=12&&txt.y2<49);
   }
 }
 page=QUOTA;motion_page=-1;render();lv_tick_inc(2100);motion_tick();
 for(int i=0;i<4;++i)assert(lv_arc_get_value(dial_arc[i])==arc_target[i]);
 last_input_tick=lv_tick_get()-46000;idle_tick();lv_tick_inc(80);motion_tick();
 assert(motion_paused);
 lv_refr_now(NULL);unsigned dim_refreshes=completed_refreshes;
 for(int i=0;i<10;++i){lv_tick_inc(100);tick(NULL);lv_timer_handler();}
 assert(completed_refreshes==dim_refreshes);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-135000;idle_tick();unsigned sound_before=sound_plays;
 press(BSP_BTN_OK,BSP_BTN_PRESS);assert(sound_plays==sound_before&&wake_sound_pending);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(sound_plays==sound_before&&page==QUOTA);
 lv_tick_inc(499);tick(NULL);assert(sound_plays==sound_before&&observed_backlight<20);
 lv_tick_inc(1);tick(NULL);assert(sound_plays==sound_before+1&&!wake_sound_pending);
 unsigned reveal_level=observed_backlight;
 unsigned stop_before=sound_stops;
 press(BSP_BTN_UP,BSP_BTN_PRESS);press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==BADGE&&sound_stops==stop_before&&observed_backlight==reveal_level&&reveal_active);
 press(BSP_BTN_DOWN,BSP_BTN_PRESS);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA&&sound_stops==stop_before);
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==QUOTA_DETAIL&&sound_stops==stop_before);
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_DOUBLE);
 assert(page==QUOTA_DETAIL&&sound_stops==stop_before+1&&sound_plays==sound_before+1);

 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-135000;idle_tick();
 unsigned cancelled_play_count=sound_plays;
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_CLICK);
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_DOUBLE);
 lv_tick_inc(600);tick(NULL);assert(!wake_sound_pending&&sound_plays==cancelled_play_count);
 for(unsigned i=0,previous=observed_backlight;i<30;++i){lv_tick_inc(50);tick(NULL);assert(observed_backlight>=previous&&observed_backlight<=65);previous=observed_backlight;}
 assert(observed_backlight==65&&!reveal_active);
 idle_stage=0;last_input_tick=lv_tick_get();page=QUOTA_DETAIL;account_index=0;window_index=0;motion_page=-1;
 q.accounts[0].window_count=2;q.accounts[0].windows[0].used_percent=73.4f;q.accounts[0].windows[0].has_value=true;
 q.accounts[0].windows[1]=q.accounts[0].windows[0];q.accounts[0].windows[1].used_percent=28.6f;
 octo_ui_quota_update(&q);render();render_pending=false;
 assert(!strcmp(lv_label_get_text(hero_label),"0.0%")&&lv_bar_get_value(meter)==0);
 float last_number=0;
 for(int step=0;step<6;++step){
   lv_tick_inc(360);motion_tick();float number=atof(lv_label_get_text(hero_label));
   assert(number>=last_number&&number<=73.4f+.01f);assert(fabsf(number-lv_bar_get_value(meter))<1.01f);last_number=number;
   char name[40];snprintf(name,sizeof(name),"detail-count-%d",step);shot(name);
 }
 assert(!strcmp(lv_label_get_text(hero_label),"73.4%")&&lv_bar_get_value(meter)==73);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA_DETAIL&&window_index==1);
 assert(!strcmp(lv_label_get_text(hero_label),"0.0%")&&lv_bar_get_value(meter)==0);
 lv_tick_inc(2000);motion_tick();assert(!strcmp(lv_label_get_text(hero_label),"28.6%"));
 q.accounts[0].windows[1].has_value=false;octo_ui_quota_update(&q);tick(NULL);
 assert(!strcmp(lv_label_get_text(hero_label),"--"));lv_tick_inc(1000);motion_tick();assert(!strcmp(lv_label_get_text(hero_label),"--"));
 lv_refr_now(NULL);unsigned settled=completed_refreshes;
 for(int i=0;i<10;++i){lv_tick_inc(100);tick(NULL);lv_timer_handler();}
 assert(completed_refreshes==settled);
 page=QUOTA;motion_page=-1;render();lv_tick_inc(2100);motion_tick();lv_refr_now(NULL);settled=completed_refreshes;
 for(int i=0;i<10;++i){lv_tick_inc(100);tick(NULL);lv_timer_handler();}
 assert(completed_refreshes==settled);
 for(int i=0;i<4;++i) assert(lv_arc_get_value(dial_arc[i])==arc_target[i]);
 page=BADGE;motion_page=-1;last_input_tick=lv_tick_get();render();lv_tick_inc(2100);motion_tick();lv_refr_now(NULL);settled=completed_refreshes;
 for(int i=0;i<160;++i){lv_tick_inc(100);tick(NULL);lv_timer_handler();}
 assert(completed_refreshes==settled);
 shot("personal-quiet");
 page=QUOTA;motion_page=-1;render();lv_tick_inc(2100);motion_tick();shot("quota-quiet");
 puts("PASS: personal startup and brightness reveal; quota settles without ambient redraw");
 puts("PASS: detail starts at zero, bar and number grow together, exact final value, same-page window restart, unknown preserved, quota/detail settle without ambient redraw");
 puts("PASS: battery text separated and contained, eight page motion sequences, arc settling, dim stops motion, one wake cue per gesture and navigation preserves audio and double OK stops audio");
 cfg.sleep=1;music_idle_armed=true;wake_sound_pending=false;music_idle_baseline=sound_completed;
 sound_running=true;idle_stage=0;last_input_tick=lv_tick_get()-100000;
 idle_tick();assert(idle_stage==0);
 unsigned replay_before=sound_plays;
 ++sound_completed;sound_running=false;idle_tick();assert(sound_plays==replay_before+1&&idle_stage==0);
 sound_running=true;press(BSP_BTN_UP,BSP_BTN_PRESS);assert(music_idle_baseline==sound_completed);
 ++sound_completed;sound_running=false;idle_tick();assert(idle_stage==0&&sound_plays==replay_before+2);
 sound_running=true;lv_tick_inc(45000);++sound_completed;sound_running=false;idle_tick();
 assert(idle_stage==1&&!music_idle_armed);
 lv_tick_inc(1600);idle_tick();assert(observed_backlight==12);
 lv_tick_inc(178400);idle_tick();assert(idle_stage==2&&observed_backlight==0);
 puts("PASS: playback completion gates dim; input resets cycle; final replay then dim and sleep");
 idle_stage=0;last_input_tick=lv_tick_get();page=BADGE;render();
 unsigned business_before=submitted;
 authenticated=true;online=true;deliver(OAC_EVENT_STATUS,"","");
 for(int scene=0;scene<8;++scene){
   page=(page_t)scene;render();press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_LONG);
   assert(page==VOICE&&voice_phase==V_LISTEN);
   mic_test_level=100;lv_tick_inc(400);tick(NULL);assert(voice_volume>0);
   press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==(page_t)scene);
 }
 assert(voice_cancels>=8);
 page=BADGE;render();unsigned starts_before=voice_starts,releases_before=voice_releases;
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==VOICE&&voice_phase==V_LISTEN&&voice_starts==starts_before+1&&last_new_conversation);shot("voice-listening");
 lv_tick_inc(1000);press(BSP_BTN_OK,BSP_BTN_RELEASE);assert(voice_phase==V_UPLOAD&&voice_releases==releases_before+1);shot("voice-uploading");
 deliver(OAC_EVENT_ACCEPTED,"","");assert(voice_phase==V_RECOGNIZE);shot("voice-recognizing");
 deliver(OAC_EVENT_RECOGNIZED,"","请你帮我查看当前正在进行中的任务有哪些。");assert(voice_phase==V_THINK&&strstr(voice_transcript,"进行中"));shot("voice-transcript");
 deliver(OAC_EVENT_REPLY,"",LONG_REPLY);assert(voice_phase==V_REPLY&&voice_page==0&&voice_page_count>=2&&!voice_result_page);
 { char joined[OAC_TEXT_MAX]="",part[OAC_TEXT_MAX];
   for(unsigned p=0;p<voice_page_count;++p){voice_page=p;voice_visible=OAC_TEXT_MAX;voice_page_text(part,sizeof(part));strcat(joined,part);}
   assert(!strcmp(joined,LONG_REPLY));voice_page=0;voice_visible=0;voice_page_started=lv_tick_get();render(); }
 lv_tick_inc(4000);tick(NULL);shot("voice-reply-1");
 lv_tick_inc(4500);tick(NULL);assert(voice_page==1);shot("voice-reply-2");
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(!voice_auto&&voice_page==0);
 lv_tick_inc(10000);tick(NULL);assert(voice_page==0);
 for(unsigned i=0;i<voice_page_count+2;++i)press(BSP_BTN_DOWN,BSP_BTN_CLICK);
 assert(voice_page==voice_page_count-1);shot("voice-reply-last");
 press(BSP_BTN_DOWN,BSP_BTN_LONG);assert(voice_auto);
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(voice_phase==V_LISTEN&&voice_starts==starts_before+2&&!last_new_conversation);
 lv_tick_inc(900);press(BSP_BTN_OK,BSP_BTN_RELEASE);assert(voice_phase==V_UPLOAD&&voice_turn>=2);
 deliver(OAC_EVENT_ACCEPTED,"","");deliver(OAC_EVENT_RECOGNIZED,"","把第一条标为已读");
 deliver(OAC_EVENT_CONFIRM,"","要把这条事项标为已读吗？\n「有敏感事项」\n确认后会同步到所有设备。");
 assert(voice_phase==V_CHOICE&&voice_choice==1);shot("voice-hitl-default-cancel");
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(voice_choice==0);shot("voice-hitl-confirm");
 unsigned confirms_before=voice_confirms;
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_RELEASE);press(BSP_BTN_OK,BSP_BTN_CLICK);
 assert(voice_confirms==confirms_before+1&&last_confirm_accept&&voice_phase==V_ACTION);shot("voice-action-wait");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(voice_confirms==confirms_before+1);
 deliver(OAC_EVENT_ACTION_RESULT,"executed","已标为已读：「有敏感事项」");assert(voice_phase==V_REPLY&&voice_result_page);shot("voice-action-result");
 press(BSP_BTN_OK,BSP_BTN_LONG);lv_tick_inc(800);press(BSP_BTN_OK,BSP_BTN_RELEASE);
 deliver(OAC_EVENT_CONFIRM,"","要把这条事项关闭吗？");press(BSP_BTN_OK,BSP_BTN_CLICK);
 assert(!last_confirm_accept&&voice_confirms==confirms_before+2&&voice_phase==V_ACTION);
 deliver(OAC_EVENT_ACTION_RESULT,"cancelled","已取消，未做任何修改。");assert(voice_phase==V_REPLY);
 press(BSP_BTN_OK,BSP_BTN_LONG);lv_tick_inc(900);press(BSP_BTN_OK,BSP_BTN_RELEASE);
 deliver(OAC_EVENT_FAILED,"silent","没有听到声音，请靠近麦克风再说一次");assert(voice_phase==V_FAILED);shot("voice-failed-silent");
 press(BSP_BTN_OK,BSP_BTN_LONG);lv_tick_inc(900);press(BSP_BTN_OK,BSP_BTN_RELEASE);
 deliver(OAC_EVENT_FAILED,"too_short","录音过短");assert(voice_phase==V_SHORT);
 unsigned cancels_before=voice_cancels;
 press(BSP_BTN_OK,BSP_BTN_LONG);lv_tick_inc(120);press(BSP_BTN_OK,BSP_BTN_RELEASE);assert(voice_phase==V_SHORT&&voice_cancels==cancels_before+1);
 press(BSP_BTN_OK,BSP_BTN_LONG);lv_tick_inc(900);press(BSP_BTN_OK,BSP_BTN_RELEASE);assert(voice_phase==V_UPLOAD);
 lv_tick_inc(45000);tick(NULL);assert(voice_phase==V_FAILED&&voice_cancels==cancels_before+2);shot("voice-timeout");
 voice_ready.stt_configured=false;deliver(OAC_EVENT_STATUS,"","");
 unsigned starts_unavailable=voice_starts;press(BSP_BTN_OK,BSP_BTN_LONG);
 assert(voice_starts==starts_unavailable&&voice_phase==V_FAILED&&strstr(voice_reply,"未配置"));shot("voice-unconfigured");
 voice_ready.stt_configured=true;deliver(OAC_EVENT_STATUS,"","");
 authenticated=false;press(BSP_BTN_OK,BSP_BTN_LONG);assert(voice_starts==starts_unavailable&&strstr(voice_reply,"网关未连接"));
 authenticated=true;
 press(BSP_BTN_OK,BSP_BTN_LONG);lv_tick_inc(900);press(BSP_BTN_OK,BSP_BTN_RELEASE);
 press(BSP_BTN_UP,BSP_BTN_LONG);lv_tick_inc(6000);tick(NULL);assert(page==BADGE);
 voice_phase_t exited=voice_phase;deliver(OAC_EVENT_REPLY,"","迟到的旧回复");
 assert(page==BADGE&&voice_phase==exited&&!strstr(voice_reply,"迟到"));
 assert(submitted==business_before);
 puts("PASS: real-event voice flow: listen/upload/recognize/transcript, paged reply without loss, follow-up context, HITL default cancel then confirm/cancel, failure/short/timeout/unavailable, late events after exit ignored, no legacy business submission");
 count=0;page=ITEMS;render();shot("history-list");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==HISTORY&&history_index==0);shot("history-first");
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(history_index==1);shot("history-second");
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(history_index==2);shot("history-third");
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==VOICE&&voice_return_page==HISTORY);
 lv_tick_inc(1000);press(BSP_BTN_OK,BSP_BTN_RELEASE);deliver(OAC_EVENT_ACCEPTED,"","");deliver(OAC_EVENT_RECOGNIZED,"","最近完成的任务");
 deliver(OAC_EVENT_REPLY,"","授权范围内没有已结束的任务记录。");assert(voice_phase==V_REPLY);
 press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==HISTORY);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==ITEMS&&submitted==business_before);
 puts("PASS: history navigation, hold voice, HITL, return to exact origin, then tasks; no mock business actions");
 page=BADGE;render();press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==VOICE);
 unsigned resume_plays=sound_plays;
 press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE&&wake_sound_pending&&music_idle_armed);
 lv_tick_inc(499);tick(NULL);assert(sound_plays==resume_plays);
 lv_tick_inc(1);tick(NULL);assert(sound_plays==resume_plays+1&&!wake_sound_pending);
 press(BSP_BTN_OK,BSP_BTN_LONG);press(BSP_BTN_UP,BSP_BTN_LONG);
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==VOICE&&!wake_sound_pending&&!music_idle_armed);
 lv_tick_inc(600);tick(NULL);assert(sound_plays==resume_plays+1);
 puts("PASS: voice exit resumes music after 500ms; quick reentry cancels pending resume");

 /* ---- 多皮肤 / 设置 / 关于 / 开发者二维码 ---- */
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;
 idle_stage=0;last_input_tick=lv_tick_get();page=BADGE;motion_page=-1;render();
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA);
 for(unsigned i=0;i<9&&page==QUOTA;++i)press(BSP_BTN_DOWN,BSP_BTN_CLICK);
 assert(page==ITEMS);
 for(unsigned i=0;i<17&&page==ITEMS;++i)press(BSP_BTN_DOWN,BSP_BTN_CLICK);
 assert(page==CONSUMPTION);press(BSP_BTN_DOWN,BSP_BTN_CLICK);
 assert(page==SETTINGS&&settings_row==0);shot("settings-a");
 for(int i=0;i<6;++i)press(BSP_BTN_DOWN,BSP_BTN_CLICK);
 assert(page==BADGE);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==SETTINGS&&settings_row==0);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==CONSUMPTION);
 for(int i=0;i<7;++i)press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==QUOTA);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==BADGE);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);for(unsigned i=0;i<12&&page!=CONSUMPTION;++i)press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==CONSUMPTION);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==SETTINGS);
 puts("PASS: list boundaries select items first, top pages cycle in both directions");

 cfg.sleep=0;unsigned saves_before=cfg_saves;
 assert(cfg.skin==0&&theme==&themes[0]);
 lv_color_t bg_a=lv_obj_get_style_bg_color(lv_screen_active(),0);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.skin==1&&theme==&themes[1]&&cfg_saves==saves_before+1);
 lv_color_t bg_b=lv_obj_get_style_bg_color(lv_screen_active(),0);
 assert(bg_b.red!=bg_a.red||bg_b.green!=bg_a.green||bg_b.blue!=bg_a.blue);
 shot("settings-b");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.skin==2&&theme==&themes[2]&&cfg_saves==saves_before+2);shot("settings-c");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.skin==0&&theme==&themes[0]&&cfg_saves==saves_before+3);
 page=QUOTA;motion_page=-1;render();lv_tick_inc(1600);motion_tick();shot("quota-a-again");
 cfg.skin=1;theme_apply();render();shot("quota-b");
 cfg.skin=2;theme_apply();render();shot("quota-c");
 lv_color_t bg_c=lv_obj_get_style_bg_color(lv_screen_active(),0);
 assert(bg_c.red==0&&bg_c.green==0&&bg_c.blue==0);
 /* 硬切皮肤：入场不动画，弧值立即到位 */
 for(int i=0;i<4;++i)assert(lv_arc_get_value(dial_arc[i])==arc_target[i]);
 cfg.skin=0;theme_apply();
 puts("PASS: skin cycles A-B-C-A, screen restyles live, C cuts hard, changes counted for persistence");

 page=SETTINGS;settings_row=1;render();
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.sleep==1&&idle_dim_ms()==90000);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;idle_stage=0;
 last_input_tick=lv_tick_get()-89999;idle_tick();assert(idle_stage==0);
 last_input_tick=lv_tick_get()-90000;idle_tick();assert(idle_stage==1);
 last_input_tick=lv_tick_get()-269999;idle_tick();assert(idle_stage==1);
 last_input_tick=lv_tick_get()-270000;idle_tick();assert(idle_stage==2&&observed_backlight==0);
 press(BSP_BTN_OK,BSP_BTN_PRESS);assert(idle_stage==0);
 press(BSP_BTN_OK,BSP_BTN_CLICK);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.sleep==2&&idle_dim_ms()==180000);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;
 last_input_tick=lv_tick_get()-179999;idle_tick();assert(idle_stage==0);
 last_input_tick=lv_tick_get()-180000;idle_tick();assert(idle_stage==1);
 last_input_tick=lv_tick_get()-540000;idle_tick();assert(idle_stage==2);
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_CLICK);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.sleep==3&&idle_dim_ms()==0);
 last_input_tick=lv_tick_get()-600000;idle_tick();assert(idle_stage==0);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.sleep==0&&idle_dim_ms()==45000);
 assert(cfg_saves==saves_before+3+4);
 puts("PASS: sleep tiers 45/90/180s dim at T and sleep at 3T, always-on disables the timer");

 settings_row=2;render();assert(cfg.music==1);
 unsigned stops_before=sound_stops,plays_before=sound_plays;
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.music==0&&sound_stops==stops_before+1);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;idle_stage=0;last_input_tick=lv_tick_get()-135000;idle_tick();
 assert(idle_stage==2);
 plays_before=sound_plays;
 press(BSP_BTN_OK,BSP_BTN_PRESS);assert(idle_stage==0&&!wake_sound_pending&&!music_idle_armed);
 lv_tick_inc(600);tick(NULL);assert(sound_plays==plays_before);
 press(BSP_BTN_OK,BSP_BTN_CLICK);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(cfg.music==1&&sound_plays==plays_before+1);
 puts("PASS: wake music switch gates pending/armed state; off wake stays silent, on plays a preview");

 /* 「页面」设置：隐藏页在上下循环中被跳过，调序改变相邻页，设置始终可达。 */
 page=SETTINGS;settings_row=3;press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==PAGES);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(pages_row==1);press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page_hidden(QUOTA));
 press(BSP_BTN_UP,BSP_BTN_CLICK);press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==SETTINGS&&settings_row==3);
 press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==ITEMS);
 page=SETTINGS;settings_row=3;press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==PAGES);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);press(BSP_BTN_OK,BSP_BTN_CLICK);assert(!page_hidden(QUOTA));
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(pages_row==2);press(BSP_BTN_UP,BSP_BTN_LONG);assert(pages_row==1&&cfg.page_order[1]==2);
 press(BSP_BTN_UP,BSP_BTN_CLICK);press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==SETTINGS);
 press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==ITEMS);
 page=SETTINGS;settings_row=3;press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==PAGES);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);press(BSP_BTN_DOWN,BSP_BTN_LONG);assert(cfg.page_order[1]==1&&cfg.page_order[2]==2);
 press(BSP_BTN_UP,BSP_BTN_CLICK);press(BSP_BTN_UP,BSP_BTN_CLICK);press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==SETTINGS);
 press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA);
 puts("PASS: page settings hide skips in cycle, reorder changes adjacency, settings always reachable");

 page=SETTINGS;settings_row=4;render();shot("settings-flat");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==ABOUT_DEVICE);shot("about-device");
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==SETTINGS);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(settings_row==5);press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==ABOUT_DEV);shot("dev-wechat");
 for(int button=BSP_BTN_UP;button<=BSP_BTN_OK;++button){page=ABOUT_DEV;render();press(button,BSP_BTN_CLICK);assert(page==SETTINGS);}
 page=ABOUT_DEV;render();press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==SETTINGS);
 press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE);
 puts("PASS: flat settings and one-page developer any-key return");

 cfg.skin=1;theme_apply();page=ABOUT_DEV;qr_index=0;render();shot("dev-b");
 assert(lv_obj_get_style_radius(dev_qr_card,0)==12);
 cfg.skin=2;theme_apply();render();shot("dev-c");
 assert(lv_obj_get_style_radius(dev_qr_card,0)==0);
 cfg.skin=0;theme_apply();page=BADGE;motion_page=-1;render();shot("badge-a-again");
 puts("PASS: developer page restyles per skin, QR card radius follows theme");


 /* Full presentation/interaction matrix, including switching back to A. */
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;idle_stage=0;reveal_active=false;
 memset(&q,0,sizeof(q));q.sampler_configured=true;q.account_count=4;
 for(int i=0;i<4;++i){strcpy(q.accounts[i].provider,providers[i]);strcpy(q.accounts[i].label,"主账号");
   q.accounts[i].window_count=2;for(int w=0;w<2;++w){q.accounts[i].windows[w].has_value=i<3;q.accounts[i].windows[w].used_percent=i*23+12;
   q.accounts[i].windows[w].window_minutes=w?10080:300;strcpy(q.accounts[i].windows[w].resets_at,"2026-09-14T12:00:00Z");}}
 octo_ui_quota_update(&q);octo_ui_show_list(list,2);
 for(int cycle=0;cycle<4;++cycle){
   cfg.skin=cycle%3;theme_apply();last_input_tick=lv_tick_get();
   const page_t scenes[]={BADGE,QUOTA,QUOTA_DETAIL,ITEMS,DETAIL,ACTIONS,CONFIRM,SETTINGS,ABOUT,ABOUT_DEVICE,ABOUT_DEV,HISTORY,PAIR};
   for(unsigned scene=0;scene<sizeof(scenes)/sizeof(scenes[0]);++scene){
     page=scenes[scene];motion_page=-1;account_index=0;window_index=0;selected=0;action_index=0;confirm_accept=true;
     render();lv_tick_inc(2200);motion_tick();
     char name[64];snprintf(name,sizeof(name),"skin-%d-page-%d",cycle,page);shot(name);
     if(page==BADGE){assert(lv_obj_has_flag(portrait,LV_OBJ_FLAG_HIDDEN)==(cfg.skin!=0));assert(lv_obj_has_flag(badge_card,LV_OBJ_FLAG_HIDDEN));if(cfg.skin==1){assert(lv_obj_get_style_bg_opa(badge_avatar,0)==0);assert(lv_obj_get_style_bg_opa(voice_hint,0)==0);}}
     if(page==QUOTA){assert(lv_obj_has_flag(dial_arc[0],LV_OBJ_FLAG_HIDDEN));assert(strstr(lv_label_get_text(dial_window[0]),"5h")&&strstr(lv_label_get_text(dial_value[0]),"7d"));
       if(cfg.skin){lv_area_t a,b;lv_obj_get_coords(dial_root[0],&a);lv_obj_get_coords(dial_root[1],&b);assert(a.y2<b.y1);}}
   }
   page=VOICE;voice_return_page=BADGE;
   const voice_phase_t phases[]={V_READY,V_LISTEN,V_UPLOAD,V_RECOGNIZE,V_THINK,V_CHOICE,V_ACTION,V_SHORT,V_FAILED};
   copy_text(voice_transcript,"请你帮我查看当前正在进行中的任务有哪些。",sizeof(voice_transcript));
   copy_text(voice_options[0],"确认标为已读",sizeof(voice_options[0]));copy_text(voice_options[1],"取消",sizeof(voice_options[1]));
   for(unsigned v=0;v<sizeof(phases)/sizeof(phases[0]);++v){
     voice_phase=phases[v];voice_started=lv_tick_get();voice_volume=65;voice_choice=1;voice_turn=2;
     copy_text(voice_reply,voice_phase==V_CHOICE?"要把这条事项标为已读吗？\n「有敏感事项」\n确认后会同步到所有设备。":"没有听到声音，请靠近麦克风再说一次。",sizeof(voice_reply));
     render();char name[64];snprintf(name,sizeof(name),"skin-%d-voice-%u",cycle,v);shot(name);
     if(voice_phase==V_CHOICE)assert(!lv_obj_has_flag(voice_choices[1],LV_OBJ_FLAG_HIDDEN)&&lv_obj_has_flag(voice_choices[2],LV_OBJ_FLAG_HIDDEN));
   }
   copy_text(voice_reply,LONG_REPLY,sizeof(voice_reply));voice_pages_dirty=true;voice_phase=V_REPLY;voice_result_page=false;voice_page=0;render();
   for(unsigned p=0;p<voice_page_count;++p){voice_page=p;voice_visible=OAC_TEXT_MAX;render();char name[64];snprintf(name,sizeof(name),"skin-%d-reply-%u",cycle,p);shot(name);}
   page=QUOTA_DETAIL;render();idle_stage=1;motion_paused=false;lv_tick_inc(100);motion_tick();
   assert(lv_obj_get_style_bg_opa(meter,LV_PART_INDICATOR)==(cfg.skin==2?LV_OPA_TRANSP:LV_OPA_COVER));
   idle_stage=0;motion_paused=false;
   page=QUOTA;account_index=0;render();press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(account_index==1&&page==QUOTA);
   press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==QUOTA_DETAIL&&account_index==1);
   press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==QUOTA);press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE);
   page=ITEMS;selected=0;render();press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(selected==1&&page==ITEMS);
   press(BSP_BTN_OK,BSP_BTN_DOUBLE);assert(last_action==OCTO_UI_ACTION_OPEN);
   unsigned only_open=submitted;
   octo_ui_show_detail(list[1].id,list[1].title,"核对任务内容",list[1].created_at);tick(NULL);
   assert(page==ACTIONS&&submitted==only_open);
   unsigned no_submit=submitted;page=CONFIRM;action_index=0;confirm_accept=true;pending_action.active=false;render();
   press(BSP_BTN_UP,BSP_BTN_CLICK);
   if(cfg.skin==1){assert(page==CONFIRM&&!confirm_accept);press(BSP_BTN_OK,BSP_BTN_CLICK);}
   assert(page==ACTIONS&&submitted==no_submit);
   press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==DETAIL);press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==ITEMS);
 }
 for(unsigned tier=0;tier<4;++tier){
   cfg.sleep=tier;idle_stage=0;last_input_tick=lv_tick_get();music_idle_armed=true;wake_sound_pending=false;
   music_idle_baseline=sound_completed;final_replay_started=0;
   unsigned cycles=tier==0?1:tier==1?2:4;
   for(unsigned c=1;c<=cycles;++c){sound_running=false;++sound_completed;idle_tick();assert(idle_stage==(tier<3&&c==cycles?1:0));}
   if(tier==3)assert(music_idle_armed);
 }
 cfg.sleep=0;idle_stage=0;music_idle_armed=false;sound_running=false;
 page=BADGE;account_index=3;press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA&&account_index==0);
 page=ITEMS;selected=0;account_index=3;press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==QUOTA&&account_index==0);
 cfg.skin=0;theme_apply();page=BADGE;render();
 puts("PASS: all three skin layouts, 13 pages plus voice phases, A-B-C-A restoration, list selection, long-up return, B confirm cancel without submission");

 FILE *compressed=fopen("../assets/wake_musicbox.adpcm","rb");assert(compressed);
 FILE *reference=fopen("../assets/wake_musicbox-preview.wav","rb");assert(reference);fseek(reference,44,SEEK_SET);
 octo_adpcm_state_t decoder={0};unsigned decoded_count=0;int byte;
 while((byte=fgetc(compressed))!=EOF){for(int half=0;half<2;++half){int16_t pcm=octo_adpcm_decode(&decoder,(byte>>(4*half))&15);int lo=fgetc(reference),hi=fgetc(reference);assert(lo>=0&&hi>=0);assert(pcm==(int16_t)(lo|(hi<<8)));++decoded_count;}}
 assert(decoded_count==720000&&fgetc(reference)==EOF);fclose(reference);fclose(compressed);
 puts("PASS: native C ADPCM matches 720000 reference samples, 45 seconds");
 puts("PASS: 45s dim, 135s screen off, stopped refresh, cached updates, first-key wake, long-OK no action, dim navigation and tick rollover");
 puts("PASS: delayed loading, bounded wait, duplicate prevention, matching confirmation, unsent recovery and unknown result; panel navigation, detail back, next activity, new unread arrival and repeat suppression, protected reading; navigation, confirmation-before-send, cancel, remote removal, long-content action guard, footer bounds; 38 exact-LVGL renders; multi-source selection, 0/1/2/3/4/8 sources, pagination, shrink and current-window precedence");
 octo_glance_t glance={.authorized=true,.configured=true,.count=2};
 for(int j=0;j<2;++j){strcpy(glance.sources[j].tool,j?"claude":"codex");glance.sources[j].partial=true;
 for(int i=0;i<7;++i){snprintf(glance.sources[j].days[i].date,11,"2026-09-%02d",17+i);glance.sources[j].days[i].tokens_known=i!=2;glance.sources[j].days[i].cost_known=i!=2;glance.sources[j].days[i].tokens=(uint64_t)(i+1)*180000000;glance.sources[j].days[i].usd_micro=(uint64_t)(i+1)*23100000;}}
 octo_ui_consumption_update(&glance);page=CONSUMPTION;consumption_widget.day=6;
 for(unsigned skin=0;skin<3;++skin){cfg.skin=skin;theme_apply();consumption_mode=0;render();char name[50];snprintf(name,sizeof(name),"consumption-token-%u",skin);shot(name);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(consumption_mode==1);snprintf(name,sizeof(name),"consumption-usd-%u",skin);shot(name);
 }
 glance.authorized=false;glance.count=0;octo_ui_consumption_update(&glance);render();shot("consumption-revoked");assert(!strcmp(lv_label_get_text(consumption_widget.value),"--"));
 puts("PASS: consumption three skins token/USD and revoked clearing");

}
