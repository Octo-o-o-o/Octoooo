#include "octo_ambient.h"
#include "ambient_sky.h"
#include "octo_weather.h"
#include "octo_design.h"
#include "octo_console.h"
#include "octo_brand.h"
#include <ctype.h>
#include "nvs.h"
#include <string.h>
#include <time.h>
#include <stdio.h>
LV_FONT_DECLARE(lv_font_octo_pair_140);
LV_FONT_DECLARE(lv_font_octo_pair_56);
LV_FONT_DECLARE(lv_font_octo_ui_25);
LV_FONT_DECLARE(lv_font_octo_ui_32);
/* Separate public canvas: no personal projections or media covers. */
typedef struct { int16_t x,y,w,h; uint8_t enabled,large; } component;
typedef struct { uint32_t version; component item[3]; uint8_t celestial; } layout;
/* Preserve the stored layout shape; celestial is now a reserved byte. */
static layout saved={1,{{190,166,900,210,1,1},{290,392,700,72,1,0},{290,492,700,72,1,0}},0},draft;
static lv_obj_t *root,*ground,*clock_row,*clock_minute,*colon,*dots[2],*items[3],*labels[3],*dock,*editor,*hint;
static lv_color_t ground_color;
static layout cached_layout[2];static bool layout_loaded[2];static int active_style;
static const layout simple_default={1,{{190,166,900,210,1,1},{290,392,700,72,1,0},{290,492,700,72,1,0}},0};
static const layout console_default={1,{{40,134,760,456,1,1},{824,134,416,216,1,0},{824,374,416,216,1,0}},0};
static lv_obj_t *console_clock,*console_labels[3],*console_brand,*console_mark,*console_date_detail,*console_temperature,*console_unit;
static char console_time[6]="--:--";
static bool valid(layout *v);
static void select_layout(void){
 if(layout_loaded[active_style])cached_layout[active_style]=saved;
 active_style=octo_theme_console()?1:0;
 if(layout_loaded[active_style]){saved=cached_layout[active_style];return;}
 saved=active_style?console_default:simple_default;
 nvs_handle_t n;if(nvs_open("ambient",NVS_READONLY,&n)==ESP_OK){layout v;size_t size=sizeof(v);
 if(nvs_get_blob(n,active_style?"console_layout":"layout",&v,&size)==ESP_OK&&size==sizeof(v)&&valid(&v))saved=v;
 nvs_close(n);}saved.celestial=0;layout_loaded[active_style]=true;
}
static int selected,minute=-1;static bool editing;static uint32_t controls_at;static void(*exit_fn)(void);
static void(*navigate_fn)(octo_page_t);
void octo_ambient_set_navigation(void (*navigate)(octo_page_t)){navigate_fn=navigate;}
static bool valid(layout *v){if(v->version!=1)return false;for(int i=0;i<3;i++){component c=v->item[i];if(c.x<16||c.y<32||c.w<160||c.h<56||c.x+c.w>1264||c.y+c.h>590||c.enabled>1||c.large>1)return false;}return true;}
static lv_obj_t *box(lv_obj_t *p){lv_obj_t *o=lv_obj_create(p);lv_obj_remove_style_all(o);lv_obj_remove_flag(o,LV_OBJ_FLAG_SCROLLABLE);return o;}
static void draw_ground(lv_event_t *e){
 lv_layer_t *layer=lv_event_get_layer(e);lv_area_t area;lv_obj_get_coords(ground,&area);
 lv_draw_triangle_dsc_t d;lv_draw_triangle_dsc_init(&d);d.color=ground_color;d.opa=255;
 for(int i=0;i<64;i++){int x=i*20;float q=(x/1280.f-.5f)/.5f;float r=((x+20)/1280.f-.5f)/.5f;int y=(.76f+.16f*q*q)*720;int z=(.76f+.16f*r*r)*720;
 d.p[0]=(lv_point_precise_t){area.x1+x,area.y1+y};d.p[1]=(lv_point_precise_t){area.x1+x+21,area.y1+z};d.p[2]=(lv_point_precise_t){area.x1+x+21,area.y1+720};lv_draw_triangle(layer,&d);
 d.p[1]=d.p[2];d.p[2]=(lv_point_precise_t){area.x1+x,area.y1+720};lv_draw_triangle(layer,&d);}
}
static void arrange(void){layout *v=editing?&draft:&saved;for(int i=0;i<3;i++){component c=v->item[i];lv_obj_set_pos(items[i],c.x,c.y);lv_obj_set_size(items[i],c.w,c.h);if(c.enabled)lv_obj_remove_flag(items[i],LV_OBJ_FLAG_HIDDEN);else lv_obj_add_flag(items[i],LV_OBJ_FLAG_HIDDEN);lv_obj_set_style_border_width(items[i],0,0);lv_obj_set_style_outline_width(items[i],editing?2:0,0);lv_obj_set_style_outline_pad(items[i],0,0);lv_obj_set_style_outline_color(items[i],lv_color_hex(i==selected?octo_theme()->accent:octo_theme()->line),0);lv_obj_set_style_text_font(labels[i],i==0?(c.large?&lv_font_octo_pair_140:&lv_font_octo_pair_56):&lv_font_octo_ui_32,0);lv_obj_center(labels[i]);}const lv_font_t *f=v->item[0].large?&lv_font_octo_pair_140:&lv_font_octo_pair_56;
 lv_obj_set_style_text_font(clock_minute,f,0);lv_obj_set_size(colon,v->item[0].large?32:16,f->line_height);int dot=v->item[0].large?8:4;
 for(int j=0;j<2;j++){lv_obj_set_size(dots[j],dot,dot);lv_obj_align(dots[j],LV_ALIGN_CENTER,0,(j?1:-1)*(int)(f->line_height*.15f));}
 lv_obj_center(clock_row);
 bool console=octo_theme_console();
 for(int i=0;i<3;i++){
  lv_obj_set_style_bg_opa(items[i],console?LV_OPA_COVER:LV_OPA_TRANSP,0);lv_obj_set_style_bg_color(items[i],lv_color_hex(octo_theme()->card),0);
  if(console&&i){lv_obj_remove_flag(console_labels[i],LV_OBJ_FLAG_HIDDEN);}
  else lv_obj_add_flag(console_labels[i],LV_OBJ_FLAG_HIDDEN);
 }
 lv_obj_set_size(console_clock,v->item[0].w-64,v->item[0].h-64);lv_obj_set_pos(console_clock,32,32);
 if(console){
  lv_obj_set_style_text_font(labels[1],&lv_font_octo_pair_56,0);lv_obj_align(labels[1],LV_ALIGN_LEFT_MID,24,12);
  lv_obj_set_style_text_font(labels[2],&lv_font_octo_ui_32,0);
 }
 lv_obj_set_pos(console_date_detail,144,100);lv_obj_set_pos(console_temperature,160,76);lv_obj_set_pos(console_unit,252,104);
 if(console&&!editing){lv_obj_remove_flag(console_clock,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(clock_row,LV_OBJ_FLAG_HIDDEN);}
 else {lv_obj_add_flag(console_clock,LV_OBJ_FLAG_HIDDEN);lv_obj_remove_flag(clock_row,LV_OBJ_FLAG_HIDDEN);}
 lv_obj_t *chrome[]={console_brand,console_mark,console_date_detail};for(int i=0;i<3;i++)if(console)lv_obj_remove_flag(chrome[i],LV_OBJ_FLAG_HIDDEN);else lv_obj_add_flag(chrome[i],LV_OBJ_FLAG_HIDDEN);
 lv_obj_invalidate(console_mark);
 if(console)lv_obj_add_flag(ground,LV_OBJ_FLAG_HIDDEN);else lv_obj_remove_flag(ground,LV_OBJ_FLAG_HIDDEN);
 octo_console_tree(root);
 /* Editor selection remains visible above the console's shared panel style. */
 for(int i=0;i<3;i++)lv_obj_set_style_outline_width(items[i],editing?2:0,LV_STATE_USER_1);
 minute=-1;}
static void drag(lv_event_t *e){if(!editing||!lv_indev_active())return;int i=(int)(intptr_t)lv_event_get_user_data(e);selected=i;lv_point_t d;lv_indev_get_vect(lv_indev_active(),&d);component *c=&draft.item[i];c->x=LV_CLAMP(16,c->x+d.x,1264-c->w);c->y=LV_CLAMP(32,c->y+d.y,590-c->h);arrange();}
static void action(lv_event_t *e){int a=(int)(intptr_t)lv_event_get_user_data(e);controls_at=lv_tick_get();
 if(a>=20){if(navigate_fn)navigate_fn((octo_page_t)(a-20));return;}
 if(a==0){draft=saved;editing=true;lv_obj_remove_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);}
 else if(a==1){exit_fn();return;}
 else if(a==2){nvs_handle_t n;esp_err_t r=nvs_open("ambient",NVS_READWRITE,&n);if(r==ESP_OK){draft.celestial=0;r=nvs_set_blob(n,active_style?"console_layout":"layout",&draft,sizeof(draft));if(r==ESP_OK)r=nvs_commit(n);nvs_close(n);}if(r!=ESP_OK){lv_label_set_text(hint,"保存失败，布局已保留，请重试或取消");return;}saved=draft;editing=false;}
 else if(a==3)editing=false;
 else if(a>=10&&a<=12)selected=a-10;
 else if(a==4)draft.item[selected].enabled=!draft.item[selected].enabled;
 else if(a==5||a==6){component *c=&draft.item[selected];int delta=a==5?24:-24;c->w=LV_CLAMP(160,c->w+delta,1264-c->x);c->h=LV_CLAMP(56,c->h+delta/2,590-c->y);if(selected==0)c->large=c->h>=160&&c->w>=650;}

 if(!editing){lv_obj_add_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);exit_fn();}arrange();octo_ambient_tick();}
static void button(lv_obj_t *p,const char *s,int a,int x,int w){lv_obj_t *b=lv_button_create(p);lv_obj_set_pos(b,x,0);lv_obj_set_size(b,w,64);lv_obj_set_style_bg_color(b,lv_color_hex(0x283542),0);lv_obj_set_style_shadow_width(b,0,0);lv_obj_t *l=lv_label_create(b);lv_obj_set_style_text_font(l,octo_design_font(0),0);lv_label_set_text(l,s);lv_obj_center(l);octo_design_button(b,a==2);lv_obj_add_event_cb(b,action,LV_EVENT_CLICKED,(void*)(intptr_t)a);}
void octo_ambient_hide(void){if(!root)return;editing=false;lv_obj_add_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(root,LV_OBJ_FLAG_HIDDEN);}
bool octo_ambient_is_editing(void){return root&&!lv_obj_has_flag(root,LV_OBJ_FLAG_HIDDEN)&&editing;}
void octo_ambient_reveal_navigation(void){if(root&&!editing){controls_at=lv_tick_get();lv_obj_remove_flag(dock,LV_OBJ_FLAG_HIDDEN);}}
static void toggle_navigation(lv_event_t *e){
 (void)e;if(editing)return;
 if(lv_obj_has_flag(dock,LV_OBJ_FLAG_HIDDEN))octo_ambient_reveal_navigation();
 else lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);
}
void octo_ambient_show(lv_obj_t *parent,void(*leave)(void)){
 exit_fn=leave;select_layout();if(!root){
 root=box(parent);lv_obj_set_size(root,1280,720);lv_obj_set_style_bg_opa(root,255,0);lv_obj_add_flag(root,LV_OBJ_FLAG_CLICKABLE);lv_obj_add_event_cb(root,toggle_navigation,LV_EVENT_CLICKED,NULL);
 ground=box(root);lv_obj_set_size(ground,1280,720);lv_obj_remove_flag(ground,LV_OBJ_FLAG_CLICKABLE);lv_obj_add_event_cb(ground,draw_ground,LV_EVENT_DRAW_MAIN,NULL);
 for(int i=0;i<3;i++){items[i]=box(root);lv_obj_add_flag(items[i],LV_OBJ_FLAG_CLICKABLE|LV_OBJ_FLAG_EVENT_BUBBLE);lv_obj_add_event_cb(items[i],drag,LV_EVENT_PRESSING,(void*)(intptr_t)i);labels[i]=lv_label_create(items[i]);lv_obj_set_style_text_align(labels[i],LV_TEXT_ALIGN_CENTER,0);lv_obj_remove_flag(labels[i],LV_OBJ_FLAG_CLICKABLE);}
 console_mark=octo_brand_canvas_create(root);lv_obj_set_pos(console_mark,40,37);
 console_brand=lv_label_create(root);lv_label_set_text(console_brand,"Anyvia");lv_obj_set_pos(console_brand,100,34);lv_obj_set_style_text_font(console_brand,&lv_font_octo_ui_32,0);
 for(int i=0;i<3;i++){console_labels[i]=lv_label_create(items[i]);lv_label_set_text(console_labels[i],i==2?"天气":"");lv_obj_set_pos(console_labels[i],24,22);lv_obj_set_style_text_font(console_labels[i],&lv_font_octo_ui_25,0);}
 console_date_detail=lv_label_create(items[1]);lv_obj_set_style_text_font(console_date_detail,&lv_font_octo_ui_32,0);
 console_temperature=lv_label_create(items[2]);lv_obj_set_style_text_font(console_temperature,&lv_font_octo_pair_56,0);
 console_unit=lv_label_create(items[2]);lv_label_set_text(console_unit,"度");lv_obj_set_style_text_font(console_unit,&lv_font_octo_ui_25,0);
 console_clock=box(items[0]);lv_obj_remove_flag(console_clock,LV_OBJ_FLAG_CLICKABLE);lv_obj_add_event_cb(console_clock,octo_console_clock,LV_EVENT_DRAW_MAIN,console_time);
 octo_console_attach(root);
 clock_row=box(items[0]);lv_obj_set_size(clock_row,LV_SIZE_CONTENT,LV_SIZE_CONTENT);lv_obj_set_flex_flow(clock_row,LV_FLEX_FLOW_ROW);lv_obj_set_flex_align(clock_row,LV_FLEX_ALIGN_CENTER,LV_FLEX_ALIGN_CENTER,LV_FLEX_ALIGN_CENTER);lv_obj_remove_flag(clock_row,LV_OBJ_FLAG_CLICKABLE);
 lv_obj_set_parent(labels[0],clock_row);colon=box(clock_row);lv_obj_remove_flag(colon,LV_OBJ_FLAG_CLICKABLE);
 for(int j=0;j<2;j++){dots[j]=box(colon);lv_obj_set_style_bg_opa(dots[j],255,0);lv_obj_set_style_radius(dots[j],LV_RADIUS_CIRCLE,0);lv_obj_remove_flag(dots[j],LV_OBJ_FLAG_CLICKABLE);}
 clock_minute=lv_label_create(clock_row);lv_obj_remove_flag(clock_minute,LV_OBJ_FLAG_CLICKABLE);

 dock=box(root);lv_obj_set_size(dock,1200,64);lv_obj_set_pos(dock,40,624);
 editor=box(root);lv_obj_set_size(editor,1200,120);lv_obj_set_pos(editor,40,600);
 button(editor,"时间",10,0,120);button(editor,"日期",11,132,120);button(editor,"天气",12,264,120);button(editor,"添加 / 隐藏",4,396,184);button(editor,"-",6,592,64);button(editor,"+",5,668,64);button(editor,"取消",3,860,152);button(editor,"保存",2,1024,176);
 hint=lv_label_create(editor);lv_obj_set_pos(hint,0,78);lv_obj_set_style_text_font(hint,&lv_font_octo_ui_25,0);lv_label_set_text(hint,"选组件后拖动；+ / - 调整大小，保存后保留");}
 lv_obj_clean(dock);octo_page_t pages[OCTO_PAGE_COUNT];size_t count=octo_pages_visible(pages,OCTO_PAGE_COUNT),slots=0;
 for(size_t i=0;i<count;i++)if(pages[i]!=OCTO_PAGE_SAVER)slots++;
 int width=slots?(1200-(int)(slots-1)*12)/(int)slots:1200,index=0;
 for(size_t i=0;i<count;i++)if(pages[i]!=OCTO_PAGE_SAVER){button(dock,octo_page_title(pages[i]),20+pages[i],index*(width+12),width);index++;}
 editing=false;controls_at=lv_tick_get();lv_obj_remove_flag(root,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);lv_obj_move_foreground(root);arrange();octo_ambient_tick();}
void octo_ambient_tick(void){if(!root||lv_obj_has_flag(root,LV_OBJ_FLAG_HIDDEN))return;time_t now=time(NULL)+CONFIG_OCTO_TZ_OFFSET_MINUTES*60;struct tm t;gmtime_r(&now,&t);int m=t.tm_hour*60+t.tm_min;
 if(!editing&&lv_tick_get()-controls_at>10000)lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);
 if(m!=minute){minute=m;ambient_stop p=ambient_palette(m);if(octo_theme_console()){p.sky=octo_theme()->bg;p.ink=octo_theme()->ink;}lv_obj_set_style_bg_color(root,lv_color_hex(p.sky),0);ground_color=lv_color_hex(p.earth);lv_obj_invalidate(ground);lv_obj_set_style_text_color(clock_minute,lv_color_hex(p.ink),0);for(int j=0;j<2;j++)lv_obj_set_style_bg_color(dots[j],lv_color_hex(p.ink),0);for(int i=0;i<3;i++)lv_obj_set_style_text_color(labels[i],lv_color_hex(p.ink),0);lv_obj_set_style_text_color(hint,lv_color_hex(p.ink),0);
 lv_obj_set_style_text_color(console_brand,lv_color_hex(p.ink),0);lv_obj_set_style_text_color(console_date_detail,lv_color_hex(p.ink),0);
 for(int i=0;i<3;i++)lv_obj_set_style_text_color(console_labels[i],lv_color_hex(octo_theme()->muted),0);
 lv_obj_set_style_text_color(console_temperature,lv_color_hex(p.ink),0);lv_obj_set_style_text_color(console_unit,lv_color_hex(octo_theme()->muted),0);

 const lv_font_t *clock_font=(editing?draft:saved).item[0].large?&lv_font_octo_pair_140:&lv_font_octo_pair_56;if(t.tm_year>=126){lv_obj_set_style_text_font(labels[0],clock_font,0);lv_obj_set_style_text_font(clock_minute,clock_font,0);}
 char text[64];if(t.tm_year<126)snprintf(text,sizeof(text),"--:--");else strftime(text,sizeof(text),"%H:%M",&t);snprintf(console_time,sizeof(console_time),"%.5s",text);lv_obj_invalidate(console_clock);text[2]=0;if(t.tm_year<126)lv_obj_set_style_text_font(labels[0],&lv_font_octo_ui_32,0);lv_label_set_text(labels[0],t.tm_year<126?"未校时":text);lv_label_set_text(clock_minute,t.tm_year<126?"":text+3);snprintf(text,sizeof(text),"%d / %02d / %02d",t.tm_year+1900,t.tm_mon+1,t.tm_mday);lv_label_set_text(labels[1],t.tm_year<126?"":text);
 if(octo_theme_console()&&t.tm_year>=126){
  snprintf(text,sizeof(text),"%d / %02d",t.tm_year+1900,t.tm_mon+1);lv_label_set_text(console_labels[1],text);
  snprintf(text,sizeof(text),"%02d",t.tm_mday);lv_label_set_text(labels[1],text);
  const char *days[]={"周日","周一","周二","周三","周四","周五","周六"};lv_label_set_text(console_date_detail,days[t.tm_wday]);
 }else {lv_label_set_text(console_labels[1],"");lv_label_set_text(console_date_detail,"");}
}
 char weather[OCTO_WEATHER_TEXT_MAX];bool available=octo_weather_copy(weather,sizeof(weather));
 lv_label_set_text(labels[2],available?weather:(editing||octo_theme_console()?"暂无数据":""));
 lv_obj_add_flag(console_temperature,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(console_unit,LV_OBJ_FLAG_HIDDEN);
 if(octo_theme_console()){
  lv_obj_align(labels[1],LV_ALIGN_LEFT_MID,24,12);lv_obj_align(labels[2],LV_ALIGN_LEFT_MID,24,12);
  if(available){char *number=weather;while(*number&&!isdigit((unsigned char)*number)&&*number!='-')number++;
   if(*number){char *end=number;if(*end=='-')end++;while(isdigit((unsigned char)*end))end++;
    if(end>number&&end-number<6){char value[8];snprintf(value,sizeof(value),"%.*s",(int)(end-number),number);lv_label_set_text(console_temperature,value);lv_obj_set_style_text_font(console_temperature,value[0]=='-'?&lv_font_octo_ui_32:&lv_font_octo_pair_56,0);
     while(number>weather&&number[-1]==' '){number--;}
     *number=0;lv_label_set_text(labels[2],weather);
     lv_obj_remove_flag(console_temperature,LV_OBJ_FLAG_HIDDEN);lv_obj_update_layout(console_temperature);lv_obj_set_x(console_unit,160+lv_obj_get_width(console_temperature)+8);lv_obj_remove_flag(console_unit,LV_OBJ_FLAG_HIDDEN);
    }
   }
  }
 }else for(int i=1;i<3;i++)lv_obj_align(labels[i],LV_ALIGN_CENTER,0,0);
 lv_obj_center(clock_row);}

void octo_ambient_edit(void){if(!root)return;select_layout();draft=saved;editing=true;lv_obj_remove_flag(root,LV_OBJ_FLAG_HIDDEN);lv_obj_move_foreground(root);lv_obj_remove_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);arrange();octo_ambient_tick();lv_obj_update_layout(root);lv_obj_invalidate(root);}
