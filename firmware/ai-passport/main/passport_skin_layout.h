/* Presentation variants share data and action state, but own their geometry. */
static void skin_visible(lv_obj_t *obj, bool show)
{
    if(show) lv_obj_remove_flag(obj,LV_OBJ_FLAG_HIDDEN);
    else lv_obj_add_flag(obj,LV_OBJ_FLAG_HIDDEN);
}
static void skin_box(lv_obj_t *obj,int x,int y,int w,int h)
{
    lv_obj_set_pos(obj,x,y);lv_obj_set_size(obj,w,h);
}
static void skin_card(lv_obj_t *obj,uint32_t color,int radius,int opacity)
{
    lv_obj_set_style_bg_color(obj,lv_color_hex(color),0);
    lv_obj_set_style_bg_opa(obj,opacity,0);lv_obj_set_style_radius(obj,radius,0);
}
static void skin_dot(lv_layer_t *layer,int x,int y,int size,uint32_t color)
{
    lv_draw_rect_dsc_t r;lv_draw_rect_dsc_init(&r);
    r.bg_color=lv_color_hex(color);r.radius=size/2;
    lv_area_t a={x,y,x+size-1,y+size-1};lv_draw_rect(layer,&r,&a);
}
static void skin_badge_draw(lv_event_t *e)
{
    if(cfg.skin!=2)return;
    const uint8_t digits[10][7]={
        {14,17,19,21,25,17,14},{4,12,4,4,4,4,14},{14,17,1,2,4,8,31},
        {30,1,1,14,1,1,30},{2,6,10,18,31,2,2},{31,16,16,30,1,1,30},
        {14,16,16,30,17,17,14},{31,1,2,4,8,8,8},{14,17,17,14,17,17,14},
        {14,17,17,15,1,1,14}};
    const char *clock=lv_label_get_text(badge_clock);
    lv_layer_t *layer=lv_event_get_layer(e);
    for(int c=0;clock[c]&&c<5;++c)for(int y=0;y<7;++y)for(int x=0;x<5;++x){
        bool lit=clock[c]>='0'&&clock[c]<='9' ? digits[clock[c]-'0'][y]&(1<<(4-x)) :
            clock[c]==':' ? x==2&&(y==2||y==4) : y==3;
        if(lit)skin_dot(layer,34+c*35+x*6,78+y*6,4,theme->ink);
    }
    for(int i=0;i<5;++i)skin_dot(layer,153+i*7,20,4,
        battery_percent>=0&&i<(battery_percent+19)/20 ? theme->ink:theme->arc_track);
}
static void skin_track_draw(lv_event_t *e)
{
    unsigned i=(unsigned)(uintptr_t)lv_event_get_user_data(e);
    const octo_quota_account_t *a=&quota.accounts[account_index/4*4+i];
    lv_area_t pos;lv_obj_get_coords(lv_event_get_target(e),&pos);
    lv_layer_t *layer=lv_event_get_layer(e);
    unsigned count=a->window_count<2?a->window_count:2;
    for(unsigned w=0;w<count;++w){
        const octo_quota_window_t *v=&a->windows[w];
        int value=v->has_value?LV_CLAMP(0,(int)v->used_percent,100):0;
        int x=pos.x1+10+w*102,width=count==1?196:94;
        uint32_t color=v->stale?theme->unknown:account_color(a);
        if(cfg.skin==2){for(int d=0;d<width/6;++d)skin_dot(layer,x+d*6,pos.y1+46,3,d*100/(width/6)<value?color:theme->arc_track);}
        else {lv_draw_rect_dsc_t r;lv_draw_rect_dsc_init(&r);r.radius=cfg.skin==1?0:2;r.bg_color=lv_color_hex(theme->arc_track);
            lv_area_t bar={x,pos.y1+46,x+width-1,pos.y1+48};lv_draw_rect(layer,&r,&bar);
            if(value){bar.x2=x+width*value/100-1;r.bg_color=lv_color_hex(color);lv_draw_rect(layer,&r,&bar);}}
    }
}
static void skin_meter_draw(lv_event_t *e)
{
    if(cfg.skin!=2)return;
    lv_area_t a;lv_obj_get_coords(meter,&a);
    int value=lv_bar_get_value(meter);
    for(int d=0;d<24;++d)skin_dot(lv_event_get_layer(e),a.x1+d*8,a.y1,4,
        d<(value*24+99)/100?theme->ink:theme->arc_track);
}
static void skin_quota_row(int i,bool selected_row)
{
    skin_visible(dial_arc[i],false);skin_visible(dial_track[i],true);
    skin_box(dial_root[i],12,44+i*58,216,54);
    skin_card(dial_root[i],theme->row_sel_bg,cfg.skin==1?0:4,selected_row?255:0);
    lv_obj_set_style_border_side(dial_root[i],LV_BORDER_SIDE_LEFT,0);
    lv_obj_set_style_border_color(dial_root[i],lv_color_hex(theme->accent),0);
    lv_obj_set_style_border_width(dial_root[i],selected_row?2:0,0);
    skin_box(dial_track[i],0,0,216,54);lv_obj_invalidate(dial_track[i]);
    skin_box(dial_name[i],10,4,196,18);
    lv_obj_set_style_text_font(dial_name[i],&lv_font_passport_16,0);
    lv_obj_set_style_text_color(dial_name[i],lv_color_hex(theme->ink),0);
    skin_visible(dial_value[i],true);
    skin_box(dial_value[i],112,25,94,17);
    lv_obj_set_style_text_font(dial_value[i],&lv_font_passport_small,0);
    lv_obj_set_style_text_align(dial_value[i],LV_TEXT_ALIGN_LEFT,0);
    lv_obj_set_style_text_color(dial_value[i],lv_color_hex(theme->window),0);
    lv_label_set_text(dial_value[i],"");
    skin_box(dial_window[i],10,25,98,17);
    lv_obj_set_style_text_align(dial_window[i],LV_TEXT_ALIGN_LEFT,0);
    unsigned index=account_index/4*4+i;
    const octo_quota_account_t *a=&quota.accounts[index];
    char text[192]="",part[48],period[16];
    for(unsigned w=0;w<a->window_count&&w<2;++w){
        const octo_quota_window_t *v=&a->windows[w];
        if(v->window_minutes>=1440)snprintf(period,sizeof(period),"%dd",v->window_minutes/1440);
        else if(v->window_minutes>=60)snprintf(period,sizeof(period),"%dh",v->window_minutes/60);
        else snprintf(period,sizeof(period),"%dm",v->window_minutes);
        if(v->has_value)snprintf(part,sizeof(part),"%s %u%%%s",period,(unsigned)(v->used_percent+0.5f),v->stale?" 旧":"");
        else snprintf(part,sizeof(part),"%s --",period);
        if(w)lv_label_set_text(dial_value[i],part);else strlcpy(text,part,sizeof(text));
    }
    if(!a->window_count)strlcpy(text,"暂无窗口",sizeof(text));
    if(a->window_count>2){strlcpy(part,lv_label_get_text(dial_value[i]),sizeof(part));strlcat(part," +",sizeof(part));lv_label_set_text(dial_value[i],part);}
    lv_label_set_text(dial_window[i],text);
}
static void skin_voice_layout(void)
{
    bool b=cfg.skin==1,c=cfg.skin==2;
    bool choosing=voice_phase==V_CHOICE, active=voice_phase==V_LISTEN||voice_waiting();
    lv_obj_set_style_bg_color(voice_root, lv_color_hex(theme->voice_bg), 0);
    lv_obj_set_style_bg_opa(voice_root, LV_OPA_COVER, 0);
    lv_obj_set_style_text_color(voice_title, lv_color_hex(theme->voice_text), 0);
    lv_obj_set_style_text_color(voice_note, lv_color_hex(theme->accent), 0);
    lv_obj_set_style_text_color(voice_body, lv_color_hex(theme->voice_text), 0);
    lv_obj_set_style_text_color(voice_footer, lv_color_hex(theme->accent), 0);
    lv_obj_set_style_text_align(voice_title,LV_TEXT_ALIGN_LEFT,0);
    lv_obj_set_style_text_align(voice_note,LV_TEXT_ALIGN_LEFT,0);
    skin_box(voice_wave,24,active?92:73,192,active?76:30);
    skin_visible(voice_wave,active);
    /* 固定正文高度：真实回复/转写长度不可控，超出部分裁在正文区内，不压页脚与选项。 */
    skin_box(voice_body,18,active?190:84,204,active?80:choosing?70:186);
    lv_obj_set_style_pad_all(voice_body,0,0);
    skin_card(voice_body,0x202320,0,0);
    lv_obj_set_style_text_align(voice_body,active?LV_TEXT_ALIGN_CENTER:LV_TEXT_ALIGN_LEFT,0);
    for(int i=0;i<3;++i){
        skin_visible(voice_choices[i],choosing&&i<2);
        skin_box(voice_choices[i],18,162+i*36,204,30);
        lv_obj_set_style_pad_all(voice_choices[i],4,0);
        skin_card(voice_choices[i],theme->row_sel_bg,b?4:0,i==voice_choice?255:0);
        lv_obj_set_style_text_color(voice_choices[i],lv_color_hex((b||c)&&i==voice_choice?theme->accent:theme->voice_text),0);
        lv_obj_set_style_text_font(voice_choices[i],&lv_font_passport_small,0);
        lv_obj_set_style_text_align(voice_choices[i],LV_TEXT_ALIGN_LEFT,0);
    }
}
static void skin_reset(void)
{
    skin_visible(skin_panel,false);
    lv_obj_set_style_radius(lv_screen_active(),0,0);
    lv_obj_set_style_border_width(lv_screen_active(),0,0);
    for(int i=0;i<2;++i)skin_visible(confirm_buttons[i],false);
    lv_obj_set_pos(title_label,18,20);
    lv_obj_set_style_text_align(title_label,LV_TEXT_ALIGN_LEFT,0);
    lv_label_set_long_mode(body_label,LV_LABEL_LONG_WRAP);
    lv_obj_set_width(body_label,204);lv_obj_set_height(body_label,LV_SIZE_CONTENT);
    lv_obj_set_style_text_align(caption_label,LV_TEXT_ALIGN_LEFT,0);
    lv_obj_set_width(caption_label,204);lv_obj_set_width(hero_label,204);
    lv_obj_set_style_pad_all(body_label,0,0);
    skin_card(body_label,theme->bg,0,0);
    skin_box(meter,0,90,204,3);
    lv_obj_set_style_bg_opa(meter,255,LV_PART_MAIN);
    lv_obj_set_style_bg_opa(meter,255,LV_PART_INDICATOR);
    for(int i=0;i<4;++i){
        skin_box(menu_rows[i],0,i*44,204,38);
        lv_obj_set_style_text_font(menu_rows[i],&lv_font_passport_16,0);
        lv_obj_set_style_pad_all(menu_rows[i],8,0);
        lv_obj_set_pos(set_val[i],96,i*44);
        lv_obj_set_width(set_val[i],100);
    }
}
static void skin_finish(void)
{
    bool b=cfg.skin==1,c=cfg.skin==2;
    if(page==BADGE){
        lv_obj_invalidate(badge);
        skin_card(badge,theme->bg,0,255);
        skin_visible(portrait,!cfg.skin);skin_visible(badge_card,false);skin_visible(badge_avatar,b);
        skin_visible(badge_header,c);skin_visible(badge_clock,!c);
        skin_box(badge_card,18,90,204,151);skin_card(badge_card,0xffffff,14,255);
        skin_box(badge_avatar,18,127,56,48);skin_card(badge_avatar,theme->bg,0,0);
        lv_obj_set_style_text_align(badge_avatar,LV_TEXT_ALIGN_LEFT,0);
        lv_obj_set_style_pad_top(badge_avatar,0,0);
        lv_obj_set_style_text_font(badge_avatar,&lv_font_montserrat_32,0);
        lv_obj_set_style_text_color(badge_avatar,lv_color_hex(theme->accent),0);
        lv_obj_set_pos(badge_clock,16,b?16:12);
        lv_obj_set_style_text_color(badge_clock,lv_color_hex(cfg.skin?theme->ink:0xCFD9E7),0);
        lv_obj_set_pos(badge_date,18,c?132:b?57:49);lv_obj_set_width(badge_date,c?204:150);
        lv_obj_set_style_text_align(badge_date,c?LV_TEXT_ALIGN_CENTER:LV_TEXT_ALIGN_LEFT,0);
        lv_obj_set_style_text_color(badge_date,lv_color_hex(cfg.skin?theme->caption:0xA7B4C7),0);
        lv_obj_set_pos(badge_name,18,b?188:c?201:251);
        lv_obj_set_style_text_align(badge_name,c?LV_TEXT_ALIGN_CENTER:LV_TEXT_ALIGN_LEFT,0);
        lv_obj_set_style_text_color(badge_name,lv_color_hex(cfg.skin?theme->ink:0xEAF7FF),0);
        lv_label_set_text(badge_name,c?"WANGYIXIAO":"WangYixiao");
        lv_obj_set_pos(signature,18,b?217:c?232:276);
        lv_label_set_text(signature,c?"PERSONAL AI PASSPORT":"Personal AI Passport");
        lv_obj_set_style_text_align(signature,c?LV_TEXT_ALIGN_CENTER:LV_TEXT_ALIGN_LEFT,0);
        lv_obj_set_style_text_color(signature,lv_color_hex(cfg.skin?theme->caption:0x73839B),0);
        skin_box(voice_hint,b?18:!c?83:18,299,cfg.skin?204:96,17);
        lv_obj_set_style_pad_top(voice_hint,0,0);
        skin_card(voice_hint,theme->bg,0,0);
        lv_obj_set_style_text_align(voice_hint,LV_TEXT_ALIGN_LEFT,0);
        lv_obj_set_style_text_color(voice_hint,lv_color_hex(b?theme->accent:c?theme->faint:0xC5D2E4),0);
        const bool voice_ready=voice_refusal()==NULL;
        lv_label_set_text(voice_hint,cfg.skin?(voice_ready?"长按确定说话     上下翻页":"语音未就绪     上下翻页"):(voice_ready?"长按说话":"语音未就绪"));
        skin_visible(badge_next,!cfg.skin);skin_visible(badge_connection,!cfg.skin);
        for(int i=0;i<5;++i)skin_visible(badge_bars[i],!cfg.skin);
        skin_visible(battery_shell,!c);skin_visible(battery_tip,!c);
        lv_obj_set_style_radius(battery_shell,b?5:2,0);
        lv_obj_set_style_radius(battery_fill,b?3:1,0);
        lv_obj_set_style_text_color(battery_label,lv_color_hex(battery_percent>=0&&battery_percent<=20?theme->battery_low:theme->battery_ok),0);
    }else if(page==QUOTA){
        bool data=quota_seen&&quota.sampler_configured&&quota.account_count;
        (void)data;skin_visible(core_label,false);skin_visible(core_caption,false);
        skin_visible(overview_title,true);skin_visible(overview_note,quota.account_count>4);
        lv_label_set_text(overview_title,c?"QUOTA // SOURCES":"用量");
        lv_obj_set_style_text_font(overview_title,&lv_font_passport_16,0);
        lv_obj_set_style_text_color(overview_title,lv_color_hex(theme->title),0);
        lv_obj_set_pos(overview_note,174,20);
        skin_visible(hint_label,true);lv_obj_set_pos(hint_label,12,288);
        lv_label_set_text(hint_label,"上下选择 · 确定详情");
    }else if(page==SETTINGS){
        skin_visible(hint_label,false);skin_box(body_area,18,66,204,230);
        for(int i=0;i<5;++i){skin_box(menu_rows[i],0,i*44,204,38);lv_obj_set_pos(set_val[i],96,i*44);lv_obj_set_width(set_val[i],100);style_menu_row(i,i==settings_row);}
    }else if(page==ABOUT_DEVICE||page==ABOUT_DEV){
        skin_visible(hint_label,false);skin_visible(dev_hint,false);
    }else if(page==HISTORY){
        for(int i=0;i<3;++i)skin_visible(voice_choices[i],false);
        lv_obj_set_pos(voice_body,18,119);lv_obj_set_width(voice_body,204);lv_obj_set_height(voice_body,LV_SIZE_CONTENT);
        lv_obj_set_style_pad_all(voice_body,0,0);skin_card(voice_body,0xffffff,0,0);
    }else if(page==VOICE){
        skin_voice_layout();
    }else if(page==QUOTA_DETAIL){
        if(b){
            skin_visible(skin_panel,false);
            lv_obj_set_pos(body_area,26,77);lv_obj_set_width(body_area,188);
            lv_obj_set_width(body_label,188);lv_obj_set_width(caption_label,188);lv_obj_set_width(hero_label,188);
            lv_obj_set_style_text_align(hero_label,LV_TEXT_ALIGN_CENTER,0);
            skin_box(meter,0,90,188,8);
        }else if(c){
            lv_obj_set_style_text_align(hero_label,LV_TEXT_ALIGN_CENTER,0);
            lv_obj_set_style_bg_opa(meter,0,LV_PART_MAIN);lv_obj_set_style_bg_opa(meter,0,LV_PART_INDICATOR);
            skin_box(meter,6,90,192,6);
        }
    }else if(page==ITEMS){
        lv_label_set_text(hint_label,count?"上下选择 · 确定详情\n长按下历史 · 长按上返回":"确定查看历史\n长按上返回 · 长按确定说话");
        skin_visible(body_label,false);skin_visible(caption_label,false);
        skin_box(body_area,12,61,216,211);
        unsigned total=count?count:3,first=count?selected/4*4:0;
        for(int i=0;i<4;++i){
            bool show=first+i<total;skin_visible(menu_rows[i],show);if(!show)continue;
            char text[288];unsigned n=first+i;
            if(count)snprintf(text,sizeof(text),"%s%s\n%.5s %.5s",c?"> ":"",items[n].title,strlen(items[n].created_at)>=16?items[n].created_at+5:"",strlen(items[n].created_at)>=16?items[n].created_at+11:"");
            else snprintf(text,sizeof(text),"%s\n已完成",history_titles[n]);
            lv_label_set_text(menu_rows[i],text);skin_box(menu_rows[i],0,i*52,216,48);
            lv_obj_set_style_text_font(menu_rows[i],&lv_font_passport_small,0);
            style_menu_row(i,count?n==selected:i==0);
            if(c){skin_card(menu_rows[i],0xF2F2F2,0,(count?n==selected:i==0)?255:0);
                lv_obj_set_style_text_color(menu_rows[i],lv_color_hex((count?n==selected:i==0)?0:theme->ink),0);}
        }
    }else if(page==DETAIL){
        lv_label_set_text(title_label,"任务详情");
        lv_label_set_text(hint_label,detail_truncated?"内容过长，请在电脑查看\n确定返回":"上下滚动 · 双击确定操作\n确定返回 · 长按上返回");
        if(b){lv_obj_set_pos(body_area,18,78);lv_obj_set_width(body_area,204);lv_obj_set_width(body_label,204);}
    }else if(page==ACTIONS){
        if(!cfg.skin){skin_visible(skin_panel,true);skin_box(skin_panel,8,87,224,184);skin_card(skin_panel,b?0xffffff:0x14202C,12,255);
            lv_obj_set_pos(body_area,18,91);lv_obj_set_height(body_area,180);}
        if(c)for(int i=0;i<4;++i){char text[80];snprintf(text,sizeof(text),"%s %02d %s",i==action_index?">":" ",i+1,actions[i]);lv_label_set_text(menu_rows[i],text);}
    }else if(page==CONFIRM&&c){
        lv_label_set_text(hint_label,"确定执行 · 上下取消\n长按上返回操作");
        lv_label_set_text(title_label,"CONFIRM?");lv_obj_set_pos(title_label,18,40);
        lv_obj_set_style_text_align(title_label,LV_TEXT_ALIGN_CENTER,0);
        lv_obj_set_pos(body_area,18,91);lv_obj_set_style_text_align(caption_label,LV_TEXT_ALIGN_CENTER,0);
        lv_obj_set_style_text_align(body_label,LV_TEXT_ALIGN_CENTER,0);
    }else if(page==CONFIRM&&b){
        skin_visible(skin_panel,false);
        lv_obj_set_pos(body_area,24,82);lv_obj_set_width(body_area,192);lv_obj_set_width(body_label,192);
        lv_obj_set_height(body_label,98);lv_label_set_long_mode(body_label,LV_LABEL_LONG_DOT);
        for(int i=0;i<2;++i){skin_visible(confirm_buttons[i],true);skin_box(confirm_buttons[i],i?102:0,139,90,32);
            bool sel=i==(confirm_accept?1:0);skin_card(confirm_buttons[i],sel?theme->accent:0xE8E4DB,8,255);
            lv_obj_set_style_text_color(confirm_buttons[i],lv_color_hex(sel?0xffffff:theme->ink),0);}
        lv_label_set_text(hint_label,"上下选择 · 确定执行\n长按上取消");
    }
}
static void skin_create(void)
{
    skin_panel=lv_obj_create(lv_screen_active());lv_obj_remove_style_all(skin_panel);
    lv_obj_move_to_index(skin_panel,0);skin_visible(skin_panel,false);
    badge_card=lv_obj_create(badge);lv_obj_remove_style_all(badge_card);lv_obj_move_to_index(badge_card,0);
    badge_avatar=lv_label_create(badge);lv_label_set_text(badge_avatar,"W");
    badge_header=lv_label_create(badge);lv_label_set_text(badge_header,"OCTO//PASSPORT");
    lv_obj_set_style_text_font(badge_header,&lv_font_passport_small,0);lv_obj_set_style_text_color(badge_header,lv_color_hex(0x6E6E6E),0);
    lv_obj_set_pos(badge_header,12,14);lv_obj_add_event_cb(badge,skin_badge_draw,LV_EVENT_DRAW_POST,NULL);
    for(int i=0;i<4;++i){dial_track[i]=lv_obj_create(dial_root[i]);lv_obj_remove_style_all(dial_track[i]);
        lv_obj_move_to_index(dial_track[i],0);lv_obj_add_event_cb(dial_track[i],skin_track_draw,LV_EVENT_DRAW_MAIN,(void *)(uintptr_t)i);}
    lv_obj_add_event_cb(meter,skin_meter_draw,LV_EVENT_DRAW_POST,NULL);
    for(int i=0;i<2;++i){confirm_buttons[i]=lv_label_create(body_area);lv_label_set_text(confirm_buttons[i],i?"确认":"取消");
        lv_obj_set_style_text_align(confirm_buttons[i],LV_TEXT_ALIGN_CENTER,0);lv_obj_set_style_pad_top(confirm_buttons[i],8,0);skin_visible(confirm_buttons[i],false);}
    for(int i=0;i<3;++i){voice_choices[i]=lv_label_create(voice_root);skin_visible(voice_choices[i],false);}
}
