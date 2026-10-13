#pragma once
#include "consumption_glance.h"
#include "lvgl.h"
#include <stdint.h>
#include <string.h>
#include <stdio.h>
/* Token bars share one chart with a money line. Left axis is token, right axis is money. */
typedef struct octo_glance_widget {
 lv_obj_t *root,*title,*token_kicker,*value,*money_kicker,*unit,*note,*plot,*cursor,*readout;
 lv_obj_t *bars[OCTO_GLANCE_DAYS],*hits[OCTO_GLANCE_DAYS],*axis[3],*y_token[3],*y_money[3];
 lv_point_precise_t line_points[OCTO_GLANCE_DAYS];
 const lv_font_t *small,*large; int width,height,day,line_count; bool money,compact;
 void (*on_pick)(void *); void *pick_arg;
} octo_glance_widget_t;
static void octo_axis_text(char *out,size_t size,const char *date,int index,int last) {
 if(date&&strlen(date)>=10){int month=(date[5]-'0')*10+(date[6]-'0'),day=(date[8]-'0')*10+(date[9]-'0');snprintf(out,size,"%d/%d",month,day);return;}
 snprintf(out,size,"%s",index<=0?"30日前":index>=last?"今天":"15日前");
}
static void octo_glance_pick_event(lv_event_t *event) {
 lv_obj_t *hit=lv_event_get_target(event);
 octo_glance_widget_t *widget=lv_obj_get_user_data(lv_obj_get_parent(hit));
 int picked=(int)(intptr_t)lv_obj_get_user_data(hit);
 if(!widget)return;
 widget->day=widget->day==picked?-1:picked;
 if(widget->on_pick)widget->on_pick(widget->pick_arg);
}
static void octo_glance_widget_create(octo_glance_widget_t *w,lv_obj_t *parent,int width,int height,const lv_font_t *small,const lv_font_t *large) {
 memset(w,0,sizeof(*w));w->width=width;w->height=height;w->small=small;w->large=large;w->compact=width<300;w->day=-1;
 w->root=lv_obj_create(parent);lv_obj_remove_style_all(w->root);lv_obj_set_size(w->root,width,height);lv_obj_remove_flag(w->root,LV_OBJ_FLAG_SCROLLABLE);lv_obj_set_user_data(w->root,w);
 const int kicker=w->compact?22:40,number=w->compact?40:64,half=width/2-8;
 lv_obj_t **labels[]={&w->title,&w->token_kicker,&w->value,&w->money_kicker,&w->unit,&w->note,&w->readout};
 for(unsigned i=0;i<7;++i){*labels[i]=lv_label_create(w->root);lv_obj_set_style_text_font(*labels[i],i==2||i==4?large:small,0);lv_label_set_long_mode(*labels[i],LV_LABEL_LONG_CLIP);lv_obj_remove_flag(*labels[i],LV_OBJ_FLAG_CLICKABLE);}
 lv_obj_set_width(w->title,width);lv_obj_set_pos(w->title,0,0);
 lv_obj_set_width(w->token_kicker,half);lv_obj_set_pos(w->token_kicker,0,kicker);
 lv_obj_set_width(w->value,half);lv_obj_set_pos(w->value,0,number);
 lv_obj_set_width(w->money_kicker,half);lv_obj_set_pos(w->money_kicker,width/2,kicker);
 lv_obj_set_width(w->unit,half);lv_obj_set_pos(w->unit,width/2,number);
 lv_obj_set_width(w->note,width);lv_obj_set_pos(w->note,0,height-22);
 lv_obj_set_width(w->readout,w->compact?120:220);
 w->plot=lv_line_create(w->root);lv_obj_remove_flag(w->plot,LV_OBJ_FLAG_CLICKABLE);
 lv_obj_set_style_line_width(w->plot,2,LV_PART_MAIN);lv_obj_set_style_line_rounded(w->plot,true,LV_PART_MAIN);
 w->cursor=lv_obj_create(w->root);lv_obj_remove_style_all(w->cursor);lv_obj_remove_flag(w->cursor,LV_OBJ_FLAG_CLICKABLE);
 for(int i=0;i<3;++i){w->y_token[i]=lv_label_create(w->root);w->y_money[i]=lv_label_create(w->root);lv_obj_set_style_text_font(w->y_token[i],small,0);lv_obj_set_style_text_font(w->y_money[i],small,0);lv_obj_set_style_text_align(w->y_token[i],LV_TEXT_ALIGN_RIGHT,0);lv_label_set_long_mode(w->y_token[i],LV_LABEL_LONG_CLIP);lv_label_set_long_mode(w->y_money[i],LV_LABEL_LONG_CLIP);lv_obj_remove_flag(w->y_token[i],LV_OBJ_FLAG_CLICKABLE);lv_obj_remove_flag(w->y_money[i],LV_OBJ_FLAG_CLICKABLE);}
 for(int i=0;i<OCTO_GLANCE_DAYS;++i){
  w->bars[i]=lv_obj_create(w->root);lv_obj_remove_style_all(w->bars[i]);lv_obj_remove_flag(w->bars[i],LV_OBJ_FLAG_CLICKABLE);
  w->hits[i]=lv_obj_create(w->root);lv_obj_remove_style_all(w->hits[i]);lv_obj_set_user_data(w->hits[i],(void *)(intptr_t)i);lv_obj_add_flag(w->hits[i],LV_OBJ_FLAG_CLICKABLE);lv_obj_add_event_cb(w->hits[i],octo_glance_pick_event,LV_EVENT_CLICKED,NULL);
 }
 lv_obj_move_foreground(w->plot);
 for(int i=0;i<3;++i){w->axis[i]=lv_label_create(w->root);lv_obj_set_style_text_font(w->axis[i],small,0);lv_obj_remove_flag(w->axis[i],LV_OBJ_FLAG_CLICKABLE);}
 lv_obj_align(w->axis[0],LV_ALIGN_BOTTOM_LEFT,0,0);lv_obj_align(w->axis[1],LV_ALIGN_BOTTOM_MID,0,0);lv_obj_align(w->axis[2],LV_ALIGN_BOTTOM_RIGHT,0,0);
 lv_obj_move_foreground(w->readout);
}
static void octo_glance_project(const octo_glance_t *in,int pick,octo_glance_source_t *out) {
 memset(out,0,sizeof(*out));
 if(!in||pick<0||pick>=(int)in->count){snprintf(out->tool,sizeof(out->tool),"all");if(!in)return;}
 else snprintf(out->tool,sizeof(out->tool),"%s",in->sources[pick].tool);
 const int from=pick<0?0:pick,to=pick<0?(int)in->count:pick+1;
 for(int s=from;s<to;++s)for(int i=0;i<OCTO_GLANCE_DAYS;++i){
  const octo_glance_day_t *d=&in->sources[s].days[i];
  if(d->date[0]&&!out->days[i].date[0])memcpy(out->days[i].date,d->date,sizeof(out->days[i].date));
  if(d->tokens_known){out->days[i].tokens+=d->tokens;out->days[i].tokens_known=true;}
  if(d->cost_known){out->days[i].usd_micro+=d->usd_micro;out->days[i].cost_known=true;}
 }
}
static void octo_glance_widget_render(octo_glance_widget_t *w,const octo_glance_source_t *s,bool authorized,bool configured,uint32_t ink,uint32_t accent,uint32_t muted,uint32_t track) {
 char text[96];const int chart=w->compact?108:176,bottom=26,gutter=w->compact?44:72;
 const int plot_h=w->height-chart-bottom,plot_x=gutter,plot_w=LV_MAX(1,w->width-gutter*2),step=LV_MAX(1,plot_w/OCTO_GLANCE_DAYS);
 lv_obj_set_style_text_color(w->title,lv_color_hex(ink),0);
 lv_obj_set_style_text_color(w->token_kicker,lv_color_hex(accent),0);lv_obj_set_style_text_color(w->value,lv_color_hex(accent),0);
 lv_obj_set_style_text_color(w->money_kicker,lv_color_hex(ink),0);lv_obj_set_style_text_color(w->unit,lv_color_hex(ink),0);
 lv_obj_set_style_text_color(w->note,lv_color_hex(muted),0);lv_obj_set_style_text_color(w->readout,lv_color_hex(ink),0);
 lv_label_set_text(w->token_kicker,"Today · Token");lv_label_set_text(w->money_kicker,"Today · 金额");
 int last=-1;if(s)for(int i=0;i<OCTO_GLANCE_DAYS;++i)if(s->days[i].date[0]||s->days[i].tokens_known||s->days[i].cost_known)last=i;
 if(s&&last>=0){
  const char *name=!strcmp(s->tool,"all")?"全部":!strcmp(s->tool,"codex")?"Codex":!strcmp(s->tool,"claude")?"Claude":!strcmp(s->tool,"cursor")?"Cursor":!strcmp(s->tool,"antigravity")?"Antigravity":!strcmp(s->tool,"grok")?"Grok":!strcmp(s->tool,"zcode")?"Zcode":!strcmp(s->tool,"kimi")?"Kimi":!strcmp(s->tool,"devin")?"Devin":!strcmp(s->tool,"opencode")?"OpenCode":s->tool;
  lv_label_set_text(w->title,name);
  if(s->days[last].tokens_known)octo_glance_number(text,sizeof(text),s->days[last].tokens,false);else snprintf(text,sizeof(text),"--");
  lv_label_set_text(w->value,text);
  if(s->days[last].cost_known)octo_glance_number(text,sizeof(text),s->days[last].usd_micro,true);else snprintf(text,sizeof(text),"--");
  lv_label_set_text(w->unit,text);lv_label_set_text(w->note,"");
 }else{lv_label_set_text(w->title,"全部");lv_label_set_text(w->value,"--");lv_label_set_text(w->unit,"--");lv_label_set_text(w->note,!authorized?"等待授权":!configured?"等待采样":"");}
 uint64_t token_max=1,cost_max=1;
 for(int i=0;s&&i<OCTO_GLANCE_DAYS;++i){if(s->days[i].tokens_known&&s->days[i].tokens>token_max)token_max=s->days[i].tokens;if(s->days[i].cost_known&&s->days[i].usd_micro>cost_max)cost_max=s->days[i].usd_micro;}
 const int span=last<0?0:last+1;
 if(w->day>=span)w->day=-1;
 const uint64_t token_marks[]={token_max,token_max/2,0},cost_marks[]={cost_max,cost_max/2,0};
 for(int i=0;i<3;++i){
  const int y=chart+i*(plot_h/2)-8;
  octo_glance_number(text,sizeof(text),token_marks[i],false);lv_label_set_text(w->y_token[i],i==2?"0":text);lv_obj_set_width(w->y_token[i],gutter-4);lv_obj_set_pos(w->y_token[i],0,y);lv_obj_set_style_text_color(w->y_token[i],lv_color_hex(accent),0);
  octo_glance_number(text,sizeof(text),cost_marks[i],true);lv_label_set_text(w->y_money[i],i==2?"$0":text);lv_obj_set_width(w->y_money[i],gutter-4);lv_obj_set_pos(w->y_money[i],plot_x+plot_w+4,y);lv_obj_set_style_text_color(w->y_money[i],lv_color_hex(ink),0);
 }
 for(int i=0;i<OCTO_GLANCE_DAYS;++i){
  bool known=s&&i<span&&s->days[i].tokens_known;
  int bar=known?(int)((double)s->days[i].tokens/(double)token_max*(plot_h-4)):0;
  int bw=LV_MAX(1,step*46/100);
  lv_obj_set_pos(w->bars[i],plot_x+i*step+(step-bw)/2,chart+plot_h-bar);lv_obj_set_size(w->bars[i],bw,LV_MAX(known?2:0,bar));
  lv_obj_set_style_bg_color(w->bars[i],lv_color_hex(known?accent:track),0);
  lv_obj_set_style_bg_opa(w->bars[i],known?(w->day>=0&&w->day!=i?LV_OPA_40:LV_OPA_COVER):LV_OPA_TRANSP,0);
  lv_obj_set_pos(w->hits[i],plot_x+i*step,chart);lv_obj_set_size(w->hits[i],i<span?step:0,i<span?plot_h:0);
 }
 w->line_count=0;
 for(int i=0;s&&i<span;++i)if(s->days[i].cost_known){
  w->line_points[w->line_count].x=plot_x+i*step+step/2;
  w->line_points[w->line_count].y=chart+plot_h-(int)((double)s->days[i].usd_micro/(double)cost_max*(plot_h-4));
  ++w->line_count;
 }
 lv_obj_set_style_line_color(w->plot,lv_color_hex(ink),LV_PART_MAIN);
 if(w->line_count>1){lv_line_set_points(w->plot,w->line_points,w->line_count);lv_obj_remove_flag(w->plot,LV_OBJ_FLAG_HIDDEN);}
 else lv_obj_add_flag(w->plot,LV_OBJ_FLAG_HIDDEN);
 if(w->day>=0&&s){
  const int x=plot_x+w->day*step+step/2;
  lv_obj_set_pos(w->cursor,x,chart);lv_obj_set_size(w->cursor,2,plot_h);lv_obj_set_style_bg_color(w->cursor,lv_color_hex(muted),0);lv_obj_set_style_bg_opa(w->cursor,LV_OPA_COVER,0);lv_obj_remove_flag(w->cursor,LV_OBJ_FLAG_HIDDEN);
  char token[24],cost[24],date[16];
  if(s->days[w->day].tokens_known)octo_glance_number(token,sizeof(token),s->days[w->day].tokens,false);else snprintf(token,sizeof(token),"--");
  if(s->days[w->day].cost_known)octo_glance_number(cost,sizeof(cost),s->days[w->day].usd_micro,true);else snprintf(cost,sizeof(cost),"--");
  octo_axis_text(date,sizeof(date),s->days[w->day].date,w->day,span>0?span-1:0);
  snprintf(text,sizeof(text),"%s  %s  %s",date,token,cost);
  lv_label_set_text(w->readout,text);
  lv_obj_set_pos(w->readout,LV_CLAMP(plot_x,x-(w->compact?60:110),plot_x+plot_w-(w->compact?120:220)),chart+4);
  lv_obj_remove_flag(w->readout,LV_OBJ_FLAG_HIDDEN);
 }else{lv_obj_add_flag(w->cursor,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(w->readout,LV_OBJ_FLAG_HIDDEN);}
 int marks[3]={0,span>1?span/2:0,span>0?span-1:0};
 for(int i=0;i<3;++i){octo_axis_text(text,sizeof(text),s&&span?s->days[marks[i]].date:NULL,marks[i],span>0?span-1:0);lv_label_set_text(w->axis[i],span?text:"");lv_obj_set_style_text_color(w->axis[i],lv_color_hex(muted),0);}
 for(int i=0;i<OCTO_GLANCE_DAYS;++i)lv_obj_move_foreground(w->hits[i]);
 lv_obj_move_foreground(w->readout);
}
