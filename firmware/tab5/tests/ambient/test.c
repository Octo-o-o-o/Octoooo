#include <assert.h>
#include <time.h>
static time_t simulated=1767225600;
static time_t simulated_time(time_t *out){if(out)*out=simulated;return simulated;}
#define time simulated_time
#include "../../main/octo_ambient.c"
#undef time
static unsigned char pixels[1280*720*3];
_Alignas(64) static unsigned char buffer[1280*720*3];
static int exits;
static int navigations;
static octo_page_t navigated_page;
static void leave(void){exits++;}
static void navigate(octo_page_t page){navigations++;navigated_page=page;}
bool octo_weather_copy(char *out,size_t size){snprintf(out,size,"晴 23度");return true;}
static void flush(lv_display_t *d,const lv_area_t *a,uint8_t *p){
 for(int y=a->y1;y<=a->y2;y++)memcpy(pixels+(y*1280+a->x1)*3,p+(y-a->y1)*(a->x2-a->x1+1)*3,(a->x2-a->x1+1)*3);lv_display_flush_ready(d);
}
static void click(int child){lv_obj_send_event(lv_obj_get_child(editor,child),LV_EVENT_CLICKED,NULL);}
int main(int argc,char **argv){
 setbuf(stdout,NULL);puts("start");assert(argc==2);lv_init();puts("lv_init");lv_display_t *display=lv_display_create(1280,720);lv_display_set_color_format(display,LV_COLOR_FORMAT_RGB888);
 lv_display_set_buffers(display,buffer,NULL,sizeof(buffer),LV_DISPLAY_RENDER_MODE_FULL);lv_display_set_flush_cb(display,flush);
 puts("show");octo_ambient_show(lv_screen_active(),leave);puts("shown");assert(!strcmp(lv_label_get_text(labels[0]),"08"));assert(!strcmp(lv_label_get_text(clock_minute),"00"));assert(valid(&saved));
 for(int m=0;m<1440;m++){ambient_stop p=ambient_palette(m);float a=ambient_luma(p.sky),b=ambient_luma(p.ink);assert((fmaxf(a,b)+.05f)/(fminf(a,b)+.05f)>=4.5f);}
 assert(lv_obj_get_child_count(editor)==9); /* Eight controls and one explanation; no celestial control. */
 puts("contrast passed");layout before=saved;octo_ambient_edit();click(1);click(3);assert(!draft.item[1].enabled);click(6);assert(!editing&&!memcmp(&saved,&before,sizeof(saved))&&exits==1);
 octo_ambient_edit();click(2);click(3);test_write_failure=1;click(7);assert(editing&&saved.item[2].enabled);test_write_failure=0;click(7);assert(!editing&&!saved.item[2].enabled&&test_size==sizeof(layout));
 puts("transactions passed");layout stored;memcpy(&stored,test_blob,sizeof(stored));assert(valid(&stored)&&!stored.item[2].enabled);stored.item[0].x=-1;assert(!valid(&stored));
 puts("resize");octo_ambient_edit();click(0);for(int i=0;i<80;i++)click(5);assert(valid(&draft));for(int i=0;i<80;i++)click(4);assert(valid(&draft));
 lv_obj_send_event(root,LV_EVENT_CLICKED,NULL);assert(editing&&lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));click(6);
 puts("tap");assert(lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));lv_obj_send_event(root,LV_EVENT_CLICKED,NULL);assert(exits==3&&!lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));
 lv_obj_send_event(root,LV_EVENT_CLICKED,NULL);assert(exits==3&&lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));
 lv_obj_send_event(items[0],LV_EVENT_CLICKED,NULL);assert(exits==3&&!lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));
 octo_ambient_set_navigation(navigate);octo_page_t pages[OCTO_PAGE_COUNT];size_t page_count=octo_pages_visible(pages,OCTO_PAGE_COUNT),first=0;
 while(first<page_count&&pages[first]==OCTO_PAGE_SAVER)first++;assert(first<page_count);
 lv_obj_send_event(lv_obj_get_child(dock,0),LV_EVENT_CLICKED,NULL);assert(navigations==1&&navigated_page==pages[first]&&exits==3&&!lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));
 lv_obj_send_event(items[1],LV_EVENT_CLICKED,NULL);assert(lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));
 octo_ambient_reveal_navigation();octo_ambient_reveal_navigation();assert(!lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));
 lv_tick_inc(10001);octo_ambient_tick();assert(lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));
 layout simple_layout=saved;octo_theme_toggle_console();octo_ambient_show(lv_screen_active(),leave);
 assert(active_style==1&&valid(&saved)&&saved.item[0].x==40&&lv_obj_has_flag(clock_row,LV_OBJ_FLAG_HIDDEN));
 lv_obj_send_event(root,LV_EVENT_CLICKED,NULL);assert(!lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));lv_obj_send_event(root,LV_EVENT_CLICKED,NULL);assert(lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN));
 octo_ambient_edit();click(7);assert(test_console_size==sizeof(layout));octo_theme_toggle_console();octo_ambient_show(lv_screen_active(),leave);assert(!memcmp(&saved,&simple_layout,sizeof(saved)));
 puts("PASS: separate simple/console layouts, saved console layout, tap toggle and original layout restored");
 puts("render");octo_ambient_show(lv_screen_active(),leave);lv_obj_update_layout(root);lv_refr_now(NULL);
 FILE *f=fopen(argv[1],"wb");assert(f);fprintf(f,"P6\n1280 720\n255\n");for(size_t i=0;i<1280*720;i++){unsigned char rgb[3]={pixels[i*3+2],pixels[i*3+1],pixels[i*3]};fwrite(rgb,1,3,f);}fclose(f);
 puts("PASS: 1440 contrasts, clock glyphs, cancel/save/failure/bounds, tap toggles navigation, component taps, page selection, editor isolation, auto-hide, LVGL rendering");return 0;
}
