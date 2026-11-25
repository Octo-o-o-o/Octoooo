#include "octo_theme.h"
#include "ui_palette.generated.h"
#include <string.h>

#ifdef ESP_PLATFORM
#include "nvs.h"
#include "nvs_flash.h"
#endif

static const octo_theme_t s_palettes[] = {
    {
        .bg = OCTO_UI_DARK_CANVAS,
        .card = OCTO_UI_DARK_SURFACE,
        .card2 = OCTO_UI_DARK_INSET,
        .line = OCTO_UI_DARK_BORDER,
        .ink = OCTO_UI_DARK_TEXT,
        .text = OCTO_UI_DARK_TEXT,
        .muted = OCTO_UI_DARK_MUTED,
        .faint = OCTO_UI_DARK_FAINT,
        .accent = OCTO_UI_DARK_ACTION,
        .accent_soft = OCTO_UI_DARK_SELECTION,
        .on_accent = OCTO_UI_DARK_ON_ACTION,
        .on_accent_soft = OCTO_UI_DARK_ON_SELECTION,
        .green = OCTO_UI_DARK_SUCCESS,
        .green_fill = OCTO_UI_DARK_SUCCESS,
        .green_fill_pressed = OCTO_UI_DARK_SUCCESS,
        .on_green = OCTO_UI_DARK_CANVAS,
        .red = OCTO_UI_DARK_ERROR,
        .amber = OCTO_UI_DARK_WARNING,
        .banner_bg = OCTO_UI_DARK_SELECTION,
        .icon_fg = { OCTO_UI_DARK_ACTION, OCTO_UI_DARK_ACTION, OCTO_UI_DARK_ACTION, OCTO_UI_DARK_ACTION },
        .icon_bg = { OCTO_UI_DARK_SELECTION, OCTO_UI_DARK_SELECTION, OCTO_UI_DARK_SELECTION, OCTO_UI_DARK_SELECTION },
        .radius = 16, .radius_nav = 12, .radius_pill = 12, .shadow = 0,
    },
    {
        .bg = OCTO_UI_LIGHT_CANVAS,
        .card = OCTO_UI_LIGHT_SURFACE,
        .card2 = OCTO_UI_LIGHT_INSET,
        .line = OCTO_UI_LIGHT_BORDER,
        .ink = OCTO_UI_LIGHT_TEXT,
        .text = OCTO_UI_LIGHT_TEXT,
        .muted = OCTO_UI_LIGHT_MUTED,
        .faint = OCTO_UI_LIGHT_FAINT,
        .accent = OCTO_UI_LIGHT_ACTION,
        .accent_soft = OCTO_UI_LIGHT_SELECTION,
        .on_accent = OCTO_UI_LIGHT_ON_ACTION,
        .on_accent_soft = OCTO_UI_LIGHT_ON_SELECTION,
        .green = OCTO_UI_LIGHT_SUCCESS,
        .green_fill = OCTO_UI_LIGHT_SUCCESS,
        .green_fill_pressed = OCTO_UI_LIGHT_SUCCESS,
        .on_green = OCTO_UI_LIGHT_CANVAS,
        .red = OCTO_UI_LIGHT_ERROR,
        .amber = OCTO_UI_LIGHT_WARNING,
        .banner_bg = OCTO_UI_LIGHT_SELECTION,
        .icon_fg = { OCTO_UI_LIGHT_ACTION, OCTO_UI_LIGHT_ACTION, OCTO_UI_LIGHT_ACTION, OCTO_UI_LIGHT_ACTION },
        .icon_bg = { OCTO_UI_LIGHT_SELECTION, OCTO_UI_LIGHT_SELECTION, OCTO_UI_LIGHT_SELECTION, OCTO_UI_LIGHT_SELECTION },
        .radius = 16, .radius_nav = 12, .radius_pill = 12, .shadow = 0,
    },
    {
        .bg = 0x000000,
        .card = 0x101010,
        .card2 = 0x252525,
        .line = 0xFFFFFF,
        .ink = 0xFFFFFF,
        .text = 0xF2F2F2,
        .muted = 0xD9D9D9,
        .faint = 0xD9D9D9,
        .accent = 0xF09C98,
        .accent_soft = 0x362020,
        .on_accent = 0x000000,
        .on_accent_soft = 0xF09C98,
        .green = 0xF09C98,
        .green_fill = 0xF09C98,
        .green_fill_pressed = 0xF09C98,
        .on_green = 0x000000,
        .red = 0xFFB0A9,
        .amber = 0xFFE49C,
        .banner_bg = 0x362020,
        .icon_fg = { 0xF09C98, 0xF09C98, 0xF09C98, 0xF09C98 },
        .icon_bg = { 0x362020, 0x362020, 0x362020, 0x362020 },
        .radius = 16, .radius_nav = 12, .radius_pill = 12, .shadow = 0,
    },
};

static const char *const s_skin_names[] = { "深色", "浅色", "高对比" };
static const uint8_t s_idle_opts[] = { 30, 60, 90, 0 };

static bool s_started;
static bool s_console;
static octo_skin_t s_skin = OCTO_SKIN_NIGHT;
static uint8_t s_idle_sec = OCTO_THEME_IDLE_DEFAULT;
static bool s_wake_chime = true;
static bool s_photos = true;
static int8_t s_font_step = 0;
static uint8_t s_page_order[OCTO_PAGE_COUNT];
static uint8_t s_page_hidden;

static const char *const s_page_titles[OCTO_PAGE_COUNT] = {
    "待机", "用量", "事项", "消耗", "设置", "语音", "个人摘要",
};

static bool page_registered(uint8_t id)
{
    return id < OCTO_PAGE_COUNT;
}

/* 已存顺序与注册表合并：合法已存项在前，未出现的新页按声明序补尾。 */
static void normalize_page_order(uint8_t *order)
{
    uint8_t merged[OCTO_PAGE_COUNT];
    size_t n = 0;
    for (size_t i = 0; i < OCTO_PAGE_COUNT; ++i) {
        const uint8_t id = order[i];
        if (!page_registered(id)) continue;
        bool dup = false;
        for (size_t j = 0; j < n; ++j) {
            if (merged[j] == id) dup = true;
        }
        if (!dup) merged[n++] = id;
    }
    for (uint8_t id = 0; id < OCTO_PAGE_COUNT; ++id) {
        bool seen = false;
        for (size_t j = 0; j < n; ++j) {
            if (merged[j] == id) seen = true;
        }
        if (!seen) merged[n++] = id;
    }
    for (size_t i = 0; i < OCTO_PAGE_COUNT; ++i) order[i] = merged[i];
}

#ifdef ESP_PLATFORM
static bool valid_idle(uint8_t value)
{
    for (unsigned index = 0; index < sizeof(s_idle_opts); ++index) {
        if (s_idle_opts[index] == value) {
            return true;
        }
    }
    return false;
}

static void persist(void)
{
    nvs_handle_t handle;
    if (nvs_open(OCTO_THEME_NVS_NAMESPACE, NVS_READWRITE, &handle) != ESP_OK) {
        return;
    }
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_SKIN, (uint8_t)s_skin);
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_STYLE, s_console ? 1 : 0);
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_IDLE, s_idle_sec);
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_WAKE, s_wake_chime ? 1 : 0);
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_PHOTOS, s_photos ? 1 : 0);
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_FONT, (uint8_t)(s_font_step + 1));
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_PAGES_HIDDEN, s_page_hidden);
    (void)nvs_set_blob(handle, OCTO_THEME_NVS_PAGES_ORDER, s_page_order, sizeof(s_page_order));
    (void)nvs_commit(handle);
    nvs_close(handle);
}

static void load_prefs(void)
{
    (void)nvs_flash_init();
    nvs_handle_t handle;
    if (nvs_open(OCTO_THEME_NVS_NAMESPACE, NVS_READONLY, &handle) != ESP_OK) {
        return;
    }
    uint8_t style = 0;
    if(nvs_get_u8(handle,OCTO_THEME_NVS_STYLE,&style)==ESP_OK && style<=1)s_console=style==1;
    uint8_t skin = 0;
    uint8_t idle = OCTO_THEME_IDLE_DEFAULT;
    uint8_t wake = 1;
    uint8_t photos = 1;
    uint8_t font = 1;
    if (nvs_get_u8(handle, OCTO_THEME_NVS_SKIN, &skin) == ESP_OK && skin <= OCTO_SKIN_MATRIX) {
        s_skin = (octo_skin_t)skin;
    }
    if (nvs_get_u8(handle, OCTO_THEME_NVS_IDLE, &idle) == ESP_OK && valid_idle(idle)) {
        s_idle_sec = idle;
    }
    if (nvs_get_u8(handle, OCTO_THEME_NVS_WAKE, &wake) == ESP_OK) {
        s_wake_chime = wake != 0;
    }
    if (nvs_get_u8(handle, OCTO_THEME_NVS_PHOTOS, &photos) == ESP_OK) {
        s_photos = photos != 0;
    }
    if (nvs_get_u8(handle, OCTO_THEME_NVS_FONT, &font) == ESP_OK && font <= 4) {
        s_font_step = (int8_t)font - 1;
    }
    uint8_t order[OCTO_PAGE_COUNT];
    memset(order, 0xff, sizeof(order));
    size_t order_len = sizeof(order);
    if (nvs_get_blob(handle, OCTO_THEME_NVS_PAGES_ORDER, order, &order_len) == ESP_OK &&
        order_len > 0 && order_len <= sizeof(order)) {
        memset(s_page_order, 0xff, sizeof(s_page_order));
        memcpy(s_page_order, order, order_len);
    }
    uint8_t hidden = 0;
    if (nvs_get_u8(handle, OCTO_THEME_NVS_PAGES_HIDDEN, &hidden) == ESP_OK) {
        s_page_hidden = hidden;
    }
    nvs_close(handle);
}
#endif

void octo_theme_start(void)
{
    if (s_started) {
        return;
    }
    s_started = true;
    s_skin = OCTO_SKIN_NIGHT;
    s_console = false;
    s_idle_sec = OCTO_THEME_IDLE_DEFAULT;
    s_wake_chime = true;
    s_photos = true;
    s_font_step = 0;
    static const uint8_t default_order[] = { OCTO_PAGE_USAGE, OCTO_PAGE_INBOX,
        OCTO_PAGE_SETTINGS, OCTO_PAGE_CONSUMPTION, OCTO_PAGE_PERSONAL, OCTO_PAGE_VOICE, OCTO_PAGE_SAVER };
    memcpy(s_page_order, default_order, sizeof(s_page_order));
    s_page_hidden = (uint8_t)((1u << OCTO_PAGE_CONSUMPTION) | (1u << OCTO_PAGE_PERSONAL));
#ifdef ESP_PLATFORM
    load_prefs();
#endif
    normalize_page_order(s_page_order);
}

const octo_theme_t *octo_theme(void)
{
    if (!s_started) {
        octo_theme_start();
    }
    if(!s_console)return &s_palettes[s_skin];
    static octo_theme_t console;console=s_palettes[s_skin];
    if(s_skin==OCTO_SKIN_NIGHT){
        console.bg=0x101B20;console.card=0x17262C;console.card2=0x21343B;
        console.line=0x34494D;console.ink=0xE9F0DB;console.text=0xCFDCCE;
        console.muted=console.faint=0xB4C5BB;console.accent=0xD5E5BF;
        console.accent_soft=0x2D4439;console.on_accent=0x14241D;
        console.on_accent_soft=console.accent;console.banner_bg=console.accent_soft;
    }
    return &console;
}

octo_skin_t octo_theme_skin(void)
{
    (void)octo_theme();
    return s_skin;
}

const char *octo_theme_skin_name(void)
{
    (void)octo_theme();
    return s_skin_names[s_skin];
}

bool octo_theme_console(void){if(!s_started)octo_theme_start();return s_console;}
const char *octo_theme_style_name(void){return octo_theme_console()?"控制台":"简约";}
void octo_theme_toggle_console(void){if(!s_started)octo_theme_start();s_console=!s_console;
#ifdef ESP_PLATFORM
    persist();
#endif
}

uint8_t octo_theme_idle_sec(void)
{
    (void)octo_theme();
    return s_idle_sec;
}

const char *octo_theme_idle_label(void)
{
    switch (octo_theme_idle_sec()) {
    case 30:
        return "30秒";
    case 90:
        return "90秒";
    case 0:
        return "常亮";
    default:
        return "60秒";
    }
}

bool octo_theme_wake_chime(void)
{
    (void)octo_theme();
    return s_wake_chime;
}

void octo_theme_cycle_skin(void)
{
    (void)octo_theme();
    s_skin = (octo_skin_t)(((int)s_skin + 1) % 3);
#ifdef ESP_PLATFORM
    persist();
#endif
}

void octo_theme_cycle_idle(void)
{
    (void)octo_theme();
    unsigned index = 0;
    for (; index < sizeof(s_idle_opts); ++index) {
        if (s_idle_opts[index] == s_idle_sec) {
            break;
        }
    }
    s_idle_sec = s_idle_opts[(index + 1) % (unsigned)sizeof(s_idle_opts)];
#ifdef ESP_PLATFORM
    persist();
#endif
}

void octo_theme_toggle_wake_chime(void)
{
    (void)octo_theme();
    s_wake_chime = !s_wake_chime;
#ifdef ESP_PLATFORM
    persist();
#endif
}

bool octo_theme_photos(void)
{
    (void)octo_theme();
    return s_photos;
}

void octo_theme_toggle_photos(void)
{
    (void)octo_theme();
    s_photos = !s_photos;
#ifdef ESP_PLATFORM
    persist();
#endif
}

int8_t octo_theme_font_step(void)
{
    (void)octo_theme();
    return s_font_step;
}

const char *octo_theme_font_step_label(void)
{
    switch (octo_theme_font_step()) {
    case -1:
        return "-1";
    case 1:
        return "+1";
    case 2:
        return "+2";
    case 3:
        return "+3";
    default:
        return "0";
    }
}

void octo_theme_cycle_font_step(void)
{
    (void)octo_theme();
    s_font_step = s_font_step >= 3 ? -1 : (int8_t)(s_font_step + 1);
#ifdef ESP_PLATFORM
    persist();
#endif
}

size_t octo_pages_order(octo_page_t *out, size_t cap)
{
    (void)octo_theme();
    const size_t n = cap < OCTO_PAGE_COUNT ? cap : OCTO_PAGE_COUNT;
    for (size_t i = 0; i < n; ++i) out[i] = (octo_page_t)s_page_order[i];
    return n;
}

bool octo_page_hidden(octo_page_t page)
{
    (void)octo_theme();
    if (!octo_page_can_hide(page)) return false;
    return (s_page_hidden & (uint8_t)(1u << page)) != 0;
}

bool octo_page_can_hide(octo_page_t page)
{
    return page != OCTO_PAGE_SETTINGS && page_registered((uint8_t)page);
}

size_t octo_pages_visible(octo_page_t *out, size_t cap)
{
    octo_page_t all[OCTO_PAGE_COUNT];
    const size_t total = octo_pages_order(all, OCTO_PAGE_COUNT);
    size_t n = 0;
    for (size_t i = 0; i < total && n < cap; ++i) {
        if (!octo_page_hidden(all[i])) out[n++] = all[i];
    }
    return n;
}

const char *octo_page_title(octo_page_t page)
{
    return page_registered((uint8_t)page) ? s_page_titles[page] : "?";
}

void octo_page_set_hidden(octo_page_t page, bool hidden)
{
    (void)octo_theme();
    if (!octo_page_can_hide(page)) return;
    if (hidden) {
        s_page_hidden |= (uint8_t)(1u << page);
    } else {
        s_page_hidden &= (uint8_t)~(uint8_t)(1u << page);
    }
#ifdef ESP_PLATFORM
    persist();
#endif
}

void octo_page_move(octo_page_t page, int delta)
{
    (void)octo_theme();
    int from = -1;
    for (int i = 0; i < OCTO_PAGE_COUNT; ++i) {
        if (s_page_order[i] == (uint8_t)page) {
            from = i;
            break;
        }
    }
    const int to = from + delta;
    if (from < 0 || to < 0 || to >= OCTO_PAGE_COUNT) return;
    const uint8_t tmp = s_page_order[from];
    s_page_order[from] = s_page_order[to];
    s_page_order[to] = tmp;
#ifdef ESP_PLATFORM
    persist();
#endif
}
