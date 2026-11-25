#pragma once
#include "lvgl.h"
#include "octo_theme.h"
void octo_ambient_show(lv_obj_t *parent, void (*leave)(void));
void octo_ambient_hide(void);
bool octo_ambient_is_editing(void);
void octo_ambient_set_navigation(void (*navigate)(octo_page_t));
void octo_ambient_tick(void);
void octo_ambient_reveal_navigation(void);

void octo_ambient_edit(void);
