#pragma once

#include "lvgl.h"
#include "octo_theme.h"

LV_FONT_DECLARE(lv_font_octo_ui_19);
LV_FONT_DECLARE(lv_font_octo_ui_22);
LV_FONT_DECLARE(lv_font_octo_ui_25);
LV_FONT_DECLARE(lv_font_octo_ui_29);
LV_FONT_DECLARE(lv_font_octo_ui_32);

static inline const lv_font_t *octo_design_font(int role)
{
    const lv_font_t *fonts[] = { &lv_font_octo_ui_19, &lv_font_octo_ui_22,
        &lv_font_octo_ui_25, &lv_font_octo_ui_29, &lv_font_octo_ui_32 };
    int index = octo_theme_font_step() + 2 + role;
    return fonts[LV_CLAMP(0, index, 4)];
}

static inline void octo_design_button(lv_obj_t *button, bool primary)
{
    const octo_theme_t *t = octo_theme();
    lv_obj_set_style_radius(button, t->radius_nav, 0);
    lv_obj_set_style_pad_all(button, 0, 0);
    lv_obj_set_style_shadow_width(button, 0, 0);
    lv_obj_set_style_bg_opa(button, LV_OPA_COVER, 0);
    lv_obj_set_style_bg_color(button, lv_color_hex(primary ? t->accent : t->card2), 0);
    lv_obj_set_style_bg_color(button, lv_color_mix(lv_color_hex(t->ink),
        lv_color_hex(primary ? t->accent : t->card2), 24), LV_STATE_PRESSED);
    lv_obj_set_style_border_width(button, octo_theme_console() ? 0 : primary ? 0 : 1, 0);
    lv_obj_set_style_border_color(button, lv_color_hex(t->line), 0);
    lv_obj_set_style_outline_width(button, 2, LV_STATE_FOCUS_KEY);
    lv_obj_set_style_outline_color(button, lv_color_hex(t->accent), LV_STATE_FOCUS_KEY);
    lv_obj_set_style_outline_pad(button, 4, LV_STATE_FOCUS_KEY);
    lv_obj_set_style_bg_opa(button, LV_OPA_40, LV_STATE_DISABLED);
    lv_obj_set_style_text_font(button, octo_design_font(primary ? 1 : 0), 0);
    lv_obj_set_style_text_color(button, lv_color_hex(primary ? t->on_accent : t->ink), 0);
    lv_obj_t *caption = lv_obj_get_child(button, 0);
    if (caption && lv_obj_check_type(caption, &lv_label_class)) {
        lv_obj_set_style_text_font(caption, octo_design_font(primary ? 1 : 0), 0);
        lv_obj_set_style_text_color(caption, lv_color_hex(primary ? t->on_accent : t->ink), 0);
        lv_obj_set_style_text_color(caption, lv_color_hex(t->muted), LV_STATE_DISABLED);
    }
}

static inline void octo_design_surface(lv_obj_t *object)
{
    const octo_theme_t *t = octo_theme();
    lv_obj_set_style_bg_color(object, lv_color_hex(t->card), 0);
    lv_obj_set_style_bg_opa(object, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(object, t->radius, 0);
    lv_obj_set_style_border_width(object, 0, 0);
    lv_obj_set_style_outline_width(object, 0, 0);
    lv_obj_set_style_outline_color(object,lv_color_hex(t->line),0);
    lv_obj_set_style_shadow_width(object, 0, 0);
}

static inline void octo_design_keyboard(lv_obj_t *keyboard)
{
    const octo_theme_t *t=octo_theme();
    lv_obj_set_style_bg_color(keyboard,lv_color_hex(t->bg),0);
    lv_obj_set_style_pad_all(keyboard,0,0);
    lv_obj_set_style_pad_row(keyboard,4,0);
    lv_obj_set_style_pad_column(keyboard,6,0);
    lv_obj_set_style_bg_color(keyboard,lv_color_hex(t->card2),LV_PART_ITEMS);
    lv_obj_set_style_bg_color(keyboard,lv_color_hex(t->card2),LV_PART_ITEMS|LV_STATE_CHECKED);
    lv_obj_set_style_bg_color(keyboard,lv_color_hex(t->accent_soft),LV_PART_ITEMS|LV_STATE_PRESSED);
    lv_obj_set_style_text_color(keyboard,lv_color_hex(t->ink),LV_PART_ITEMS);
    lv_obj_set_style_text_color(keyboard,lv_color_hex(t->ink),LV_PART_ITEMS|LV_STATE_CHECKED);
    lv_obj_set_style_text_font(keyboard,octo_design_font(0),LV_PART_ITEMS);
    lv_obj_set_style_text_font(keyboard,&lv_font_montserrat_24,LV_PART_ITEMS|LV_STATE_CHECKED);
    lv_obj_set_style_radius(keyboard,octo_theme_console()?0:t->radius_nav,LV_PART_ITEMS);
    lv_obj_set_style_border_width(keyboard,0,LV_PART_ITEMS);
    lv_obj_set_style_shadow_width(keyboard,0,LV_PART_ITEMS);
}
