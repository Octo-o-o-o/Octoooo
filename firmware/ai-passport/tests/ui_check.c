#include <assert.h>
#include <stdlib.h>
#include <math.h>
#include "../main/octo_ui.c"
#include "../main/octo_adpcm.h"
static unsigned char queue_data[8][sizeof(passport_key_t)];
static size_t qread, qwrite;
QueueHandle_t xQueueCreate(size_t count, size_t size) { assert(count == 8 && size == sizeof(passport_key_t)); return queue_data; }
int xQueueSend(QueueHandle_t q, const void *item, int timeout) { (void)q; (void)timeout; assert(qwrite-qread<8); memcpy(queue_data[qwrite++%8],item,sizeof(passport_key_t));return pdTRUE; }
int xQueueReceive(QueueHandle_t q, void *item, int timeout) { (void)q;(void)timeout; if(qread==qwrite)return 0;memcpy(item,queue_data[qread++%8],sizeof(passport_key_t));return pdTRUE; }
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
static int submitted, last_action;
static void action(octo_ui_action_t a, const char *id, const char *text) { (void)text;assert(strlen(id)==36);last_action=a;++submitted; }
static void press(bsp_btn_t button, bsp_btn_ev_t event) { on_key(button,event,NULL);tick(NULL);lv_obj_update_layout(lv_screen_active()); }
static void shot(const char *name) {
 tick(NULL);
 if(page==VOICE){lv_obj_update_layout(voice_root);lv_area_t b,f;lv_obj_get_coords(voice_body,&b);lv_obj_get_coords(voice_footer,&f);assert(b.y2<f.y1&&f.y2<320);}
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
 assert(octo_ui_start(action)==ESP_OK);
 assert(page==BADGE&&observed_backlight==0&&reveal_active);
 lv_tick_inc(300);tick(NULL);assert(observed_backlight>0&&observed_backlight<65);
 lv_tick_inc(2200);tick(NULL);assert(observed_backlight==65&&!reveal_active&&page==BADGE);
 font_check_file("../main/font-characters.txt",&lv_font_passport_16);
 font_check_file("../main/small-font-characters.txt",&lv_font_passport_small);
 shot("01-connecting");octo_ui_show_pairing("123456","2026-09-12T12:00:00Z");shot("02-pairing");
 octo_ui_set_status("已安全连接",true);assert(render_pending);tick(NULL);assert(!render_pending);assert(page==BADGE);press(BSP_BTN_DOWN,BSP_BTN_CLICK);
 octo_quota_snapshot_t q={.sampler_configured=true,.account_count=1};
 strcpy(q.accounts[0].provider,"Codex");strcpy(q.accounts[0].label,"主账号");strcpy(q.accounts[0].account,"account-1");q.accounts[0].window_count=2;
 q.accounts[0].windows[0].window_minutes=300;q.accounts[0].windows[0].has_value=true;q.accounts[0].windows[0].used_percent=38;strcpy(q.accounts[0].windows[0].resets_at,"2026-09-12T20:00:00Z");
 q.accounts[0].windows[1].window_minutes=10080;q.accounts[0].windows[1].stale=true;
 octo_ui_quota_update(&q);shot("03-quota");press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==QUOTA_DETAIL);shot("03b-quota-detail");press(BSP_BTN_DOWN,BSP_BTN_CLICK);shot("04-unknown-stale");
 press(BSP_BTN_OK,BSP_BTN_CLICK);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==ITEMS);shot("05-empty");
 octo_ui_activity_summary_t item={"12345678-1234-4234-8234-123456789012","需要你确认的任务","2026-09-12T11:00:00Z"};octo_ui_show_list(&item,1);shot("06-item");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(last_action==OCTO_UI_ACTION_OPEN);
 octo_ui_show_detail(item.id,item.title,"这是一条合成测试事项。\n\n请核对任务内容，然后选择标为已读、关闭或固定回复。\n\n支持上下滚动查看完整内容。",item.created_at);shot("07-detail");
 press(BSP_BTN_OK,BSP_BTN_LONG);shot("08-actions");int previous=submitted;press(BSP_BTN_OK,BSP_BTN_CLICK);assert(submitted==previous);shot("09-confirm");press(BSP_BTN_UP,BSP_BTN_CLICK);assert(submitted==previous&&page==ACTIONS);press(BSP_BTN_OK,BSP_BTN_CLICK);press(BSP_BTN_OK,BSP_BTN_CLICK);assert(submitted==previous+1&&last_action==OCTO_UI_ACTION_READ);octo_ui_action_confirmed(OCTO_UI_ACTION_READ,item.id);
 notice=NOTICE_NONE;page=ACTIONS;action_index=2;render();shot("10-reply");press(BSP_BTN_OK,BSP_BTN_CLICK);shot("11-reply-confirm");
 octo_ui_show_list(NULL,0);assert(page==ITEMS);shot("12-removed");
 static char huge[17000];memset(huge,'x',sizeof(huge)-1);octo_ui_show_detail(item.id,"超长事项",huge,item.created_at);assert(detail_truncated);press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==DETAIL);shot("13-long-content");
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
 for(size_t i=0;i<4;++i){assert(!lv_obj_has_flag(dial_root[i],LV_OBJ_FLAG_HIDDEN));lv_area_t arc;lv_obj_get_coords(dial_arc[i],&arc);assert(arc.y1>=30);lv_area_t b;lv_obj_get_coords(dial_root[i],&b);assert(b.y2<312&&b.x2<240);lv_area_t v;lv_obj_get_coords(dial_value[i],&v);assert(v.y2<=b.y2);lv_obj_get_coords(dial_name[i],&v);assert(v.y2<=b.y2);}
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
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==BADGE);shot("25-about");
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==BADGE);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA);shot("26-clean-home");assert(lv_obj_has_flag(hint_label,LV_OBJ_FLAG_HIDDEN));
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==ITEMS);press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==ITEMS);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==QUOTA);
 octo_ui_activity_summary_t list[2]={item,{"22345678-1234-4234-8234-123456789012","第二条事项","2026-09-12T12:00:00Z"}};
 octo_ui_show_list(list,1);assert(page==ITEMS);press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==QUOTA);
 octo_ui_show_list(list,1);assert(page==QUOTA);
 octo_ui_show_list(list,2);assert(page==ITEMS&&selected==1);
 octo_ui_show_detail(list[1].id,list[1].title,"第二条详情",list[1].created_at);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(selected==0&&last_action==OCTO_UI_ACTION_OPEN);
 octo_ui_show_detail(item.id,item.title,"第一条详情",item.created_at);
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==ITEMS);
 octo_ui_show_detail(item.id,item.title,"第一条详情",item.created_at);
 octo_ui_show_list(list,1);octo_ui_show_list(list,2);assert(page==DETAIL);
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==ACTIONS);press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==DETAIL);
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
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==DETAIL&&submitted==sent_before+1);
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

 lv_tick_inc(29999);tick(NULL);assert(idle_stage==0);
 lv_tick_inc(1);tick(NULL);assert(idle_stage==1);
 lv_tick_inc(1600);tick(NULL);assert(observed_backlight==12);
 lv_tick_inc(58400);tick(NULL);assert(idle_stage==2&&observed_backlight==0);
 unsigned sleeping_refreshes=completed_refreshes;
 octo_ui_quota_update(&q);octo_ui_show_list(NULL,0);tick(NULL);
 lv_tick_inc(1000);lv_timer_handler();
 assert(completed_refreshes==sleeping_refreshes&&render_pending&&page==BADGE);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(idle_stage==0&&page==BADGE&&observed_backlight==0&&reveal_active&&!render_pending);
 lv_tick_inc(1850);tick(NULL);assert(observed_backlight==65);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(page==QUOTA);
 page=CONFIRM;action_index=0;int sleep_sent=submitted;
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-90000;tick(NULL);
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==CONFIRM&&submitted==sleep_sent&&idle_stage==0);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-90000;tick(NULL);
 press(BSP_BTN_OK,BSP_BTN_PRESS);assert(idle_stage==0&&page==CONFIRM);
 press(BSP_BTN_OK,BSP_BTN_LONG);assert(page==CONFIRM&&submitted==sleep_sent);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-90000;tick(NULL);
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_DOUBLE);
 assert(page==CONFIRM&&submitted==sleep_sent);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;reveal_active=false;last_input_tick=lv_tick_get()-30000;tick(NULL);press(BSP_BTN_UP,BSP_BTN_CLICK);assert(page==ACTIONS&&observed_backlight==65);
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
     assert(txt.x1>=shell.x1&&txt.x2<=shell.x2&&txt.y1>=shell.y1&&txt.y2<=shell.y2);
   }
 }
 page=QUOTA;motion_page=-1;render();lv_tick_inc(2100);motion_tick();
 for(int i=0;i<4;++i)assert(lv_arc_get_value(dial_arc[i])==arc_target[i]);
 last_input_tick=lv_tick_get()-31000;idle_tick();lv_tick_inc(80);motion_tick();
 assert(motion_paused);
 lv_refr_now(NULL);unsigned dim_refreshes=completed_refreshes;
 for(int i=0;i<10;++i){lv_tick_inc(100);tick(NULL);lv_timer_handler();}
 assert(completed_refreshes==dim_refreshes);
 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-90000;idle_tick();unsigned sound_before=sound_plays;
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

 music_idle_armed=false;wake_sound_pending=false;sound_running=false;last_input_tick=lv_tick_get()-90000;idle_tick();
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
 assert(completed_refreshes>settled);
 for(int i=0;i<4;++i) assert(lv_arc_get_value(dial_arc[i])==arc_target[i]);
 puts("PASS: personal startup and brightness reveal; stationary quota gloss preserves values");
 puts("PASS: detail starts at zero, bar and number grow together, exact final value, same-page window restart, unknown preserved, quota/detail settle without ambient redraw");
 puts("PASS: battery text contained, eight page motion sequences, arc settling, dim stops motion, one wake cue per gesture and navigation preserves audio and double OK stops audio");
 music_idle_armed=true;wake_sound_pending=false;music_idle_baseline=sound_completed;
 sound_running=true;idle_stage=0;last_input_tick=lv_tick_get()-100000;
 idle_tick();assert(idle_stage==0);
 unsigned replay_before=sound_plays;
 ++sound_completed;sound_running=false;idle_tick();assert(sound_plays==replay_before+1&&idle_stage==0);
 sound_running=true;press(BSP_BTN_UP,BSP_BTN_PRESS);assert(music_idle_baseline==sound_completed);
 ++sound_completed;sound_running=false;idle_tick();assert(idle_stage==0&&sound_plays==replay_before+2);
 sound_running=true;lv_tick_inc(45000);++sound_completed;sound_running=false;idle_tick();
 assert(idle_stage==1&&!music_idle_armed);
 lv_tick_inc(1600);idle_tick();assert(observed_backlight==12);
 lv_tick_inc(58400);idle_tick();assert(idle_stage==2&&observed_backlight==0);
 puts("PASS: playback completion gates dim; input resets cycle; final replay then dim and sleep");
 idle_stage=0;last_input_tick=lv_tick_get();page=BADGE;render();
 unsigned business_before=submitted;
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_LONG);
 assert(page==VOICE&&voice_phase==V_LISTEN&&!music_idle_armed&&!wake_sound_pending);
 shot("voice-listening");
 lv_tick_inc(1000);press(BSP_BTN_OK,BSP_BTN_RELEASE);assert(voice_phase==V_THINK);shot("voice-thinking");
 press(BSP_BTN_OK,BSP_BTN_CLICK);assert(page==VOICE&&voice_phase==V_THINK);
 lv_tick_inc(1600);tick(NULL);assert(voice_phase==V_TRANSCRIPT);shot("voice-transcript");
 lv_tick_inc(2800);tick(NULL);assert(voice_phase==V_REPLY&&voice_page==0);
 lv_tick_inc(4000);tick(NULL);shot("voice-reply-1");
 lv_tick_inc(4500);tick(NULL);assert(voice_page==1);
 press(BSP_BTN_UP,BSP_BTN_CLICK);assert(voice_page==0&&!voice_auto);
 lv_tick_inc(10000);tick(NULL);assert(voice_page==0);
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(voice_page==1);shot("voice-manual-2");
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(voice_page==2);shot("voice-manual-3");
 press(BSP_BTN_DOWN,BSP_BTN_CLICK);assert(voice_page==2);
 press(BSP_BTN_UP,BSP_BTN_CLICK);press(BSP_BTN_DOWN,BSP_BTN_LONG);assert(voice_auto);
 lv_tick_inc(8500);tick(NULL);assert(voice_page==2);
 unsigned turn_before=voice_turn;
 press(BSP_BTN_OK,BSP_BTN_PRESS);assert(voice_phase==V_LISTEN);
 lv_tick_inc(1000);press(BSP_BTN_OK,BSP_BTN_RELEASE);assert(voice_turn==turn_before+1&&voice_phase==V_THINK);
 lv_tick_inc(1600);tick(NULL);assert(voice_phase==V_TRANSCRIPT);shot("voice-followup");
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_RELEASE);assert(voice_phase==V_SHORT);shot("voice-too-short");
 lv_tick_inc(2200);tick(NULL);assert(voice_phase==V_READY);
 press(BSP_BTN_OK,BSP_BTN_PRESS);lv_tick_inc(15000);tick(NULL);assert(voice_phase==V_THINK);
 press(BSP_BTN_UP,BSP_BTN_LONG);assert(page==BADGE&&voice_phase==V_READY);
 lv_tick_inc(6000);tick(NULL);assert(page==BADGE&&submitted==business_before);
 music_idle_armed=false;wake_sound_pending=false;last_input_tick=lv_tick_get()-90000;idle_tick();
 press(BSP_BTN_OK,BSP_BTN_PRESS);press(BSP_BTN_OK,BSP_BTN_RELEASE);press(BSP_BTN_OK,BSP_BTN_LONG);
 assert(page==BADGE); /* A held wake gesture must not start the demo. */
 puts("PASS: demo hold/release, thinking, transcript, auto/manual pages, followup, short hold, timeout and safe exit; no business action");
 octo_ui_set_status("已安全连接",true);
 octo_ui_activity_summary_t revoked_item={"11111111-1111-4111-8111-111111111111","private item",""};
 octo_ui_show_list(&revoked_item,1);octo_ui_show_detail(revoked_item.id,"private title","private body","");
 octo_ui_quota_update(&q);pending_action.active=true;strcpy(pending_action.id,revoked_item.id);
 octo_ui_invalidate_projection();tick(NULL);
 assert(!authenticated&&!online&&!count&&!quota_seen&&!quota.account_count);
 assert(!detail_id[0]&&!detail_title[0]&&!detail_body[0]&&!pending_action.active&&page==ITEMS);
 octo_ui_set_status("设备认证失败",false);tick(NULL);assert(!count&&!quota.account_count);
 octo_ui_set_status("已安全连接",true);octo_ui_quota_update(&q);page=QUOTA_DETAIL;
 octo_ui_invalidate_projection();tick(NULL);assert(page==QUOTA&&!quota.account_count);
 shot("revoked-projection");
 octo_ui_set_status("已安全连接",true);octo_ui_show_list(&revoked_item,1);octo_ui_quota_update(&q);
 assert(count==1&&quota.account_count==q.account_count&&authenticated);
 puts("PASS: invalidation clears items, details, quota and pending interaction; failed reconnect stays empty; new authorization repopulates");
 FILE *compressed=fopen("../assets/wake_musicbox.adpcm","rb");assert(compressed);
 FILE *reference=fopen("../assets/wake_musicbox-preview.wav","rb");assert(reference);fseek(reference,44,SEEK_SET);
 octo_adpcm_state_t decoder={0};unsigned decoded_count=0;int byte;
 while((byte=fgetc(compressed))!=EOF){for(int half=0;half<2;++half){int16_t pcm=octo_adpcm_decode(&decoder,(byte>>(4*half))&15);int lo=fgetc(reference),hi=fgetc(reference);assert(lo>=0&&hi>=0);assert(pcm==(int16_t)(lo|(hi<<8)));++decoded_count;}}
 assert(decoded_count==720000&&fgetc(reference)==EOF);fclose(reference);fclose(compressed);
 puts("PASS: native C ADPCM matches 720000 reference samples, 45 seconds");
 puts("PASS: 30s dim, 90s screen off, stopped refresh, cached updates, first-key wake, long-OK no action, dim navigation and tick rollover");
 puts("PASS: delayed loading, bounded wait, duplicate prevention, matching confirmation, unsent recovery and unknown result; panel navigation, detail back, next activity, new unread arrival and repeat suppression, protected reading; navigation, confirmation-before-send, cancel, remote removal, long-content action guard, footer bounds; 38 exact-LVGL renders; multi-source selection, 0/1/2/3/4/8 sources, pagination, shrink and current-window precedence");
}
