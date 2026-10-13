#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include "../../shared/consumption_widget.h"
#include "../main/octo_theme.h"
LV_FONT_DECLARE(lv_font_octo_ui_22);
LV_FONT_DECLARE(lv_font_consumption_64);
static void flush(lv_display_t *d,const lv_area_t *a,uint8_t *b){(void)a;(void)b;lv_display_flush_ready(d);}
int main(void){
 char number[40];octo_glance_number(number,sizeof(number),9007199254740991ULL,true);assert(!strcmp(number,"$9.00B"));
 octo_glance_number(number,sizeof(number),1,true);assert(!strcmp(number,"<$0.01"));
 octo_glance_number(number,sizeof(number),0,true);assert(!strcmp(number,"$0.00"));
 octo_glance_number(number,sizeof(number),1000000,false);assert(!strcmp(number,"1.00M"));
 lv_init();lv_display_t *d=lv_display_create(1280,720);static uint8_t buffer[1280*20*4];lv_display_set_buffers(d,buffer,NULL,sizeof(buffer),LV_DISPLAY_RENDER_MODE_PARTIAL);lv_display_set_flush_cb(d,flush);
 lv_obj_t *screen=lv_screen_active();lv_obj_remove_style_all(screen);lv_obj_set_style_bg_opa(screen,255,0);
 octo_glance_widget_t widgets[2];octo_glance_source_t sources[2]={0};
 for(int j=0;j<2;++j){strcpy(sources[j].tool,j?"claude":"codex");sources[j].partial=true;
  for(int i=0;i<7;++i){snprintf(sources[j].days[i].date,11,"2026-09-%02d",17+i);sources[j].days[i].tokens_known=i!=2;sources[j].days[i].cost_known=i!=2;sources[j].days[i].tokens=(uint64_t)(i+1)*180000000;sources[j].days[i].usd_micro=(uint64_t)(i+1)*23100000;}
  octo_glance_widget_create(&widgets[j],screen,560,430,&lv_font_octo_ui_22,&lv_font_consumption_64);lv_obj_set_pos(widgets[j].root,40+j*620,96);
 }
 for(int skin=0;skin<3;++skin){const octo_theme_t *p=octo_theme();lv_obj_set_style_bg_color(screen,lv_color_hex(p->bg),0);
  for(int money=0;money<2;++money){for(int j=0;j<2;++j){widgets[j].money=money;octo_glance_widget_render(&widgets[j],&sources[j],true,true,p->ink,p->accent,p->text,p->line);}
   lv_obj_update_layout(screen);lv_draw_buf_t *buf=lv_snapshot_take(screen,LV_COLOR_FORMAT_RGB888);assert(buf);char name[60];snprintf(name,sizeof(name),"tab5-consumption-%d-%d.ppm",skin,money);FILE *f=fopen(name,"wb");assert(f);fprintf(f,"P6\n1280 720\n255\n");
   for(int y=0;y<720;++y)for(int x=0;x<1280;++x){uint8_t *b=buf->data+y*buf->header.stride+x*3;uint8_t rgb[]={b[2],b[1],b[0]};fwrite(rgb,1,3,f);}fclose(f);lv_draw_buf_destroy(buf);
  }octo_theme_cycle_skin();
 }
 puts("PASS: production Tab5 consumption components and palettes, six renders");
}
