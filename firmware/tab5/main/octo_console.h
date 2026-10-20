#pragma once
#include "octo_design.h"

/* Presentation only: the existing widgets retain their actions and data. */
static inline void octo_console_tree(lv_obj_t *object)
{
    static lv_style_t panel,heading,focus;
    static bool initialized;
    if(!object)return;
    if(!initialized){lv_style_init(&panel);lv_style_init(&heading);lv_style_init(&focus);initialized=true;}
    lv_style_set_radius(&panel,0);
    lv_style_set_outline_width(&panel,0);
    lv_style_set_border_width(&panel,0);
    lv_style_set_outline_pad(&panel,0);
    lv_style_set_outline_color(&panel,lv_color_hex(octo_theme()->line));
    lv_style_set_bg_opa(&heading,LV_OPA_TRANSP);
    lv_style_set_text_color(&heading,lv_color_hex(octo_theme()->ink));lv_style_set_min_width(&heading,0);
    lv_style_set_border_side(&heading,LV_BORDER_SIDE_LEFT);lv_style_set_border_width(&heading,3);
    lv_style_set_border_color(&heading,lv_color_hex(octo_theme()->accent));
    lv_style_set_pad_left(&heading,16);lv_style_set_pad_top(&heading,2);lv_style_set_pad_bottom(&heading,2);
    lv_style_set_outline_width(&focus,2);lv_style_set_outline_color(&focus,lv_color_hex(octo_theme()->accent));
    const lv_style_selector_t selector=LV_PART_MAIN|LV_STATE_USER_1;
    lv_obj_remove_style(object,&panel,selector);lv_obj_remove_style(object,&heading,selector);
    lv_obj_remove_style(object,&focus,selector|LV_STATE_FOCUS_KEY);
    lv_obj_remove_state(object,LV_STATE_USER_1);
    if(octo_theme_console() && lv_obj_has_flag(object,LV_OBJ_FLAG_USER_4)){
        lv_obj_add_style(object,&heading,selector);lv_obj_add_state(object,LV_STATE_USER_1);
    }
    else if(octo_theme_console() && lv_obj_get_parent(object) &&
       (lv_obj_get_width(object)<1280 || lv_obj_get_height(object)<720) && !lv_obj_check_type(object,&lv_label_class) &&
       (lv_obj_get_style_bg_opa(object,LV_PART_MAIN)>LV_OPA_TRANSP ||
        lv_obj_check_type(object,&lv_button_class) || lv_obj_check_type(object,&lv_textarea_class) || lv_obj_has_flag(object,LV_OBJ_FLAG_USER_2)))
    {lv_obj_add_style(object,&panel,selector);lv_obj_add_style(object,&focus,selector|LV_STATE_FOCUS_KEY);lv_obj_add_state(object,LV_STATE_USER_1);}
    for(uint32_t i=0;i<lv_obj_get_child_count(object);i++)octo_console_tree(lv_obj_get_child(object,i));
}

static inline void octo_console_frame(lv_event_t *event)
{
    (void)event; /* The content grid supplies the structure; no enclosing decorative frame. */
}

static inline void octo_console_attach(lv_obj_t *object)
{
    lv_obj_add_event_cb(object,octo_console_frame,LV_EVENT_DRAW_MAIN,NULL);
}

static inline void octo_console_clock(lv_event_t *event)
{
    const char *value=lv_event_get_user_data(event);
    lv_obj_t *object=lv_event_get_target(event);lv_area_t pos;lv_obj_get_coords(object,&pos);
    const int height=LV_MIN(LV_MIN(lv_obj_get_height(object),240),lv_obj_get_width(object)*100/270),width=height*46/100,stroke=LV_MAX(5,height/18),gap=height/7;
    const int total=width*4+gap*5+stroke*2;
    int x=pos.x1+(lv_obj_get_width(object)-total)/2,y=pos.y1+(lv_obj_get_height(object)-height)/2;
    static const uint8_t masks[]={0x3f,0x06,0x5b,0x4f,0x66,0x6d,0x7d,0x07,0x7f,0x6f};
    lv_draw_rect_dsc_t d;lv_draw_rect_dsc_init(&d);d.bg_color=lv_color_hex(octo_theme()->ink);d.radius=1;
    for(int i=0;i<5;i++){
        if(value[i]==':'){
            for(int j=0;j<2;j++){lv_area_t a={x+stroke,y+height*(j?3:1)/4,x+stroke*2-1,y+height*(j?3:1)/4+stroke-1};lv_draw_rect(lv_event_get_layer(event),&d,&a);}
            x+=stroke*2+gap;continue;
        }
        const uint8_t mask=value[i]>='0'&&value[i]<='9'?masks[value[i]-'0']:0x40;
        const int mid=height/2;
        const int segments[7][4]={{stroke,0,width-stroke,stroke},{width-stroke,stroke,width,mid-stroke/2},{width-stroke,mid+stroke/2,width,height-stroke},{stroke,height-stroke,width-stroke,height},{0,mid+stroke/2,stroke,height-stroke},{0,stroke,stroke,mid-stroke/2},{stroke,mid-stroke/2,width-stroke,mid+stroke/2}};
        for(int s=0;s<7;s++)if(mask&(1<<s)){const int *a=segments[s];lv_area_t rect={x+a[0],y+a[1],x+a[2]-1,y+a[3]-1};lv_draw_rect(lv_event_get_layer(event),&d,&rect);}
        x+=width+gap;
    }
}
