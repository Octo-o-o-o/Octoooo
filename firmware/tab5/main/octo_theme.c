#include "octo_theme.h"

#ifdef ESP_PLATFORM
#include "nvs.h"
#include "nvs_flash.h"
#endif

static const octo_theme_t s_palettes[] = {
    {
        .bg = 0x070B12,
        .card = 0x0D1520,
        .card2 = 0x0A1018,
        .line = 0x1A2430,
        .ink = 0xEAF7FF,
        .text = 0xC5D5E0,
        .muted = 0x6A7F8C,
        .faint = 0x3D4A55,
        .accent = 0x52E5EA,
        .accent_soft = 0x0A2A2E,
        .on_accent = 0x041014,
        .on_accent_soft = 0x1A5C60,
        .green = 0x7CC7AE,
        .green_fill = 0x3FC39B,
        .green_fill_pressed = 0x35A786,
        .on_green = 0x0A1A15,
        .red = 0xFF84B5,
        .amber = 0xFFCB70,
        .banner_bg = 0x0A2A2E,
        .icon_fg = { 0x52E5EA, 0xB69AFF, 0xFFCB70, 0xFF84B5 },
        .icon_bg = { 0x0A2A2E, 0x241A38, 0x382810, 0x2A1520 },
        .radius = 18,
        .radius_nav = 28,
        .radius_pill = 22,
        .shadow = 0,
    },
    {
        .bg = 0xF4F1EA,
        .card = 0xFFFCF7,
        .card2 = 0xEDE9E0,
        .line = 0xD8D2C6,
        .ink = 0x1B1E24,
        .text = 0x3A3F48,
        .muted = 0x6B7078,
        .faint = 0x9A9488,
        .accent = 0x3AA99F,
        .accent_soft = 0xD5EDE9,
        .on_accent = 0xF4F1EA,
        .on_accent_soft = 0x1A5C56,
        .green = 0x3AA99F,
        .green_fill = 0x3AA99F,
        .green_fill_pressed = 0x32958C,
        .on_green = 0xFFFFFF,
        .red = 0xE2708F,
        .amber = 0xD9A441,
        .banner_bg = 0xD5EDE9,
        .icon_fg = { 0x3AA99F, 0x8F83D8, 0xD9A441, 0xE2708F },
        .icon_bg = { 0xD5EDE9, 0xE4E0F4, 0xF3E8C8, 0xF5DCE4 },
        .radius = 20,
        .radius_nav = 28,
        .radius_pill = 22,
        .shadow = 16,
    },
    {
        .bg = 0x000000,
        .card = 0x0A0A0A,
        .card2 = 0x141414,
        .line = 0x2A2A2A,
        .ink = 0xF2F2F2,
        .text = 0xC8C8C8,
        .muted = 0x6E6E6E,
        .faint = 0x3A3A3A,
        .accent = 0xE0332B,
        .accent_soft = 0x2A0A0A,
        .on_accent = 0xF2F2F2,
        .on_accent_soft = 0x8A2020,
        .green = 0x8A8A8A,
        .green_fill = 0xE0332B,
        .green_fill_pressed = 0xB82822,
        .on_green = 0xF2F2F2,
        .red = 0xE0332B,
        .amber = 0xE0332B,
        .banner_bg = 0x1A0A0A,
        .icon_fg = { 0xE0332B, 0xF2F2F2, 0x6E6E6E, 0xE0332B },
        .icon_bg = { 0x2A0A0A, 0x1A1A1A, 0x141414, 0x2A0A0A },
        .radius = 4,
        .radius_nav = 6,
        .radius_pill = 4,
        .shadow = 0,
    },
};

static const char *const s_skin_names[] = { "夜海星轨", "晨雾纸感", "点阵独白" };
static const uint8_t s_idle_opts[] = { 30, 60, 90, 0 };

static bool s_started;
static octo_skin_t s_skin = OCTO_SKIN_NIGHT;
static uint8_t s_idle_sec = OCTO_THEME_IDLE_DEFAULT;
static bool s_wake_chime = true;
static bool s_photos = true;
static int8_t s_font_step = 0;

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
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_IDLE, s_idle_sec);
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_WAKE, s_wake_chime ? 1 : 0);
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_PHOTOS, s_photos ? 1 : 0);
    (void)nvs_set_u8(handle, OCTO_THEME_NVS_FONT, (uint8_t)(s_font_step + 1));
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
    s_idle_sec = OCTO_THEME_IDLE_DEFAULT;
    s_wake_chime = true;
    s_photos = true;
    s_font_step = 0;
#ifdef ESP_PLATFORM
    load_prefs();
#endif
}

const octo_theme_t *octo_theme(void)
{
    if (!s_started) {
        octo_theme_start();
    }
    return &s_palettes[s_skin];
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
