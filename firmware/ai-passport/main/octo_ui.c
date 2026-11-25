#include "../../shared/consumption_widget.h"
#include "../../shared/personal_summary.h"
#include "octo_ui.h"
#include "octo_wait.h"
#include "octo_power.h"
#include "octo_sound.h"
#include "octo_voice.h"
#include "passport_speech.h"
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#include <time.h>
#include <stdatomic.h>
#include "bsp_display.h"
#include "bsp_button.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "lvgl.h"
#include "src/misc/cache/instance/lv_image_cache.h"
#include "esp_log.h"
#include "esp_check.h"
#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#include "nvs.h"
#include "nvs_flash.h"
#include "hal/usb_serial_jtag_ll.h"
#endif

/* The BSP lock protects state; defer network-driven rendering to the LVGL task
 * so formatting and layout never consume the small system-event task stack. */
typedef enum { QUOTA, QUOTA_DETAIL, ITEMS, DETAIL, ACTIONS, CONFIRM, PAIR, BADGE, VOICE, HISTORY,
               CONSUMPTION, SETTINGS, ABOUT, ABOUT_DEVICE, ABOUT_DEV, PAGES, PERSONAL } page_t;

/* 页面注册表：声明顺序即默认翻页顺序；新增可切换页在枚举与注册表各加一项
 * 即自动进入设置「页面」并默认展示。DETAIL/VOICE 等子视图不在此列。 */
typedef struct { page_t page; const char *name; } passport_page_def_t;
static const passport_page_def_t PAGE_DEFS[] = {
    { BADGE, "待机" }, { QUOTA, "用量" }, { ITEMS, "事项" }, { CONSUMPTION, "消耗" }, { SETTINGS, "设置" }, { PERSONAL, "个人摘要" },
};
#define PAGE_DEF_COUNT ((unsigned)(sizeof(PAGE_DEFS) / sizeof(PAGE_DEFS[0])))

/* User preferences persist in their own NVS namespace; the factory identity
 * partition and the network token namespace are never touched here. */
typedef struct { uint8_t skin, sleep, music; uint8_t page_order[8], page_hidden; } passport_cfg_t;
static passport_cfg_t cfg = { 0, 0, 1, { 0, 1, 2, 3, 4, 0xFF, 0xFF, 0xFF }, 0 };
static unsigned cfg_saves;
static octo_summary_t personal;
static atomic_uint personal_offset;
unsigned octo_ui_personal_offset(void){return atomic_load(&personal_offset);}
static uint32_t personal_fetched, personal_poll;

static void cfg_save(void);
#ifdef ESP_PLATFORM
static void cfg_load(void)
{
    /* UI 先于网络层启动，这里自行初始化默认 NVS 分区；重复初始化是安全的。
     * 布局异常时不擦除——恢复策略仍由网络层的 initialize_nvs 决定。 */
    esp_err_t err = nvs_flash_init();
    if (err != ESP_OK) {
        ESP_LOGW("passport_ui", "config kept at defaults: NVS init %s", esp_err_to_name(err));
        return;
    }
    nvs_handle_t handle;
    if (nvs_open("octocfg", NVS_READONLY, &handle) != ESP_OK) return;
    nvs_get_u8(handle, "skin", &cfg.skin);
    nvs_get_u8(handle, "sleep", &cfg.sleep);
    nvs_get_u8(handle, "music", &cfg.music);
    size_t order_len = sizeof(cfg.page_order);
    nvs_get_blob(handle, "pg_order", cfg.page_order, &order_len);
    nvs_get_u8(handle, "pg_hidden", &cfg.page_hidden);
    nvs_close(handle);
    if (cfg.skin > 2) cfg.skin = 0;
    if (cfg.sleep > 3) cfg.sleep = 0;
    cfg.music = cfg.music ? 1 : 0;
    ESP_LOGI("passport_ui", "config loaded skin=%u sleep=%u music=%u", cfg.skin, cfg.sleep, cfg.music);
}
static void cfg_save(void)
{
    nvs_handle_t handle;
    ++cfg_saves;
    if (nvs_open("octocfg", NVS_READWRITE, &handle) != ESP_OK) return;
    nvs_set_u8(handle, "skin", cfg.skin);
    nvs_set_u8(handle, "sleep", cfg.sleep);
    nvs_set_u8(handle, "music", cfg.music);
    nvs_set_blob(handle, "pg_order", cfg.page_order, sizeof(cfg.page_order));
    nvs_set_u8(handle, "pg_hidden", cfg.page_hidden);
    nvs_commit(handle);
    nvs_close(handle);
}
#else
static void cfg_load(void) {}
static void cfg_save(void) { ++cfg_saves; }
#endif

/* 页面生效顺序 = 已存合法项在前 + 注册表新增项按声明序补尾；写入 out 返回数量。 */
static size_t pages_effective(uint8_t *out)
{
    size_t n = 0;
    for (unsigned i = 0; i < PAGE_DEF_COUNT && i < sizeof(cfg.page_order); ++i) {
        const uint8_t id = cfg.page_order[i];
        if (id >= PAGE_DEF_COUNT) continue;
        bool dup = false;
        for (size_t j = 0; j < n; ++j) if (out[j] == id) dup = true;
        if (!dup) out[n++] = id;
    }
    for (uint8_t id = 0; id < PAGE_DEF_COUNT; ++id) {
        bool seen = false;
        for (size_t j = 0; j < n; ++j) if (out[j] == id) seen = true;
        if (!seen) out[n++] = id;
    }
    return n;
}

static int page_def_index(page_t p)
{
    for (unsigned i = 0; i < PAGE_DEF_COUNT; ++i) {
        if (PAGE_DEFS[i].page == p) return (int)i;
    }
    return -1;
}

static bool page_hidden_id(uint8_t id)
{
    return PAGE_DEFS[id].page != SETTINGS && (cfg.page_hidden & (1u << id)) != 0;
}

static bool page_hidden(page_t p)
{
    const int id = page_def_index(p);
    return id >= 0 && page_hidden_id((uint8_t)id);
}

/* 目标页被反选时回落到第一个可见页；设置页恒可见兜底。 */
static page_t page_coerce(page_t p)
{
    if (!page_hidden(p)) return p;
    uint8_t order[PAGE_DEF_COUNT];
    const size_t n = pages_effective(order);
    for (size_t i = 0; i < n; ++i) {
        if (!page_hidden_id(order[i])) return PAGE_DEFS[order[i]].page;
    }
    return SETTINGS;
}

/* 沿用户配置顺序找下一个可见页（±1 方向），用于 UP/DOWN 翻页链。 */
static page_t page_next(page_t current, int dir)
{
    uint8_t order[PAGE_DEF_COUNT];
    const size_t n = pages_effective(order);
    int cur = -1;
    const int want = page_def_index(current);
    for (size_t i = 0; i < n; ++i) {
        if ((int)order[i] == want) cur = (int)i;
    }
    if (cur < 0) return page_coerce(current);
    for (size_t step = 1; step < n; ++step) {
        const size_t i = (size_t)((cur + (int)(dir * step) + (int)(n * n)) % (int)n);
        if (!page_hidden_id(order[i])) return PAGE_DEFS[order[i]].page;
    }
    return SETTINGS;
}

static void page_toggle_hidden(uint8_t id)
{
    if (PAGE_DEFS[id].page == SETTINGS) return;
    cfg.page_hidden ^= (uint8_t)(1u << id);
    cfg_save();
}

static void page_move_id(uint8_t id, int delta)
{
    uint8_t order[PAGE_DEF_COUNT];
    const size_t n = pages_effective(order);
    int from = -1;
    for (size_t i = 0; i < n; ++i) {
        if (order[i] == id) from = (int)i;
    }
    const int to = from + delta;
    if (from < 0 || to < 0 || to >= (int)n) return;
    const uint8_t tmp = order[from];
    order[from] = order[to];
    order[to] = tmp;
    memset(cfg.page_order, 0xFF, sizeof(cfg.page_order));
    for (size_t i = 0; i < n; ++i) cfg.page_order[i] = order[i];
    cfg_save();
}

/* 休眠档位：渐暗 T，息屏 3T；常亮关闭定时。 */
static uint32_t idle_dim_ms(void)
{
    static const uint32_t tiers[] = { 45000, 90000, 180000, 0 };
    return tiers[cfg.sleep & 3];
}

typedef struct {
    uint32_t bg, ink, faint;
    uint32_t sources[4];
    uint32_t accent;
    uint32_t title, body, caption, status, hint, hero_pair;
    uint32_t sel_name, name, value, value_stale, window, unknown;
    uint32_t arc_track, meter_track;
    uint32_t tick_major, tick_minor;
    uint32_t row_sel_bg, row_text, row_sel_text, row_border;
    uint32_t online, offline;
    uint32_t note, core_caption;
    uint32_t confirm;
    uint32_t wait_bg, wait_text, wait_arc, wait_warn;
    uint32_t battery_low, battery_ok, conn_on, conn_off;
    uint32_t voice_bg, voice_text, voice_note, wave_listen, wave_idle;
    uint32_t dev_name, dev_sub, dev_intro, dev_links, qr_label, qr_border;
    uint32_t flow;
    uint8_t card_radius;
    bool hard;      /* 点阵独白用硬切：视觉入场不做柔和缓动 */
    bool card_rows; /* 晨雾纸感：未选中行也保留白卡片底 */
} theme_t;

static const theme_t themes[] = {
    {   /* A 墨赭暖炭（暗色）：对齐 OctoDesk Soft Daylight Dark 暖石炭阶梯 */
        .bg = 0x262321, .ink = 0xF0EDE8, .faint = 0xADA7A0,
        .sources = { 0xD99A7C, 0xA9C4F4, 0xF4B96B, 0xEE9A99 }, .accent = 0xD99A7C,
        .title = 0xF0EDE8, .body = 0xF0EDE8, .caption = 0xADA7A0, .status = 0xE5AD91,
        .hint = 0xADA7A0, .hero_pair = 0xE5AD91,
        .sel_name = 0xF0EDE8, .name = 0xADA7A0, .value = 0xF0EDE8, .value_stale = 0x88817B,
        .window = 0xADA7A0, .unknown = 0x807973,
        .arc_track = 0x373330, .meter_track = 0x373330,
        .tick_major = 0x88817B, .tick_minor = 0x443F3C,
        .row_sel_bg = 0x3A2C26, .row_text = 0xADA7A0, .row_sel_text = 0xE5AD91, .row_border = 0xE5AD91,
        .online = 0x74CBA0, .offline = 0xF4B96B,
        .note = 0xADA7A0, .core_caption = 0xADA7A0, .confirm = 0xF4B96B,
        .wait_bg = 0x262321, .wait_text = 0xF0EDE8, .wait_arc = 0xD99A7C, .wait_warn = 0xF4B96B,
        .battery_low = 0xF4B96B, .battery_ok = 0xADA7A0, .conn_on = 0x74CBA0, .conn_off = 0xF4B96B,
        .voice_bg = 0x262321, .voice_text = 0xF0EDE8, .voice_note = 0xADA7A0,
        .wave_listen = 0xE5AD91, .wave_idle = 0xADA7A0,
        .dev_name = 0xF0EDE8, .dev_sub = 0xE5AD91, .dev_intro = 0xADA7A0, .dev_links = 0x88817B,
        .qr_label = 0xE5AD91, .qr_border = 0x5E5854, .flow = 0xE5AD91,
        .card_radius = 8, .hard = false, .card_rows = false,
    },
    {   /* B 暖昼墨赭（浅色）：对齐 OctoDesk Soft Daylight Light 暖纸阶梯 */
        .bg = 0xFAF9F6, .ink = 0x202320, .faint = 0x686C66,
        .sources = { 0xA65336, 0x2F5CB8, 0x8F5E14, 0xA93938 }, .accent = 0xA65336,
        .title = 0x202320, .body = 0x202320, .caption = 0x5E625D, .status = 0x8F5E14,
        .hint = 0x686C66, .hero_pair = 0x92482F,
        .sel_name = 0x202320, .name = 0x5E625D, .value = 0x202320, .value_stale = 0x686C66,
        .window = 0x5E625D, .unknown = 0x7F837C,
        .arc_track = 0xF4F2ED, .meter_track = 0xF4F2ED,
        .tick_major = 0x7F837C, .tick_minor = 0xD3D2CA,
        .row_sel_bg = 0xF4E8E1, .row_text = 0x202320, .row_sel_text = 0x92482F, .row_border = 0x92482F,
        .online = 0x27714C, .offline = 0x8F5E14,
        .note = 0x686C66, .core_caption = 0x5E625D, .confirm = 0x8F5E14,
        .wait_bg = 0xFFFFFF, .wait_text = 0x202320, .wait_arc = 0xA65336, .wait_warn = 0x8F5E14,
        .battery_low = 0x8F5E14, .battery_ok = 0x5E625D, .conn_on = 0x27714C, .conn_off = 0x8F5E14,
        .voice_bg = 0xFAF9F6, .voice_text = 0x202320, .voice_note = 0x5E625D,
        .wave_listen = 0xA65336, .wave_idle = 0x92482F,
        .dev_name = 0x202320, .dev_sub = 0x92482F, .dev_intro = 0x5E625D, .dev_links = 0x5E625D,
        .qr_label = 0x92482F, .qr_border = 0xD3D2CA, .flow = 0xA65336,
        .card_radius = 12, .hard = false, .card_rows = false,
    },
    {   /* C 点阵独白：纯黑底、白字、单一红色强调、硬切 */
        .bg = 0x000000, .ink = 0xF2F2F2, .faint = 0x969696,
        .sources = { 0xF2F2F2, 0xF2F2F2, 0xF2F2F2, 0xF2F2F2 }, .accent = 0xE0332B,
        .title = 0xF2F2F2, .body = 0xF2F2F2, .caption = 0x969696, .status = 0xE0332B,
        .hint = 0x969696, .hero_pair = 0xF2F2F2,
        .sel_name = 0xF2F2F2, .name = 0x969696, .value = 0xF2F2F2, .value_stale = 0x969696,
        .window = 0x969696, .unknown = 0x969696,
        .arc_track = 0x2A2A2A, .meter_track = 0x2A2A2A,
        .tick_major = 0xE0332B, .tick_minor = 0x2A2A2A,
        .row_sel_bg = 0x0A0A0A, .row_text = 0xF2F2F2, .row_sel_text = 0xE0332B, .row_border = 0xE0332B,
        .online = 0xF2F2F2, .offline = 0xE0332B,
        .note = 0x969696, .core_caption = 0x969696, .confirm = 0xE0332B,
        .wait_bg = 0x000000, .wait_text = 0xF2F2F2, .wait_arc = 0xF2F2F2, .wait_warn = 0xE0332B,
        .battery_low = 0xE0332B, .battery_ok = 0x969696, .conn_on = 0xF2F2F2, .conn_off = 0xE0332B,
        .voice_bg = 0x000000, .voice_text = 0xF2F2F2, .voice_note = 0x969696,
        .wave_listen = 0xE0332B, .wave_idle = 0xF2F2F2,
        .dev_name = 0xF2F2F2, .dev_sub = 0xE0332B, .dev_intro = 0x969696, .dev_links = 0x969696,
        .qr_label = 0xF2F2F2, .qr_border = 0x2A2A2A, .flow = 0x969696,
        .card_radius = 0, .hard = true, .card_rows = false,
    },
};
static const theme_t *theme = &themes[0];
typedef struct { bsp_btn_t button; bsp_btn_ev_t event; } passport_key_t;
static QueueHandle_t keys;
static octo_ui_action_handler_t handler;
LV_FONT_DECLARE(lv_font_passport_16);
LV_FONT_DECLARE(lv_font_passport_small);
static lv_obj_t *title_label, *body_label, *status_label, *hint_label, *body_area;
static lv_obj_t *hero_label, *meter, *caption_label, *menu_rows[6];
static lv_obj_t *overview, *overview_title, *overview_status, *overview_note, *overview_empty;
static lv_obj_t *core_label, *core_caption, *badge, *badge_name, *badge_clock, *badge_date, *badge_connection;
extern const lv_image_dsc_t passport_badge_image;
extern const lv_image_dsc_t passport_qr_wechat, passport_qr_github, passport_qr_site;
static const lv_image_dsc_t *const qr_images[] = { &passport_qr_wechat, &passport_qr_github, &passport_qr_site };
static const char *const qr_names[] = { "微信", "GitHub", "官网" };
static const char *const skin_names[] = { "A 夜海星轨", "B 晨雾纸感", "C 点阵独白" };
static const char *const sleep_names[] = { "45秒", "90秒", "180秒", "常亮" };
static unsigned settings_row, about_row, qr_index, pages_row;
static bool confirm_accept = true;
static lv_obj_t *portrait, *signature, *voice_hint, *badge_next, *badge_card, *badge_avatar, *badge_header;
static lv_obj_t *badge_bars[5], *dial_track[4], *skin_panel, *confirm_buttons[2], *voice_choices[3];
static void skin_finish(void);
static void skin_quota_row(int i, bool selected);
static void skin_voice_layout(void);
static lv_obj_t *set_val[6];
static lv_obj_t *dev_root, *dev_name_l, *dev_sub_l, *dev_intro_l, *dev_qr_label, *dev_qr_card, *dev_qr_img, *dev_links, *dev_hint;
static lv_obj_t *dial_root[4], *dial_arc[4], *dial_name[4], *dial_value[4], *dial_window[4];
static page_t page = BADGE;
typedef enum { PAIR_WAITING, PAIR_CANCELLING, PAIR_CANCELLED, PAIR_SUCCESS } pair_ui_state_t;
static pair_ui_state_t pair_state = PAIR_WAITING;
static bool pair_has_code, pair_approval_saved, pair_cancel_error, pair_retry_error;
static octo_glance_t consumption;
static octo_glance_widget_t consumption_widget;
static unsigned consumption_mode;
static char status[192] = "正在连接", pair_code[17], expires[40];
static bool online, quota_seen, detail_truncated, render_pending;
static void passport_glance_pick(void *unused) { (void)unused; render_pending = true; }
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
static bool music_idle_armed;
static uint32_t final_replay_started;
static uint32_t music_idle_baseline;
static int motion_page = -1;
static uint32_t motion_started, motion_frame;
static int arc_target[4];
static int motion_offset;
static bool motion_paused;
static size_t motion_account, motion_window;
static bool detail_known;
static float detail_target;
static void detail_motion(void);
static lv_obj_t *voice_root, *voice_title, *voice_note, *voice_body, *voice_footer, *voice_wave;
/* 语音阶段只由本地按键与网关真实事件推进；等待阶段没有虚构进度。 */
typedef enum { V_READY, V_LISTEN, V_UPLOAD, V_RECOGNIZE, V_THINK, V_REPLY, V_CHOICE, V_ACTION, V_SHORT, V_FAILED,
               V_SEND, V_QUEUED, V_DRAFT, V_EDIT, V_PROJECT_REPLY } voice_phase_t;
static voice_phase_t voice_phase;
static uint32_t voice_started, voice_page_started, voice_frame;
static unsigned voice_turn, voice_page, voice_visible, voice_page_count = 1;
static uint16_t voice_pages[24];
static bool voice_auto = true, voice_pages_dirty, voice_new_conversation = true, voice_result_page;
static unsigned voice_choice, history_index;
static int voice_volume;
static page_t voice_return_page=BADGE;
static char voice_transcript[240], voice_reply[OAC_TEXT_MAX], voice_options[2][OAC_OPTION_LABEL_MAX];
static oac_status_t voice_status;

/* 项目提问目标：-1 通用助手；0..projects-1 项目；其后为已绑定会话。目录进语音页时拉取。 */
static octo_agent_project_t agent_projects[OCTO_AGENT_PROJECT_MAX];
static octo_agent_session_t agent_sessions[OCTO_AGENT_SESSION_MAX];
static unsigned agent_project_count, agent_session_count;
static int voice_target = -1;
static bool voice_target_chosen, focus_home_entered;
static bool agent_pending_live, agent_poll_done;
static char agent_queue_label[48];
static uint32_t agent_poll_tick;
static octo_agent_project_t voice_record_project;
static char voice_record_session[40];
static char voice_active_session[40];
static bool voice_result_truncated;
static const char voice_edit_alphabet[] = " abcdefghijklmnopqrstuvwxyz0123456789,.?!-";
static unsigned voice_edit_letter;
static unsigned voice_long_keys;
static bool voice_waiting(void);
static const char *voice_refusal(void);
static void voice_render(void);
static void voice_tick(void);
static void voice_key(passport_key_t key);

static int ease_out(uint32_t age, uint32_t duration)
{
    if (age >= duration) return 1000;
    int progress = age * 1000 / duration;
    return progress * progress * (3000 - 2 * progress) / 1000000;
}
/* 点阵独白皮肤取消柔和动效，入场直接到位；背光渐亮不属于视觉动效，保持一致。 */
static int theme_ease(uint32_t age, uint32_t duration)
{
    return theme->hard ? 1000 : ease_out(age, duration);
}
/* 换肤只重设既有控件的样式，不复制控件树。 */
static void theme_apply(void)
{
    theme = &themes[cfg.skin];
    lv_obj_t *screen = lv_screen_active();
    lv_obj_set_style_bg_color(screen, lv_color_hex(theme->bg), 0);
    lv_obj_set_style_text_color(screen, lv_color_hex(theme->ink), 0);
    lv_obj_set_style_text_color(title_label, lv_color_hex(theme->title), 0);
    lv_obj_set_style_text_color(status_label, lv_color_hex(theme->status), 0);
    lv_obj_set_style_text_color(body_area, lv_color_hex(theme->ink), 0);
    lv_obj_set_style_text_color(hint_label, lv_color_hex(theme->hint), 0);
    lv_obj_set_style_text_color(overview_note, lv_color_hex(theme->note), 0);
    lv_obj_set_style_text_color(core_caption, lv_color_hex(theme->core_caption), 0);
    lv_obj_set_style_text_color(core_label, lv_color_hex(theme->ink), 0);
    lv_obj_set_style_bg_color(meter, lv_color_hex(theme->meter_track), LV_PART_MAIN);
    lv_obj_set_style_bg_color(wait_panel, lv_color_hex(theme->wait_bg), 0);
    lv_obj_set_style_text_color(wait_text, lv_color_hex(theme->wait_text), 0);
    lv_obj_set_style_bg_color(voice_root, lv_color_hex(theme->voice_bg), 0);
    lv_obj_set_style_text_color(voice_title, lv_color_hex(theme->voice_text), 0);
    lv_obj_set_style_text_color(voice_note, lv_color_hex(theme->voice_note), 0);
    lv_obj_set_style_text_color(voice_body, lv_color_hex(theme->voice_text), 0);
    lv_obj_set_style_text_color(voice_footer, lv_color_hex(theme->voice_note), 0);
    lv_obj_set_style_bg_color(dev_root, lv_color_hex(theme->bg), 0);
    lv_obj_set_style_text_color(dev_name_l, lv_color_hex(theme->dev_name), 0);
    lv_obj_set_style_text_color(dev_sub_l, lv_color_hex(theme->dev_sub), 0);
    lv_obj_set_style_text_color(dev_intro_l, lv_color_hex(theme->dev_intro), 0);
    lv_obj_set_style_text_color(dev_qr_label, lv_color_hex(theme->qr_label), 0);
    lv_obj_set_style_radius(dev_qr_card, theme->card_radius, 0);
    lv_obj_set_style_border_color(dev_qr_card, lv_color_hex(theme->qr_border), 0);
    lv_obj_set_style_text_color(dev_links, lv_color_hex(theme->dev_links), 0);
    lv_obj_set_style_text_color(dev_hint, lv_color_hex(theme->hint), 0);
    for (int i = 0; i < 6; ++i) {
        if(i<4){lv_obj_set_style_arc_color(dial_arc[i], lv_color_hex(theme->arc_track), LV_PART_MAIN);
        lv_obj_set_style_text_color(dial_window[i], lv_color_hex(theme->window), 0);}
        lv_obj_set_style_border_color(menu_rows[i], lv_color_hex(theme->row_border), 0);
        lv_obj_set_style_radius(menu_rows[i], theme->card_radius, 0);
        lv_obj_set_style_text_color(set_val[i], lv_color_hex(theme->accent), 0);
    }
}
/* 唤醒音乐由设置开关 gate；关闭时不排待播、不计待机重播。 */
static void arm_wake_music(void)
{
    wake_sound_started = lv_tick_get();
    if (!cfg.music) { wake_sound_pending = false; music_idle_armed = false; return; }
    wake_sound_pending = true;
    music_idle_armed = true;
    music_idle_baseline = octo_sound_completed();
    final_replay_started = false;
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
    const uint32_t dim = idle_dim_ms();
    if (music_idle_armed && !wake_sound_pending && !octo_sound_is_playing()) {
        uint32_t completed = octo_sound_completed() - music_idle_baseline;
        if (dim && completed >= dim / 45000) {
            music_idle_armed = false;
            if (dim) { last_input_tick = lv_tick_get() - dim; elapsed = dim; }
            ESP_LOGI("passport_ui", "music idle: selected cycles complete, dim");
        } else if (completed > final_replay_started) {
            final_replay_started = completed;
            octo_sound_play();
            ESP_LOGI("passport_ui", "music idle: final replay");
        } else {
            music_idle_armed = false;
        }
    }
    unsigned next = music_idle_armed || wake_sound_pending || !dim ? 0 :
                    elapsed >= 3 * dim ? 2 : elapsed >= dim ? 1 : 0;
    if (next != idle_stage) {
        idle_stage = next;
        ESP_LOGI("passport_ui", "idle=%u", idle_stage);
        if (idle_stage == 2) {
            passport_speech_cancel();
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
        uint32_t fade = elapsed - dim;
        set_backlight(fade >= 1600 ? 12 : 65 - 53 * fade / 1600);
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
static struct { char id[37], title[256], created_at[40]; } items[16];
static size_t count, selected, account_index, window_index;
static unsigned action_index;
static char action_open_id[37];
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
    if (strstr(a->provider, "codex") || strstr(a->provider, "Codex")) return theme->sources[0];
    if (strstr(a->provider, "claude") || strstr(a->provider, "Claude")) return theme->sources[1];
    if (strstr(a->provider, "cursor")) return theme->sources[2];
    if (strstr(a->provider, "kimi")) return theme->sources[3];
    if (strstr(a->provider, "gemini") || strstr(a->provider, "Gemini")) return theme->sources[2];
    if (strstr(a->provider, "devin") || strstr(a->provider, "Devin")) return theme->sources[0];
    if (strstr(a->provider, "grok") || strstr(a->provider, "Grok")) return theme->sources[2];
    unsigned hash = 0;
    for (const unsigned char *p = (const unsigned char *)a->provider; *p; ++p) hash = hash * 31 + *p;
    return theme->sources[hash % 4];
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
            lv_obj_set_style_arc_color(wait_arc, lv_color_hex(mode == 4 || mode >= 7 ? theme->wait_warn : theme->wait_arc), LV_PART_INDICATOR);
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
    lv_obj_set_style_text_color(overview_status, lv_color_hex(online ? theme->online : theme->offline), 0);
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
        lv_obj_set_style_text_color(dial_name[i], lv_color_hex(index == account_index ? theme->sel_name : theme->name), 0);
        lv_obj_set_pos(dial_arc[i], (width-size)/2, 130-size/2); lv_obj_set_size(dial_arc[i], size, size);
        uint32_t color = w && w->has_value && !w->stale ? account_color(a) : theme->unknown;
        lv_obj_set_style_arc_color(dial_arc[i], lv_color_hex(color), LV_PART_INDICATOR);
        lv_obj_set_style_arc_width(dial_arc[i], index == account_index ? 7 : 4, LV_PART_MAIN);
        lv_obj_set_style_arc_width(dial_arc[i], index == account_index ? 7 : 4, LV_PART_INDICATOR);
        int value = w && w->has_value ? (int)(w->used_percent < 0 ? 0 : w->used_percent > 100 ? 100 : w->used_percent) : 0;
        arc_target[i] = value;
        uint32_t age = lv_tick_get() - motion_started;
        uint32_t delay = i * 220;
        lv_arc_set_value(dial_arc[i], idle_stage ? value : value * theme_ease(age > delay ? age-delay : 0,1300) / 1000);
        if (w && w->has_value) snprintf(text, sizeof(text), "%u%%", (unsigned)(w->used_percent + 0.5f));
        else snprintf(text, sizeof(text), "--");
        lv_label_set_text(dial_value[i], text);
        lv_obj_set_style_text_font(dial_value[i], &lv_font_montserrat_20, 0);
        lv_obj_set_width(dial_value[i], 60);
        lv_obj_set_pos(dial_value[i], 154, row_y-2);
        lv_obj_set_style_text_color(dial_value[i], lv_color_hex(w && w->stale ? theme->value_stale : theme->value), 0);
        if (!w) snprintf(text, sizeof(text), "无窗口");
        else if (w->stale) snprintf(text, sizeof(text), "旧");
        else if (w->window_minutes >= 1440 && w->window_minutes % 1440 == 0) snprintf(text, sizeof(text), "%dd", w->window_minutes/1440);
        else if (w->window_minutes > 0 && w->window_minutes % 60 == 0) snprintf(text, sizeof(text), "%dh", w->window_minutes/60);
        else if (w->window_minutes > 0) snprintf(text, sizeof(text), "%dm", w->window_minutes);
        else snprintf(text, sizeof(text), "窗口");
        lv_label_set_text(dial_window[i], text);
        lv_obj_set_pos(dial_window[i], 113, row_y+2); lv_obj_set_width(dial_window[i], 38);
        lv_obj_set_style_text_color(dial_name[i], lv_color_hex(color), 0);
        skin_quota_row(i, index == account_index);
    }
    lv_obj_remove_flag(core_label, LV_OBJ_FLAG_HIDDEN); lv_obj_remove_flag(core_caption, LV_OBJ_FLAG_HIDDEN);
    lv_label_set_text(core_label, "AI");
    lv_label_set_text(core_caption, "已用额度");
    if (visible) {
        unsigned slot = account_index-first;
        lv_label_set_text(core_label, lv_label_get_text(dial_value[slot]));
        lv_label_set_text(core_caption, lv_label_get_text(dial_name[slot]));
    }
    if (!total) {
        const char *empty = !quota_seen ? "正在等用量\n联网后自动出现" : !quota.sampler_configured ? "还没接入用量\n请在电脑配置来源" : quota.sampler_last_error[0] ? "这次采样没成功\n稍后自动更新" : "等待第一份用量";
        lv_obj_add_flag(core_label, LV_OBJ_FLAG_HIDDEN); lv_obj_add_flag(core_caption, LV_OBJ_FLAG_HIDDEN);
        lv_label_set_text(overview_empty, empty); lv_obj_remove_flag(overview_empty, LV_OBJ_FLAG_HIDDEN);
    }
    lv_label_set_text(hint_label, total ? "↑↓ 选择   确定详情   长按说话" : "长按确定说话");
}

static void style_menu_row(int i, bool selected)
{
    lv_obj_set_style_bg_color(menu_rows[i], lv_color_hex(theme->row_sel_bg), 0);
    lv_obj_set_style_bg_opa(menu_rows[i], selected || theme->card_rows ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_width(menu_rows[i], selected ? 2 : 0, 0);
    lv_obj_set_style_text_color(menu_rows[i], lv_color_hex(selected ? theme->row_sel_text : theme->row_text), 0);
}

static const char *history_titles[]={"语音交互走查","用量面板校验","个人页面优化"};
static const char *history_texts[]={
    "已完成\n\n完成按住说话、确认选择，\n以及回复翻页的流程走查。\n\n下一步：体验真实按键。",
    "已完成\n\n检查账号用量展示，\n核对读数和进度条一致。\n\n下一步：持续观察更新。",
    "已完成\n\n优化人物画面与流光，\n调整亮屏和音乐的节奏。\n\n下一步：录制完整体验。"
};

static void render_content(void)
{
    motion_enter();
    lv_obj_add_flag(dev_root, LV_OBJ_FLAG_HIDDEN);
    if(page==HISTORY) {
        lv_obj_remove_flag(voice_root,LV_OBJ_FLAG_HIDDEN);lv_obj_add_flag(voice_wave,LV_OBJ_FLAG_HIDDEN);
        lv_label_set_text(voice_title,history_titles[history_index]);
        char position[64];snprintf(position,sizeof(position),"历史任务 · %u / 3",history_index+1);
        lv_label_set_text(voice_note,position);lv_label_set_text(voice_body,history_texts[history_index]);
        lv_label_set_text(voice_footer,"上下查看 · 确定返回任务\n长按确定说话 · 长按上返回");return;
    }
    if (page == VOICE) {
        lv_obj_remove_flag(voice_wave,LV_OBJ_FLAG_HIDDEN);
        lv_obj_remove_flag(voice_root, LV_OBJ_FLAG_HIDDEN);
        voice_render();
        return;
    }
    lv_obj_add_flag(voice_root, LV_OBJ_FLAG_HIDDEN);
    char heading[128], text[1024];
    if (page == ABOUT_DEV) {
        lv_obj_add_flag(badge, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(overview, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(hint_label, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(title_label, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(status_label, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(body_area, LV_OBJ_FLAG_HIDDEN);
        lv_obj_remove_flag(dev_root, LV_OBJ_FLAG_HIDDEN);
        lv_label_set_text(dev_qr_label, qr_names[qr_index]);
        lv_image_set_src(dev_qr_img, qr_images[qr_index]);
        return;
    }
    if (page == BADGE) {
        lv_obj_remove_flag(badge, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(hint_label, LV_OBJ_FLAG_HIDDEN);
        time_t now = time(NULL);
        if (now < 1700000000) {
            lv_label_set_text(badge_clock, "--:--");
            lv_obj_set_style_text_font(badge_date, &lv_font_passport_small, 0);
            lv_label_set_text(badge_date, "等待校时");
        } else {
            time_t local = now + 8 * 3600;
            struct tm calendar; gmtime_r(&local, &calendar);
            strftime(text, sizeof(text), "%H:%M", &calendar);
            lv_label_set_text(badge_clock, text);
            strftime(text, sizeof(text), "%Y.%m.%d  %a", &calendar);
            lv_obj_set_style_text_font(badge_date, &lv_font_passport_small, 0);
            lv_label_set_text(badge_date, text);
        }
        if (battery_percent < 0) strlcpy(text, "--", sizeof(text));
        else snprintf(text, sizeof(text), "%d%%", battery_percent);
        lv_label_set_text(battery_label, text);
        uint32_t battery_color = battery_percent >= 0 && battery_percent <= 20 ? theme->battery_low : theme->battery_ok;
        lv_obj_set_style_text_color(battery_label, lv_color_hex(battery_color), 0);
        lv_obj_set_style_border_color(battery_shell, lv_color_hex(battery_color), 0);
        lv_obj_set_style_bg_color(battery_tip, lv_color_hex(battery_color), 0);
        lv_obj_set_style_bg_color(battery_fill, lv_color_hex(battery_color), 0);
        if (battery_percent <= 0) lv_obj_add_flag(battery_fill, LV_OBJ_FLAG_HIDDEN);
        else {
            lv_obj_remove_flag(battery_fill, LV_OBJ_FLAG_HIDDEN);
            lv_obj_set_width(battery_fill, LV_MAX(1, 14 * battery_percent / 100));
        }
        lv_obj_set_style_bg_color(badge_connection, lv_color_hex(online ? theme->conn_on : theme->conn_off), 0);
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
    lv_obj_set_style_text_color(status_label, lv_color_hex(theme->status), 0);
    if (online) lv_obj_add_flag(status_label, LV_OBJ_FLAG_HIDDEN);
    lv_obj_scroll_to_y(body_area, 0, LV_ANIM_OFF);
    lv_obj_add_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(hero_label, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(meter, LV_OBJ_FLAG_HIDDEN);
    for (int i = 0; i < 6; ++i) {
        lv_obj_add_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(set_val[i], LV_OBJ_FLAG_HIDDEN);
    }
    lv_obj_set_pos(body_area, 18, 78); lv_obj_set_size(body_area, 204, 190);
    lv_obj_set_pos(body_label, 0, 0);
    lv_obj_set_style_text_font(body_label, &lv_font_passport_16, 0);
    lv_obj_set_style_text_color(body_label, lv_color_hex(theme->body), 0);
    lv_obj_set_style_text_align(body_label, LV_TEXT_ALIGN_LEFT, 0);
    lv_obj_set_pos(caption_label, 0, 0);
    lv_obj_set_style_text_font(caption_label, &lv_font_passport_small, 0);
    lv_obj_set_style_text_color(caption_label, lv_color_hex(theme->caption), 0);
    lv_obj_set_style_text_font(hero_label, &lv_font_montserrat_32, 0);
    lv_obj_set_style_text_align(hero_label, LV_TEXT_ALIGN_LEFT, 0);
    lv_obj_remove_flag(body_label, LV_OBJ_FLAG_HIDDEN);
    if (page == PAIR) {
        lv_obj_set_style_text_font(body_label, &lv_font_passport_small, 0);
        if (pair_state == PAIR_WAITING && pair_has_code) {
            lv_label_set_text(title_label, "等待网关同意");
            lv_label_set_text(caption_label, "请在电脑核对配对码");
            lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
            lv_label_set_text(hero_label, pair_code);
            lv_obj_set_style_text_color(hero_label, lv_color_hex(theme->hero_pair), 0);
            lv_obj_set_pos(hero_label, 0, 50); lv_obj_remove_flag(hero_label, LV_OBJ_FLAG_HIDDEN);
            lv_obj_set_pos(body_label, 0, 122);
            lv_label_set_text(body_label, pair_cancel_error ? "取消未完成\n请重试" : "每台设备独立授权");
            lv_label_set_text(hint_label, pair_cancel_error ? "取消失败 请再按上键" : "上键取消配对");
        } else {
            lv_obj_set_pos(body_label, 0, 28);
            lv_label_set_text(title_label, pair_state == PAIR_SUCCESS ? "配对成功" :
                              pair_state == PAIR_CANCELLED ? "已取消配对" :
                              pair_state == PAIR_CANCELLING ? "正在取消" : "正在连接");
            lv_label_set_text(body_label, pair_state == PAIR_SUCCESS ? "已连接网关\n确认后进入首页" :
                              pair_state == PAIR_CANCELLED ? (pair_approval_saved ? "网关已同意\n凭据已保存" : "如电脑刚同意\n请在电脑核对") :
                              pair_state == PAIR_CANCELLING ? "正在关闭连接" :
                              pair_cancel_error ? "取消未完成\n请再按上键" : "等待网关连接");
            lv_label_set_text(hint_label, pair_state == PAIR_SUCCESS ? "中键 完成" :
                              pair_state == PAIR_CANCELLED ? (pair_retry_error ? "连接失败 中键重试" : "中键 重新连接") :
                              pair_state == PAIR_WAITING ? "上键取消配对" : "请稍候");
        }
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
                if (w->has_value) {
                    const unsigned tenths = (unsigned)(w->used_percent * 10.0f + 0.5f);
                    snprintf(percent, sizeof(percent), "%u.%u%%", tenths / 10, tenths % 10);
                }
                else snprintf(percent, sizeof(percent), "--");
                if (w->window_minutes >= 1440 && w->window_minutes % 1440 == 0)
                    snprintf(window, sizeof(window), "%d 天窗口", w->window_minutes / 1440);
                else if (w->window_minutes > 0 && w->window_minutes % 60 == 0)
                    snprintf(window, sizeof(window), "%d 小时窗口", w->window_minutes / 60);
                else snprintf(window, sizeof(window), "%s", w->title[0] ? w->title : w->key);
                lv_obj_set_pos(body_label, 0, 106);
                lv_obj_set_style_text_font(body_label, &lv_font_passport_small, 0);
                lv_obj_set_style_text_color(body_label, lv_color_hex(theme->caption), 0);
                snprintf(text, sizeof(text), "%s\n%s%s\n\n%s", window, w->has_value ? "已用额度" : "暂无可靠用量", w->stale ? " · 已过期" : "", reset);
                lv_label_set_text(hero_label, percent);
                lv_obj_set_style_text_color(hero_label, lv_color_hex(w->stale || !w->has_value ? theme->caption : account_color(a)), 0);
                lv_obj_set_pos(hero_label, 0, 39);
                lv_obj_remove_flag(hero_label, LV_OBJ_FLAG_HIDDEN);
                lv_bar_set_value(meter, w->has_value ? (int)(w->used_percent < 0 ? 0 : w->used_percent > 100 ? 100 : w->used_percent) : 0, LV_ANIM_OFF);
                lv_obj_set_style_bg_color(meter, lv_color_hex(w->stale || !w->has_value ? theme->unknown : account_color(a)), LV_PART_INDICATOR);
                lv_obj_remove_flag(meter, LV_OBJ_FLAG_HIDDEN);
                detail_motion();
            }
        }
        lv_label_set_text(body_label, text);
        lv_label_set_text(hint_label, "上下切换 · 确定返回");
    } else if (page == PERSONAL) {
        lv_label_set_text(title_label,"个人事项摘要");
        lv_obj_set_pos(body_label,0,30);
        if(personal.count){
            const octo_summary_case_t *item=&personal.cases[0];
            snprintf(text,sizeof(text),"%s · v%lu\n\n%s",octo_summary_state(item->state),(unsigned long)item->revision,item->label);
            lv_label_set_text(body_label,text);
            lv_label_set_text_fmt(caption_label,"%u / %u · 只读共享",personal.offset+1,personal.total);
            lv_obj_remove_flag(caption_label,LV_OBJ_FLAG_HIDDEN);
        }else lv_label_set_text(body_label,personal.authorized?"暂无共享摘要\n请在本人端共享事项":"正在核对许可\n不可用时清除旧内容");
        lv_label_set_text(hint_label,"确定换项 · 长按下滚动\n上下切页 · 长按上返回");
    } else if (page == ITEMS) {
        lv_label_set_text(title_label, "HITL · 待处理提醒");
        if (count) {
            if (selected >= count) selected = 0;
            snprintf(heading, sizeof(heading), "未读  %u / %u", (unsigned)selected+1, (unsigned)count);
            lv_label_set_text(caption_label, heading);
            lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
            lv_obj_set_pos(body_label, 0, 42);
            lv_label_set_text(body_label, items[selected].title);
        } else {
            lv_obj_set_pos(body_label, 0, 35);
            lv_label_set_text(body_label, "当前没有未读提醒\n\n提醒已读仅同步阅读状态；\n工具审批请回可信设备处理。");
            lv_obj_set_pos(caption_label, 0, 0);
            lv_label_set_text(caption_label, "历史任务");
            lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
        }
        lv_label_set_text(hint_label, count ? "确定查看 · 长按下看历史\n向上返回用量" : "确定查看历史 · 向上返回\n长按确定说话");
    } else if (page == DETAIL) {
        lv_label_set_text(title_label, "事项详情");
        lv_label_set_text(body_label, detail_body);
        lv_label_set_text(hint_label, detail_truncated ? "内容过长，请在电脑查看\n确定返回" : "上下切换 · 确定返回\n长按滚动 · 双击确定操作");
    } else if (page == ACTIONS) {
        lv_label_set_text(title_label, "处理事项");
        lv_obj_add_flag(body_label, LV_OBJ_FLAG_HIDDEN);
        for (int i = 0; i < 4; ++i) {
            lv_obj_remove_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
            lv_obj_add_flag(set_val[i], LV_OBJ_FLAG_HIDDEN);
            lv_label_set_text(menu_rows[i], i<4?actions[i]:"");
            style_menu_row(i, i == action_index);
        }
        lv_label_set_text(hint_label, "上下选择 · 确定继续\n长按返回详情");
    } else if (page == SETTINGS) {
        static const char *const row_names[] = { "皮肤", "休眠时间", "唤醒音乐", "页面", "设备信息", "开发者介绍" };
        lv_label_set_text(title_label, "设置");
        lv_obj_add_flag(body_label, LV_OBJ_FLAG_HIDDEN);
        for (int i = 0; i < 6; ++i) {
            lv_obj_remove_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
            lv_obj_remove_flag(set_val[i], LV_OBJ_FLAG_HIDDEN);
            lv_label_set_text(menu_rows[i], row_names[i]);
            lv_label_set_text(set_val[i], i == 0 ? skin_names[cfg.skin] : i == 1 ? sleep_names[cfg.sleep] :
                              i == 2 ? (cfg.music ? "开" : "关") : "›");
            style_menu_row(i, i == settings_row);
            lv_obj_set_style_text_color(set_val[i], lv_color_hex(i == settings_row ? theme->accent : theme->faint), 0);
        }
        lv_label_set_text(hint_label, "上下选择 · 确定调整\n长按上返回");
    } else if (page == PAGES) {
        uint8_t order[PAGE_DEF_COUNT];
        const size_t n = pages_effective(order);
        lv_label_set_text(title_label, "页面");
        lv_obj_add_flag(body_label, LV_OBJ_FLAG_HIDDEN);
        if (pages_row >= n) pages_row = 0;
        for (int i = 0; i < 6; ++i) {
            if ((size_t)i < n) {
                const uint8_t id = order[i];
                lv_obj_remove_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
                lv_obj_remove_flag(set_val[i], LV_OBJ_FLAG_HIDDEN);
                lv_label_set_text(menu_rows[i], PAGE_DEFS[id].name);
                lv_label_set_text(set_val[i], PAGE_DEFS[id].page == SETTINGS ? "常驻" :
                                  page_hidden_id(id) ? "隐藏" : "显示");
                style_menu_row(i, i == (int)pages_row);
                lv_obj_set_style_text_color(set_val[i], lv_color_hex(i == (int)pages_row ? theme->accent : theme->faint), 0);
            } else {
                lv_obj_add_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
                lv_obj_add_flag(set_val[i], LV_OBJ_FLAG_HIDDEN);
            }
        }
        lv_label_set_text(hint_label, "确定显隐 · 长按上/下调序\n首行向上返回设置");
    } else if (page == ABOUT) {
        static const char *const row_names[] = { "设备信息", "开发者介绍" };
        lv_label_set_text(title_label, "关于");
        lv_obj_add_flag(body_label, LV_OBJ_FLAG_HIDDEN);
        for (int i = 0; i < 4; ++i) {
            if (i < 2) {
                lv_obj_remove_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
                lv_obj_remove_flag(set_val[i], LV_OBJ_FLAG_HIDDEN);
                lv_label_set_text(menu_rows[i], row_names[i]);
                lv_label_set_text(set_val[i], "›");
                style_menu_row(i, i == about_row);
                lv_obj_set_style_text_color(set_val[i], lv_color_hex(i == about_row ? theme->accent : theme->faint), 0);
            } else {
                lv_obj_add_flag(menu_rows[i], LV_OBJ_FLAG_HIDDEN);
                lv_obj_add_flag(set_val[i], LV_OBJ_FLAG_HIDDEN);
            }
        }
        lv_label_set_text(hint_label, "上下选择 · 确定进入\n长按上返回");
    } else if (page == ABOUT_DEVICE) {
        lv_label_set_text(title_label, "设备信息");
        lv_obj_set_pos(body_label, 0, 12);
        lv_obj_set_style_text_font(body_label, &lv_font_passport_16, 0);
        snprintf(text, sizeof(text),
                 "设备    AI Passport\n型号    FoloToy 透明工牌\n固件    v1.2 多皮肤\n用户    WangYixiao\n网关    %s\n屏幕    240×320 ST7789",
                 online ? "已安全连接" : "离线");
        lv_label_set_text(body_label, text);
        lv_label_set_text(hint_label, "任意键返回");
    } else {
        lv_label_set_text(title_label, "确认操作");
        lv_label_set_text(caption_label, actions[action_index]);
        lv_obj_set_style_text_font(caption_label, &lv_font_passport_16, 0);
        lv_obj_set_style_text_color(caption_label, lv_color_hex(theme->confirm), 0);
        lv_obj_remove_flag(caption_label, LV_OBJ_FLAG_HIDDEN);
        lv_obj_set_pos(body_label, 0, 43);
        snprintf(text, sizeof(text), "%s\n\n%s", detail_title, action_index == 2 ? "回复进入测试收件箱" : "再次确定后执行");
        lv_label_set_text(body_label, text);
        lv_label_set_text(hint_label, "确定执行 · 上下取消\n长按上返回操作");
    }
}

#include "passport_skin_layout.h"

static void render(void)
{
    passport_speech_set_ui_muted(page == VOICE || page == PAIR || !authenticated);
    skin_reset();
    render_content();
    skin_finish();
    if(consumption_widget.root) {
        if(page==CONSUMPTION) {
            lv_obj_t *hide[]={badge,overview,voice_root,dev_root,title_label,status_label,body_area,skin_panel};
            for(unsigned i=0;i<sizeof(hide)/sizeof(hide[0]);++i)lv_obj_add_flag(hide[i],LV_OBJ_FLAG_HIDDEN);
            lv_obj_remove_flag(consumption_widget.root,LV_OBJ_FLAG_HIDDEN);
            if(consumption_mode>consumption.count)consumption_mode=0;
            int pick=consumption_mode==0?-1:(int)consumption_mode-1;
            octo_glance_source_t view;octo_glance_project(&consumption,pick,&view);
            octo_glance_widget_render(&consumption_widget,&view,
                consumption.authorized,consumption.configured,theme->ink,theme->accent,theme->body,theme->arc_track);
            lv_label_set_text(hint_label,"确定切换来源");
            lv_obj_remove_flag(hint_label,LV_OBJ_FLAG_HIDDEN);
        }else lv_obj_add_flag(consumption_widget.root,LV_OBJ_FLAG_HIDDEN);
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
    int offset = page == BADGE && age < 960 && !idle_stage ? 8 * (1000-theme_ease(age,960)) / 1000 : 0;
    if (offset != motion_offset) {
        motion_offset = offset;
        lv_obj_set_style_translate_x(badge_name, -offset, 0);
    }
    if (idle_stage) {
        if (motion_paused) return;
        motion_paused = true;
        for (int i = 0; i < 4; ++i) {
            lv_arc_set_value(dial_arc[i], arc_target[i]);
            if (cfg.skin) lv_obj_invalidate(dial_track[i]);
            lv_obj_set_style_arc_opa(dial_arc[i], LV_OPA_COVER, LV_PART_INDICATOR);
        }
        lv_obj_set_style_bg_opa(meter, cfg.skin == 2 ? LV_OPA_TRANSP : LV_OPA_COVER, LV_PART_INDICATOR);
        if (page == QUOTA_DETAIL) detail_motion();
        return;
    }
    motion_paused = false;
    if (page == QUOTA && quota.account_count && quota.sampler_configured) {
        for (int i = 0; i < 4; ++i) {
            uint32_t delay = i * 220;
            uint32_t progress = age > delay ? age - delay : 0;
            int value=arc_target[i] * theme_ease(progress,1300) / 1000;
            if(value!=lv_arc_get_value(dial_arc[i])) {
                lv_arc_set_value(dial_arc[i],value);
                if(cfg.skin) lv_obj_invalidate(dial_track[i]);
            }

        }
    } else if (page == QUOTA_DETAIL) {
        detail_motion();

    }
}

static void detail_motion(void)
{
    if (!detail_known) return;
    int progress = idle_stage ? 1000 : theme_ease(lv_tick_get() - motion_started, 1800);
    float value = detail_target * progress / 1000.0f;
    char text[32];
    const unsigned tenths = (unsigned)(value * 10.0f + 0.5f);
    snprintf(text, sizeof(text), "%u.%u%%", tenths / 10, tenths % 10);
    if (strcmp(lv_label_get_text(hero_label), text)) lv_label_set_text(hero_label, text);
    int bar = value < 0 ? 0 : value > 100 ? 100 : (int)value;
    if (lv_bar_get_value(meter) != bar) lv_bar_set_value(meter, bar, LV_ANIM_OFF);
}

static int voice_target_total(void)
{
    return 1 + (int)agent_project_count + (int)agent_session_count;
}

static const char *voice_target_name(void)
{
    if (!voice_target_chosen) return "先选择接收方";
    if (voice_target < 0) return "通用助手";
    if (voice_target < (int)agent_project_count) return agent_projects[voice_target].name;
    const unsigned index = (unsigned)voice_target - agent_project_count;
    return index < agent_session_count ? agent_sessions[index].title : "通用助手";
}

bool octo_voice_project_round(void)
{
    /* The round owns the recipient captured before enqueue, even if the view changes. */
    return voice_record_project.id[0] != '\0' || voice_record_session[0] != '\0';
}

static void voice_target_cycle(int delta)
{
    if (agent_pending_live) return;
    agent_poll_done = true;
    voice_phase = V_READY;
    const int total = voice_target_total();
    if (total < 1) return;
    int next = voice_target + 1 + delta;
    voice_target = ((next % total) + total) % total - 1;
    voice_target_chosen = true;
    voice_active_session[0] = '\0';
    voice_reply[0] = '\0'; voice_pages_dirty = true;
}

static bool voice_waiting(void)
{
    return voice_phase == V_UPLOAD || voice_phase == V_RECOGNIZE || voice_phase == V_THINK ||
           voice_phase == V_ACTION || voice_phase == V_SEND;
}

static const char *voice_refusal(void)
{
    if (!authenticated) return "网关未连接，暂时不能语音。";
    if (!voice_status.received) return "正在核对语音服务，请稍候。";
    if (voice_status.received && !voice_status.supported) return "当前网关不支持语音助手。";
    if (voice_status.received && !voice_status.stt_configured) return "语音识别服务未配置，请在电脑端设置。";
    if (voice_status.received && !voice_status.voice_input) return "此设备没有语音输入权限。";
    if (!voice_target_chosen) return "先用上/下键选择接收方。\n长按确定开始说话。";
    return NULL;
}

static size_t utf8_next(const char *text, size_t index, uint32_t *letter)
{
    const unsigned char *s = (const unsigned char *)text;
    uint32_t value = s[index++];
    unsigned more = value >= 0xF0 ? 3 : value >= 0xE0 ? 2 : value >= 0xC0 ? 1 : 0;
    value &= more == 3 ? 0x07 : more == 2 ? 0x0F : more == 1 ? 0x1F : 0x7F;
    while (more-- && (s[index] & 0xC0) == 0x80) value = (value << 6) | (s[index++] & 0x3F);
    *letter = value;
    return index;
}

/* 按实际字形宽度分页：每页行数由正文区高度决定，文字不会压到页脚。 */
static void voice_paginate(void)
{
    const lv_font_t *font = &lv_font_passport_16;
    const int32_t line_height = lv_font_get_line_height(font) + lv_obj_get_style_text_line_space(voice_body, 0);
    const int max_lines = LV_MAX(1, 176 / line_height);
    voice_page_count = 1;
    voice_pages[0] = 0;
    int lines = 1;
    int32_t width = 0;
    for (size_t i = 0; voice_reply[i];) {
        const size_t start = i;
        uint32_t letter;
        i = utf8_next(voice_reply, i, &letter);
        const int32_t glyph = letter == '\n' ? 0 : lv_font_get_glyph_width(font, letter, 0);
        const bool broke = letter == '\n' || width + glyph > 196;
        if (!broke) { width += glyph; continue; }
        width = letter == '\n' ? 0 : glyph;
        if (++lines <= max_lines) continue;
        if (voice_page_count < sizeof(voice_pages) / sizeof(voice_pages[0])) {
            voice_pages[voice_page_count++] = (uint16_t)(letter == '\n' ? i : start);
        }
        lines = 1;
    }
    voice_pages_dirty = false;
}

static void voice_page_text(char *out, size_t size)
{
    const size_t start = voice_pages[voice_page];
    const size_t end = voice_page + 1 < voice_page_count ? voice_pages[voice_page + 1] : strlen(voice_reply);
    size_t cursor = start;
    unsigned chars = 0;
    while (cursor < end && chars < voice_visible) {
        uint32_t letter;
        cursor = utf8_next(voice_reply, cursor, &letter);
        ++chars;
    }
    size_t length = cursor - start;
    if (length >= size) length = size - 1;
    memcpy(out, voice_reply + start, length);
    out[length] = '\0';
}

static void voice_render(void)
{
    passport_speech_set_ui_muted(true);
    if (voice_pages_dirty) voice_paginate();
    skin_voice_layout();
    static int logged_phase=-1;static unsigned logged_page=99,logged_turn;
    if(logged_phase!=(int)voice_phase || logged_page!=voice_page || logged_turn!=voice_turn) {
        ESP_LOGI("passport_ui","voice phase=%d turn=%u page=%u/%u",voice_phase,voice_turn,voice_page,voice_page_count);
        logged_phase=voice_phase;logged_page=voice_page;logged_turn=voice_turn;
    }
    /* LVGL 任务单线程使用；分页后单页不超过约 400 字节，失败文案超出时截断。 */
    static char text[720];
    const char *title = voice_phase == V_LISTEN ? "正在聆听" : voice_phase == V_UPLOAD ? "正在上传" :
                        voice_phase == V_RECOGNIZE ? "正在识别" : voice_phase == V_THINK ? "正在处理" :
                        voice_phase == V_REPLY ? (voice_result_page ? "操作结果" : "助手回复") :
                        voice_phase == V_CHOICE ? "需要你确认" : voice_phase == V_ACTION ? "正在提交" :
                        voice_phase == V_SEND ? "正在发送" : voice_phase == V_QUEUED ? "项目已接收" :
                        voice_phase == V_PROJECT_REPLY ? "当前回应" : voice_phase == V_EDIT ? "编辑文字" : voice_phase == V_DRAFT ? "核对后发送" : voice_phase == V_FAILED ? "需要核对" : "Anyvia · 接着说";
    lv_label_set_text(voice_title, title);
    if ((voice_phase == V_REPLY || voice_phase == V_DRAFT || voice_phase == V_PROJECT_REPLY) && voice_page_count > 1) snprintf(text,sizeof(text),"第 %u 轮 · %u / %u",voice_turn,voice_page+1,voice_page_count);
    else if (voice_phase == V_REPLY || voice_phase == V_THINK) snprintf(text,sizeof(text),"第 %u 轮",voice_turn);
    else snprintf(text,sizeof(text),"%s",voice_target_name());
    if (voice_phase == V_EDIT) snprintf(text,sizeof(text),"选择字符：%s%c",voice_edit_letter == 0 ? "空格" : "",voice_edit_alphabet[voice_edit_letter]);
    lv_label_set_text(voice_note,text);
    if (voice_phase == V_LISTEN) lv_label_set_text(voice_body,octo_sound_mic_level()==-2 ? "麦克风暂时不可用，\n请松开后重试。" : "我在听，请说。\n\n松开后先核对文字。");
    else if (voice_phase == V_UPLOAD) lv_label_set_text(voice_body,"已松开，正在把录音\n发给网关……");
    else if (voice_phase == V_RECOGNIZE) lv_label_set_text(voice_body,"网关已收到录音，\n正在识别文字。");
    else if (voice_phase == V_THINK) {
        char heard[128];copy_text(heard,voice_transcript,sizeof(heard));
        snprintf(text,sizeof(text),"你说：%s%s",heard,strlen(voice_transcript)>=sizeof(heard)?"…":"");
        lv_label_set_text(voice_body,text);
    } else if (voice_phase == V_CHOICE) {
        for(int i=0;i<2;++i){char choice[sizeof(voice_options[i]) + 2];snprintf(choice,sizeof(choice),"%s%.*s",cfg.skin!=1&&(unsigned)i==voice_choice?"> ":"",(int)sizeof(voice_options[i])-1,voice_options[i]);lv_label_set_text(voice_choices[i],choice);}
        lv_label_set_text(voice_body,voice_reply);
    } else if (voice_phase == V_REPLY || voice_phase == V_DRAFT || voice_phase == V_EDIT || voice_phase == V_PROJECT_REPLY) {
        if (voice_phase == V_EDIT) voice_page = voice_page_count - 1;
        voice_page_text(text,sizeof(text));
        lv_label_set_text(voice_body,text);
    } else if (voice_phase == V_ACTION) lv_label_set_text(voice_body,"正在提交你的选择，\n以网关返回的结果为准。");
    else if (voice_phase == V_SEND) lv_label_set_text(voice_body,"已明确发送，\n正在等待原请求回执。");
    else if (voice_phase == V_QUEUED) {
        snprintf(text,sizeof(text),"你说：%s\n\n%s",voice_transcript,
                 agent_queue_label[0]?agent_queue_label:"已排队，等待原生轮次");
        lv_label_set_text(voice_body,text);
    }
    else if (voice_phase == V_SHORT) lv_label_set_text(voice_body,"刚才按住的时间有点短。\n\n再按住确定说一句话，\n松开后发送。");
    else if (voice_phase == V_FAILED) {
        static const char retry[] = "\n\n按住确定可以再说一次。";
        static const char resend[] = "\n\n按住确定重试提交。";
        copy_text(text,voice_reply,sizeof(text)-sizeof(retry));
        strlcat(text,agent_pending_live?resend:retry,sizeof(text));
        lv_label_set_text(voice_body,text);
    } else {
        const char *refusal=voice_refusal();
        if (refusal) lv_label_set_text(voice_body,refusal);
        else if (voice_target>=0) {
            snprintf(text,sizeof(text),"向 %s 提问：\n按住确定说话，松开后核对文字。",voice_target_name());
            lv_label_set_text(voice_body,text);
        }
        else lv_label_set_text(voice_body,"按住确定，说出你的问题。\n松开后发送。");
    }
    if (voice_phase == V_EDIT) lv_label_set_text(voice_footer,"上下选字 · 短按确定输入\n长按确定核对 · 长按下删除");
    else if (voice_phase == V_DRAFT) lv_label_set_text(voice_footer, voice_page + 1 < voice_page_count
        ? "上下翻页 · 确定看下一页\n尚未发送 · 长按上取消"
        : "短按确定发送 · 长按下编辑\n尚未发送 · 长按上取消");
    else if (voice_phase == V_PROJECT_REPLY) lv_label_set_text_fmt(voice_footer,"%s\n确定听 · 长按下停 · 按住确定说",voice_result_truncated ? "全文请在电脑查看 · 上下翻页" : "当前结果 · 上下翻页");
    else if (voice_phase == V_CHOICE) lv_label_set_text(voice_footer,"上下选择 · 确定提交\n长按确定重说 · 长按上返回");
    else if (voice_phase == V_REPLY) lv_label_set_text(voice_footer,voice_auto ? "自动翻页 · 上下手动翻\n按住确定继续 · 长按上返回" : "已暂停自动 · 长按下恢复\n按住确定继续 · 长按上返回");
    else if (voice_phase == V_LISTEN) lv_label_set_text(voice_footer,"松开后核对文字\n长按上键取消并返回");
    else if (voice_phase == V_QUEUED) lv_label_set_text(voice_footer,"上/下键换目标\n按住确定再问 · 长按上返回");
    else if (voice_waiting()) lv_label_set_text(voice_footer,"请稍候\n长按上键取消并返回");
    else if (voice_target_total()>1) lv_label_set_text(voice_footer,"上下换目标 · 短按确定写字\n按住确定说话 · 长按上返回");
    else lv_label_set_text(voice_footer,"按住确定说话 · 长按下看摘要\n长按上返回 · 事项页看提醒");
    if(voice_phase==V_READY)lv_label_set_text_fmt(voice_footer,"提醒 %u · 长按上查看\n长按下看摘要 · 按住确定说话",(unsigned)count);
}

static void voice_fail(const char *text)
{
    copy_text(voice_reply,text,sizeof(voice_reply));
    voice_phase=V_FAILED;voice_started=lv_tick_get();
    voice_render();
}

static void voice_begin(void)
{
    passport_speech_cancel();
    if (voice_phase == V_DRAFT || voice_phase == V_EDIT || voice_waiting() || agent_pending_live) return;
    wake_sound_pending=false;music_idle_armed=false;octo_sound_stop();
    voice_volume=0;voice_auto=true;voice_started=lv_tick_get();
    idle_stage=0;last_input_tick=voice_started;
    if (authenticated && !voice_status.received) octo_voice_request_status();
    const char *refusal=voice_refusal();
    memset(&voice_record_project, 0, sizeof(voice_record_project));
    voice_record_session[0] = '\0';
    if (voice_active_session[0]) copy_text(voice_record_session, voice_active_session, sizeof(voice_record_session));
    else if (voice_target >= 0 && voice_target < (int)agent_project_count) voice_record_project = agent_projects[voice_target];
    else if (voice_target >= (int)agent_project_count) {
        const unsigned index = (unsigned)voice_target - agent_project_count;
        if (index < agent_session_count) copy_text(voice_record_session, agent_sessions[index].id, sizeof(voice_record_session));
        else refusal = "原接收方不可用，请重新选择。";
    }
    ESP_LOGI("passport_ui", "voice recipient project=%u session=%u", voice_record_project.id[0] != '\0', voice_record_session[0] != '\0');
    if (refusal == NULL && !octo_voice_start(voice_new_conversation)) refusal="设备正忙，请稍后再试。";
    if (refusal != NULL) { voice_fail(refusal); ESP_LOGI("passport_ui","voice refused"); return; }
    voice_new_conversation=false;
    agent_pending_live=false;agent_poll_done=false;agent_poll_tick=0;agent_queue_label[0]=0;
    voice_phase=V_LISTEN;
    voice_render();
    ESP_LOGI("passport_ui","voice listening");
}

static void voice_finish(void)
{
    if (voice_phase!=V_LISTEN) return;
    uint32_t duration=lv_tick_get()-voice_started;
    if (duration<350) { octo_voice_cancel(); voice_phase=V_SHORT; }
    else { octo_voice_release(); voice_phase=V_UPLOAD; ++voice_turn; }
    voice_started=lv_tick_get();voice_render();
    ESP_LOGI("passport_ui","voice released phase=%d held_ms=%lu",voice_phase,(unsigned long)duration);
}

static void voice_exit(void)
{
    passport_speech_cancel();
    octo_voice_cancel();
    if (voice_phase == V_DRAFT || voice_phase == V_EDIT) { voice_reply[0] = '\0'; voice_transcript[0] = '\0'; }
    voice_phase=agent_pending_live ? V_FAILED : V_READY;voice_new_conversation=true;page=page_coerce(voice_return_page);render_pending=true;
    last_input_tick=lv_tick_get();idle_stage=0;
    arm_wake_music();
    ESP_LOGI("passport_ui","voice exit: cancel pending turn, resume music after 500ms");
}

static void voice_key(passport_key_t key)
{
    const unsigned bit = 1u << key.button;
    if (key.event == BSP_BTN_PRESS) voice_long_keys &= ~bit;
    if (key.event == BSP_BTN_LONG) voice_long_keys |= bit;
    if (key.event == BSP_BTN_CLICK && (voice_long_keys & bit)) return;
    if (key.event==BSP_BTN_LONG && key.button==BSP_BTN_UP) { voice_exit(); return; }
    if (voice_phase == V_EDIT) {
        size_t length = strlen(voice_reply);
        if (key.event == BSP_BTN_LONG && key.button == BSP_BTN_OK) {
            voice_phase = V_DRAFT; voice_page = 0;
        } else if (key.event == BSP_BTN_LONG && key.button == BSP_BTN_DOWN && length) {
            --length; while (length && ((unsigned char)voice_reply[length] & 0xC0) == 0x80) --length;
            voice_reply[length] = '\0';
        } else if (key.event == BSP_BTN_CLICK) {
            if (key.button == BSP_BTN_OK && length + 1 < sizeof(voice_reply)) {
                voice_reply[length] = voice_edit_alphabet[voice_edit_letter]; voice_reply[length + 1] = '\0';
            } else if (key.button == BSP_BTN_UP) voice_edit_letter = (voice_edit_letter + sizeof(voice_edit_alphabet) - 2) % (sizeof(voice_edit_alphabet) - 1);
            else if (key.button == BSP_BTN_DOWN) voice_edit_letter = (voice_edit_letter + 1) % (sizeof(voice_edit_alphabet) - 1);
        }
        voice_pages_dirty = true; voice_visible = OAC_TEXT_MAX; voice_render();
        return;
    }
    if (voice_phase == V_DRAFT) {
        if (key.event == BSP_BTN_LONG && key.button == BSP_BTN_DOWN) { voice_phase = V_EDIT; voice_render(); return; }
        if (key.event != BSP_BTN_CLICK) return;
        if (key.button == BSP_BTN_OK && voice_page + 1 >= voice_page_count) {
            if (!voice_reply[0] || (!voice_record_project.id[0] && !voice_record_session[0])) return;
            voice_phase = V_SEND; voice_started = lv_tick_get(); voice_render();
            octo_voice_agent_submit(voice_record_project.id[0] ? voice_record_project.id : NULL,
                voice_record_project.id[0] ? voice_record_project.revision : NULL,
                voice_record_session[0] ? voice_record_session : NULL, voice_reply);
        } else {
            if (key.button == BSP_BTN_UP && voice_page) --voice_page;
            else if ((key.button == BSP_BTN_DOWN || key.button == BSP_BTN_OK) && voice_page + 1 < voice_page_count) ++voice_page;
            voice_render();
        }
        return;
    }
    if (voice_phase == V_PROJECT_REPLY && key.event == BSP_BTN_CLICK && key.button == BSP_BTN_OK) {
        (void)octo_voice_agent_listen(); return;
    }
    if (voice_phase == V_PROJECT_REPLY && key.event == BSP_BTN_LONG && key.button == BSP_BTN_DOWN) {
        passport_speech_cancel(); return;
    }
    if (key.button==BSP_BTN_OK) {
        if (key.event == BSP_BTN_CLICK && voice_phase == V_READY && authenticated && voice_target_chosen && voice_target >= 0 && !agent_pending_live) {
            memset(&voice_record_project, 0, sizeof(voice_record_project)); voice_record_session[0] = '\0';
            if (voice_active_session[0]) copy_text(voice_record_session, voice_active_session, sizeof(voice_record_session));
            else if (voice_target < (int)agent_project_count) voice_record_project = agent_projects[voice_target];
            else {
                const unsigned index = (unsigned)voice_target - agent_project_count;
                if (index >= agent_session_count) return;
                copy_text(voice_record_session, agent_sessions[index].id, sizeof(voice_record_session));
            }
            voice_reply[0] = '\0'; voice_pages_dirty = true; voice_visible = OAC_TEXT_MAX;
            voice_phase = V_EDIT; voice_auto = false; voice_render(); return;
        }
        /* 提交失败且网络层还握着 pending：长按确定重发同一 request_id，不重新录音。 */
        if(key.event==BSP_BTN_LONG && voice_phase==V_FAILED && agent_pending_live) {
            voice_phase=V_SEND;voice_started=lv_tick_get();voice_render();
            octo_voice_agent_retry();
        }
        else if(key.event==BSP_BTN_LONG && voice_phase!=V_LISTEN) voice_begin();
        else if(key.event==BSP_BTN_CLICK && voice_phase==V_CHOICE) {
            octo_voice_confirm(voice_choice==0);
            voice_phase=V_ACTION;voice_started=lv_tick_get();voice_render();
        }
        else if(key.event==BSP_BTN_RELEASE) voice_finish();
    } else if(voice_phase==V_CHOICE && key.event==BSP_BTN_CLICK) {
        voice_choice=voice_choice?0:1;voice_render();
    } else if(key.event==BSP_BTN_CLICK &&
              (voice_phase==V_READY || voice_phase==V_FAILED || voice_phase==V_QUEUED) &&
              voice_target_total()>=1) {
        /* 空闲/失败/已排队态：上/下键循环切换提问目标（通用助手→项目→会话）。 */
        voice_target_cycle(key.button==BSP_BTN_DOWN ? 1 : -1);
        voice_render();
    } else if(voice_phase==V_REPLY || voice_phase==V_PROJECT_REPLY) {
        if(key.event==BSP_BTN_LONG && key.button==BSP_BTN_DOWN) {
            voice_auto=true;voice_page_started=lv_tick_get();
        } else if(key.event==BSP_BTN_CLICK) {
            voice_auto=false;
            if(key.button==BSP_BTN_UP && voice_page) --voice_page;
            if(key.button==BSP_BTN_DOWN && voice_page+1<voice_page_count) ++voice_page;
            voice_visible=OAC_TEXT_MAX;voice_page_started=lv_tick_get();
        }
        voice_render();
    }
}

static void voice_tick(void)
{
    uint32_t now=lv_tick_get(),age=now-voice_started;
    if(voice_phase==V_LISTEN || voice_waiting()) last_input_tick=now;
    if(voice_phase==V_LISTEN && age>=180000) voice_finish();
    else if(voice_waiting() && age>=90000) { octo_voice_cancel(); voice_fail("等待网关结果超时，请重试。"); }
    else if(voice_phase==V_SHORT && age>=2200) { voice_phase=V_READY;voice_render(); }
    /* 已排队的项目问题：页面开着时每 4 秒轮询一次终态；离开页面停止，请求在网关侧继续。 */
    if ((voice_phase==V_QUEUED || voice_phase==V_PROJECT_REPLY) && !agent_poll_done && now-agent_poll_tick>=4000) {
        agent_poll_tick=now;
        octo_voice_agent_queue();
    }
    if(voice_phase==V_REPLY && !idle_stage) {
        uint32_t reading=now-voice_page_started;
        if(voice_auto && voice_page+1<voice_page_count && reading>=8500) {
            ++voice_page;voice_page_started=now;voice_visible=0;reading=0;last_input_tick=now;
        }
        unsigned visible=reading/45;
        if(visible>OAC_TEXT_MAX) visible=OAC_TEXT_MAX;
        if(voice_visible<visible) {voice_visible=visible;voice_render();}
    }
    if(!idle_stage && (voice_phase==V_LISTEN || voice_waiting()) && now-voice_frame>=80) {
        int measured=octo_sound_mic_level();
        if(voice_phase==V_LISTEN) {
            if(measured==-2 && voice_volume!=-2){voice_volume=-2;voice_render();}
            else if(measured>=0) {
                int visible=(int)(sqrtf((float)measured/100.0f)*180.0f);
                visible=LV_MIN(100,visible);
                voice_volume=(LV_MAX(voice_volume,0)*2+visible*3)/5;
            }
            lv_label_set_text_fmt(voice_note,"%lu / 180 秒",(unsigned long)(age/1000));
        }
        voice_frame=now;lv_obj_invalidate(voice_wave);
    }
}

static void voice_draw(lv_event_t *event)
{
    if(idle_stage) return;
    if(voice_phase!=V_LISTEN&&!voice_waiting())return;
    lv_area_t a;lv_obj_get_coords(lv_event_get_target(event),&a);
    lv_layer_t *layer=lv_event_get_layer(event);
    int phase=(lv_tick_get()%2400)*360/2400,level=LV_MAX(0,voice_volume);
    if(voice_phase==V_LISTEN){
        /* Derive the center from the active skin's drawing surface. */
        lv_draw_rect_dsc_t r;lv_draw_rect_dsc_init(&r);r.radius=cfg.skin==2?0:2;
        r.bg_color=lv_color_hex(0xD99576);
        level=LV_MIN(level,100);
        for(int i=0;i<13;++i){
            int envelope=7-abs(i-6),h=3+level*envelope*60/700,cy=(a.y1+a.y2)/2;
            lv_area_t bar={a.x1+22+i*12,cy-h/2,a.x1+26+i*12,cy+h/2};
            lv_draw_rect(layer,&r,&bar);
        }
    }else if(cfg.skin){
        for(int i=0;i<3;++i)skin_dot(layer,a.x1+72+i*20,a.y1+16,cfg.skin==1?8:6,
            ((lv_tick_get()/300)%3)==(unsigned)i?theme->accent:theme->arc_track);
    }else if(!cfg.skin){
        for(int i=0;i<3;++i){lv_draw_arc_dsc_t arc;lv_draw_arc_dsc_init(&arc);
            arc.center.x=(a.x1+a.x2)/2;arc.center.y=(a.y1+a.y2)/2;
            arc.radius=4+i*4;arc.width=1;
            arc.color=lv_color_hex(theme->wave_listen);arc.opa=220-i*55;
            arc.start_angle=voice_phase!=V_LISTEN?phase:0;arc.end_angle=arc.start_angle+(voice_phase!=V_LISTEN?95:360);
            lv_draw_arc(layer,&arc);}
    }
}

static void settings_key(passport_key_t key)
{
    if (key.event == BSP_BTN_LONG) {
        if (page == PAGES) {
            /* 「页面」里长按上/下 = 该页在导航中上移/下移一位。 */
            if (key.button != BSP_BTN_UP && key.button != BSP_BTN_DOWN) return;
            uint8_t order[PAGE_DEF_COUNT];
            const size_t n = pages_effective(order);
            if (pages_row < n) {
                page_move_id(order[pages_row], key.button == BSP_BTN_UP ? -1 : 1);
                if (key.button == BSP_BTN_UP && pages_row) --pages_row;
                else if (key.button == BSP_BTN_DOWN && pages_row + 1 < n) ++pages_row;
            }
            return;
        }
        if (key.button != BSP_BTN_UP) return;
        page = (page == SETTINGS) ? page_coerce(BADGE) : SETTINGS;
        return;
    }
    if (key.event != BSP_BTN_CLICK) return;
    if (page == SETTINGS) {
        if (key.button == BSP_BTN_UP) {
            if (settings_row == 0) page = page_next(SETTINGS, -1); else --settings_row;
        } else if (key.button == BSP_BTN_DOWN) {
            if (settings_row == 5) page = page_next(SETTINGS, 1); else ++settings_row;
        } else if (key.button == BSP_BTN_OK) {
            if (settings_row == 0) {
                cfg.skin = (cfg.skin + 1) % 3;
                theme_apply();
                cfg_save();
                motion_page = -1;
                ESP_LOGI("passport_ui", "skin=%s", skin_names[cfg.skin]);
            } else if (settings_row == 1) {
                cfg.sleep = (cfg.sleep + 1) % 4;
                cfg_save();
                last_input_tick = lv_tick_get();
                ESP_LOGI("passport_ui", "sleep tier=%s", sleep_names[cfg.sleep]);
            } else if (settings_row == 2) {
                cfg.music = !cfg.music;
                cfg_save();
                if (cfg.music) octo_sound_play();
                else { wake_sound_pending = false; music_idle_armed = false; octo_sound_stop(); }
                ESP_LOGI("passport_ui", "wake music=%u", cfg.music);
            } else if (settings_row == 3) {
                page = PAGES; pages_row = 0;
            } else {
                page = settings_row==4?ABOUT_DEVICE:ABOUT_DEV; qr_index=0;
            }
        }
    } else if (page == PAGES) {
        uint8_t order[PAGE_DEF_COUNT];
        const size_t n = pages_effective(order);
        if (key.button == BSP_BTN_UP) {
            if (pages_row == 0) { page = SETTINGS; settings_row = 3; } else --pages_row;
        } else if (key.button == BSP_BTN_DOWN) {
            if (pages_row + 1 >= n) { page = SETTINGS; settings_row = 3; } else ++pages_row;
        } else if (key.button == BSP_BTN_OK && pages_row < n) {
            page_toggle_hidden(order[pages_row]);
            page = page_coerce(page);
        }
    } else if (page == ABOUT) {
        if (key.button == BSP_BTN_UP) about_row = (about_row + 1) % 2;
        else if (key.button == BSP_BTN_DOWN) about_row = (about_row + 1) % 2;
        else if (key.button == BSP_BTN_OK) page = about_row ? ABOUT_DEV : ABOUT_DEVICE;
    } else if (page == ABOUT_DEVICE) {
        page = SETTINGS;
    } else if (page == ABOUT_DEV) {
        page = SETTINGS;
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

static void enter_voice_home(void)
{
    passport_speech_set_ui_muted(true);
    focus_home_entered = true; page = VOICE; voice_return_page = BADGE;
    voice_phase = V_READY; voice_target_chosen = false;
    octo_voice_agent_catalog(); octo_voice_request_status();
}

/* Bounded local navigation shares the existing UI tick. No extra task/stack
 * competes with the C3's TLS headroom, and no command can grant or send. */
static void local_views_tick(void){
#ifdef ESP_PLATFORM
    static char line[40];static unsigned used;
    for(unsigned i=0;i<32&&usb_serial_jtag_ll_rxfifo_data_available();i++){
        uint8_t byte;if(usb_serial_jtag_ll_read_rxfifo(&byte,1)!=1)break;
        if(byte=='\n'||byte=='\r'){
            line[used]=0;used=0;page_t next=PAIR;
            if(!strcmp(line,"octo view personal"))next=PERSONAL;
            else if(!strcmp(line,"octo view attention"))next=ITEMS;
            else if(!strcmp(line,"octo view usage"))next=QUOTA;
            else if(!strcmp(line,"octo view voice"))next=VOICE;
            if(next!=PAIR&&authenticated&&voice_phase!=V_LISTEN&&!voice_waiting()&&!pending_action.active){
                page=next;wake_from_idle();last_input_tick=lv_tick_get();render_pending=true;
                if(next==PERSONAL){personal_poll=lv_tick_get();handler(OCTO_UI_ACTION_PERSONAL_REFRESH,NULL,NULL);}
                ESP_LOGI("passport","local view=%u",(unsigned)next);
            }
        }else if(used+1<sizeof(line))line[used++]=(char)byte;else used=0;
    }
#endif
}
static void tick(lv_timer_t *timer)
{
    (void)timer;
    local_views_tick();
    if (page == VOICE) voice_tick();
    if(personal.count){
        bool expired=lv_tick_get()-personal_fetched>=12000;
        for(unsigned i=0;i<personal.count;i++)if(personal.cases[i].expires_at<=time(NULL)*1000.0)expired=true;
        if(expired){memset(&personal,0,sizeof(personal));render_pending=true;}
    }
    if(page==PERSONAL&&authenticated&&lv_tick_get()-personal_poll>=5000){personal_poll=lv_tick_get();handler(OCTO_UI_ACTION_PERSONAL_REFRESH,NULL,NULL);}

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
            arm_wake_music();
            continue;
        }
        if(key.event==BSP_BTN_CLICK||key.event==BSP_BTN_LONG)action_open_id[0]=0;
        if(page==PERSONAL&&key.event==BSP_BTN_CLICK&&key.button==BSP_BTN_OK){atomic_store(&personal_offset,(atomic_load(&personal_offset)+1)%(personal.total?personal.total:1));personal.count=0;personal.authorized=false;lv_obj_scroll_to_y(body_area,0,LV_ANIM_OFF);personal_poll=lv_tick_get();handler(OCTO_UI_ACTION_PERSONAL_REFRESH,NULL,NULL);render_pending=true;continue;}
        if(page==PERSONAL&&key.button==BSP_BTN_DOWN&&(key.event==BSP_BTN_LONG||key.event==BSP_BTN_DOUBLE)){lv_obj_scroll_by(body_area,0,key.event==BSP_BTN_LONG?-140:140,LV_ANIM_OFF);continue;}
        if(page==PERSONAL&&key.event==BSP_BTN_CLICK&&key.button!=BSP_BTN_OK){page=page_next(PERSONAL,key.button==BSP_BTN_UP?-1:1);render_pending=true;continue;}
        if(page==PERSONAL&&key.event==BSP_BTN_LONG&&key.button==BSP_BTN_UP){page=BADGE;render_pending=true;continue;}
        if(page==VOICE&&voice_phase==V_READY&&key.event==BSP_BTN_LONG&&key.button==BSP_BTN_DOWN){page=PERSONAL;personal_poll=lv_tick_get();handler(OCTO_UI_ACTION_PERSONAL_REFRESH,NULL,NULL);render_pending=true;continue;}
        if(page==VOICE&&voice_phase==V_READY&&key.event==BSP_BTN_LONG&&key.button==BSP_BTN_UP){voice_exit();page=ITEMS;render_pending=true;continue;}
        if (page == VOICE) { if (!reveal_active) set_backlight(65); voice_key(key); continue; }
        if ((page==ABOUT_DEV||page==ABOUT_DEVICE) && key.event!=BSP_BTN_PRESS) {page=SETTINGS;render();continue;}
        if (key.button == BSP_BTN_OK && key.event == BSP_BTN_LONG) {
            /* 进语音页顺带拉项目/会话目录：异步 HTTP，不阻塞随后开始的录音。 */
            octo_voice_agent_catalog();
            voice_return_page=page;page = VOICE; voice_key(key); render(); continue;
        }
        if(page==HISTORY) {
            if((key.button==BSP_BTN_OK && key.event==BSP_BTN_CLICK) || (key.button==BSP_BTN_UP && key.event==BSP_BTN_LONG)) {page=page_coerce(ITEMS);render_pending=true;}
            else if(key.event==BSP_BTN_CLICK){history_index=(history_index+(key.button==BSP_BTN_DOWN?1:2))%3;render_pending=true;}
            continue;
        }
        if(page==ITEMS && ((key.button==BSP_BTN_OK && key.event==BSP_BTN_CLICK && !count) || (key.button==BSP_BTN_DOWN && key.event==BSP_BTN_LONG))) {
            history_index=0;page=HISTORY;render_pending=true;continue;
        }
        if (key.event == BSP_BTN_DOUBLE && key.button == BSP_BTN_OK) {
            wake_sound_pending = false;
            music_idle_armed = false;
            octo_sound_stop();
            if(page==ITEMS&&count&&!pending_action.active){
                strlcpy(action_open_id,items[selected].id,sizeof(action_open_id));
                handler(OCTO_UI_ACTION_OPEN,action_open_id,NULL);
            }
            else if(page==DETAIL && !detail_truncated && !pending_action.active){page=ACTIONS;action_index=0;render_pending=true;}
            else if(page==ACTIONS){page=DETAIL;render_pending=true;}
        } else if (music_idle_armed) {
            music_idle_baseline = octo_sound_completed();
            final_replay_started = false;
        }
        if (!reveal_active) set_backlight(65);
        if (key.event == BSP_BTN_PRESS || key.event == BSP_BTN_DOUBLE) continue;
        if (page == PAIR) {
            if (key.event == BSP_BTN_CLICK && key.button == BSP_BTN_UP && pair_state == PAIR_WAITING) {
                pair_state = PAIR_CANCELLING; pair_cancel_error = false;
                handler(OCTO_UI_ACTION_PAIR_CANCEL, NULL, NULL);
            } else if (key.event == BSP_BTN_CLICK && key.button == BSP_BTN_OK && pair_state == PAIR_CANCELLED) {
                pair_state = PAIR_WAITING; pair_has_code = false; pair_cancel_error = false; pair_retry_error = false;
                handler(OCTO_UI_ACTION_PAIR_RETRY, NULL, NULL);
            } else if (key.event == BSP_BTN_CLICK && key.button == BSP_BTN_OK && pair_state == PAIR_SUCCESS) {
                pair_state = PAIR_WAITING; handler(OCTO_UI_ACTION_PAIR_ACK, NULL, NULL); enter_voice_home();
            }
            render(); wait_tick(NULL); continue;
        }
        notice = NOTICE_NONE;
        if (page == CONSUMPTION && key.event == BSP_BTN_CLICK) {
            if (key.button == BSP_BTN_OK) { consumption_widget.day=-1; consumption_mode=(consumption_mode+1)%(consumption.count+1); }
            else if (key.button == BSP_BTN_UP) page=page_next(CONSUMPTION,-1);
            else if (key.button == BSP_BTN_DOWN) {page=page_next(CONSUMPTION,1);settings_row=0;}
            render();continue;
        }
        if (page == SETTINGS || page == PAGES || page == ABOUT || page == ABOUT_DEVICE || page == ABOUT_DEV) {
            settings_key(key);
            render();
            wait_tick(NULL);
            continue;
        }
        if (key.event == BSP_BTN_LONG) {
            if(key.button==BSP_BTN_UP){
                if(page==DETAIL)page=page_coerce(ITEMS);
                else if(page==ACTIONS)page=DETAIL;
                else if(page==CONFIRM)page=ACTIONS;
                else if(page==QUOTA_DETAIL)page=page_coerce(QUOTA);
                else if(page==QUOTA||page==ITEMS||page==CONSUMPTION)page=page_coerce(BADGE);
                render();wait_tick(NULL);
            }else if(page==DETAIL&&key.button==BSP_BTN_DOWN){
                lv_obj_scroll_by(body_area,0,-140,cfg.skin==2?LV_ANIM_OFF:LV_ANIM_ON);
            }
            continue;
        } else if (key.button == BSP_BTN_OK) {
            if (page == QUOTA && quota.account_count && quota.sampler_configured) {
                window_index = overview_window(&quota.accounts[account_index]); page = QUOTA_DETAIL;
            } else if (page == QUOTA_DETAIL || page == BADGE) {if(page==BADGE)account_index=0;page = page_coerce(QUOTA);}
            else if (page == ITEMS && count) {
                handler(OCTO_UI_ACTION_OPEN, items[selected].id, NULL);
                continue;
            } else if (page == DETAIL) page = page_coerce(ITEMS);
            else if (page == ACTIONS) {page = action_index == 3 ? DETAIL : CONFIRM;confirm_accept=true;}
            else if(page==CONFIRM&&cfg.skin==1&&!confirm_accept){page=ACTIONS;}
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
            if (page == CONFIRM) {if(cfg.skin==1)confirm_accept=!confirm_accept;else page = ACTIONS;}
            else if (page == ACTIONS) action_index = (action_index + (next ? 1 : 3)) % 4;
            else if (page == BADGE) {page=page_next(BADGE,next?1:-1);account_index=0;settings_row=0;}
            else if (page == QUOTA) {
                if(next&&quota.sampler_configured&&account_index+1<quota.account_count)++account_index;
                else if(!next&&account_index)--account_index;
                else page=page_next(QUOTA,next?1:-1);
            }
            else if(page==ITEMS){
                if(next&&selected+1<count)++selected;
                else if(!next&&selected)--selected;
                else if(next){page=page_next(ITEMS,1);if(page==CONSUMPTION)consumption_widget.day=6;}else {page=page_next(ITEMS,-1);account_index=0;}
            }
            else if(page==DETAIL){
                lv_obj_scroll_by(body_area,0,next?-40:40,cfg.skin==2?LV_ANIM_OFF:LV_ANIM_ON);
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
    cfg_load();
    page = page_coerce(page);
    handler = cb; keys = xQueueCreate(8, sizeof(passport_key_t));
    if (!keys) return ESP_ERR_NO_MEM;
    ESP_RETURN_ON_ERROR(bsp_display_init(), "passport", "display");
    if (!bsp_lvgl_init()) return ESP_FAIL;
    if (!bsp_lvgl_lock(-1)) return ESP_FAIL;
    lv_display_add_event_cb(lv_display_get_default(), refresh_ready, LV_EVENT_REFR_READY, NULL);
    lv_obj_t *screen = lv_screen_active();
    lv_obj_set_style_bg_color(screen, lv_color_hex(0x262321), 0);
    lv_obj_set_style_text_color(screen, lv_color_hex(0xF0EDE8), 0);
    lv_obj_set_style_text_font(screen, &lv_font_passport_16, 0);
    title_label = label(screen, 18, 20, 204);
    lv_obj_set_style_text_color(title_label, lv_color_hex(0xF0EDE8), 0);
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
    /* 行距 32 让 6 行（设置含「页面」行）刚好落在 body_area 高度内。 */
    for (int i = 0; i < 6; ++i) {
        menu_rows[i] = label(body_area, 0, i * 32, 204);
        lv_obj_set_height(menu_rows[i], 30);
        lv_obj_set_style_pad_all(menu_rows[i], 6, 0);
        lv_obj_set_style_radius(menu_rows[i], 5, 0);
        lv_obj_set_style_pad_left(menu_rows[i], 12, 0);
        lv_obj_set_style_border_side(menu_rows[i], LV_BORDER_SIDE_LEFT, 0);
        lv_obj_set_style_border_color(menu_rows[i], lv_color_hex(0x80BAC7), 0);
        lv_obj_set_style_bg_opa(menu_rows[i], LV_OPA_COVER, 0);
        lv_label_set_text(menu_rows[i], i<4?actions[i]:"");
    }
    for (int i = 0; i < 6; ++i) {
        set_val[i] = label(body_area, 104, i * 32, 100);
        lv_obj_set_style_text_align(set_val[i], LV_TEXT_ALIGN_RIGHT, 0);
        lv_obj_set_style_text_font(set_val[i], &lv_font_passport_small, 0);
        lv_obj_set_style_pad_top(set_val[i], 8, 0);
        lv_obj_set_height(set_val[i], 30);
        lv_label_set_long_mode(set_val[i], LV_LABEL_LONG_CLIP);
        lv_obj_add_flag(set_val[i], LV_OBJ_FLAG_HIDDEN);
    }
    hint_label = label(screen, 18, 276, 204);
    lv_obj_set_style_text_font(hint_label, &lv_font_passport_small, 0);
    lv_obj_set_style_text_line_space(hint_label, 3, 0);
    lv_obj_set_style_text_color(hint_label, lv_color_hex(0x7E91A7), 0);
    overview = lv_obj_create(screen);
    lv_obj_remove_style_all(overview);
    lv_obj_set_size(overview, 240, 320);
    lv_obj_remove_flag(overview, LV_OBJ_FLAG_SCROLLABLE);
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
    core_caption = label(overview, 80, 139, 80);
    lv_label_set_long_mode(core_caption,LV_LABEL_LONG_DOT);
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
    portrait = lv_image_create(badge);
    lv_image_set_src(portrait, &passport_badge_image);
    badge_name = label(badge, 18, 251, 204);
    lv_obj_set_style_text_font(badge_name, &lv_font_montserrat_20, 0);
    lv_obj_set_style_text_color(badge_name, lv_color_hex(0xEAF7FF), 0);
    lv_obj_set_style_text_align(badge_name, LV_TEXT_ALIGN_LEFT, 0);
    lv_label_set_text(badge_name, "WangYixiao");
    lv_label_set_long_mode(badge_name, LV_LABEL_LONG_CLIP);
    badge_clock = label(badge, 16, 12, 135);
    lv_obj_set_style_text_font(badge_clock, &lv_font_montserrat_32, 0);
    lv_obj_set_style_text_color(badge_clock, lv_color_hex(0xCFD9E7), 0);
    badge_date = label(badge, 18, 49, 150);
    lv_obj_set_style_text_color(badge_date, lv_color_hex(0xA7B4C7), 0);
    signature = label(badge, 18, 276, 204);
    lv_obj_set_style_text_font(signature, &lv_font_passport_small, 0);
    lv_obj_set_style_text_color(signature, lv_color_hex(0x73839B), 0);
    lv_label_set_text(signature, "Personal AI Passport");
    voice_hint = label(badge, 83, 299, 96);
    lv_obj_set_style_text_font(voice_hint, &lv_font_passport_small, 0);
    lv_obj_set_style_text_color(voice_hint, lv_color_hex(0xC5D2E4), 0);
    lv_label_set_text(voice_hint, "长按说话");
    for (int i = 0; i < 5; ++i) {
        lv_obj_t *bar = badge_bars[i] = lv_obj_create(badge);
        lv_obj_remove_style_all(bar);
        int height = 4 + (2 - LV_ABS(i - 2)) * 4;
        lv_obj_set_pos(bar, 61 + i * 4, 307 - height / 2);
        lv_obj_set_size(bar, 2, height);
        lv_obj_set_style_radius(bar, 1, 0);
        lv_obj_set_style_bg_color(bar, lv_color_hex(0xA8B9F0), 0);
        lv_obj_set_style_bg_opa(bar, 220, 0);
    }
    badge_next = label(badge, 211, 297, 14);
    lv_obj_set_style_text_font(badge_next, &lv_font_montserrat_20, 0);
    lv_obj_set_style_text_color(badge_next, lv_color_hex(0xB7C9DD), 0);
    lv_label_set_text(badge_next, ">");
    battery_shell = lv_obj_create(badge);
    lv_obj_remove_style_all(battery_shell);
    lv_obj_remove_flag(battery_shell, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_pos(battery_shell, 167, 25); lv_obj_set_size(battery_shell, 18, 11);
    lv_obj_set_style_border_width(battery_shell, 1, 0);
    lv_obj_set_style_radius(battery_shell, 2, 0);
    battery_fill = lv_obj_create(battery_shell);
    lv_obj_remove_style_all(battery_fill);
    lv_obj_set_pos(battery_fill, 2, 2); lv_obj_set_size(battery_fill, 14, 7);
    lv_obj_set_style_bg_opa(battery_fill, 170, 0);
    lv_obj_set_style_radius(battery_fill, 1, 0);
    battery_label = label(badge, 192, 22, 34);
    lv_obj_set_style_text_font(battery_label, &lv_font_passport_small, 0);
    lv_obj_set_style_text_align(battery_label, LV_TEXT_ALIGN_CENTER, 0);
    battery_tip = lv_obj_create(badge);
    lv_obj_remove_style_all(battery_tip);
    lv_obj_set_pos(battery_tip, 185, 28); lv_obj_set_size(battery_tip, 2, 4);
    lv_obj_set_style_bg_opa(battery_tip, LV_OPA_COVER, 0);
    badge_connection = lv_obj_create(badge);
    lv_obj_remove_style_all(badge_connection);
    lv_obj_set_pos(badge_connection, 18, 305); lv_obj_set_size(badge_connection, 4, 4);
    lv_obj_set_style_radius(badge_connection, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(badge_connection, LV_OPA_COVER, 0);
    wait_panel = lv_obj_create(screen);
    lv_obj_remove_style_all(wait_panel);
    lv_obj_remove_flag(wait_panel, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_bg_color(wait_panel, lv_color_hex(0x262321), 0);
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
    lv_obj_set_style_text_color(wait_text, lv_color_hex(0xF0EDE8), 0);
    lv_obj_add_flag(wait_panel, LV_OBJ_FLAG_HIDDEN);
    voice_root=lv_obj_create(screen);lv_obj_remove_style_all(voice_root);
    lv_obj_set_size(voice_root,240,320);lv_obj_set_style_bg_color(voice_root,lv_color_hex(0x262321),0);
    lv_obj_set_style_bg_opa(voice_root,LV_OPA_COVER,0);lv_obj_remove_flag(voice_root,LV_OBJ_FLAG_SCROLLABLE);
    voice_title=label(voice_root,18,20,204);
    lv_obj_set_style_text_font(voice_title,&lv_font_passport_16,0);
    voice_note=label(voice_root,18,47,204);lv_obj_set_style_text_font(voice_note,&lv_font_passport_small,0);
    lv_obj_set_style_text_color(voice_note,lv_color_hex(0xADA7A0),0);
    voice_wave=lv_obj_create(voice_root);lv_obj_remove_style_all(voice_wave);
    lv_obj_set_pos(voice_wave,22,72);lv_obj_set_size(voice_wave,196,32);
    lv_obj_remove_flag(voice_wave,LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(voice_wave,voice_draw,LV_EVENT_DRAW_MAIN,NULL);
    voice_body=label(voice_root,18,119,204);lv_obj_set_style_text_font(voice_body,&lv_font_passport_16,0);
    lv_obj_set_style_text_color(voice_body,lv_color_hex(0xDDE7ED),0);
    voice_footer=label(voice_root,18,279,204);lv_obj_set_style_text_font(voice_footer,&lv_font_passport_small,0);
    lv_obj_set_style_text_color(voice_footer,lv_color_hex(0x8397A5),0);
    lv_obj_add_flag(voice_root,LV_OBJ_FLAG_HIDDEN);
    dev_root = lv_obj_create(screen);
    lv_obj_remove_style_all(dev_root);
    lv_obj_set_size(dev_root, 240, 320);
    lv_obj_set_style_bg_opa(dev_root, LV_OPA_COVER, 0);
    lv_obj_remove_flag(dev_root, LV_OBJ_FLAG_SCROLLABLE);
    dev_name_l = label(dev_root, 0, 10, 240);
    lv_obj_set_style_text_align(dev_name_l, LV_TEXT_ALIGN_CENTER, 0);
    lv_label_set_text(dev_name_l, "WangYixiao");
    dev_sub_l = label(dev_root, 0, 32, 240);
    lv_obj_set_style_text_font(dev_sub_l, &lv_font_passport_small, 0);
    lv_obj_set_style_text_align(dev_sub_l, LV_TEXT_ALIGN_CENTER, 0);
    lv_label_set_text(dev_sub_l, "@octoooo");
    dev_intro_l = label(dev_root, 12, 48, 216);
    lv_obj_set_style_text_font(dev_intro_l, &lv_font_passport_small, 0);
    lv_obj_set_style_text_align(dev_intro_l, LV_TEXT_ALIGN_CENTER, 0);
    lv_label_set_text(dev_intro_l, "独立开发者 · Personal AI Passport 与 Anyvia 网关的作者。喜欢把 AI 装进看得见摸得着的设备里。");
    dev_qr_label = label(dev_root, 0, 100, 240);
    lv_obj_set_style_text_font(dev_qr_label, &lv_font_passport_small, 0);
    lv_obj_set_style_text_align(dev_qr_label, LV_TEXT_ALIGN_CENTER, 0);
    dev_qr_card = lv_obj_create(dev_root);
    lv_obj_remove_style_all(dev_qr_card);
    lv_obj_set_pos(dev_qr_card, 52, 118);
    lv_obj_set_size(dev_qr_card, 136, 136);
    lv_obj_set_style_bg_color(dev_qr_card, lv_color_hex(0xFFFFFF), 0);
    lv_obj_set_style_bg_opa(dev_qr_card, LV_OPA_COVER, 0);
    lv_obj_set_style_border_width(dev_qr_card, 1, 0);
    lv_obj_remove_flag(dev_qr_card, LV_OBJ_FLAG_SCROLLABLE);
    dev_qr_img = lv_image_create(dev_qr_card);
    lv_image_set_src(dev_qr_img, qr_images[0]);
    lv_obj_set_pos(dev_qr_img, 4, 4);
    dev_links = label(dev_root, 0, 258, 240);
    lv_obj_set_style_text_font(dev_links, &lv_font_passport_small, 0);
    lv_obj_set_style_text_align(dev_links, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_text_line_space(dev_links, 3, 0);
    lv_label_set_text(dev_links, "GitHub · github.com/Octo-o-o-o\n官网 · www.octoooo.com");
    dev_hint = label(dev_root, 0, 294, 240);
    lv_obj_set_style_text_font(dev_hint, &lv_font_passport_small, 0);
    lv_obj_set_style_text_align(dev_hint, LV_TEXT_ALIGN_CENTER, 0);
    lv_label_set_text(dev_hint, "确定切换 · 长按上返回");
    lv_obj_add_flag(dev_root, LV_OBJ_FLAG_HIDDEN);
    octo_glance_widget_create(&consumption_widget,screen,204,248,&lv_font_passport_small,&lv_font_montserrat_32);
    consumption_widget.on_pick = passport_glance_pick;
    lv_obj_set_pos(consumption_widget.root,18,20);
    skin_create();
    theme_apply();
    last_input_tick = startup_tick = lv_tick_get();
    render(); lv_timer_create(tick, 50, NULL); lv_timer_create(clock_tick, 1000, NULL);
    lv_refr_now(NULL);
    reveal_start(1800);
    arm_wake_music();
    bsp_lvgl_unlock();
    ESP_RETURN_ON_ERROR(bsp_button_init(on_key, NULL), "passport", "buttons");
    ESP_LOGI("passport", "display ready 240x320; buttons ready");
    return ESP_OK;
}

void octo_ui_invalidate_projection(void)
{
    if (!bsp_lvgl_lock(-1)) return;
    passport_speech_cancel();
    authenticated = online = false;
    passport_speech_set_ui_muted(true);
    voice_target_chosen = false; voice_target = -1;
    agent_project_count = agent_session_count = 0;
    memset(agent_projects, 0, sizeof(agent_projects)); memset(agent_sessions, 0, sizeof(agent_sessions));
    memset(&voice_record_project, 0, sizeof(voice_record_project));
    voice_record_session[0] = voice_active_session[0] = voice_reply[0] = voice_transcript[0] = 0;
    voice_pages_dirty = true; agent_poll_done = true;
    agent_pending_live = octo_voice_agent_pending();
    voice_phase = agent_pending_live ? V_FAILED : V_READY;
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
        memset(&personal,0,sizeof(personal));
        if (pending_action.active) pending_action.uncertain = true;
        if (page == PAIR && pair_state == PAIR_SUCCESS) { pair_state = PAIR_WAITING; pair_has_code = false; }
    }
    if (!strcmp(s, "已安全连接")) {
        authenticated = true;
        if (!focus_home_entered && page != PAIR) enter_voice_home();
    }
    render_pending = true; bsp_lvgl_unlock();
    ESP_LOGI("passport", "status: %s", s);
}
void octo_ui_personal_update(const octo_summary_t *snapshot)
{
    if(!bsp_lvgl_lock(-1))return;
    if(snapshot->offset!=atomic_load(&personal_offset)){bsp_lvgl_unlock();return;}
    personal=*snapshot;personal_fetched=lv_tick_get();
    if(personal.total&&personal.offset>=personal.total){atomic_store(&personal_offset,0);personal_poll=0;}
    ESP_LOGI("passport","personal summary authorized=%u count=%u revision=%lu",personal.authorized,personal.count,personal.count?(unsigned long)personal.cases[0].revision:0);
    if(page==PERSONAL)render_pending=true;
    bsp_lvgl_unlock();
}
static void local_view(page_t next){
    if(!bsp_lvgl_lock(-1))return;
    if(authenticated&&voice_phase!=V_LISTEN&&!voice_waiting()&&!pending_action.active){
        page=next;wake_from_idle();last_input_tick=lv_tick_get();render_pending=true;
        if(next==PERSONAL){personal_poll=lv_tick_get();handler(OCTO_UI_ACTION_PERSONAL_REFRESH,NULL,NULL);}
        ESP_LOGI("passport","local view=%u",(unsigned)next);
    }
    bsp_lvgl_unlock();
}
void octo_ui_open_personal(void){local_view(PERSONAL);}
void octo_ui_open_attention(void){local_view(ITEMS);}
void octo_ui_open_usage(void){local_view(QUOTA);}
void octo_ui_open_voice(void){local_view(VOICE);}
void octo_ui_show_pairing(const char *code, const char *expiry)
{
    bsp_lvgl_lock(-1);
    if(page==PAIR && pair_state==PAIR_CANCELLING){bsp_lvgl_unlock();return;}
    strlcpy(pair_code, code, sizeof(pair_code)); strlcpy(expires, expiry, sizeof(expires));
    pair_state = PAIR_WAITING; pair_has_code = true; pair_cancel_error = false;
    page = PAIR; render_pending = true; bsp_lvgl_unlock();
    ESP_LOGI("passport", "pairing required; code displayed on device");
}
void octo_ui_pairing_cancelled(bool approval_saved)
{
    if(!bsp_lvgl_lock(-1))return;
    pair_state=PAIR_CANCELLED;pair_approval_saved=approval_saved;pair_retry_error=false;page=PAIR;render_pending=true;
    bsp_lvgl_unlock();
}
void octo_ui_pairing_cancel_failed(void)
{
    if(!bsp_lvgl_lock(-1))return;
    pair_state=PAIR_WAITING;pair_cancel_error=true;page=PAIR;render_pending=true;
    bsp_lvgl_unlock();
}
void octo_ui_pairing_retry_failed(void)
{
    if(!bsp_lvgl_lock(-1))return;
    pair_state=PAIR_CANCELLED;pair_retry_error=true;page=PAIR;render_pending=true;
    bsp_lvgl_unlock();
}
void octo_ui_pairing_success(void)
{
    if(!bsp_lvgl_lock(-1))return;
    if(page==PAIR && (pair_state==PAIR_CANCELLING || pair_state==PAIR_CANCELLED)){bsp_lvgl_unlock();return;}
    pair_state=PAIR_SUCCESS;page=PAIR;render_pending=true;
    bsp_lvgl_unlock();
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
        strlcpy(items[i].created_at,list[i].created_at,sizeof(items[i].created_at));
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
    bool actions_requested=page==ITEMS&&!strcmp(action_open_id,id)&&!detail_truncated&&!pending_action.active;
    action_open_id[0]=0;
    page = actions_requested?ACTIONS:DETAIL;if(actions_requested)action_index=0;
    render_pending = true; bsp_lvgl_unlock();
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
{ (void)event; (void)text; }

/* 网络任务在自身锁内调用：只拷贝状态并置刷新标志，排版留给 LVGL 定时器。 */
void octo_ui_assistant_event(const oac_event_t *event, const oac_status_t *status)
{
    if (!event || !status || !bsp_lvgl_lock(-1)) return;
    const bool refresh_hint = voice_status.received != status->received || voice_status.stt_configured != status->stt_configured ||
                              voice_status.supported != status->supported || voice_status.voice_input != status->voice_input;
    voice_status = *status;
    if (page == VOICE && event->kind != OAC_EVENT_STATUS && event->kind != OAC_EVENT_NONE) {
        const uint32_t now = lv_tick_get();
        switch (event->kind) {
        case OAC_EVENT_ACCEPTED:
            if (voice_phase == V_UPLOAD || voice_phase == V_LISTEN) voice_phase = V_RECOGNIZE;
            break;
        case OAC_EVENT_RECOGNIZED:
            copy_text(voice_transcript, event->text, sizeof(voice_transcript));
            voice_phase = V_THINK;
            break;
        case OAC_EVENT_REPLY:
        case OAC_EVENT_ACTION_RESULT:
            copy_text(voice_reply, event->text[0] ? event->text : "网关返回了空回复。", sizeof(voice_reply));
            voice_result_page = event->kind == OAC_EVENT_ACTION_RESULT;
            voice_pages_dirty = true; voice_page = 0; voice_visible = 0; voice_auto = true;
            voice_page_started = now; voice_phase = V_REPLY;
            break;
        case OAC_EVENT_CONFIRM:
            copy_text(voice_reply, event->text, sizeof(voice_reply));
            for (int i = 0; i < 2; ++i) copy_text(voice_options[i], event->options[i], sizeof(voice_options[i]));
            voice_choice = 1; /* 默认停在“取消”，必须主动选择确认 */
            voice_phase = V_CHOICE;
            break;
        case OAC_EVENT_TRANSCRIBED:
            if (voice_phase != V_UPLOAD && voice_phase != V_RECOGNIZE) break;
            copy_text(voice_transcript, event->text, sizeof(voice_transcript));
            if (!event->text[0] || (!voice_record_project.id[0] && !voice_record_session[0])) {
                voice_fail("没有有效文字或原接收方，未发送。"); break;
            }
            copy_text(voice_reply, event->text, sizeof(voice_reply));
            voice_pages_dirty = true; voice_page = 0; voice_visible = OAC_TEXT_MAX; voice_auto = false;
            voice_phase = V_DRAFT;
            break;
        case OAC_EVENT_UNCONFIGURED:
            copy_text(voice_reply, "语音识别服务未配置，请在电脑端设置。", sizeof(voice_reply));
            voice_phase = V_FAILED;
            break;
        case OAC_EVENT_FAILED:
            if (!strcmp(event->code, "too_short")) voice_phase = V_SHORT;
            else { copy_text(voice_reply, event->text[0] ? event->text : "没有完成，请重试。", sizeof(voice_reply)); voice_phase = V_FAILED; }
            break;
        case OAC_EVENT_CANCELLED:
            if (voice_waiting() || voice_phase == V_LISTEN) {
                copy_text(voice_reply, "本轮已取消。", sizeof(voice_reply));
                voice_phase = V_FAILED;
            }
            break;
        default:
            break;
        }
        voice_started = now; last_input_tick = now;
        render_pending = true;
    } else if (refresh_hint && (page == BADGE || page == VOICE)) {
        render_pending = true;
    }
    bsp_lvgl_unlock();
}

void octo_ui_agent_catalog(const octo_agent_project_t *projects, unsigned project_count,
                           const octo_agent_session_t *sessions, unsigned session_count,
                           const char *error)
{
    if (!bsp_lvgl_lock(-1)) return;
    if (voice_phase == V_LISTEN || voice_phase == V_DRAFT || voice_phase == V_EDIT || voice_waiting()) { bsp_lvgl_unlock(); return; }
    voice_target_chosen = false;
    agent_project_count = 0; agent_session_count = 0;
    for (unsigned i = 0; projects && i < project_count && i < OCTO_AGENT_PROJECT_MAX; ++i)
        agent_projects[agent_project_count++] = projects[i];
    for (unsigned i = 0; sessions && i < session_count && i < OCTO_AGENT_SESSION_MAX; ++i)
        agent_sessions[agent_session_count++] = sessions[i];
    /* 授权收缩：当前选中的目标失效则回落通用助手，不允许提交给不在目录里的目标。 */
    if (voice_target >= (int)(agent_project_count + agent_session_count)) voice_target = -1;
    if (page == VOICE) {
        if (error != NULL && voice_phase == V_READY) {
            copy_text(voice_reply, error, sizeof(voice_reply));
            voice_phase = V_FAILED;
        }
        render_pending = true;
    }
    bsp_lvgl_unlock();
}

void octo_ui_agent_done(const char *session_id)
{
    if (!bsp_lvgl_lock(-1)) return;
    if (session_id && session_id[0]) copy_text(voice_active_session, session_id, sizeof(voice_active_session));
    agent_pending_live = false;
    agent_poll_done = false;
    copy_text(agent_queue_label, "已排队，等待原生轮次", sizeof(agent_queue_label));
    agent_poll_tick = lv_tick_get();
    voice_reply[0] = '\0'; voice_pages_dirty = true;
    if (page == VOICE) { voice_phase = V_QUEUED; render_pending = true; }
    bsp_lvgl_unlock();
}

void octo_ui_agent_failed(const char *detail)
{
    if (!bsp_lvgl_lock(-1)) return;
    agent_pending_live = octo_voice_agent_pending();
    /* pending 仍在网络层：失败页长按确定可按同一 request_id 重试。 */
    if (page == VOICE) {
        copy_text(voice_reply, detail != NULL ? detail : "项目请求发送失败。", sizeof(voice_reply));
        voice_phase = V_FAILED;
        render_pending = true;
    }
    bsp_lvgl_unlock();
}

void octo_ui_agent_state(const char *state, const char *reason, const char *result)
{
    if (!bsp_lvgl_lock(-1)) return;
    static const struct { const char *id; const char *label; } states[] = {
        { "queued", "已排队，等待原生轮次" }, { "dispatching", "正在下发到原生侧" },
        { "delivered", "已送达原生侧" }, { "completed", "已完成" },
        { "cancelled", "已取消" }, { "expired", "已过期" },
        { "delivery_unknown", "送达状态未知，请在电脑端确认" }, { "failed", "失败" },
    };
    const char *label = NULL;
    bool terminal = false;
    for (unsigned i = 0; i < sizeof(states) / sizeof(states[0]); ++i) {
        if (state != NULL && !strcmp(states[i].id, state)) {
            label = states[i].label;
            terminal = i >= 3;
            break;
        }
    }
    if (label == NULL) label = "排队中";
    snprintf(agent_queue_label, sizeof(agent_queue_label), "%s%s%s", label,
             reason != NULL && reason[0] ? " · " : "", reason != NULL ? reason : "");
    if (terminal) agent_poll_done = true; /* 终态停止轮询；delivery_unknown 也在此列，不自动重发 */
    if (page == VOICE && (voice_phase == V_QUEUED || voice_phase == V_PROJECT_REPLY)) {
        if (result && result[0] && strcmp(result, voice_reply)) {
            voice_result_truncated = strlen(result) >= sizeof(voice_reply);
            copy_text(voice_reply, result, sizeof(voice_reply));
            voice_pages_dirty = true; voice_page = 0; voice_visible = OAC_TEXT_MAX; voice_auto = false;
            voice_phase = V_PROJECT_REPLY;
        }
        render_pending = true;
    }
    bsp_lvgl_unlock();
}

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
void octo_ui_selftest_skin(unsigned next)
{
    static unsigned original;static bool saved;
    bsp_lvgl_lock(-1);
    if(!saved){original=cfg.skin;saved=true;}
    cfg.skin=next<3?next:original;
    theme_apply();motion_page=-1;page=page_coerce(BADGE);render_pending=true;
    last_input_tick=lv_tick_get();
    ESP_LOGI("passport_selftest","skin=%u restore=%u free=%u",cfg.skin,next>=3,(unsigned)heap_caps_get_free_size(MALLOC_CAP_8BIT));
    bsp_lvgl_unlock();
}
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
unsigned octo_ui_selftest_voice_phase(void)
{
    bsp_lvgl_lock(-1);const unsigned phase=voice_phase;bsp_lvgl_unlock();
    return phase;
}
void octo_ui_selftest_page(unsigned next)
{
    bsp_lvgl_lock(-1);
    const page_t scenes[] = {BADGE, QUOTA, QUOTA_DETAIL, ITEMS, DETAIL, ACTIONS, CONFIRM, PAIR, SETTINGS, ABOUT, ABOUT_DEV, ABOUT_DEVICE};
    page = scenes[next % 12];
    last_input_tick = lv_tick_get();
    render_pending = true;
    bsp_lvgl_unlock();
}
#endif


static lv_obj_t *presentation_image;
static lv_image_dsc_t presentation_descriptor;
static uint8_t *presentation_pixels;
void octo_ui_presentation_poster(const uint8_t *pixels, unsigned width, unsigned height) {
    if (width > 96 || height > 96 || !bsp_lvgl_lock(1000)) return;
    if (presentation_image == NULL) {
        presentation_image = lv_image_create(lv_layer_top());
        lv_obj_remove_flag(presentation_image, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_align(presentation_image, LV_ALIGN_TOP_RIGHT, -8, 48);
    }
    lv_obj_add_flag(presentation_image, LV_OBJ_FLAG_HIDDEN);
    uint8_t *next = NULL;
    if (pixels != NULL && width > 0 && height > 0) {
        next = malloc(width * height * 2);
        if (next != NULL) memcpy(next, pixels, width * height * 2);
    }
    lv_image_cache_drop(&presentation_descriptor);
    presentation_descriptor.data = next;
    if (next != NULL) {
        presentation_descriptor.header.magic = LV_IMAGE_HEADER_MAGIC;
        presentation_descriptor.header.cf = LV_COLOR_FORMAT_RGB565;
        presentation_descriptor.header.w = width; presentation_descriptor.header.h = height;
        presentation_descriptor.header.stride = width * 2;
        presentation_descriptor.data_size = width * height * 2;
        lv_image_set_src(presentation_image, &presentation_descriptor);
        lv_image_set_scale(presentation_image, 128);
        lv_obj_remove_flag(presentation_image, LV_OBJ_FLAG_HIDDEN);
    }
    free(presentation_pixels); presentation_pixels = next;
    bsp_lvgl_unlock();
}

void octo_ui_consumption_update(const octo_glance_t *snapshot)
{
    if(!snapshot)return;
    bsp_lvgl_lock(-1);consumption=*snapshot;
    if(consumption_mode>consumption.count)consumption_mode=0;
    if(page==CONSUMPTION)render_pending=true;
    bsp_lvgl_unlock();
}
