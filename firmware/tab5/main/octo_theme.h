#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* Tab5 三套皮肤对齐 web/design-demos/passport（passport-unified.html）。
 * 偏好写入 NVS namespace `octoooo`，不碰 `device_token` / `bgm_*`。 */

#define OCTO_THEME_NVS_NAMESPACE "octoooo"
#define OCTO_THEME_NVS_SKIN "ui_skin"
#define OCTO_THEME_NVS_STYLE "ui_style"
#define OCTO_THEME_NVS_IDLE "ui_idle"
#define OCTO_THEME_NVS_WAKE "ui_wake"
#define OCTO_THEME_NVS_PHOTOS "ui_photos"
#define OCTO_THEME_NVS_FONT "ui_font"
#define OCTO_THEME_NVS_PAGES_ORDER "pg_order"
#define OCTO_THEME_NVS_PAGES_HIDDEN "pg_hidden"
#define OCTO_THEME_ICON_COUNT 4
#define OCTO_THEME_IDLE_DEFAULT 60

/* 页面注册表：声明顺序即默认顺序；新增页面追加枚举即自动进入设置「页面」。 */
typedef enum {
    OCTO_PAGE_SAVER = 0,
    OCTO_PAGE_USAGE,
    OCTO_PAGE_INBOX,
    OCTO_PAGE_CONSUMPTION,
    OCTO_PAGE_SETTINGS,
    OCTO_PAGE_VOICE,
    OCTO_PAGE_PERSONAL,
    OCTO_PAGE_COUNT,
} octo_page_t;

typedef enum {
    OCTO_SKIN_NIGHT = 0,
    OCTO_SKIN_MIST = 1,
    OCTO_SKIN_MATRIX = 2,
} octo_skin_t;

typedef struct {
    uint32_t bg;
    uint32_t card;
    uint32_t card2;
    uint32_t line;
    uint32_t ink;
    uint32_t text;
    uint32_t muted;
    uint32_t faint;
    uint32_t accent;
    uint32_t accent_soft;
    uint32_t on_accent;
    uint32_t on_accent_soft;
    uint32_t green;
    uint32_t green_fill;
    uint32_t green_fill_pressed;
    uint32_t on_green;
    uint32_t red;
    uint32_t amber;
    uint32_t banner_bg;
    uint32_t icon_fg[OCTO_THEME_ICON_COUNT];
    uint32_t icon_bg[OCTO_THEME_ICON_COUNT];
    int32_t radius;
    int32_t radius_nav;
    int32_t radius_pill;
    int32_t shadow;
} octo_theme_t;

void octo_theme_start(void);
const octo_theme_t *octo_theme(void);
octo_skin_t octo_theme_skin(void);
const char *octo_theme_skin_name(void);
uint8_t octo_theme_idle_sec(void);
const char *octo_theme_idle_label(void);
bool octo_theme_wake_chime(void);
void octo_theme_cycle_skin(void);
bool octo_theme_console(void);
const char *octo_theme_style_name(void);
void octo_theme_toggle_console(void);
void octo_theme_cycle_idle(void);
void octo_theme_toggle_wake_chime(void);
bool octo_theme_photos(void);
void octo_theme_toggle_photos(void);
/* 字体大小档位：-1 紧凑 / 0 默认 / +1~+3 放大，NVS 存 step+1 (0..4)。 */
int8_t octo_theme_font_step(void);
const char *octo_theme_font_step_label(void);
void octo_theme_cycle_font_step(void);

/* 页面显隐与顺序：持久化为 NVS pg_order(u8 数组) + pg_hidden(位掩码)。
 * 生效顺序 = 已存合法项在前 + 注册表新增页补尾；设置页恒可见不可隐藏。 */
size_t octo_pages_order(octo_page_t *out, size_t cap);
size_t octo_pages_visible(octo_page_t *out, size_t cap);
bool octo_page_hidden(octo_page_t page);
bool octo_page_can_hide(octo_page_t page);
const char *octo_page_title(octo_page_t page);
void octo_page_set_hidden(octo_page_t page, bool hidden);
void octo_page_move(octo_page_t page, int delta);
