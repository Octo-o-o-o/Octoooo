#include "octo_ambient.h"
#include "ambient_sky.h"
#include "octo_weather.h"
#include "nvs.h"
#include <string.h>
#include <time.h>
#include <stdio.h>
LV_FONT_DECLARE(lv_font_octo_pair_140);
LV_FONT_DECLARE(lv_font_octo_pair_56);
LV_FONT_DECLARE(lv_font_octo_ui_25);
/* Separate public canvas: no personal projections or media covers. */
typedef struct { int16_t x,y,w,h; uint8_t enabled,large; } component;
typedef struct { uint32_t version; component item[3]; uint8_t celestial; } layout;
static layout saved={1,{{290,180,700,180,1,1},{390,380,500,60,1,0},{390,470,500,60,1,0}},1},draft;
static lv_obj_t *root,*orb,*ground,*clock_row,*clock_minute,*colon,*dots[2],*items[3],*labels[3],*dock,*editor,*hint;
static lv_color_t ground_color;
static int selected,minute=-1;static bool editing;static uint32_t controls_at;static void(*exit_fn)(void);
static bool valid(layout *v){if(v->version!=1||v->celestial>1)return false;for(int i=0;i<3;i++){component c=v->item[i];if(c.x<16||c.y<32||c.w<160||c.h<56||c.x+c.w>1264||c.y+c.h>590||c.enabled>1||c.large>1)return false;}return true;}
static lv_obj_t *box(lv_obj_t *p){lv_obj_t *o=lv_obj_create(p);lv_obj_remove_style_all(o);lv_obj_remove_flag(o,LV_OBJ_FLAG_SCROLLABLE);return o;}
static void draw_ground(lv_event_t *e){
 lv_layer_t *layer=lv_event_get_layer(e);lv_area_t area;lv_obj_get_coords(ground,&area);
 lv_draw_triangle_dsc_t d;lv_draw_triangle_dsc_init(&d);d.color=ground_color;d.opa=255;
 for(int i=0;i<64;i++){int x=i*20;float q=(x/1280.f-.5f)/.5f;float r=((x+20)/1280.f-.5f)/.5f;int y=(.76f+.16f*q*q)*720;int z=(.76f+.16f*r*r)*720;
 d.p[0]=(lv_point_precise_t){area.x1+x,area.y1+y};d.p[1]=(lv_point_precise_t){area.x1+x+21,area.y1+z};d.p[2]=(lv_point_precise_t){area.x1+x+21,area.y1+720};lv_draw_triangle(layer,&d);
 d.p[1]=d.p[2];d.p[2]=(lv_point_precise_t){area.x1+x,area.y1+720};lv_draw_triangle(layer,&d);}
}
static void arrange(void){layout *v=editing?&draft:&saved;for(int i=0;i<3;i++){component c=v->item[i];lv_obj_set_pos(items[i],c.x,c.y);lv_obj_set_size(items[i],c.w,c.h);if(c.enabled)lv_obj_remove_flag(items[i],LV_OBJ_FLAG_HIDDEN);else lv_obj_add_flag(items[i],LV_OBJ_FLAG_HIDDEN);lv_obj_set_style_border_width(items[i],editing?2:0,0);lv_obj_set_style_border_color(items[i],lv_color_hex(i==selected?0x9b735a:0x90999f),0);lv_obj_set_style_text_font(labels[i],i==0?(c.large?&lv_font_octo_pair_140:&lv_font_octo_pair_56):&lv_font_octo_ui_25,0);lv_obj_center(labels[i]);}const lv_font_t *f=v->item[0].large?&lv_font_octo_pair_140:&lv_font_octo_pair_56;
 lv_obj_set_style_text_font(clock_minute,f,0);lv_obj_set_size(colon,v->item[0].large?32:16,f->line_height);int dot=v->item[0].large?8:4;
 for(int j=0;j<2;j++){lv_obj_set_size(dots[j],dot,dot);lv_obj_align(dots[j],LV_ALIGN_CENTER,0,(j?1:-1)*(int)(f->line_height*.15f));}
 lv_obj_center(clock_row);minute=-1;}
static void drag(lv_event_t *e){if(!editing)return;int i=(int)(intptr_t)lv_event_get_user_data(e);selected=i;lv_point_t d;lv_indev_get_vect(lv_indev_active(),&d);component *c=&draft.item[i];c->x=LV_CLAMP(16,c->x+d.x,1264-c->w);c->y=LV_CLAMP(32,c->y+d.y,590-c->h);arrange();}
static void action(lv_event_t *e){int a=(int)(intptr_t)lv_event_get_user_data(e);controls_at=lv_tick_get();
 if(a==0){draft=saved;editing=true;lv_obj_remove_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);}
 else if(a==1){exit_fn();return;}
 else if(a==2){nvs_handle_t n;esp_err_t r=nvs_open("ambient",NVS_READWRITE,&n);if(r==ESP_OK){r=nvs_set_blob(n,"layout",&draft,sizeof(draft));if(r==ESP_OK)r=nvs_commit(n);nvs_close(n);}if(r!=ESP_OK){lv_label_set_text(hint,"保存失败，请重试");return;}saved=draft;editing=false;}
 else if(a==3)editing=false;
 else if(a>=10&&a<=12)selected=a-10;
 else if(a==4)draft.item[selected].enabled=!draft.item[selected].enabled;
 else if(a==5||a==6){component *c=&draft.item[selected];int delta=a==5?24:-24;c->w=LV_CLAMP(160,c->w+delta,1264-c->x);c->h=LV_CLAMP(56,c->h+delta/2,590-c->y);if(selected==0)c->large=c->h>=160&&c->w>=650;}
 else if(a==7)draft.celestial=!draft.celestial;
 if(!editing){lv_obj_add_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);exit_fn();}arrange();octo_ambient_tick();}
static void button(lv_obj_t *p,const char *s,int a,int x,int w){lv_obj_t *b=lv_button_create(p);lv_obj_set_pos(b,x,0);lv_obj_set_size(b,w,56);lv_obj_set_style_bg_color(b,lv_color_hex(0x283542),0);lv_obj_set_style_shadow_width(b,0,0);lv_obj_t *l=lv_label_create(b);lv_obj_set_style_text_font(l,&lv_font_octo_ui_25,0);lv_label_set_text(l,s);lv_obj_center(l);lv_obj_add_event_cb(b,action,LV_EVENT_CLICKED,(void*)(intptr_t)a);}
static void reveal(lv_event_t *e){(void)e;if(!editing)exit_fn();}
void octo_ambient_show(lv_obj_t *parent,void(*leave)(void)){
 exit_fn=leave;if(!root){nvs_handle_t n;if(nvs_open("ambient",NVS_READONLY,&n)==ESP_OK){layout v;size_t size=sizeof(v);if(nvs_get_blob(n,"layout",&v,&size)==ESP_OK&&size==sizeof(v)&&valid(&v))saved=v;nvs_close(n);}
 root=box(parent);lv_obj_set_size(root,1280,720);lv_obj_set_style_bg_opa(root,255,0);lv_obj_add_flag(root,LV_OBJ_FLAG_CLICKABLE);lv_obj_add_event_cb(root,reveal,LV_EVENT_CLICKED,NULL);
 orb=box(root);lv_obj_set_size(orb,94,94);lv_obj_set_style_radius(orb,LV_RADIUS_CIRCLE,0);lv_obj_set_style_bg_opa(orb,225,0);lv_obj_remove_flag(orb,LV_OBJ_FLAG_CLICKABLE);
 ground=box(root);lv_obj_set_size(ground,1280,720);lv_obj_remove_flag(ground,LV_OBJ_FLAG_CLICKABLE);lv_obj_add_event_cb(ground,draw_ground,LV_EVENT_DRAW_MAIN,NULL);
 for(int i=0;i<3;i++){items[i]=box(root);lv_obj_add_flag(items[i],LV_OBJ_FLAG_CLICKABLE|LV_OBJ_FLAG_EVENT_BUBBLE);lv_obj_add_event_cb(items[i],drag,LV_EVENT_PRESSING,(void*)(intptr_t)i);labels[i]=lv_label_create(items[i]);lv_obj_set_style_text_align(labels[i],LV_TEXT_ALIGN_CENTER,0);lv_obj_remove_flag(labels[i],LV_OBJ_FLAG_CLICKABLE);}
 clock_row=box(items[0]);lv_obj_set_size(clock_row,LV_SIZE_CONTENT,LV_SIZE_CONTENT);lv_obj_set_flex_flow(clock_row,LV_FLEX_FLOW_ROW);lv_obj_set_flex_align(clock_row,LV_FLEX_ALIGN_CENTER,LV_FLEX_ALIGN_CENTER,LV_FLEX_ALIGN_CENTER);lv_obj_remove_flag(clock_row,LV_OBJ_FLAG_CLICKABLE);
 lv_obj_set_parent(labels[0],clock_row);colon=box(clock_row);lv_obj_remove_flag(colon,LV_OBJ_FLAG_CLICKABLE);
 for(int j=0;j<2;j++){dots[j]=box(colon);lv_obj_set_style_bg_opa(dots[j],255,0);lv_obj_set_style_radius(dots[j],LV_RADIUS_CIRCLE,0);lv_obj_remove_flag(dots[j],LV_OBJ_FLAG_CLICKABLE);}
 clock_minute=lv_label_create(clock_row);lv_obj_remove_flag(clock_minute,LV_OBJ_FLAG_CLICKABLE);

 dock=box(root);lv_obj_set_size(dock,1180,60);lv_obj_set_pos(dock,50,635);button(dock,"布局",0,0,120);button(dock,"进入 Anyvia",1,990,190);
 editor=box(root);lv_obj_set_size(editor,1240,116);lv_obj_set_pos(editor,20,600);
 button(editor,"时间",10,0,100);button(editor,"日期",11,110,100);button(editor,"天气",12,220,100);button(editor,"添加/隐藏",4,330,170);button(editor,"-",6,510,65);button(editor,"+",5,585,65);button(editor,"日月",7,660,100);button(editor,"取消",3,950,120);button(editor,"保存",2,1080,120);
 hint=lv_label_create(editor);lv_obj_set_pos(hint,0,66);lv_obj_set_style_text_font(hint,&lv_font_octo_ui_25,0);lv_label_set_text(hint,"选组件后拖动；+ / - 调整大小，保存后保留");}
 editing=false;lv_obj_add_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);lv_obj_move_foreground(root);arrange();octo_ambient_tick();}
void octo_ambient_tick(void){if(!root)return;time_t now=time(NULL)+CONFIG_OCTO_TZ_OFFSET_MINUTES*60;struct tm t;gmtime_r(&now,&t);int m=t.tm_hour*60+t.tm_min;layout *v=editing?&draft:&saved;
 if(!editing&&lv_tick_get()-controls_at>10000)lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);
 if(m!=minute){minute=m;ambient_stop p=ambient_palette(m);lv_obj_set_style_bg_color(root,lv_color_hex(p.sky),0);ground_color=lv_color_hex(p.earth);lv_obj_invalidate(ground);lv_obj_set_style_text_color(clock_minute,lv_color_hex(p.ink),0);for(int j=0;j<2;j++)lv_obj_set_style_bg_color(dots[j],lv_color_hex(p.ink),0);for(int i=0;i<3;i++)lv_obj_set_style_text_color(labels[i],lv_color_hex(p.ink),0);lv_obj_set_style_text_color(hint,lv_color_hex(p.ink),0);
 float x,y;int sun;ambient_orbit(m,&x,&y,&sun);lv_obj_set_pos(orb,x*1280-47,y*720-30);lv_obj_set_style_bg_color(orb,lv_color_hex(sun?0xffe1aa:0xd9e1e9),0);if(v->celestial)lv_obj_remove_flag(orb,LV_OBJ_FLAG_HIDDEN);else lv_obj_add_flag(orb,LV_OBJ_FLAG_HIDDEN);
 char text[64];if(t.tm_year<124)snprintf(text,sizeof(text),"--:--");else strftime(text,sizeof(text),"%H:%M",&t);text[2]=0;lv_label_set_text(labels[0],t.tm_year<124?"":text);lv_label_set_text(clock_minute,t.tm_year<124?"":text+3);snprintf(text,sizeof(text),"%d / %02d / %02d",t.tm_year+1900,t.tm_mon+1,t.tm_mday);lv_label_set_text(labels[1],t.tm_year<124?"":text);}
 char weather[OCTO_WEATHER_TEXT_MAX];lv_label_set_text(labels[2],octo_weather_copy(weather,sizeof(weather))?weather:(editing?"天气暂无数据":""));for(int i=1;i<3;i++)lv_obj_center(labels[i]);lv_obj_center(clock_row);}

void octo_ambient_edit(void){if(!root)return;draft=saved;editing=true;lv_obj_remove_flag(editor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(dock,LV_OBJ_FLAG_HIDDEN);arrange();octo_ambient_tick();}
