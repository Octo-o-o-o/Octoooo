#include "octo_ui.h"
#include "octo_wait.h"
#include "octo_power.h"
#include "octo_sound.h"
#include <stdio.h>
#include <string.h>
#include <time.h>
#include "bsp_display.h"
#include "bsp_button.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "lvgl.h"
#include "esp_log.h"
#include "esp_check.h"
#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#endif

/* The BSP lock protects state; defer network-driven rendering to the LVGL task
 * so formatting and layout never consume the small system-event task stack. */
typedef enum { QUOTA, QUOTA_DETAIL, ITEMS, DETAIL, ACTIONS, CONFIRM, PAIR, BADGE, VOICE } page_t;
typedef struct { bsp_btn_t button; bsp_btn_ev_t event; } passport_key_t;
static QueueHandle_t keys;
static octo_ui_action_handler_t handler;
LV_FONT_DECLARE(lv_font_passport_16);
LV_FONT_DECLARE(lv_font_passport_small);
static lv_obj_t *title_label, *body_label, *status_label, *hint_label, *body_area;
static lv_obj_t *hero_label, *meter, *caption_label, *menu_rows[4];
static lv_obj_t *overview, *overview_title, *overview_status, *overview_note, *overview_empty;
static lv_obj_t *core_label, *core_caption, *badge, *badge_name, *badge_clock, *badge_date, *badge_connection;
extern const lv_image_dsc_t passport_badge_image;
static lv_obj_t *dial_root[4], *dial_arc[4], *dial_name[4], *dial_value[4], *dial_window[4];
static const uint32_t source_colors[] = { 0x52E5EA, 0xB69AFF, 0xFFCB70, 0xFF84B5 };
static page_t page = BADGE;
static char status[192] = "正在连接", pair_code[17], expires[40];
static bool online, quota_seen, detail_truncated, render_pending;
static bool authenticated;
static uint32_t startup_tick, notice_tick;
static struct {
    bool active, uncertain;
    uint32_t started;
    octo_ui_action_t action;
    char id[37], request_id[37];
} pending_action;
static enum { NOTICE_NONE, NOTICE_DONE, NOTICE_UNSENT } notice;
static lv_obj_t *wait_panel, *wait_arc, *wait_text;
static int wait_mode = -1;
static unsigned completed_refreshes;
static int battery_percent = -1;
static lv_obj_t *battery_label, *battery_shell, *battery_fill, *battery_tip;
static uint32_t last_input_tick;
static unsigned idle_stage, wake_keys;
static uint8_t backlight_level;
static bool reveal_active, first_activity_sync = true;
static uint32_t reveal_started, reveal_duration;
static bool wake_sound_pending;
static uint32_t wake_sound_started;
static bool music_idle_armed, final_replay_started;
static uint32_t music_idle_baseline;
static lv_obj_t *badge_flow, *items_flow;
static lv_obj_t *spark[6];
static int motion_page = -1;
static uint32_t motion_started, motion_frame;
static int arc_target[4];
static int motion_offset;
static bool motion_paused;
static size_t motion_account, motion_window;
static bool detail_known;
static float detail_target;
static uint8_t spark_light[6];
static void detail_motion(void);
static lv_obj_t *voice_root, *voice_title, *voice_note, *voice_body, *voice_footer, *voice_wave;
typedef enum { V_READY, V_LISTEN, V_THINK, V_TRANSCRIPT, V_REPLY, V_SHORT } voice_phase_t;
static voice_phase_t voice_phase;
static uint32_t voice_started, voice_page_started, voice_frame;
static unsigned voice_turn, voice_page, voice_visible;
static bool voice_auto = true;
static void voice_render(void);
static void voice_tick(void);
static void voice_key(passport_key_t key);

static int ease_out(uint32_t age, uint32_t duration)
{
    if (age >= duration) return 1000;
    int progress = age * 1000 / duration;
    return progress * progress * (3000 - 2 * progress) / 1000000;
}
static void motion_tick(void);
static void motion_enter(void);

static void set_backlight(uint8_t level)
{
    if (backlight_level == level) return;
    backlight_level = level;
    bsp_display_backlight(level);
}

static void reveal_start(uint32_t duration)
{
    reveal_started = lv_tick_get(); reveal_duration = duration; reveal_active = true;
    set_backlight(0);
    ESP_LOGI("passport_ui", "reveal start page=%d duration=%lu", page, (unsigned long)duration);
}

static void idle_tick(void)
{
    uint32_t elapsed = lv_tick_get() - last_input_tick;
    if (music_idle_armed && !wake_sound_pending && !octo_sound_is_playing()) {
        uint32_t completed = octo_sound_completed() - music_idle_baseline;
        if (completed >= 2) {
            music_idle_armed = false;
            last_input_tick = lv_tick_get() - 30000;
            elapsed = 30000;
            ESP_LOGI("passport_ui", "music idle: two completions, dim");
        } else if (completed == 1 && !final_replay_started) {
            final_replay_started = true;
            octo_sound_play();
            ESP_LOGI("passport_ui", "music idle: final replay");
        } else {
            music_idle_armed = false;
        }
    }
    unsigned next = music_idle_armed || wake_sound_pending ? 0 : elapsed >= 90000 ? 2 : elapsed >= 30000 ? 1 : 0;
    if (next != idle_stage) {
        idle_stage = next;
        ESP_LOGI("passport_ui", "idle=%u", idle_stage);
        if (idle_stage == 2) {
            wake_sound_pending = false;
            octo_sound_stop();
            set_backlight(0);
            lv_timer_pause(lv_display_get_refr_timer(lv_display_get_default()));
        }
    }
    if (!idle_stage && reveal_active) {
        uint32_t age = lv_tick_get() - reveal_started;
        uint32_t progress = age >= reveal_duration ? 1000 : age * 1000 / reveal_duration;
        uint32_t smooth = progress * progress * (3000 - 2 * progress) / 1000000;
        set_backlight(65 * smooth / 1000);
        if (age >= reveal_duration) {
            reveal_active = false;
            ESP_LOGI("passport_ui", "reveal complete page=%d brightness=%u", page, backlight_level);
        }
    }
    if (wake_sound_pending && !idle_stage && lv_tick_get() - wake_sound_started >= 500) {
        wake_sound_pending = false;
        octo_sound_play();
    }
    if (idle_stage == 1) {
        uint32_t fade = elapsed - 30000;
        set_backlight(fade >= 1600 ? 12 : 65 - 53 * fade / 1600);
    }
    if (idle_stage < 2 && page == BADGE) {
        uint32_t phase = lv_tick_get() % 8000;
        int opacity = 96;
        if (!idle_stage && online && phase < 2000)
            opacity += 159 * (32767 - lv_trigo_cos(phase * 360 / 2000)) / 65534;
        if (lv_obj_get_style_bg_opa(badge_connection, 0) != opacity)
            lv_obj_set_style_bg_opa(badge_connection, opacity, 0);
    }
}

/* Consume the complete wake gesture, including a long press, before navigation. */
static bool wake_from_idle(void)
{
    last_input_tick = lv_tick_get();
    if (!idle_stage) return false;
    bool asleep = idle_stage == 2;
    idle_stage = 0;
    if (asleep) {
        lv_timer_resume(lv_display_get_refr_timer(lv_display_get_default()));
        lv_obj_invalidate(lv_screen_active());
    }
    ESP_LOGI("passport_ui", "idle=0 wake=key");
    return asleep;
}
static octo_quota_snapshot_t quota;
static struct { char id[37], title[256]; } items[16];
static size_t count, selected, account_index, window_index;
static unsigned action_index;
static char detail_id[37], detail_title[256], detail_body[16001];
static const char *actions[] = { "标为已读", "关闭事项", "回复：已收到", "返回详情" };
static const octo_ui_action_t action_types[] = { OCTO_UI_ACTION_READ, OCTO_UI_ACTION_DISMISS, OCTO_UI_ACTION_REPLY };

static void copy_text(char *dst, const char *src, size_t size)
{
    size_t n = strlen(src);
    if (n >= size) {
        n = size - 1;
        while (n && ((unsigned char)src[n] & 0xc0) == 0x80) --n;
    }
    memcpy(dst, src, n);
    dst[n] = '\0';
}

/* Prefer the tightest current known window; old and unknown values never outrank fresh data. */
static size_t overview_window(const octo_quota_account_t *account)
{
    size_t best = 0;
    int best_tier = -1;
    for (size_t i = 0; i < account->window_count; ++i) {
        const octo_quota_window_t *w = &account->windows[i];
        const int tier = w->has_value ? (w->stale ? 1 : 2) : 0;
        if (tier > best_tier || (tier == best_tier && w->has_value &&
                                w->used_percent > account->windows[best].used_percent)) {
            best = i; best_tier = tier;
        }
    }
    return best;
}

static uint32_t account_color(const octo_quota_account_t *a)
{
    /* Provider identity remains stable when the server changes account ordering. */
    if (strstr(a->provider, "codex") || strstr(a->provider, "Codex")) return source_colors[0];
    if (strstr(a->provider, "claude") || strstr(a->provider, "Claude")) return source_colors[1];
    if (strstr(a->provider, "cursor")) return source_colors[2];
    if (strstr(a->provider, "kimi")) return source_colors[3];
    if (strstr(a->provider, "gemini") || strstr(a->provider, "Gemini")) return source_colors[2];
    unsigned hash = 0;
    for (const unsigned char *p = (const unsigned char *)a->provider; *p; ++p) hash = hash * 31 + *p;
    return source_colors[hash % 4];
}

static void orbit_ticks(lv_event_t *event)
{
    if (!(quota_seen && quota.sampler_configured && quota.account_count)) return;
    lv_layer_t *layer = lv_event_get_layer(event);
    lv_area_t bounds; lv_obj_get_coords(overview, &bounds);
    lv_draw_line_dsc_t line; lv_draw_line_dsc_init(&line);
    line.width = 1;
    for (int i = 0; i <= 25; ++i) {
        int angle = 145 + i * 10;
        int inner = i % 5 == 0 ? 101 : 104;
        line.color = lv_color_hex(i % 5 == 0 ? 0x547488 : 0x263B4B);
        line.p1.x = bounds.x1 + 120 + ((inner * lv_trigo_cos(angle)) >> LV_TRIGO_SHIFT);
        line.p1.y = bounds.y1 + 130 + ((inner * lv_trigo_sin(angle)) >> LV_TRIGO_SHIFT);
        line.p2.x = bounds.x1 + 120 + ((108 * lv_trigo_cos(angle)) >> LV_TRIGO_SHIFT);
        line.p2.y = bounds.y1 + 130 + ((108 * lv_trigo_sin(angle)) >> LV_TRIGO_SHIFT);
        lv_draw_line(layer, &line);
    }
    line.width = 3;
    const size_t first = account_index / 4 * 4;
    line.color = lv_color_hex(account_color(&quota.accounts[account_index]));
    line.p1.x = line.p2.x = bounds.x1 + 14;
    line.p1.y = bounds.y1 + 231 + (account_index-first)*19;
    line.p2.y = line.p1.y + 12;
    lv_draw_line(layer, &line);
}

static void refresh_ready(lv_event_t *event)
{
    (void)event;
    ++completed_refreshes;
}

static void clock_tick(lv_timer_t *timer)
{
    (void)timer;
    if (page == BADGE) {
        static time_t last_minute;
        time_t minute = time(NULL) / 60;
        if (minute != last_minute) { last_minute = minute; render_pending = true; }
    }
}

static void wait_tick(lv_timer_t *timer)
{
    (void)timer;
    const uint32_t now = lv_tick_get();
    if (pending_action.active && now - pending_action.started >= 12000) pending_action.uncertain = true;
    if (notice != NOTICE_NONE && now - notice_tick >= 1800) notice = NOTICE_NONE;
    int mode = 0;
    const bool contextual = page == DETAIL || page == ACTIONS || page == CONFIRM || page == ITEMS;
    if (contextual && pending_action.active && now - pending_action.started >= 300)
        mode = pending_action.uncertain ? 4 : 3;
    else if (contextual && notice != NOTICE_NONE) mode = notice == NOTICE_DONE ? 5 : 6;
    else if (page == QUOTA && !quota_seen && now - startup_tick >= 300)
        mode = now - startup_tick < 15000 ? (authenticated ? 2 : 1) : (authenticated ? 8 : 7);
    if (contextual) {
        if (mode >= 3 && mode <= 6) {
            lv_obj_add_flag(hint_label, LV_OBJ_FLAG_HIDDEN);
            lv_obj_add_flag(status_label, LV_OBJ_FLAG_HIDDEN);
        } else {
            lv_obj_remove_flag(hint_label, LV_OBJ_FLAG_HIDDEN);
            if (online) lv_obj_add_flag(status_label, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_remove_flag(status_label, LV_OBJ_FLAG_HIDDEN);
        }
    }
    if (mode != wait_mode) {
        wait_mode = mode;
        if (!mode) lv_obj_add_flag(wait_panel, LV_OBJ_FLAG_HIDDEN);
        else {
            lv_obj_remove_flag(wait_panel, LV_OBJ_FLAG_HIDDEN);
            const bool central = mode == 1 || mode == 2 || mode == 7 || mode == 8;
            lv_obj_set_pos(wait_panel, 12, central ? 110 : 258);
            lv_obj_set_size(wait_panel, 216, central ? 88 : 52);
            lv_obj_set_pos(wait_arc, central ? 95 : 10, central ? 8 : 15);
            lv_obj_set_pos(wait_text, central ? 8 : 40, central ? 44 : (mode == 3 || mode == 5 ? 16 : 7));
            lv_obj_set_width(wait_text, central ? 200 : 168);
            lv_obj_set_style_text_align(wait_text, central ? LV_TEXT_ALIGN_CENTER : LV_TEXT_ALIGN_LEFT, 0);
            const char *message = mode == 1 ? "正在连接" : mode == 2 ? "正在同步用量" :
                mode == 3 ? "等待网关确认" : mode == 4 ? "尚未确认 · 可返回\n请在电脑核对结果" :
                mode == 5 ? "已确认" : mode == 6 ? "未发送\n请稍后再试" :
                mode == 7 ? "连接较慢\n可切换到个人卡片" : "等待用量\n可切换到个人卡片";
            lv_label_set_text(wait_text, message);
            if (mode == 5 || mode == 6) lv_obj_add_flag(wait_arc, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_remove_flag(wait_arc, LV_OBJ_FLAG_HIDDEN);
            lv_obj_set_style_arc_color(wait_arc, lv_color_hex(mode == 4 || mode >= 7 ? 0xC5A582 : 0x80BAC7), LV_PART_INDICATOR);
        }
    }
    if (mode >= 1 && mode <= 3) {
        unsigned rotation = (now % 3600) / 10;
        lv_arc_set_rotation(wait_arc, rotation);
#ifdef ESP_PLATFORM
        static uint32_t spinner_tick;
        if (now - spinner_tick >= 700) {
            spinner_tick = now;
            ESP_LOGI("passport_ui", "spinner=%u wait=%d refreshes=%u", rotation, mode, completed_refreshes);
        }
#endif
    }
}

static void render_overview(void)
{
    lv_obj_invalidate(overview);
    const size_t total = quota_seen && quota.sampler_configured ? quota.account_count : 0;
    if (account_index >= total) account_index = 0;
    const size_t first = account_index / 4 * 4;
    const size_t visible = total - first > 4 ? 4 : total - first;
    char text[128];
    lv_obj_add_flag(overview_title, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(overview_status, LV_OBJ_FLAG_HIDDEN);
    snprintf(text, sizeof(text), "%s", online ? "●" : "离线");
    lv_label_set_text(overview_status, text);
    lv_obj_set_style_text_color(overview_status, lv_color_hex(online ? 0x79D6C0 : 0xE8BC78), 0);
    if (total > 4) snprintf(text, sizeof(text), "%u / %u", (unsigned)(first/4+1), (unsigned)((total+3)/4));
    else text[0] = 0;
    lv_label_set_text(overview_note, text);
    lv_obj_add_flag(overview_empty, LV_OBJ_FLAG_HIDDEN);
    for (size_t i = 0; i < 4; ++i) {
        if (i >= visible) { lv_obj_add_flag(dial_root[i], LV_OBJ_FLAG_HIDDEN); continue; }
        lv_obj_remove_flag(dial_root[i], LV_OBJ_FLAG_HIDDEN);
        const size_t index = first + i;
        const octo_quota_account_t *a = &quota.accounts[index];
        const octo_quota_window_t *w = a->window_count ? &a->windows[overview_window(a)] : NULL;
        const int size = 194 - (int)i * 26;
        const int width = 220;
        const int row_y = 230 + (int)i * 19;
        lv_obj_set_pos(dial_root[i], 10, 0); lv_obj_set_size(dial_root[i], width, 312);
        lv_obj_set_style_bg_opa(dial_root[i], LV_OPA_TRANSP, 0);
        lv_obj_set_pos(dial_name[i], 12, row_y); lv_obj_set_width(dial_name[i], 100);
        size_t same_provider = 0, ordinal = 0;
        for (size_t j = 0; j < total; ++j) {
            if (!strcmp(quota.accounts[j].provider, a->provider)) { ++same_provider; if (j <= index) ++ordinal; }
        }
        if (same_provider > 1) snprintf(text, sizeof(text), "%s %u", a->provider, (unsigned)ordinal);
        else snprintf(text, sizeof(text), "%s", a->provider[0] ? a->provider : a->label);
        lv_label_set_text(dial_name[i], text);
        lv_obj_set_style_text_color(dial_name[i], lv_color_hex(index == account_index ? 0xF0F1F4 : 0xAEB7C3), 0);
        lv_obj_set_pos(dial_arc[i], (width-size)/2, 130-size/2); lv_obj_set_size(dial_arc[i], size, size);
        uint32_t color = w && w->has_value && !w->stale ? account_color(a) : 0x68727F;
        lv_obj_set_style_arc_color(dial_arc[i], lv_color_hex(color), LV_PART_INDICATOR);
        lv_obj_set_style_arc_width(dial_arc[i], index == account_index ? 7 : 4, LV_PART_MAIN);
        lv_obj_set_style_arc_width(dial_arc[i], index == account_index ? 7 : 4, LV_PART_INDICATOR);
        int value = w && w->has_value ? (int)(w->used_percent < 0 ? 0 : w->used_percent > 100 ? 100 : w->used_percent) : 0;
        arc_target[i] = value;
        uint32_t age = lv_tick_get() - motion_started;
        uint32_t delay = i * 220;
        lv_arc_set_value(dial_arc[i], idle_stage ? value : value * ease_out(age > delay ? age-delay : 0,1300) / 1000);
        if (w && w->has_value) snprintf(text, sizeof(text), "%.0f%%", (double)w->used_percent);
        else snprintf(text, sizeof(text), "--");
        lv_label_set_text(dial_value[i], text);
        lv_obj_set_style_text_font(dial_value[i], &lv_font_montserrat_20, 0);
        lv_obj_set_width(dial_value[i], 60);
        lv_obj_set_pos(dial_value[i], 154, row_y-2);
        lv_obj_set_style_text_color(dial_value[i], lv_color_hex(w && w->stale ? 0x929BA7 : 0xE6E9EE), 0);
        if (!w) snprintf(text, sizeof(text), "无窗口");
        else if (w->stale) snprintf(text, sizeof(text), "旧");
        else if (w->window_minutes >= 1440 && w->window_minutes % 1440 == 0) snprintf(text, sizeof(text), "%dd", w->window_minutes/1440);
        else if (w->window_minutes > 0 && w->window_minutes % 60 == 0) snprintf(text, sizeof(text), "%dh", w->window_minutes/60);
        else if (w->window_minutes > 0) snprintf(text, sizeof(text), "%dm", w->window_minutes);
        else snprintf(text, sizeof(text), "窗口");
        lv_label_set_text(dial_window[i], text);
        lv_obj_set_pos(dial_window[i], 113, row_y+2); lv_obj_set_width(dial_window[i], 38);
        lv_obj_set_style_text_color(dial_name[i], lv_color_hex(color), 0);
    }
    lv_obj_remove_flag(core_label, LV_OBJ_FLAG_HIDDEN); lv_obj_remove_flag(core_caption, LV_OBJ_FLAG_HIDDEN);
    lv_label_set_text(core_label, "AI");
    lv_label_set_text(core_caption, "已用额度");
    if (!total) {
        const char *empty = !quota_seen ? "正在等用量\n联网后自动出现" : !quota.sampler_configured ? "还没接入用量\n请在电脑配置来源" : quota.sampler_last_error[0] ? "这次采样没成功\n稍后自动更新" : "等待第一份用量";
        lv_obj_add_flag(core_label, LV_OBJ_FLAG_HIDDEN); lv_obj_add_flag(core_caption, LV_OBJ_FLAG_HIDDEN);
        lv_label_set_text(overview_empty, empty); lv_obj_remove_flag(overview_empty, LV_OBJ_FLAG_HIDDEN);
    }
    lv_label_set_text(hint_label, total ? "↑↓ 选择   确定详情   长按事项" : "长按确定 事项");
}

static void render(void)
{
    motion_enter();
    if (page == VOICE) {
        lv_obj_remove_flag(voice_root, LV_OBJ_FLAG_HIDDEN);
        voice_render();
        return;
    }
    lv_obj_add_flag(voice_root, LV_OBJ_FLAG_HIDDEN);
    char heading[128], text[1024];
    if (page == BADGE) {
        lv_obj_remove_flag(badge, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(hint_label, LV_OBJ_FLAG_HIDDEN);
        time_t now = time(NULL);
        if (now < 1700000000) {
            lv_label_set_text(badge_clock, "--:--");
            lv_obj_set_style_text_font(badge_date, &lv_font_passport_16, 0);
            lv_label_set_text(badge_date, "等待校时");
        } else {
            time_t local = now + 8 * 3600;
            struct tm calendar; gmtime_r(&local, &calendar);
            strftime(text, sizeof(text), "%H:%M", &calendar);
            lv_label_set_text(badge_clock, text);
            strftime(text, sizeof(text), "%Y.%m.%d", &calendar);
            lv_obj_set_style_text_font(badge_date, &lv_font_passport_small, 0);
            lv_label_set_text(badge_date, text);
        }
        if (battery_percent < 0) strlcpy(text, "--", sizeof(text));
        else snprintf(text, sizeof(text), "%d%%", battery_percent);
        lv_label_set_text(battery_label, text);
        uint32_t battery_color = battery_percent >= 0 && battery_percent <= 20 ? 0xD0B18F : 0xA4B2C5;
        lv_obj_set_style_text_color(battery_label, lv_color_hex(battery_color), 0);
        lv_obj_set_style_border_color(battery_shell, lv_color_hex(battery_color), 0);
        lv_obj_set_style_bg_color(battery_tip, lv_color_hex(battery_color), 0);
        lv_obj_set_style_bg_color(battery_fill, lv_color_hex(battery_color), 0);
        if (battery_percent <= 0) lv_obj_add_flag(battery_fill, LV_OBJ_FLAG_HIDDEN);
        else {
            lv_obj_remove_flag(battery_fill, LV_OBJ_FLAG_HIDDEN);
            lv_obj_set_width(battery_fill, LV_MAX(1, 30 * battery_percent / 100));
        }
        lv_obj_set_style_bg_color(badge_connection, lv_color_hex(online ? 0x79AFA6 : 0xD3A476), 0);
        return;
    }
    lv_obj_add_flag(badge, LV_OBJ_FLAG_HIDDEN);
    const bool home = page == QUOTA;
    lv_obj_set_pos(hint_label, 18, 276);
    lv_obj_t *regular[] = { title_label, status_label, body_area };
    for (size_t i = 0; i < 3; ++i) {
        if (home) lv_obj_add_flag(regular[i], LV_OBJ_FLAG_HIDDEN);
        else lv_obj_remove_flag(regular[i], LV_OBJ_FLAG_HIDDEN);
    }
    if (home) { lv_obj_remove_flag(overview, LV_OBJ_FLAG_HIDDEN); render_overview(); lv_obj_add_flag(hint_label, LV_OBJ_FLAG_HIDDEN); return; }
    lv_obj_remove_flag(hint_label, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(overview, LV_OBJ_FLAG_HIDDEN);
    lv_label_set_text(status_label, status);
    lv_obj_set_style_text_color(status_label, lv_color_hex(0xB8A387), 0);
    if (online) lv_obj_add_flag(status_label, LV_OBJ_FLAG_HIDDEN);
    lv_obj_scroll_to_y(body_area, 0, LV_ANIM_OFF);
    lv_obj_add_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(hero_label, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(meter, LV_OBJ_FLAG_HIDDEN);
    for (int i = 0; i < 4; ++i) lv_obj_add_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_pos(body_area, 18, 78); lv_obj_set_size(body_area, 204, 190);
    lv_obj_set_pos(body_label, 0, 0);
    lv_obj_set_style_text_font(body_label, &lv_font_passport_16, 0);
    lv_obj_set_style_text_color(body_label, lv_color_hex(0xDFE7EE), 0);
    lv_obj_set_style_text_align(body_label, LV_TEXT_ALIGN_LEFT, 0);
    lv_obj_set_pos(caption_label, 0, 0);
    lv_obj_set_style_text_font(caption_label, &lv_font_passport_small, 0);
    lv_obj_set_style_text_color(caption_label, lv_color_hex(0x8FA4B8), 0);
    lv_obj_set_style_text_font(hero_label, &lv_font_montserrat_32, 0);
    lv_obj_set_style_text_align(hero_label, LV_TEXT_ALIGN_LEFT, 0);
    lv_obj_remove_flag(body_label, LV_OBJ_FLAG_HIDDEN);
    if (page == PAIR) {
        lv_label_set_text(title_label, "连接电脑");
        lv_label_set_text(caption_label, "在电脑端批准这台设备");
        lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
        lv_label_set_text(hero_label, pair_code);
        lv_obj_set_style_text_color(hero_label, lv_color_hex(0xC7EBEF), 0);
        lv_obj_set_pos(hero_label, 0, 50);
        lv_obj_remove_flag(hero_label, LV_OBJ_FLAG_HIDDEN);
        lv_obj_set_pos(body_label, 0, 122);
        lv_obj_set_style_text_font(body_label, &lv_font_passport_small, 0);
        lv_label_set_text(body_label, "AI Passport\n每台设备独立授权");
        lv_label_set_text(hint_label, "配对码有效期 10 分钟");
    } else if (page == QUOTA_DETAIL) {
        detail_known = false;
        lv_label_set_text(title_label, "用量详情");
        if (!quota_seen) snprintf(text, sizeof(text), "等待用量\n\n联网后自动更新");
        else if (!quota.sampler_configured) snprintf(text, sizeof(text), "尚未配置来源\n\n请在电脑端设置");
        else if (!quota.account_count) snprintf(text, sizeof(text), "%s", quota.sampler_last_error[0] ? "这次采样未完成\n\n稍后自动更新" : "等待首次采样");
        else {
            if (account_index >= quota.account_count) account_index = 0;
            const octo_quota_account_t *a = &quota.accounts[account_index];
            if (window_index >= a->window_count) window_index = 0;
            lv_label_set_text(title_label, a->provider[0] ? a->provider : "用量详情");
            lv_label_set_text(caption_label, a->label[0] ? a->label : a->account);
            lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
            if (!a->window_count) { lv_obj_set_pos(body_label, 0, 48); snprintf(text, sizeof(text), "暂无用量窗口"); }
            else {
                const octo_quota_window_t *w = &a->windows[window_index];
                detail_known = w->has_value; detail_target = w->used_percent;
                char percent[32], window[64], reset[48] = "";
                if (strlen(w->resets_at) >= 20 && w->resets_at[10] == 'T')
                    snprintf(reset, sizeof(reset), "重置 %.5s %.5s UTC", w->resets_at + 5, w->resets_at + 11);
                if (w->has_value) snprintf(percent, sizeof(percent), "%.1f%%", (double)w->used_percent);
                else snprintf(percent, sizeof(percent), "--");
                if (w->window_minutes >= 1440 && w->window_minutes % 1440 == 0)
                    snprintf(window, sizeof(window), "%d 天窗口", w->window_minutes / 1440);
                else if (w->window_minutes > 0 && w->window_minutes % 60 == 0)
                    snprintf(window, sizeof(window), "%d 小时窗口", w->window_minutes / 60);
                else snprintf(window, sizeof(window), "%s", w->title[0] ? w->title : w->key);
                lv_obj_set_pos(body_label, 0, 106);
                lv_obj_set_style_text_font(body_label, &lv_font_passport_small, 0);
                lv_obj_set_style_text_color(body_label, lv_color_hex(0x8FA4B8), 0);
                snprintf(text, sizeof(text), "%s\n%s%s\n\n%s", window, w->has_value ? "已用额度" : "暂无可靠用量", w->stale ? " · 已过期" : "", reset);
                lv_label_set_text(hero_label, percent);
                lv_obj_set_style_text_color(hero_label, lv_color_hex(w->stale || !w->has_value ? 0x8FA4B8 : account_color(a)), 0);
                lv_obj_set_pos(hero_label, 0, 39);
                lv_obj_remove_flag(hero_label, LV_OBJ_FLAG_HIDDEN);
                lv_bar_set_value(meter, w->has_value ? (int)(w->used_percent < 0 ? 0 : w->used_percent > 100 ? 100 : w->used_percent) : 0, LV_ANIM_OFF);
                lv_obj_set_style_bg_color(meter, lv_color_hex(w->stale || !w->has_value ? 0x516171 : account_color(a)), LV_PART_INDICATOR);
                lv_obj_remove_flag(meter, LV_OBJ_FLAG_HIDDEN);
                detail_motion();
            }
        }
        lv_label_set_text(body_label, text);
        lv_label_set_text(hint_label, "上下切换 · 确定返回");
    } else if (page == ITEMS) {
        lv_label_set_text(title_label, "事项");
        if (count) {
            if (selected >= count) selected = 0;
            snprintf(heading, sizeof(heading), "未读  %u / %u", (unsigned)selected+1, (unsigned)count);
            lv_label_set_text(caption_label, heading);
            lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
            lv_obj_set_pos(body_label, 0, 42);
            lv_label_set_text(body_label, items[selected].title);
        } else {
            lv_obj_set_pos(body_label, 0, 51);
            lv_label_set_text(body_label, "暂时没有未读事项");
            lv_obj_set_pos(caption_label, 0, 85);
            lv_label_set_text(caption_label, "新事项会自动出现在这里");
            lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
        }
        lv_label_set_text(hint_label, count ? "向上回到用量 · 确定查看" : "向上回到用量");
    } else if (page == DETAIL) {
        lv_label_set_text(title_label, "事项详情");
        lv_label_set_text(body_label, detail_body);
        lv_label_set_text(hint_label, detail_truncated ? "内容过长，请在电脑查看\n确定返回" : "上下切换 · 确定返回\n长按滚动 · 长按确定操作");
    } else if (page == ACTIONS) {
        lv_label_set_text(title_label, "处理事项");
        lv_obj_add_flag(body_label, LV_OBJ_FLAG_HIDDEN);
        for (int i = 0; i < 4; ++i) {
            lv_obj_remove_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
            lv_obj_set_style_bg_color(menu_rows[i], lv_color_hex(0x142735), 0);
            lv_obj_set_style_bg_opa(menu_rows[i], i == action_index ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
            lv_obj_set_style_border_width(menu_rows[i], i == action_index ? 2 : 0, 0);
            lv_obj_set_style_text_color(menu_rows[i], lv_color_hex(i == action_index ? 0xD8EEF0 : 0x9CABB9), 0);
        }
        lv_label_set_text(hint_label, "上下选择 · 确定继续\n长按返回详情");
    } else {
        lv_label_set_text(title_label, "确认操作");
        lv_label_set_text(caption_label, actions[action_index]);
        lv_obj_set_style_text_font(caption_label, &lv_font_passport_16, 0);
        lv_obj_set_style_text_color(caption_label, lv_color_hex(0xD0B18F), 0);
        lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
        lv_obj_set_pos(body_label, 0, 43);
        snprintf(text, sizeof(text), "%s\n\n%s", detail_title, action_index == 2 ? "回复进入测试收件箱" : "再次确定后执行");
        lv_label_set_text(body_label, text);
        lv_label_set_text(hint_label, "确定执行 · 上下取消\n长按返回详情");
    }
}

static void motion_enter(void)
{
    if (motion_page == (int)page &&
        (page != QUOTA_DETAIL || (motion_account == account_index && motion_window == window_index))) return;
    motion_account = account_index; motion_window = window_index;
    motion_page = page;
    motion_started = lv_tick_get();
    motion_offset = 0; motion_paused = false;
    if (page == BADGE) lv_obj_remove_flag(badge_flow, LV_OBJ_FLAG_HIDDEN);
    else lv_obj_add_flag(badge_flow, LV_OBJ_FLAG_HIDDEN);
    if (page == ITEMS) lv_obj_remove_flag(items_flow, LV_OBJ_FLAG_HIDDEN);
    else lv_obj_add_flag(items_flow, LV_OBJ_FLAG_HIDDEN);
    for (int i = 0; i < 6; ++i) lv_obj_add_flag(spark[i], LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_style_translate_y(body_area, 0, 0);
    lv_obj_set_style_translate_x(title_label, 0, 0);
    lv_obj_set_style_translate_x(badge_name, 0, 0);
}

static void motion_tick(void)
{
    if (idle_stage == 2) return;
    uint32_t now = lv_tick_get();
    if (now - motion_frame < 80) return;
    motion_frame = now;
    uint32_t age = now - motion_started;
    int offset = page == BADGE && age < 960 && !idle_stage ? 8 * (1000-ease_out(age,960)) / 1000 : 0;
    if (offset != motion_offset) {
        motion_offset = offset;
        lv_obj_set_style_translate_x(badge_name, -offset, 0);
    }
    if (idle_stage) {
        if (motion_paused) return;
        motion_paused = true;
        lv_obj_invalidate(badge_flow); lv_obj_invalidate(items_flow);
        for (int i = 0; i < 6; ++i) lv_obj_add_flag(spark[i], LV_OBJ_FLAG_HIDDEN);
        for (int i = 0; i < 4; ++i) {
            lv_arc_set_value(dial_arc[i], arc_target[i]);
            lv_obj_set_style_arc_opa(dial_arc[i], LV_OPA_COVER, LV_PART_INDICATOR);
        }
        lv_obj_set_style_bg_opa(meter, LV_OPA_COVER, LV_PART_INDICATOR);
        if (page == QUOTA_DETAIL) detail_motion();
        return;
    }
    motion_paused = false;
    if (page == BADGE) lv_obj_invalidate(badge_flow);
    if (page == ITEMS) lv_obj_invalidate(items_flow);
    if (page == QUOTA_DETAIL && detail_known) lv_obj_invalidate(meter);
    if (page == QUOTA) for (int i=0;i<4;++i) if (arc_target[i]) lv_obj_invalidate(dial_arc[i]);
    if (page == BADGE) {
        const int xy[6][2] = {{77,66},{216,99},{59,141},{209,205},{40,227},{155,244}};
        for (int i = 0; i < 6; ++i) {
            lv_obj_remove_flag(spark[i], LV_OBJ_FLAG_HIDDEN);
            uint32_t phase = (age + i * 1346) % 9000;
            int light = (32767 - lv_trigo_cos(phase * 360 / 9000)) * 100 / 65534;
            int entrance = 0;
            light = LV_MAX(light, entrance);
            if (spark_light[i] != light) { spark_light[i] = light; lv_obj_invalidate(spark[i]); }
            lv_obj_set_pos(spark[i], xy[i][0], xy[i][1]);
        }
    } else if (page == QUOTA && quota.account_count && quota.sampler_configured) {
        for (int i = 0; i < 4; ++i) {
            uint32_t delay = i * 220;
            uint32_t progress = age > delay ? age - delay : 0;
            lv_arc_set_value(dial_arc[i], arc_target[i] * ease_out(progress,1300) / 1000);
            int glow = age < 2000 || !arc_target[i] ? 255 :
                205 + (32767 - lv_trigo_cos((age % 12000) * 360 / 12000)) * 50 / 65534;
            if (lv_obj_get_style_arc_opa(dial_arc[i], LV_PART_INDICATOR) != glow)
                lv_obj_set_style_arc_opa(dial_arc[i], glow, LV_PART_INDICATOR);
        }
    } else if (page == QUOTA_DETAIL) {
        detail_motion();
        int glow = age < 1800 || !detail_known ? 255 :
            205 + (32767 - lv_trigo_cos((age % 12000) * 360 / 12000)) * 50 / 65534;
        if (lv_obj_get_style_bg_opa(meter, LV_PART_INDICATOR) != glow)
            lv_obj_set_style_bg_opa(meter, glow, LV_PART_INDICATOR);
    }
}

static void detail_motion(void)
{
    if (!detail_known) return;
    int progress = idle_stage ? 1000 : ease_out(lv_tick_get() - motion_started, 1800);
    float value = detail_target * progress / 1000.0f;
    char text[32];
    snprintf(text, sizeof(text), "%.1f%%", (double)value);
    if (strcmp(lv_label_get_text(hero_label), text)) lv_label_set_text(hero_label, text);
    int bar = value < 0 ? 0 : value > 100 ? 100 : (int)value;
    if (lv_bar_get_value(meter) != bar) lv_bar_set_value(meter, bar, LV_ANIM_OFF);
}

/* Short, clipped highlights move through fixed geometry; data values never move. */
static void flow_draw(lv_event_t *event)
{
    if (idle_stage) return;
    lv_obj_t *obj = lv_event_get_target(event);
    lv_area_t a; lv_obj_get_coords(obj, &a);
    int kind = (int)(uintptr_t)lv_event_get_user_data(event);
    uint32_t age = lv_tick_get() - motion_started;
    int phase = (age % 12000) * 360 / 12000;
    int entrance = ease_out(age, 1800);
    lv_draw_line_dsc_t line; lv_draw_line_dsc_init(&line);
    line.color = lv_color_hex(0xB8D8DC); line.width = 1;
    for (int j=0;j<24;++j) {
        int light = (32767 + lv_trigo_cos(j*15-phase)) * 80 / 65534;
        line.opa = (12+light) * entrance / 1000;
        if (kind == 2) {
            if (!detail_known) return;
            int filled = lv_obj_get_width(obj) * lv_bar_get_value(obj) / 100;
            line.p1.x=a.x1+filled*j/24; line.p2.x=a.x1+filled*(j+1)/24;
            line.p1.y=line.p2.y=(a.y1+a.y2)/2;
            if (filled) lv_draw_line(lv_event_get_layer(event), &line);
        } else if (kind >= 3) {
            int value=lv_arc_get_value(obj);
            if (!value) return;
            lv_draw_arc_dsc_t arc; lv_draw_arc_dsc_init(&arc);
            arc.center.x=(a.x1+a.x2)/2; arc.center.y=(a.y1+a.y2)/2;
            int width=lv_obj_get_style_arc_width(obj, LV_PART_INDICATOR);
            arc.radius=lv_obj_get_width(obj)/2-width/2+1;
            arc.width=1; arc.color=line.color; arc.opa=line.opa;
            arc.start_angle=145+250*value*j/2400;
            arc.end_angle=145+250*value*(j+1)/2400;
            if (arc.end_angle>arc.start_angle) lv_draw_arc(lv_event_get_layer(event),&arc);
        } else {
            for (int strand=0;strand<2;++strand) {
                int x1=lv_obj_get_width(obj)*j/24, x2=lv_obj_get_width(obj)*(j+1)/24;
                line.p1.x=a.x1+x1;line.p2.x=a.x1+x2;
                line.p1.y=a.y1+4+strand*3+lv_trigo_sin(j*15-phase/2+strand*45)*2/32767;
                line.p2.y=a.y1+4+strand*3+lv_trigo_sin((j+1)*15-phase/2+strand*45)*2/32767;
                lv_draw_line(lv_event_get_layer(event),&line);
            }
        }
    }
}

static void star_draw(lv_event_t *event)
{
    unsigned index = (unsigned)(uintptr_t)lv_event_get_user_data(event);
    int light = spark_light[index];
    if (!light) return;
    lv_area_t area; lv_obj_get_coords(lv_event_get_target(event), &area);
    lv_draw_line_dsc_t line; lv_draw_line_dsc_init(&line);
    line.color = lv_color_hex(0xB5E4FF); line.opa = light; line.width = 1;
    int x = area.x1+5, y = area.y1+5, radius = 2 + light/70;
    line.p1.x=x-radius;line.p1.y=y;line.p2.x=x+radius;line.p2.y=y;
    lv_draw_line(lv_event_get_layer(event),&line);
    line.p1.x=x;line.p1.y=y-radius;line.p2.x=x;line.p2.y=y+radius;
    lv_draw_line(lv_event_get_layer(event),&line);
    line.opa = light/3;
    line.p1.x=x-2;line.p1.y=y-2;line.p2.x=x+2;line.p2.y=y+2;
    lv_draw_line(lv_event_get_layer(event),&line);
    line.p1.x=x-2;line.p1.y=y+2;line.p2.x=x+2;line.p2.y=y-2;
    lv_draw_line(lv_event_get_layer(event),&line);

}

static const char *voice_samples[] = {
    "帮我整理今天的事项，\n今天最值得先做哪件事？",
    "把第一件事拆成几个\n容易开始的小步骤。",
    "再简短一些，并告诉我\n接下来应该怎么做。"
};
static const char *voice_replies[3][3] = {
    {"可以先选一件影响最大、\n今天能够推进的事项。\n\n这一轮先确定目标，\n不用同时处理所有事情。",
     "先看三个问题：\n谁在等待你的结果？\n哪件事有明确期限？\n哪一步现在就能开始？",
     "选好以后，给自己留出\n一小段不被打扰的时间。\n\n按住确定继续说话，\n我们可以把它拆得更小。"},
    {"先用一句话写下目标：\n完成以后，你希望看到\n什么具体的变化？",
     "然后把目标分成三步：\n整理已有材料；\n完成一个小的初稿；\n检查并修正最关键之处。",
     "现在只做第一步。\n用五分钟把材料放在一起，\n不必急着把细节想完。\n\n你可以继续追问。"},
    {"现在就做：\n选一件事，打开相关材料，\n写下第一步。",
     "如果遇到不确定的地方，\n把问题单独记下来，\n先做已经明确的部分。",
     "这一轮先到这里。\n\n按住确定可以继续回复；\n上下键回看本轮内容。\n长按上键返回个人页。"}
};

static void voice_render(void)
{
    static int logged_phase=-1;static unsigned logged_page=99,logged_turn;
    if(logged_phase!=(int)voice_phase || logged_page!=voice_page || logged_turn!=voice_turn) {
        ESP_LOGI("passport_ui","voice demo: phase=%d turn=%u page=%u",voice_phase,voice_turn,voice_page);
        logged_phase=voice_phase;logged_page=voice_page;logged_turn=voice_turn;
    }
    char text[128];
    const char *title = voice_phase == V_LISTEN ? "正在聆听" : voice_phase == V_THINK ? "正在思考" :
                        voice_phase == V_TRANSCRIPT ? "你的话" : voice_phase == V_REPLY ? "回复" : "语音体验";
    lv_label_set_text(voice_title, title);
    if (voice_phase == V_REPLY) snprintf(text,sizeof(text),"模拟 · 第 %u 轮 · %u / 3",voice_turn,voice_page+1);
    else snprintf(text,sizeof(text),"模拟体验 · 不录音、不发送");
    lv_label_set_text(voice_note,text);
    if (voice_phase == V_LISTEN) lv_label_set_text(voice_body,"按住确定，说出你的想法。\n\n松开后展示示例转写，\n本次不会识别实际声音。");
    else if (voice_phase == V_THINK) lv_label_set_text(voice_body,"正在整理这一轮内容……\n\n稍后展示示例回复。");
    else if (voice_phase == V_TRANSCRIPT) lv_label_set_text(voice_body,voice_samples[(voice_turn-1)%3]);
    else if (voice_phase == V_REPLY) {
        const char *source=voice_replies[(voice_turn-1)%3][voice_page];
        unsigned bytes=0,chars=0;
        while(source[bytes] && chars<voice_visible) {
            ++bytes; while((source[bytes]&0xc0)==0x80) ++bytes; ++chars;
        }
        char visible[512];snprintf(visible,sizeof(visible),"%.*s",(int)bytes,source);
        lv_label_set_text(voice_body,visible);
    } else if (voice_phase == V_SHORT) lv_label_set_text(voice_body,"刚才按住的时间有点短。\n\n再按住确定说一句话，\n松开后继续。");
    else lv_label_set_text(voice_body,"按住确定开始说话，\n松开后查看示例文字。\n\n这是一段完整的交互演示。");
    if (voice_phase == V_REPLY) lv_label_set_text(voice_footer,voice_auto ? "自动翻页 · 上下手动翻\n按住确定继续 · 长按上返回" : "已暂停自动 · 长按下恢复\n按住确定继续 · 长按上返回");
    else lv_label_set_text(voice_footer,"按住确定说话 · 松开完成\n长按上键返回个人页");
}

static void voice_begin(void)
{
    wake_sound_pending=false;music_idle_armed=false;octo_sound_stop();
    voice_phase=V_LISTEN;voice_started=lv_tick_get();voice_auto=true;
    idle_stage=0;last_input_tick=voice_started;
    voice_render();
    ESP_LOGI("passport_ui","voice demo: listening (no capture)");
}

static void voice_finish(void)
{
    if (voice_phase!=V_LISTEN) return;
    uint32_t duration=lv_tick_get()-voice_started;
    voice_phase=duration<350 ? V_SHORT : V_THINK;
    if (voice_phase==V_THINK) ++voice_turn;
    voice_started=lv_tick_get();voice_render();
    ESP_LOGI("passport_ui","voice demo: released, phase=%d",voice_phase);
}

static void voice_key(passport_key_t key)
{
    if (key.event==BSP_BTN_LONG && key.button==BSP_BTN_UP) {
        voice_phase=V_READY;page=BADGE;render_pending=true;ESP_LOGI("passport_ui","voice demo: exit");return;
    }
    if (key.button==BSP_BTN_OK) {
        if(key.event==BSP_BTN_PRESS && voice_phase!=V_LISTEN) voice_begin();
        if(key.event==BSP_BTN_RELEASE) voice_finish();
    } else if(voice_phase==V_REPLY) {
        if(key.event==BSP_BTN_LONG && key.button==BSP_BTN_DOWN) {
            voice_auto=true;voice_page_started=lv_tick_get();
        } else if(key.event==BSP_BTN_CLICK) {
            voice_auto=false;
            if(key.button==BSP_BTN_UP && voice_page) --voice_page;
            if(key.button==BSP_BTN_DOWN && voice_page<2) ++voice_page;
            voice_visible=512;voice_page_started=lv_tick_get();
        }
        voice_render();
    }
}

static void voice_tick(void)
{
    uint32_t now=lv_tick_get(),age=now-voice_started;
    if(voice_phase==V_LISTEN || voice_phase==V_THINK || voice_phase==V_TRANSCRIPT) last_input_tick=now;
    if(voice_phase==V_LISTEN && age>=15000) voice_finish();
    else if(voice_phase==V_THINK && age>=1600) {
        voice_phase=V_TRANSCRIPT;voice_started=now;voice_render();
    } else if(voice_phase==V_TRANSCRIPT && age>=2800) {
        voice_phase=V_REPLY;voice_page=0;voice_page_started=now;voice_visible=0;voice_render();
    } else if(voice_phase==V_SHORT && age>=2200) { voice_phase=V_READY;voice_render(); }
    if(voice_phase==V_REPLY && !idle_stage) {
        uint32_t reading=now-voice_page_started;
        if(voice_auto && voice_page<2 && reading>=8500) {
            ++voice_page;voice_page_started=now;voice_visible=0;reading=0;last_input_tick=now;
        }
        unsigned visible=reading/45;
        if(visible>512) visible=512;
        if(voice_visible<visible) {voice_visible=visible;voice_render();}
    }
    if(!idle_stage && now-voice_frame>=80) { voice_frame=now;lv_obj_invalidate(voice_wave); }
}

static void voice_draw(lv_event_t *event)
{
    if(idle_stage) return;
    lv_area_t a;lv_obj_get_coords(lv_event_get_target(event),&a);
    lv_draw_line_dsc_t line;lv_draw_line_dsc_init(&line);
    line.color=lv_color_hex(voice_phase==V_LISTEN ? 0xA4DBD4 : 0xB8B3D4);line.width=2;line.opa=150;
    uint32_t now=lv_tick_get();int phase=(now%3600)*360/3600;
    for(int i=0;i<24;++i) {
        int envelope=32767-lv_trigo_cos(i*15);
        int amplitude=voice_phase==V_LISTEN ? 9 : voice_phase==V_THINK ? 5 : 2;
        line.p1.x=a.x1+i*8;line.p2.x=a.x1+(i+1)*8;
        line.p1.y=a.y1+15+lv_trigo_sin(i*30-phase)*amplitude/32767*envelope/65534;
        line.p2.y=a.y1+15+lv_trigo_sin((i+1)*30-phase)*amplitude/32767*(32767-lv_trigo_cos((i+1)*15))/65534;
        lv_draw_line(lv_event_get_layer(event),&line);
    }
}

static void on_key(bsp_btn_t button, bsp_btn_ev_t event, void *ctx)
{
    (void)ctx;
    if (event == BSP_BTN_RELEASE || event == BSP_BTN_PRESS || event == BSP_BTN_CLICK || event == BSP_BTN_LONG || event == BSP_BTN_DOUBLE) {
        passport_key_t key = { button, event };
        xQueueSend(keys, &key, 0);
    }
}

static void tick(lv_timer_t *timer)
{
    (void)timer;
    if (page == VOICE) voice_tick();
    idle_tick();
    if (idle_stage < 2) {
        if (render_pending) { render_pending = false; render(); }
        wait_tick(NULL);
    }
    motion_tick();
#ifdef ESP_PLATFORM
    static uint32_t health_tick;
    uint32_t now = lv_tick_get();
    if (now - health_tick >= 10000) {
        health_tick = now;
        ESP_LOGI("passport_ui", "tick=%lu page=%d wait=%d refreshes=%u free=%u largest=%u",
                 (unsigned long)now, page, wait_mode, completed_refreshes,
                 (unsigned)heap_caps_get_free_size(MALLOC_CAP_8BIT),
                 (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
    }
#endif
    passport_key_t key;
    while (xQueueReceive(keys, &key, 0) == pdTRUE) {
        if (key.event == BSP_BTN_RELEASE) {
            if (page == VOICE && idle_stage < 2 && !(wake_keys & (1u << key.button))) voice_key(key);
            continue;
        }
        if (key.event != BSP_BTN_PRESS && (wake_keys & (1u << key.button))) {
            wake_keys &= ~(1u << key.button);
            continue;
        }
        if (wake_from_idle()) {
            if (key.event == BSP_BTN_PRESS) wake_keys |= 1u << key.button;
            motion_page = -1;
            render_pending = false;
            render();
            wait_tick(NULL);
            lv_refr_now(NULL);
            reveal_start(1800);
            wake_sound_started = lv_tick_get();
            wake_sound_pending = true;
            music_idle_armed = true;
            music_idle_baseline = octo_sound_completed();
            final_replay_started = false;
            continue;
        }
        if (page == VOICE) { if (!reveal_active) set_backlight(65); voice_key(key); continue; }
        if (page == BADGE && key.button == BSP_BTN_OK && key.event == BSP_BTN_LONG) {
            page = VOICE; voice_key((passport_key_t){BSP_BTN_OK, BSP_BTN_PRESS}); render(); continue;
        }
        if (key.event == BSP_BTN_DOUBLE && key.button == BSP_BTN_OK) {
            wake_sound_pending = false;
            music_idle_armed = false;
            octo_sound_stop();
        } else if (music_idle_armed) {
            music_idle_baseline = octo_sound_completed();
            final_replay_started = false;
        }
        if (!reveal_active) set_backlight(65);
        if (key.event == BSP_BTN_PRESS || key.event == BSP_BTN_DOUBLE) continue;
        if (page == PAIR) continue;
        notice = NOTICE_NONE;
        if (key.event == BSP_BTN_LONG) {
            if (page == DETAIL && key.button != BSP_BTN_OK) {
                lv_obj_scroll_by(body_area, 0, key.button == BSP_BTN_DOWN ? -140 : 140, LV_ANIM_ON);
                continue;
            }
            if (key.button != BSP_BTN_OK) continue;
            if (page == DETAIL && !detail_truncated && !pending_action.active) { page = ACTIONS; action_index = 0; }
            else if (page == ACTIONS || page == CONFIRM) page = DETAIL;
            else if (page == QUOTA_DETAIL) page = QUOTA;
        } else if (key.button == BSP_BTN_OK) {
            if (page == QUOTA && quota.account_count && quota.sampler_configured) {
                window_index = overview_window(&quota.accounts[account_index]); page = QUOTA_DETAIL;
            } else if (page == QUOTA_DETAIL || page == BADGE) page = QUOTA;
            else if (page == ITEMS && count) {
                handler(OCTO_UI_ACTION_OPEN, items[selected].id, NULL);
                continue;
            } else if (page == DETAIL) page = ITEMS;
            else if (page == ACTIONS) page = action_index == 3 ? DETAIL : CONFIRM;
            else if (page == CONFIRM && !pending_action.active) {
                pending_action.active = true; pending_action.uncertain = false;
                pending_action.started = lv_tick_get(); pending_action.action = action_types[action_index];
                strlcpy(pending_action.id, detail_id, sizeof(pending_action.id));
                pending_action.request_id[0] = 0;
                notice = NOTICE_NONE;
                strlcpy(status, "正在发送，等待网关", sizeof(status));
                page = DETAIL;
                handler(pending_action.action, pending_action.id, NULL);
            }
        } else {
            const bool next = key.button == BSP_BTN_DOWN;
            if (page == CONFIRM) page = ACTIONS;
            else if (page == ACTIONS) action_index = (action_index + (next ? 1 : 3)) % 4;
            else if (page == BADGE && next) page = QUOTA;
            else if (page == QUOTA) page = next ? ITEMS : BADGE;
            else if (page == ITEMS && !next) page = QUOTA;
            else if (page == DETAIL && count) {
                selected = (selected + (next ? 1 : count-1)) % count;
                handler(OCTO_UI_ACTION_OPEN, items[selected].id, NULL);
                continue;
            } else if (page == QUOTA_DETAIL && quota.account_count) {
                size_t n = quota.accounts[account_index].window_count;
                if (next && window_index + 1 < n) ++window_index;
                else if (!next && window_index) --window_index;
                else {
                    account_index = (account_index + (next ? 1 : quota.account_count-1)) % quota.account_count;
                    n = quota.accounts[account_index].window_count;
                    window_index = next || !n ? 0 : n-1;
                }
            }
        }
        render();
        wait_tick(NULL);
    }
}

static lv_obj_t *label(lv_obj_t *parent, int x, int y, int width)
{
    lv_obj_t *obj = lv_label_create(parent);
    lv_obj_set_pos(obj, x, y); lv_obj_set_width(obj, width);
    lv_label_set_long_mode(obj, LV_LABEL_LONG_WRAP);
    return obj;
}

esp_err_t octo_ui_start(octo_ui_action_handler_t cb)
{
    handler = cb; keys = xQueueCreate(8, sizeof(passport_key_t));
    if (!keys) return ESP_ERR_NO_MEM;
    ESP_RETURN_ON_ERROR(bsp_display_init(), "passport", "display");
    if (!bsp_lvgl_init()) return ESP_FAIL;
    if (!bsp_lvgl_lock(-1)) return ESP_FAIL;
    lv_display_add_event_cb(lv_display_get_default(), refresh_ready, LV_EVENT_REFR_READY, NULL);
    lv_obj_t *screen = lv_screen_active();
    lv_obj_set_style_bg_color(screen, lv_color_hex(0x070B12), 0);
    lv_obj_set_style_text_color(screen, lv_color_hex(0xE5EAF3), 0);
    lv_obj_set_style_text_font(screen, &lv_font_passport_16, 0);
    title_label = label(screen, 18, 20, 204);
    lv_obj_set_style_text_color(title_label, lv_color_hex(0xCED8E3), 0);
    lv_obj_set_height(title_label, 24);
    lv_label_set_long_mode(title_label, LV_LABEL_LONG_DOT);
    status_label = label(screen, 18, 48, 204);
    lv_obj_set_style_text_font(status_label, &lv_font_passport_16, 0);
    lv_obj_set_height(status_label, 22);
    lv_label_set_long_mode(status_label, LV_LABEL_LONG_SCROLL_CIRCULAR);
    body_area = lv_obj_create(screen);
    lv_obj_set_pos(body_area, 18, 78); lv_obj_set_size(body_area, 204, 190);
    lv_obj_set_style_bg_opa(body_area, LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_width(body_area, 0, 0);
    lv_obj_set_style_text_color(body_area, lv_color_hex(0xE5EAF3), 0);
    lv_obj_set_style_text_font(body_area, &lv_font_passport_16, 0);
    lv_obj_set_style_pad_all(body_area, 0, 0);
    lv_obj_set_style_text_line_space(body_area, 4, 0);
    lv_obj_set_scrollbar_mode(body_area, LV_SCROLLBAR_MODE_OFF);
    body_label = label(body_area, 0, 0, 204);
    caption_label = label(body_area, 0, 0, 204);
    lv_label_set_long_mode(caption_label, LV_LABEL_LONG_DOT);
    hero_label = label(body_area, 0, 45, 204);
    lv_obj_set_style_text_font(hero_label, &lv_font_montserrat_32, 0);
    lv_obj_set_style_text_color(hero_label, lv_color_hex(0xAEC4FF), 0);
    meter = lv_bar_create(body_area);
    lv_obj_set_pos(meter, 0, 90); lv_obj_set_size(meter, 204, 3);
    lv_obj_set_style_bg_color(meter, lv_color_hex(0x283447), LV_PART_MAIN);
    for (int i = 0; i < 4; ++i) {
        menu_rows[i] = label(body_area, 0, i * 44, 204);
        lv_obj_set_height(menu_rows[i], 38);
        lv_obj_set_style_pad_all(menu_rows[i], 8, 0);
        lv_obj_set_style_radius(menu_rows[i], 5, 0);
        lv_obj_set_style_pad_left(menu_rows[i], 12, 0);
        lv_obj_set_style_border_side(menu_rows[i], LV_BORDER_SIDE_LEFT, 0);
        lv_obj_set_style_border_color(menu_rows[i], lv_color_hex(0x80BAC7), 0);
        lv_obj_set_style_bg_opa(menu_rows[i], LV_OPA_COVER, 0);
        lv_label_set_text(menu_rows[i], actions[i]);
    }
    hint_label = label(screen, 18, 276, 204);
    lv_obj_set_style_text_font(hint_label, &lv_font_passport_small, 0);
    lv_obj_set_style_text_line_space(hint_label, 3, 0);
    lv_obj_set_style_text_color(hint_label, lv_color_hex(0x7E91A7), 0);
    overview = lv_obj_create(screen);
    lv_obj_remove_style_all(overview);
    lv_obj_set_size(overview, 240, 320);
    lv_obj_remove_flag(overview, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(overview, orbit_ticks, LV_EVENT_DRAW_MAIN, NULL);
    overview_title = label(overview, 14, 13, 185);
    lv_obj_set_style_text_font(overview_title, &lv_font_montserrat_20, 0);
    overview_status = label(overview, 195, 14, 32);
    lv_obj_set_style_text_align(overview_status, LV_TEXT_ALIGN_RIGHT, 0);
    overview_note = label(overview, 90, 159, 60);
    lv_obj_set_style_text_align(overview_note, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_text_color(overview_note, lv_color_hex(0x8793A2), 0);
    lv_obj_set_style_text_font(overview_note, &lv_font_passport_small, 0);
    overview_empty = label(overview, 22, 123, 196);
    lv_obj_set_style_text_align(overview_empty, LV_TEXT_ALIGN_CENTER, 0);
    core_label = label(overview, 90, 112, 60);
    lv_obj_set_style_text_font(core_label, &lv_font_montserrat_20, 0);
    lv_obj_set_style_text_align(core_label, LV_TEXT_ALIGN_CENTER, 0);
    core_caption = label(overview, 85, 139, 70);
    lv_obj_set_style_text_font(core_caption, &lv_font_passport_small, 0);
    lv_obj_set_style_text_align(core_caption, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_text_color(core_caption, lv_color_hex(0x7A98AC), 0);
    for (int i = 0; i < 4; ++i) {
        dial_root[i] = lv_obj_create(overview);
        lv_obj_remove_style_all(dial_root[i]);
        lv_obj_set_style_radius(dial_root[i], 16, 0);
        lv_obj_set_style_bg_color(dial_root[i], lv_color_hex(0x1C222C), 0);
        lv_obj_remove_flag(dial_root[i], LV_OBJ_FLAG_SCROLLABLE);
        dial_name[i] = label(dial_root[i], 0, 0, 108);
        lv_label_set_long_mode(dial_name[i], LV_LABEL_LONG_DOT);
        lv_obj_set_style_text_align(dial_name[i], LV_TEXT_ALIGN_LEFT, 0);
        dial_arc[i] = lv_arc_create(dial_root[i]);
        lv_obj_remove_style(dial_arc[i], NULL, LV_PART_KNOB);
        lv_obj_remove_flag(dial_arc[i], LV_OBJ_FLAG_CLICKABLE);
        lv_arc_set_bg_angles(dial_arc[i], 145, 395);
        lv_arc_set_range(dial_arc[i], 0, 100);
        lv_obj_set_style_arc_color(dial_arc[i], lv_color_hex(0x172A39), LV_PART_MAIN);
        dial_value[i] = label(dial_root[i], 0, 0, 108);
        lv_obj_set_style_text_align(dial_value[i], LV_TEXT_ALIGN_RIGHT, 0);
        dial_window[i] = label(dial_root[i], 0, 0, 108);
        lv_obj_set_style_text_align(dial_window[i], LV_TEXT_ALIGN_CENTER, 0);
        lv_obj_set_style_text_color(dial_window[i], lv_color_hex(0x8E9BAA), 0);
        lv_obj_set_style_text_font(dial_window[i], &lv_font_passport_small, 0);
    }
    badge = lv_obj_create(screen);
    lv_obj_remove_style_all(badge);
    lv_obj_set_size(badge, 240, 320);
    lv_obj_remove_flag(badge, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_t *portrait = lv_image_create(badge);
    lv_image_set_src(portrait, &passport_badge_image);
    badge_name = label(badge, 18, 266, 204);
    lv_obj_set_style_text_font(badge_name, &lv_font_passport_16, 0);
    lv_obj_set_style_text_color(badge_name, lv_color_hex(0xEAF7FF), 0);
    lv_obj_set_style_text_align(badge_name, LV_TEXT_ALIGN_LEFT, 0);
    lv_label_set_text(badge_name, "WangYixiao");
    lv_label_set_long_mode(badge_name, LV_LABEL_LONG_CLIP);
    /* Compact geometry from web/favicon.svg. */
    lv_obj_t *brand_icon = lv_obj_create(badge);
    lv_obj_remove_style_all(brand_icon);
    lv_obj_set_pos(brand_icon, 18, 22); lv_obj_set_size(brand_icon, 18, 18);
    lv_obj_set_style_radius(brand_icon, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_border_width(brand_icon, 1, 0);
    lv_obj_set_style_border_color(brand_icon, lv_color_hex(0x6EA8FE), 0);
    lv_obj_t *brand_core = lv_obj_create(brand_icon);
    lv_obj_remove_style_all(brand_core);
    lv_obj_set_pos(brand_core, 5, 5); lv_obj_set_size(brand_core, 6, 6);
    lv_obj_set_style_radius(brand_core, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_border_width(brand_core, 1, 0);
    lv_obj_set_style_border_color(brand_core, lv_color_hex(0x6EA8FE), 0);
    for (int i = 0; i < 4; ++i) {
        lv_obj_t *spoke = lv_obj_create(brand_icon);
        lv_obj_remove_style_all(spoke);
        lv_obj_set_pos(spoke, i < 2 ? 8 : (i == 2 ? 0 : 12), i < 2 ? (i == 0 ? 0 : 12) : 8);
        lv_obj_set_size(spoke, i < 2 ? 1 : 4, i < 2 ? 4 : 1);
        lv_obj_set_style_bg_color(spoke, lv_color_hex(0x6EA8FE), 0);
        lv_obj_set_style_bg_opa(spoke, LV_OPA_COVER, 0);
    }
    lv_obj_remove_flag(brand_icon, LV_OBJ_FLAG_SCROLLABLE);
    badge_clock = label(badge, 46, 20, 100);
    lv_obj_set_style_text_font(badge_clock, &lv_font_montserrat_20, 0);
    lv_obj_set_style_text_color(badge_clock, lv_color_hex(0xCFD9E7), 0);
    badge_date = label(badge, 18, 48, 110);
    lv_obj_set_style_text_color(badge_date, lv_color_hex(0x73839B), 0);
    lv_obj_t *signature = label(badge, 18, 293, 160);
    lv_obj_set_style_text_font(signature, &lv_font_passport_small, 0);
    lv_obj_set_style_text_color(signature, lv_color_hex(0x73839B), 0);
    lv_label_set_text(signature, "Just AI · 长按说话");
    battery_shell = lv_obj_create(badge);
    lv_obj_remove_style_all(battery_shell);
    lv_obj_remove_flag(battery_shell, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_pos(battery_shell, 185, 22); lv_obj_set_size(battery_shell, 36, 20);
    lv_obj_set_style_border_width(battery_shell, 1, 0);
    lv_obj_set_style_radius(battery_shell, 2, 0);
    battery_fill = lv_obj_create(battery_shell);
    lv_obj_remove_style_all(battery_fill);
    lv_obj_set_pos(battery_fill, 2, 2); lv_obj_set_size(battery_fill, 30, 14);
    lv_obj_set_style_bg_opa(battery_fill, 35, 0);
    lv_obj_set_style_radius(battery_fill, 1, 0);
    battery_label = label(battery_shell, 0, 1, 34);
    lv_obj_set_style_text_font(battery_label, &lv_font_passport_small, 0);
    lv_obj_set_style_text_align(battery_label, LV_TEXT_ALIGN_CENTER, 0);
    battery_tip = lv_obj_create(badge);
    lv_obj_remove_style_all(battery_tip);
    lv_obj_set_pos(battery_tip, 221, 29); lv_obj_set_size(battery_tip, 2, 4);
    lv_obj_set_style_bg_opa(battery_tip, LV_OPA_COVER, 0);
    badge_connection = lv_obj_create(badge);
    lv_obj_remove_style_all(badge_connection);
    lv_obj_set_pos(badge_connection, 217, 298); lv_obj_set_size(badge_connection, 4, 4);
    lv_obj_set_style_radius(badge_connection, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(badge_connection, LV_OPA_COVER, 0);
    for (int i = 0; i < 6; ++i) {
        spark[i] = lv_obj_create(badge);
        lv_obj_remove_style_all(spark[i]);
        lv_obj_set_size(spark[i], 11, 11);
        lv_obj_add_event_cb(spark[i], star_draw, LV_EVENT_DRAW_MAIN, (void *)(uintptr_t)i);
        lv_obj_set_style_radius(spark[i], LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_color(spark[i], lv_color_hex(0xA9DFFF), 0);
        lv_obj_add_flag(spark[i], LV_OBJ_FLAG_HIDDEN);
    }
    wait_panel = lv_obj_create(screen);
    lv_obj_remove_style_all(wait_panel);
    lv_obj_remove_flag(wait_panel, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_bg_color(wait_panel, lv_color_hex(0x070B12), 0);
    lv_obj_set_style_bg_opa(wait_panel, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(wait_panel, 8, 0);
    wait_arc = lv_arc_create(wait_panel);
    lv_obj_set_size(wait_arc, 24, 24);
    lv_obj_remove_style(wait_arc, NULL, LV_PART_KNOB);
    lv_obj_remove_flag(wait_arc, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_style_arc_opa(wait_arc, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_arc_width(wait_arc, 2, LV_PART_INDICATOR);
    lv_arc_set_angles(wait_arc, 0, 65);
    wait_text = label(wait_panel, 40, 7, 176);
    lv_obj_set_style_text_font(wait_text, &lv_font_passport_16, 0);
    lv_obj_set_style_text_color(wait_text, lv_color_hex(0xA6B9C9), 0);
    lv_obj_add_flag(wait_panel, LV_OBJ_FLAG_HIDDEN);
    badge_flow = lv_obj_create(badge);
    lv_obj_remove_style_all(badge_flow);
    lv_obj_set_pos(badge_flow, 18, 283); lv_obj_set_size(badge_flow, 184, 10);
    lv_obj_remove_flag(badge_flow, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(badge_flow, flow_draw, LV_EVENT_DRAW_MAIN, (void *)0);
    items_flow = lv_obj_create(screen);
    lv_obj_remove_style_all(items_flow);
    lv_obj_set_pos(items_flow, 18, 60); lv_obj_set_size(items_flow, 204, 10);
    lv_obj_remove_flag(items_flow, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(items_flow, flow_draw, LV_EVENT_DRAW_MAIN, (void *)1);
    lv_obj_add_event_cb(meter, flow_draw, LV_EVENT_DRAW_POST, (void *)2);
    for(int i=0;i<4;++i) lv_obj_add_event_cb(dial_arc[i], flow_draw, LV_EVENT_DRAW_POST, (void *)(uintptr_t)(3+i));
    voice_root=lv_obj_create(screen);lv_obj_remove_style_all(voice_root);
    lv_obj_set_size(voice_root,240,320);lv_obj_set_style_bg_color(voice_root,lv_color_hex(0x070B12),0);
    lv_obj_set_style_bg_opa(voice_root,LV_OPA_COVER,0);lv_obj_remove_flag(voice_root,LV_OBJ_FLAG_SCROLLABLE);
    voice_title=label(voice_root,18,20,204);
    lv_obj_set_style_text_font(voice_title,&lv_font_passport_16,0);
    voice_note=label(voice_root,18,47,204);lv_obj_set_style_text_font(voice_note,&lv_font_passport_small,0);
    lv_obj_set_style_text_color(voice_note,lv_color_hex(0x8397A5),0);
    voice_wave=lv_obj_create(voice_root);lv_obj_remove_style_all(voice_wave);
    lv_obj_set_pos(voice_wave,22,72);lv_obj_set_size(voice_wave,196,32);
    lv_obj_remove_flag(voice_wave,LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(voice_wave,voice_draw,LV_EVENT_DRAW_MAIN,NULL);
    voice_body=label(voice_root,18,119,204);lv_obj_set_style_text_font(voice_body,&lv_font_passport_16,0);
    lv_obj_set_style_text_color(voice_body,lv_color_hex(0xDDE7ED),0);
    voice_footer=label(voice_root,18,279,204);lv_obj_set_style_text_font(voice_footer,&lv_font_passport_small,0);
    lv_obj_set_style_text_color(voice_footer,lv_color_hex(0x8397A5),0);
    lv_obj_add_flag(voice_root,LV_OBJ_FLAG_HIDDEN);
    last_input_tick = startup_tick = lv_tick_get();
    render(); lv_timer_create(tick, 50, NULL); lv_timer_create(clock_tick, 1000, NULL);
    lv_refr_now(NULL);
    reveal_start(1800);
    bsp_lvgl_unlock();
    ESP_RETURN_ON_ERROR(bsp_button_init(on_key, NULL), "passport", "buttons");
    ESP_LOGI("passport", "display ready 240x320; buttons ready");
    return ESP_OK;
}

void octo_ui_invalidate_projection(void)
{
    if (!bsp_lvgl_lock(-1)) return;
    authenticated = online = false;
    memset(items, 0, sizeof(items)); count = selected = 0;
    memset(&quota, 0, sizeof(quota)); quota_seen = false;
    account_index = window_index = 0;
    memset(detail_id, 0, sizeof(detail_id));
    memset(detail_title, 0, sizeof(detail_title));
    memset(detail_body, 0, sizeof(detail_body));
    detail_truncated = false;
    memset(&pending_action, 0, sizeof(pending_action)); notice = NOTICE_NONE;
    first_activity_sync = true; motion_page = -1;
    if (page == QUOTA_DETAIL) page = QUOTA;
    if (page == DETAIL || page == ACTIONS || page == CONFIRM) page = ITEMS;
    render_pending = true;
    bsp_lvgl_unlock();
}

void octo_ui_set_status(const char *s, bool connected)
{
    if (!bsp_lvgl_lock(-1)) return;
    strlcpy(status, s, sizeof(status)); online = connected;
    if (!connected) {
        authenticated = false;
        if (pending_action.active) pending_action.uncertain = true;
    }
    if (!strcmp(s, "已安全连接")) authenticated = true;
    if (connected && page == PAIR && strcmp(s, "已安全连接") == 0) page = BADGE;
    render_pending = true; bsp_lvgl_unlock();
    ESP_LOGI("passport", "status: %s", s);
}
void octo_ui_show_pairing(const char *code, const char *expiry)
{
    bsp_lvgl_lock(-1); strlcpy(pair_code, code, sizeof(pair_code)); strlcpy(expires, expiry, sizeof(expires));
    page = PAIR; render_pending = true; bsp_lvgl_unlock();
    ESP_LOGI("passport", "pairing required; code displayed on device");
}
void octo_ui_show_list(const octo_ui_activity_summary_t *list, size_t n)
{
    bsp_lvgl_lock(-1);
    size_t incoming_count = n < 16 ? n : 16;
    bool new_unread = false; size_t first_new = 0;
    for (size_t i = 0; i < incoming_count; ++i) {
        bool existed = false;
        for (size_t j = 0; j < count; ++j) if (!strcmp(list[i].id, items[j].id)) existed = true;
        if (!existed && !new_unread) { new_unread = true; first_new = i; }
    }
    count = incoming_count;
    bool found = false;
    for (size_t i = 0; i < count; ++i) {
        strlcpy(items[i].id, list[i].id, sizeof(items[i].id));
        copy_text(items[i].title, list[i].title, sizeof(items[i].title));
        if (!strcmp(detail_id, list[i].id)) { found = true; if (page == DETAIL || page == ACTIONS || page == CONFIRM) selected = i; }
    }
    if (selected >= count) selected = 0;
    if (!first_activity_sync && idle_stage < 2 && new_unread && (page == QUOTA || page == BADGE || page == ITEMS)) { page = ITEMS; selected = first_new; }
    first_activity_sync = false;
    if ((page == DETAIL || page == ACTIONS || page == CONFIRM) && !found) page = ITEMS;
    render_pending = true; bsp_lvgl_unlock();
    ESP_LOGI("passport", "activity sync count=%u", (unsigned)n);
}
void octo_ui_return_to_list(const octo_ui_activity_summary_t *list, size_t n)
{ bsp_lvgl_lock(-1); page = ITEMS; bsp_lvgl_unlock(); octo_ui_show_list(list, n); }
void octo_ui_show_detail(const char *id, const char *title, const char *body, const char *created)
{
    (void)created; bsp_lvgl_lock(-1);
    detail_truncated = strlen(title) >= sizeof(detail_title) || strlen(body) + strlen(title) + 3 >= sizeof(detail_body);
    strlcpy(detail_id,id,sizeof(detail_id)); copy_text(detail_title,title,sizeof(detail_title)); snprintf(detail_body, sizeof(detail_body), "%s\n\n%s", title, body);
    if (detail_truncated) { size_t n = sizeof(detail_body)-1; while (n && ((unsigned char)detail_body[n-1] & 0xc0)==0x80) --n; detail_body[n ? n-1 : 0] = 0; }
    for (size_t i = 0; i < count; ++i) if (!strcmp(items[i].id, id)) selected = i;
    page = DETAIL; render_pending = true; bsp_lvgl_unlock();
}
void octo_ui_show_empty(void) { octo_ui_show_list(NULL, 0); }
void octo_ui_show_feedback(const char *message) { octo_ui_set_status(message, true); }
void octo_ui_restore_action(octo_ui_action_t action, const char *message) { (void)action; octo_ui_set_status(message, false); }
void octo_ui_quota_update(const octo_quota_snapshot_t *snapshot)
{
    bsp_lvgl_lock(-1);
    if (page == QUOTA && (!quota_seen || !quota.account_count) && snapshot->account_count) motion_page = -1;
    quota = *snapshot; quota_seen = true;
    if (account_index >= quota.account_count) { account_index = 0; window_index = 0; }
    if (page == QUOTA || page == QUOTA_DETAIL) render_pending = true;
    bsp_lvgl_unlock();
    ESP_LOGI("passport", "quota sync accounts=%u", (unsigned)snapshot->account_count);
}
void octo_ui_action_confirmed(octo_ui_action_t action, const char *activity_id)
{
    if (!activity_id || !bsp_lvgl_lock(-1)) return;
    if (pending_action.active && pending_action.action == action && !strcmp(pending_action.id, activity_id)) {
        pending_action.active = false;
        notice = NOTICE_DONE; notice_tick = lv_tick_get();
        strlcpy(status, "已确认", sizeof(status)); render_pending = true;
    }
    bsp_lvgl_unlock();
}

void octo_ui_track_reply(const char *activity_id, const char *request_id)
{
    if (!activity_id || !request_id || !bsp_lvgl_lock(-1)) return;
    if (pending_action.active && pending_action.action == OCTO_UI_ACTION_REPLY && !strcmp(pending_action.id, activity_id))
        strlcpy(pending_action.request_id, request_id, sizeof(pending_action.request_id));
    bsp_lvgl_unlock();
}

void octo_ui_reply_confirmed(const char *activity_id, const char *request_id)
{
    if (!activity_id || !request_id || !bsp_lvgl_lock(-1)) return;
    if (pending_action.request_id[0] && !strcmp(pending_action.request_id, request_id))
        octo_ui_action_confirmed(OCTO_UI_ACTION_REPLY, activity_id);
    bsp_lvgl_unlock();
}

void octo_ui_action_failed(octo_ui_action_t action, const char *message, bool uncertain)
{
    if (!bsp_lvgl_lock(-1)) return;
    if (pending_action.active && pending_action.action == action) {
        if (uncertain) pending_action.uncertain = true;
        else { pending_action.active = false; notice = NOTICE_UNSENT; notice_tick = lv_tick_get(); }
        strlcpy(status, message, sizeof(status)); render_pending = true;
    }
    bsp_lvgl_unlock();
}

void octo_ui_voice_event(octo_ui_voice_event_t event, const char *text)
{ (void)event; (void)text; octo_ui_set_status("此设备版本未启用语音", false); }

void octo_ui_battery_update(int percent)
{
    if (percent < 0 || percent > 100) percent = -1;
    if (!bsp_lvgl_lock(-1)) return;
    if (battery_percent != percent) {
        battery_percent = percent;
        if (page == BADGE) render_pending = true;
    }
    bsp_lvgl_unlock();
}

#ifdef OCTO_PASSPORT_SELFTEST
void octo_ui_selftest_key(unsigned button, unsigned event)
{
    bsp_lvgl_lock(-1);on_key((bsp_btn_t)button,(bsp_btn_ev_t)event,NULL);bsp_lvgl_unlock();
}
void octo_ui_selftest_wake(void)
{
    bsp_lvgl_lock(-1);
    music_idle_armed = false; wake_sound_pending = false;
    last_input_tick = lv_tick_get() - 90000;
    idle_tick();
    on_key(BSP_BTN_OK, BSP_BTN_PRESS, NULL);
    on_key(BSP_BTN_OK, BSP_BTN_CLICK, NULL);
    bsp_lvgl_unlock();
}
void octo_ui_selftest_page(unsigned next)
{
    bsp_lvgl_lock(-1);
    const page_t scenes[] = {BADGE, QUOTA, QUOTA_DETAIL, ITEMS, DETAIL, ACTIONS, CONFIRM, PAIR};
    page = scenes[next % 8];
    last_input_tick = lv_tick_get();
    render_pending = true;
    bsp_lvgl_unlock();
}
#endif
