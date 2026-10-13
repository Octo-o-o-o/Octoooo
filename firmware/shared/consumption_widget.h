#pragma once
#include "consumption_glance.h"
#include "lvgl.h"
#include <string.h>
#include <stdio.h>
/* Fixed-capacity chart: no smoothing across unknown days, no animated counters. */
typedef struct {
 lv_obj_t *root,*title,*value,*unit,*note,*bars[7],*ticks[7];
 const lv_font_t *small,*large; int width,height,day; bool money,compact;
} octo_glance_widget_t;
static void octo_glance_widget_create(octo_glance_widget_t *w,lv_obj_t *parent,int width,int height,const lv_font_t *small,const lv_font_t *large) {
 memset(w,0,sizeof(*w));w->width=width;w->height=height;w->small=small;w->large=large;w->compact=width<300;w->day=6;
 w->root=lv_obj_create(parent);lv_obj_remove_style_all(w->root);lv_obj_set_size(w->root,width,height);lv_obj_remove_flag(w->root,LV_OBJ_FLAG_SCROLLABLE);
 lv_obj_t **labels[]={&w->title,&w->value,&w->unit,&w->note};
 for(unsigned i=0;i<4;++i){*labels[i]=lv_label_create(w->root);lv_obj_set_width(*labels[i],width);lv_obj_set_style_text_font(*labels[i],i==1?large:small,0);}
 lv_obj_set_pos(w->title,0,0);lv_obj_set_pos(w->value,0,w->compact?30:54);lv_obj_set_pos(w->unit,0,w->compact?79:145);lv_obj_set_pos(w->note,0,height-(w->compact?44:64));
 for(int i=0;i<7;++i){w->bars[i]=lv_obj_create(w->root);lv_obj_remove_style_all(w->bars[i]);lv_obj_remove_flag(w->bars[i],LV_OBJ_FLAG_SCROLLABLE);w->ticks[i]=lv_label_create(w->root);lv_obj_set_style_text_font(w->ticks[i],small,0);}
}
static void octo_glance_widget_render(octo_glance_widget_t *w,const octo_glance_source_t *s,bool authorized,bool configured,uint32_t ink,uint32_t accent,uint32_t muted,uint32_t track) {
 char text[100];const int bottom=w->height-(w->compact?69:112),top=w->compact?112:192,step=w->width/7;
 lv_obj_set_style_text_color(w->title,lv_color_hex(ink),0);lv_obj_set_style_text_color(w->value,lv_color_hex(accent),0);lv_obj_set_style_text_color(w->unit,lv_color_hex(muted),0);lv_obj_set_style_text_color(w->note,lv_color_hex(muted),0);
 if(s){snprintf(text,sizeof(text),"%s  %s",!strcmp(s->tool,"codex")?"Codex":"Claude",s->days[w->day].date+5);lv_label_set_text(w->title,text);
  const octo_glance_day_t *d=&s->days[w->day];bool known=w->money?d->cost_known:d->tokens_known;
  if(known)octo_glance_number(text,sizeof(text),w->money?d->usd_micro:d->tokens,w->money);else snprintf(text,sizeof(text),"--");
  lv_label_set_text(w->value,text);lv_label_set_text(w->unit,w->money?"USD参考成本 · 独立刻度":"Token · 近7日独立刻度");
  lv_label_set_text(w->note,s->stale||s->failed?"历史采样 · 等待更新":s->partial?"计价未完整 · 缺失不计零":"参考估算 · 非实际账单");
 }else{lv_label_set_text(w->title,"AI 消耗");lv_label_set_text(w->value,"--");lv_label_set_text(w->unit,"近 7 日");lv_label_set_text(w->note,!authorized?"请在电脑授权消耗概览":!configured?"请在电脑接入消耗来源":"等待授权来源的采样");}
 uint64_t maximum=1;for(int i=0;s&&i<7;++i){uint64_t v=w->money?s->days[i].usd_micro:s->days[i].tokens;if((w->money?s->days[i].cost_known:s->days[i].tokens_known)&&v>maximum)maximum=v;}
 for(int i=0;i<7;++i){bool known=s&&(w->money?s->days[i].cost_known:s->days[i].tokens_known);uint64_t v=s?(w->money?s->days[i].usd_micro:s->days[i].tokens):0;
  int bar_height=known?(int)((double)v/(double)maximum*(bottom-top)):0;bar_height=LV_MAX(known?3:1,bar_height);
  lv_obj_set_pos(w->bars[i],i*step+3,bottom-bar_height);lv_obj_set_size(w->bars[i],step-8,bar_height);lv_obj_set_style_radius(w->bars[i],w->compact?2:4,0);
  lv_obj_set_style_bg_color(w->bars[i],lv_color_hex(known?(i==w->day?accent:muted):track),0);lv_obj_set_style_bg_opa(w->bars[i],LV_OPA_COVER,0);
  snprintf(text,sizeof(text),"%s",s?(known?s->days[i].date+8:"-"):"-");lv_label_set_text(w->ticks[i],text);lv_obj_set_pos(w->ticks[i],i*step+2,bottom+6);lv_obj_set_style_text_color(w->ticks[i],lv_color_hex(i==w->day?accent:muted),0);
 }
}
