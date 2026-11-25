#include "../../shared/consumption_widget.h"
#include "octo_ui.h"
#include "../../shared/personal_summary.h"

#include <ctype.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#include "bsp/esp-bsp.h"
#include "esp_log.h"
#include "lvgl.h"
#include "src/misc/cache/instance/lv_image_cache.h"

#if CONFIG_OCTO_UI_STAGE_FULL
#include "octo_assistant_ui.h"
#include "octo_ambient.h"
#include "octo_console.h"
#include "octo_audio.h"
#include "octo_bgm.h"
#include "octo_keys.h"
#include "octo_chime.h"
#include "octo_photos.h"
#include "octo_theme.h"
#include "ui_palette.generated.h"
#include "octo_design.h"
#include "octo_status_indicator.h"
#include "octo_brand.h"
#include "octo_weather.h"
#endif

#if CONFIG_OCTO_UI_STAGE_MINIMAL
LV_FONT_DECLARE(lv_font_octo_stage1_40);
#endif
#if CONFIG_OCTO_UI_STAGE_FULL
LV_FONT_DECLARE(lv_font_consumption_64);
LV_FONT_DECLARE(lv_font_octo_ui_19);
LV_FONT_DECLARE(lv_font_octo_ui_22);
LV_FONT_DECLARE(lv_font_octo_ui_25);
LV_FONT_DECLARE(lv_font_octo_ui_29);
LV_FONT_DECLARE(lv_font_octo_ui_32);
LV_FONT_DECLARE(lv_font_octo_pair_56);
LV_FONT_DECLARE(lv_font_octo_pair_140);
#endif

static const char *TAG = "octo_ui";

static bool s_ready;
static octo_ui_action_handler_t s_action_handler;

#if CONFIG_OCTO_UI_STAGE_FULL
#define OCTO_UI_LIST_CAPACITY 16
#define OCTO_UI_CACHE_TITLE 201

/* 三套皮肤来自 passport demo：夜海星轨 / 晨雾纸感 / 点阵独白。颜色与圆角读当前 theme。 */
#define COLOR_BG lv_color_hex(octo_theme()->bg)
#define COLOR_CARD lv_color_hex(octo_theme()->card)
#define COLOR_CARD_2 lv_color_hex(octo_theme()->card2)
#define COLOR_LINE lv_color_hex(octo_theme()->line)
#define COLOR_INK lv_color_hex(octo_theme()->ink)
#define COLOR_TEXT lv_color_hex(octo_theme()->text)
#define COLOR_MUTED lv_color_hex(octo_theme()->muted)
#define COLOR_FAINT lv_color_hex(octo_theme()->faint)
#define COLOR_ACCENT lv_color_hex(octo_theme()->accent)
#define COLOR_ACCENT_SOFT lv_color_hex(octo_theme()->accent_soft)
#define COLOR_ON_ACCENT lv_color_hex(octo_theme()->on_accent)
#define COLOR_ON_ACCENT_SOFT lv_color_hex(octo_theme()->on_accent_soft)
#define COLOR_GREEN lv_color_hex(octo_theme()->green)
#define COLOR_GREEN_FILL lv_color_hex(octo_theme()->green_fill)
#define COLOR_GREEN_FILL_PRESSED lv_color_hex(octo_theme()->green_fill_pressed)
#define COLOR_ON_GREEN lv_color_hex(octo_theme()->on_green)
#define COLOR_RED lv_color_hex(octo_theme()->red)
#define COLOR_AMBER lv_color_hex(octo_theme()->amber)
#define COLOR_BANNER lv_color_hex(octo_theme()->banner_bg)
#define THEME_RADIUS (octo_theme()->radius)
#define THEME_RADIUS_NAV (octo_theme()->radius_nav)
#define THEME_RADIUS_PILL (octo_theme()->radius_pill)
#define THEME_SHADOW (octo_theme()->shadow)
#define OCTO_AMBIENT_IDLE_SEC 60

static const char *const s_weekday_names[] = { "周日", "周一", "周二", "周三",
                                               "周四", "周五", "周六" };

static lv_obj_t *s_screen;
static octo_device_status_t s_device_status;

static void draw_device_status(lv_event_t *event)
{
    octo_status_indicator_draw(event, &s_device_status);
}
static lv_obj_t *s_header;
static lv_obj_t *s_header_line;
static lv_obj_t *s_brand_box;
static lv_obj_t *s_header_meta;
static lv_obj_t *s_brand_mark;
static lv_obj_t *s_brand_label;
static lv_obj_t *s_brand_ring;
static lv_obj_t *s_rail_brand;
static lv_obj_t *s_nav_divider;
static lv_obj_t *s_nav_tabs;
static lv_obj_t *s_nav_bars[OCTO_PAGE_COUNT];
static lv_obj_t *s_rail_voice_button;
static lv_obj_t *s_empty_ring;
static lv_obj_t *s_empty_title;
static lv_obj_t *s_empty_hint;
static lv_obj_t *s_pair_ring;
static lv_obj_t *s_pair_title;
static lv_obj_t *s_pair_sub;
static lv_obj_t *s_pair_foot;
static lv_obj_t *s_back_button;
static lv_obj_t *s_view_title;
static lv_obj_t *s_status_dot;
static lv_obj_t *s_status;
static lv_obj_t *s_banner;
static lv_obj_t *s_nav;
static lv_obj_t *s_nav_buttons[OCTO_PAGE_COUNT];
static lv_obj_t *s_nav_labels[OCTO_PAGE_COUNT];
static lv_obj_t *s_header_ambient;
static bool s_list_history;
static lv_obj_t *s_nav_inbox_button;
static lv_obj_t *s_nav_inbox_dot;
static lv_obj_t *s_nav_usage_button;
static lv_obj_t *s_nav_usage_dot;
static lv_obj_t *s_nav_settings_button;
static lv_obj_t *s_nav_settings_dot;
static lv_obj_t *s_page_inbox;
static lv_obj_t *s_personal_panel,*s_personal_text;
static octo_summary_t s_personal;
static uint32_t s_personal_fetched,s_personal_poll;
static void render_personal(void);

static lv_obj_t *s_hero;
static lv_obj_t *s_hero_count;
static lv_obj_t *s_hero_recent;
static lv_obj_t *s_list;
static octo_ui_observation_t s_observations[16];
static size_t s_observation_count;
static lv_obj_t *s_empty;
static lv_obj_t *s_page_usage;
static lv_obj_t *s_quota_pager;
static lv_obj_t *s_quota_prev_btn;
static lv_obj_t *s_quota_next_btn;
static size_t s_quota_page;
static lv_obj_t *s_page_consumption;
static octo_glance_t s_consumption;
static octo_glance_widget_t s_consumption_widgets[2];
static int s_consumption_pick = -1;
static int s_consumption_day=-1;
static bool s_consumption_money;
static lv_obj_t *s_consumption_plot,*s_consumption_source,*s_consumption_mode,*s_consumption_date,*s_consumption_note;
static lv_obj_t *s_nav_consumption_button, *s_nav_consumption_dot;
static void render_consumption(void);
static lv_obj_t *s_page_settings;
static lv_obj_t *s_settings_list;
static lv_obj_t *s_page_about;
static lv_obj_t *s_set_skin_val;
static lv_obj_t *s_set_style_val;
static lv_obj_t *s_set_idle_val;
static lv_obj_t *s_set_wake_val;
static lv_obj_t *s_set_photo_val;
static lv_obj_t *s_set_font_val;
static lv_obj_t *s_set_gateway_val;
static lv_obj_t *s_set_pages_val;
static lv_obj_t *s_about_gateway;
static lv_obj_t *s_header_time;
static lv_obj_t *s_header_date;
static lv_obj_t *s_quota_meta;
static lv_obj_t *s_bgm_card;
static lv_obj_t *s_bgm_folder;
static lv_obj_t *s_bgm_track;
static lv_obj_t *s_bgm_order;
static lv_obj_t *s_bgm_volume;
static lv_obj_t *s_bgm_play;
static lv_obj_t *s_card;
static lv_obj_t *s_detail_icon_text;
static lv_obj_t *s_title;
static lv_obj_t *s_body;
static lv_obj_t *s_meta_time;
static lv_obj_t *s_meta_id;
static lv_obj_t *s_meta_id_row;
static lv_obj_t *s_page_input;
static lv_obj_t *s_textarea;
static lv_obj_t *s_mic_button;
static lv_obj_t *s_send_button;
static lv_obj_t *s_keyboard;
static lv_obj_t *s_record_panel;
static lv_obj_t *s_voice_eyebrow;
static lv_obj_t *s_voice_progress;
static lv_obj_t *s_voice_elapsed;
static lv_obj_t *s_voice_detail;
static lv_obj_t *s_voice_stop_button;
static lv_obj_t *s_voice_retry_button;
static lv_obj_t *s_voice_back_button;
static lv_timer_t *s_voice_timer;
static lv_obj_t *s_pair;
static lv_obj_t *s_pair_meta;
static lv_obj_t *s_pair_digits, *s_pair_cancel, *s_pair_close, *s_pair_retry, *s_pair_done;
typedef enum { PAIR_WAITING, PAIR_CANCELLING, PAIR_CANCELLED, PAIR_SUCCESS } pair_ui_state_t;
static pair_ui_state_t s_pair_state = PAIR_WAITING;
static bool s_pair_has_code, s_pair_approval_saved, s_pair_cancel_error, s_pair_retry_error;
static lv_obj_t *s_digit_labels[6];
static lv_obj_t *s_footer;
static lv_obj_t *s_read_button;
static lv_obj_t *s_voice_reply_button;
static lv_obj_t *s_dismiss_button;
static lv_obj_t *s_reply_button;
static lv_obj_t *s_reply2_button;
static char s_detail_id[37];
static char s_voice_detail_id[37];
static char s_row_ids[OCTO_UI_LIST_CAPACITY][37];

static lv_obj_t *s_quota_list;
static octo_quota_snapshot_t s_quota;
static bool s_quota_received;
static bool s_quota_forbidden;

/* 用量卡重置倒计时的可刷新标签注册表，每次重建列表时清零重填。 */
typedef struct {
    lv_obj_t *label;
    time_t resets_at;
} octo_quota_countdown_t;

static octo_quota_countdown_t s_quota_countdowns[OCTO_QUOTA_MAX_ACCOUNTS *
                                                 OCTO_QUOTA_MAX_WINDOWS];
static size_t s_quota_countdown_count;

typedef enum {
    VOICE_STATE_NO_DETAIL,
    VOICE_STATE_IDLE,
    VOICE_STATE_RECORDING,
    VOICE_STATE_UPLOADING,
    VOICE_STATE_RECOGNIZING,
    VOICE_STATE_DONE,
    VOICE_STATE_FAILED,
    VOICE_STATE_UNCONFIGURED,
} voice_state_t;

static voice_state_t s_voice_state = VOICE_STATE_IDLE;
static uint32_t s_voice_record_start;

/* 网络层下发的列表在 UI 侧自留一份拷贝，供 tab 切换重绘；详情仍走网络层的原始数据。 */
typedef struct {
    char id[37];
    char title[OCTO_UI_CACHE_TITLE];
    char created_at[40];
} octo_ui_cached_row_t;

static octo_ui_cached_row_t s_cache[OCTO_UI_LIST_CAPACITY];
static octo_ui_activity_summary_t s_cache_view[OCTO_UI_LIST_CAPACITY];
static size_t s_cache_count;
static char s_known_ids[OCTO_UI_LIST_CAPACITY][37];
static size_t s_known_count;
static bool s_inbox_primed;

typedef enum {
    OCTO_VIEW_LIST,
    OCTO_VIEW_USAGE,
    OCTO_VIEW_CONSUMPTION,
    OCTO_VIEW_SETTINGS,
    OCTO_VIEW_ABOUT,
    OCTO_VIEW_DETAIL,
    OCTO_VIEW_INPUT,
    OCTO_VIEW_PAIRING,
    OCTO_VIEW_VOICE,
    OCTO_VIEW_PERSONAL,
} octo_view_t;

typedef enum {
    SET_ROW_SKIN,
    SET_ROW_STYLE,
    SET_ROW_IDLE,
    SET_ROW_WAKE,
    SET_ROW_PHOTOS,
    SET_ROW_FONT,
    SET_ROW_AMBIENT,
    SET_ROW_GATEWAY,
    SET_ROW_PAGES,
    SET_ROW_ABOUT,
} set_row_t;

static lv_obj_t *s_set_item[SET_ROW_ABOUT + 1];
static lv_obj_t *s_pages_box;
static lv_obj_t *s_page_row[OCTO_PAGE_COUNT];
static lv_obj_t *s_page_row_val[OCTO_PAGE_COUNT];
static octo_page_t s_page_row_id[OCTO_PAGE_COUNT];
static int s_page_row_count;
static int s_list_focus;
static int s_settings_focus;

static octo_view_t s_view = OCTO_VIEW_USAGE;
static octo_view_t s_last_root_view = OCTO_VIEW_USAGE;
static bool s_clock_waiting;
static lv_obj_t *s_saver;
static lv_obj_t *s_saver_image;
static lv_obj_t *s_saver_veil;
static lv_obj_t *s_saver_badge;
static lv_obj_t *s_saver_badge_dot;
static lv_obj_t *s_saver_badge_label;
static lv_obj_t *s_saver_stage;
static lv_obj_t *s_timepiece;
static lv_obj_t *s_timepiece_ring;
static lv_obj_t *s_clock_stack;
static lv_obj_t *s_time_row;
static lv_obj_t *s_date_row;
static lv_obj_t *s_date_month[2];
static lv_obj_t *s_date_month_unit;
static lv_obj_t *s_date_day[2];
static lv_obj_t *s_date_day_unit;
static lv_obj_t *s_ambient_digits[4];
static lv_obj_t *s_ambient_dashes[4];
static lv_obj_t *s_saver_divider;
static lv_obj_t *s_saver_right;
static lv_obj_t *s_ambient_date;
static lv_obj_t *s_ambient_waiting;
static lv_obj_t *s_ambient_meta;
static char s_saver_weekday[8];
static char s_saver_clock_str[8] = "--:--";
#define OCTO_SAVER_USAGE_ROWS 4
#define OCTO_SAVER_STAGE_W 1104
#define OCTO_SAVER_USAGE_W 560
#define OCTO_SAVER_NOWPLAYING_W 720
#define OCTO_SAVER_SEP_W 48
#define OCTO_SAVER_UNIT_W 44
#define OCTO_SAVER_DIGIT_W 108
#define OCTO_SAVER_DIGIT_H 148
#define OCTO_SAVER_DARK_CHARCOAL OCTO_UI_DARK_CANVAS
static lv_obj_t *s_saver_usage;
static lv_obj_t *s_saver_usage_row[OCTO_SAVER_USAGE_ROWS];
static lv_obj_t *s_saver_usage_name[OCTO_SAVER_USAGE_ROWS];
static lv_obj_t *s_saver_usage_pct[OCTO_SAVER_USAGE_ROWS];
static lv_obj_t *s_saver_usage_bar[OCTO_SAVER_USAGE_ROWS];
static lv_obj_t *s_saver_nowplaying;
static lv_obj_t *s_saver_nowplaying_title;
static lv_obj_t *s_saver_nowplaying_meta;
static lv_obj_t *s_saver_nowplaying_eq[3];
static uint8_t s_saver_nowplaying_phase;
static uint32_t s_idle_seconds;
static lv_obj_t *s_input_volume_bars[13];
static int s_input_volume_level;
static bool s_saver_shown;
static bool s_wake_chime_pending;
static bool s_online;
static bool s_authenticated;
static bool s_paired;
static time_t s_test_time_override;

static void octo_ui_set_view(octo_view_t view);
static void refresh_bgm_card(void);
static void hide_screensaver(void);
static void refresh_saver_badge(void);
static void refresh_timepiece(bool force);
static void refresh_saver_usage(void);
static void refresh_saver_meta(void);
static void refresh_saver_nowplaying(void);
static void apply_theme(void);
static void refresh_settings(void);
static void rebuild_nav(void);
static void rebuild_page_rows(void);
static void refresh_page_rows(void);
static void page_row_activate(octo_page_t page);
static void page_row_event(lv_event_t *event);
static void page_move_event(lv_event_t *event);
static void go_root(octo_view_t view);
static void usage_activity_event(lv_event_t *event);
static void textarea_focus_event(lv_event_t *event);
static void set_voice_state(voice_state_t state, const char *detail);
static void mic_button_event(lv_event_t *event);
static void voice_stop_event(lv_event_t *event);
static void voice_retry_event(lv_event_t *event);
static void voice_panel_back_event(lv_event_t *event);
static void voice_progress_timer(lv_timer_t *timer);
static void apply_font_step_live(void);
static void render_pair_view(void);
static bool input_busy(void);

/* 字体大小档位：-1/0/+1/+2/+3 对应 19/22/25/29/32 px CJK 字库；行高等文本度量同比例缩放。 */
static const lv_font_t *const s_ui_fonts[] = {
    &lv_font_octo_ui_19, &lv_font_octo_ui_22, &lv_font_octo_ui_25,
    &lv_font_octo_ui_29, &lv_font_octo_ui_32,
};

static const lv_font_t *ui_font(void)
{
    const int8_t step = octo_theme_font_step();
    const int index = LV_CLAMP(0, step + 2, 4);
    return s_ui_fonts[index >= 0 && index < 5 ? index : 1];
}

static int ui_dim(int px)
{
    static const int scale[] = { 87, 100, 115, 130, 145 };
    const int index = octo_theme_font_step() + 1;
    const int factor = index >= 0 && index < 5 ? scale[index] : 100;
    return (px * factor + 50) / 100;
}

static bool is_ui_font(const lv_font_t *font)
{
    for (size_t i = 0; i < sizeof(s_ui_fonts) / sizeof(s_ui_fonts[0]); ++i) {
        if (font == s_ui_fonts[i]) {
            return true;
        }
    }
    return false;
}

static void restyle_font_tree(lv_obj_t *object)
{
    const lv_font_t *font = lv_obj_get_style_text_font(object, LV_PART_MAIN);
    if (is_ui_font(font)) {
        lv_obj_set_style_text_font(object, ui_font(), LV_PART_MAIN);
    }
    font = lv_obj_get_style_text_font(object, LV_PART_ITEMS);
    if (is_ui_font(font)) {
        lv_obj_set_style_text_font(object, ui_font(), LV_PART_ITEMS);
    }
    const uint32_t count = lv_obj_get_child_count(object);
    for (uint32_t i = 0; i < count; ++i) {
        restyle_font_tree(lv_obj_get_child(object, i));
    }
}

static void apply_cjk_font(lv_obj_t *object)
{
    lv_obj_set_style_text_font(object, ui_font(), LV_PART_MAIN);
}

static void set_hidden(lv_obj_t *object, bool hidden)
{
    if (object == NULL) return;
    if (hidden) {
        lv_obj_add_flag(object, LV_OBJ_FLAG_HIDDEN);
    } else {
        lv_obj_clear_flag(object, LV_OBJ_FLAG_HIDDEN);
    }
}

static lv_obj_t *make_label(lv_obj_t *parent, const char *text, lv_color_t color)
{
    lv_obj_t *label = lv_label_create(parent);
    apply_cjk_font(label);
    lv_obj_set_style_text_color(label, color, LV_PART_MAIN);
    lv_label_set_text(label, text);
    return label;
}

/* 小号眉题：弱化色 + 加宽字距，与大数字形成强弱对比。 */
static lv_obj_t *make_eyebrow(lv_obj_t *parent, const char *text, lv_color_t color)
{
    lv_obj_t *label = make_label(parent, text, color);
    lv_obj_set_style_text_letter_space(label, 0, LV_PART_MAIN);
    return label;
}

static lv_obj_t *make_container(lv_obj_t *parent, lv_coord_t width, lv_coord_t height)
{
    lv_obj_t *container = lv_obj_create(parent);
    lv_obj_set_size(container, width, height);
    lv_obj_set_style_bg_opa(container, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(container, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_all(container, 0, LV_PART_MAIN);
    lv_obj_clear_flag(container, LV_OBJ_FLAG_SCROLLABLE);
    return container;
}
static bool is_root_view(octo_view_t view)
{
    return view == OCTO_VIEW_LIST || view == OCTO_VIEW_USAGE || view == OCTO_VIEW_CONSUMPTION
        || view == OCTO_VIEW_SETTINGS || view == OCTO_VIEW_VOICE || view == OCTO_VIEW_PERSONAL;
}


static void style_card(lv_obj_t *object)
{
    lv_obj_set_style_radius(object, THEME_RADIUS, LV_PART_MAIN);
    lv_obj_set_style_bg_color(object, COLOR_CARD, LV_PART_MAIN);
    lv_obj_set_style_border_color(object, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_border_width(object, 1, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(object, THEME_SHADOW, LV_PART_MAIN);
    if (THEME_SHADOW > 0) {
        lv_obj_set_style_shadow_color(object, COLOR_LINE, LV_PART_MAIN);
        lv_obj_set_style_shadow_opa(object, LV_OPA_20, LV_PART_MAIN);
    }
    octo_console_tree(object);
}

static void apply_card_focus(lv_obj_t *object, bool focused)
{
    if (object == NULL) {
        return;
    }
    lv_obj_set_style_border_color(object, focused ? COLOR_ACCENT : COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_border_width(object, focused ? 2 : 1, LV_PART_MAIN);
}

static void tint_ring(lv_obj_t *ring)
{
    if (ring == NULL) {
        return;
    }
    lv_obj_set_style_border_color(ring, COLOR_ACCENT, LV_PART_MAIN);
    lv_obj_t *dot = lv_obj_get_child(ring, 0);
    if (dot != NULL) {
        lv_obj_set_style_bg_color(dot, COLOR_ACCENT, LV_PART_MAIN);
    }
}

static void make_flex_row(lv_obj_t *container, lv_coord_t gap)
{
    lv_obj_set_flex_flow(container, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(container, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_column(container, gap, LV_PART_MAIN);
}

/* 品牌环：细边框圆环 + 中心点，对应知识包的环形标识语言。 */
static lv_obj_t *make_ring(lv_obj_t *parent, lv_coord_t size)
{
    lv_obj_t *ring = lv_obj_create(parent);
    lv_obj_set_size(ring, size, size);
    lv_obj_set_style_radius(ring, LV_RADIUS_CIRCLE, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(ring, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(ring, size >= 40 ? 3 : 2, LV_PART_MAIN);
    lv_obj_set_style_border_color(ring, COLOR_ACCENT, LV_PART_MAIN);
    lv_obj_set_style_border_opa(ring, LV_OPA_70, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(ring, 0, LV_PART_MAIN);
    lv_obj_clear_flag(ring, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

    lv_obj_t *dot = lv_obj_create(ring);
    lv_obj_set_size(dot, size / 4, size / 4);
    lv_obj_set_style_radius(dot, LV_RADIUS_CIRCLE, LV_PART_MAIN);
    lv_obj_set_style_bg_color(dot, COLOR_ACCENT, LV_PART_MAIN);
    lv_obj_set_style_border_width(dot, 0, LV_PART_MAIN);
    lv_obj_clear_flag(dot, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
    lv_obj_center(dot);
    return ring;
}

/* 线绘箭头，避免依赖图标字体里不一定存在的字形。 */
static void make_chevron(lv_obj_t *parent, bool points_right, lv_color_t color)
{
    static const lv_point_precise_t right_pts[] = { { 0, 0 }, { 7, 7 }, { 0, 14 } };
    static const lv_point_precise_t left_pts[] = { { 7, 0 }, { 0, 7 }, { 7, 14 } };
    lv_obj_t *line = lv_line_create(parent);
    lv_line_set_points(line, points_right ? right_pts : left_pts, 3);
    lv_obj_set_style_line_width(line, 2, LV_PART_MAIN);
    lv_obj_set_style_line_color(line, color, LV_PART_MAIN);
    lv_obj_set_style_line_rounded(line, true, LV_PART_MAIN);
    lv_obj_clear_flag(line, LV_OBJ_FLAG_CLICKABLE);
}

static void submit(octo_ui_action_t action, const char *activity_id, const char *text)
{
    if (s_action_handler != NULL) {
        s_action_handler(action, activity_id, text);
    }
}

/* octo_local_hhmm begin */
/* 行内时间本地化：created_at 是网关产出的 UTC ISO 字符串（如 2026-09-02T23:30:00.000Z）。
 * 仅当「T 在第 11 位且以 Z 结尾」时解析 HH:MM 并按 offset_minutes 换算，跨日与负值回绕到
 * 0..1439；schema 允许的 ±HH:MM 后缀或格式异常一律返回 false，由调用方显示原串，不猜测时区。
 * 只影响显示，存储与协议中的 UTC 不变。 */
static bool octo_local_hhmm(const char *created_at, int offset_minutes, char *out, size_t out_size)
{
    if (created_at == NULL || out == NULL || out_size < 6) {
        return false;
    }
    const size_t length = strlen(created_at);
    if (length < 17 || created_at[10] != 'T' || created_at[13] != ':' ||
        created_at[length - 1] != 'Z') {
        return false;
    }
    const char *hhmm = created_at + 11;
    if (!isdigit((unsigned char)hhmm[0]) || !isdigit((unsigned char)hhmm[1]) ||
        !isdigit((unsigned char)hhmm[3]) || !isdigit((unsigned char)hhmm[4])) {
        return false;
    }
    const int hour = (hhmm[0] - '0') * 10 + (hhmm[1] - '0');
    const int minute = (hhmm[3] - '0') * 10 + (hhmm[4] - '0');
    if (hour > 23 || minute > 59) {
        return false;
    }
    int total = (hour * 60 + minute + offset_minutes) % (24 * 60);
    if (total < 0) {
        total += 24 * 60;
    }
    snprintf(out, out_size, "%02d:%02d", total / 60, total % 60);
    return true;
}
/* octo_local_hhmm end */

/* 网关 ISO8601 UTC 时间（YYYY-MM-DDTHH:MM:SS[.sss]Z）解析为 time_t；
 * 只用固定位置数字，不依赖 strptime。非此格式一律返回 false。 */
static bool parse_iso8601_utc(const char *text, time_t *out)
{
    if (text == NULL || strlen(text) < 19 || text[4] != '-' || text[7] != '-' ||
        text[10] != 'T' || text[13] != ':' || text[16] != ':') {
        return false;
    }
    int digits[14];
    const int positions[14] = { 0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18 };
    for (size_t index = 0; index < 14; ++index) {
        const unsigned char current = (unsigned char)text[positions[index]];
        if (!isdigit(current)) {
            return false;
        }
        digits[index] = current - '0';
    }
    const int year = digits[0] * 1000 + digits[1] * 100 + digits[2] * 10 + digits[3];
    const int month = digits[4] * 10 + digits[5];
    const int day = digits[6] * 10 + digits[7];
    const int hour = digits[8] * 10 + digits[9];
    const int minute = digits[10] * 10 + digits[11];
    const int second = digits[12] * 10 + digits[13];
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 ||
        second > 60) {
        return false;
    }

    /* days-from-civil：以 1970-01-01 为纪元的天数换算。 */
    const int adjusted_year = month <= 2 ? year - 1 : year;
    const int era = (adjusted_year >= 0 ? adjusted_year : adjusted_year - 399) / 400;
    const unsigned yoe = (unsigned)(adjusted_year - era * 400);
    const unsigned doy =
        (153 * (unsigned)(month + (month > 2 ? -3 : 9)) + 2) / 5 + (unsigned)day - 1;
    const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    const long days = (long)era * 146097 + (long)doe - 719468;
    *out = (time_t)(days * 86400 + hour * 3600 + minute * 60 + second);
    return true;
}

/* 详情时间行的时区后缀：按 CONFIG 偏移生成「UTC+8」/「UTC-3:30」；只有真正做过
 * 本地换算的时间才带这个后缀，原样显示的串不标注，避免把本地时间误标成 UTC。 */
static void utc_suffix(char *out, size_t out_size)
{
    const int offset = CONFIG_OCTO_TZ_OFFSET_MINUTES;
    const int magnitude = abs(offset);
    if (magnitude % 60 == 0) {
        snprintf(out, out_size, "UTC%c%d", offset < 0 ? '-' : '+', magnitude / 60);
    } else {
        snprintf(out, out_size, "UTC%c%d:%02d", offset < 0 ? '-' : '+', magnitude / 60,
                 magnitude % 60);
    }
}

/* 取标题首个 UTF-8 码点作为来源标识圆圈里的字符；空标题回退为中点。 */
static void first_glyph(const char *text, char *out, size_t out_size)
{
    size_t length = 1;
    const unsigned char lead = (unsigned char)(text != NULL ? text[0] : 0);
    if (lead == 0) {
        strlcpy(out, "·", out_size);
        return;
    }
    if ((lead & 0xE0) == 0xC0) {
        length = 2;
    } else if ((lead & 0xF0) == 0xE0) {
        length = 3;
    } else if ((lead & 0xF8) == 0xF0) {
        length = 4;
    }
    if (length >= out_size) {
        length = out_size - 1;
    }
    memcpy(out, text, length);
    out[length] = '\0';
}

static size_t icon_palette_index(const char *id)
{
    uint32_t hash = 5381;
    for (const char *p = id; p != NULL && *p != '\0'; ++p) {
        hash = hash * 33 + (unsigned char)*p;
    }
    return hash % OCTO_THEME_ICON_COUNT;
}

static void make_icon_chip(lv_obj_t *parent, const char *seed_id, const char *title,
                           lv_coord_t size, lv_obj_t **text_out)
{
    const size_t index = icon_palette_index(seed_id);
    lv_obj_t *chip = lv_obj_create(parent);
    lv_obj_set_size(chip, size, size);
    lv_obj_set_style_radius(chip, LV_RADIUS_CIRCLE, LV_PART_MAIN);
    lv_obj_set_style_bg_color(chip, lv_color_hex(octo_theme()->icon_bg[index]), LV_PART_MAIN);
    lv_obj_set_style_border_width(chip, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(chip, 0, LV_PART_MAIN);
    lv_obj_clear_flag(chip, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

    char glyph[5];
    first_glyph(title, glyph, sizeof(glyph));
    lv_obj_t *text = make_label(chip, glyph, lv_color_hex(octo_theme()->icon_fg[index]));
    lv_obj_center(text);
    if (text_out != NULL) {
        *text_out = text;
    }
}

static void hide_banner(void)
{
    if (s_banner != NULL) {
        lv_obj_add_flag(s_banner, LV_OBJ_FLAG_HIDDEN);
    }
}

/* 连接状态只在顶栏呈现，颜色只随 online 切换。 */
static void set_status_locked(const char *status, bool online)
{
    static char latest[256];
    s_online = online;
    if (online) {
        s_authenticated = true;
        s_paired = true;
    } else {
        s_authenticated = false;
        if (status != NULL && (strstr(status, "认证未通过") != NULL ||
                               strstr(status, "撤权") != NULL ||
                               strstr(status, "未配对") != NULL)) {
            s_paired = false;
            s_cache_count = 0;
            s_known_count = 0;
        }
    }
    const lv_color_t state_color = online ? COLOR_GREEN : COLOR_RED;
    if (s_status != NULL && (status != NULL || latest[0])) {
        if(status&&status!=latest)snprintf(latest,sizeof(latest),"%s",status);
        lv_obj_set_width(s_status,octo_theme_console()&&online?144:450);
        lv_label_set_text(s_status,octo_theme_console()&&online?"已连接":latest);
    }
    if (s_status_dot != NULL) {
        set_hidden(s_status_dot,octo_theme_console());
        lv_obj_set_style_bg_color(s_status_dot, state_color, LV_PART_MAIN);
    }
    if (s_about_gateway != NULL) {
        lv_label_set_text(s_about_gateway, online ? "已连接" : "未连接");
        lv_obj_set_style_text_color(s_about_gateway, state_color, LV_PART_MAIN);
    }
    if (s_set_gateway_val != NULL) {
        lv_label_set_text(s_set_gateway_val, online ? "已连接" : "等待重连");
        lv_obj_set_style_text_color(s_set_gateway_val, online ? COLOR_GREEN : COLOR_MUTED,
                                    LV_PART_MAIN);
    }
    refresh_saver_badge();
}

static void go_back(void)
{
    if (s_view == OCTO_VIEW_ABOUT) {
        go_root(OCTO_VIEW_SETTINGS);
        return;
    }
    if (s_view == OCTO_VIEW_INPUT && s_detail_id[0] != '\0') {
        submit(OCTO_UI_ACTION_OPEN, s_detail_id, NULL);
        return;
    }
    submit(OCTO_UI_ACTION_BACK, NULL, NULL);
}

static void row_event(lv_event_t *event)
{
    const size_t index = (size_t)(uintptr_t)lv_event_get_user_data(event);
    if (index >= OCTO_UI_LIST_CAPACITY || s_row_ids[index][0] == '\0') {
        return;
    }
    s_list_focus = (int)index;
    submit(OCTO_UI_ACTION_OPEN, s_row_ids[index], NULL);
}

static void button_event(lv_event_t *event)
{
    const octo_ui_action_t action = (octo_ui_action_t)(uintptr_t)lv_event_get_user_data(event);
    if (action == OCTO_UI_ACTION_BACK) {
        go_back();
        return;
    }
    if (action == OCTO_UI_ACTION_PAGE_FIRST || action == OCTO_UI_ACTION_PAGE_NEXT || action == OCTO_UI_ACTION_HISTORY) {
        if (action == OCTO_UI_ACTION_HISTORY) {
            s_list_history = !s_list_history;
            if(event)lv_label_set_text(lv_obj_get_child(lv_event_get_current_target(event),0),s_list_history?"显示：含历史":"显示：未读");
        }
        submit(action, NULL, NULL);
        return;
    }
    if (s_detail_id[0] == '\0') return;

    if (action == OCTO_UI_ACTION_READ) {
        lv_obj_add_state(s_read_button, LV_STATE_DISABLED);
        set_status_locked("正在同步已读状态…", true);
    } else if (action == OCTO_UI_ACTION_DISMISS) {
        lv_obj_add_state(s_dismiss_button, LV_STATE_DISABLED);
        set_status_locked("正在同步关闭状态…", true);
    } else {
        set_status_locked("正在回发到无工具测试端…", true);
    }
    submit(action, s_detail_id, NULL);
}

static void render_inbox(void);
static void refresh_clock(bool force);
static void refresh_list_focus(void);
static void refresh_settings_focus(void);
static int collect_settings_focus(lv_obj_t **out);
static void keys_timer(lv_timer_t *timer);

/* 页面 id ↔ 根视图；待机页是屏保覆盖层，不在根视图循环里。 */
static bool page_view(octo_page_t page, octo_view_t *out)
{
    switch(page) {
    case OCTO_PAGE_USAGE: *out=OCTO_VIEW_USAGE; return true;
    case OCTO_PAGE_INBOX: *out=OCTO_VIEW_LIST; return true;
    case OCTO_PAGE_CONSUMPTION: *out=OCTO_VIEW_CONSUMPTION; return true;
    case OCTO_PAGE_SETTINGS: *out=OCTO_VIEW_SETTINGS; return true;
    case OCTO_PAGE_VOICE: *out=OCTO_VIEW_VOICE; return true;
    case OCTO_PAGE_PERSONAL: *out=OCTO_VIEW_PERSONAL; return true;
    default: return false;
    }
}
static octo_page_t page_of_view(octo_view_t view)
{
    switch(view) {
    case OCTO_VIEW_USAGE: return OCTO_PAGE_USAGE;
    case OCTO_VIEW_LIST: return OCTO_PAGE_INBOX;
    case OCTO_VIEW_CONSUMPTION: return OCTO_PAGE_CONSUMPTION;
    case OCTO_VIEW_VOICE: return OCTO_PAGE_VOICE;
    case OCTO_VIEW_PERSONAL: return OCTO_PAGE_PERSONAL;
    default: return OCTO_PAGE_SETTINGS;
    }
}


/* 目标根视图被反选时回落到第一个可见根视图；设置页恒可见兜底。 */
static octo_view_t coerce_view(octo_view_t view)
{
    if (!octo_page_hidden(page_of_view(view))) {
        return view;
    }
    octo_page_t visible[OCTO_PAGE_COUNT];
    const size_t n = octo_pages_visible(visible, OCTO_PAGE_COUNT);
    for (size_t i = 0; i < n; ++i) {
        octo_view_t candidate;
        if (page_view(visible[i], &candidate)) {
            return candidate;
        }
    }
    return OCTO_VIEW_SETTINGS;
}

static void go_root(octo_view_t view)
{
    view = coerce_view(view);
    hide_screensaver();
    if (view == OCTO_VIEW_VOICE) { octo_ui_open_voice(); return; }
    if (view == OCTO_VIEW_PERSONAL) { octo_ui_open_personal(); return; }
    memset(&s_personal, 0, sizeof(s_personal));
    s_detail_id[0] = '\0';
    hide_banner();
    s_idle_seconds = 0;
    if (view == OCTO_VIEW_LIST) {
        render_inbox();
    } else if (view == OCTO_VIEW_USAGE) {
        s_clock_waiting = false;
        refresh_clock(true);
    } else if (view == OCTO_VIEW_SETTINGS) {
        refresh_settings();
        refresh_settings_focus();
    }
    octo_ui_set_view(view);
}

static void nav_event(lv_event_t *event)
{
    go_root((octo_view_t)(uintptr_t)lv_event_get_user_data(event));
}

static void cycle_root(int dir)
{
    /* 可见业务根页按用户顺序循环；待机与独立语音入口不进左右横滑循环，隐藏页跳过。 */
    octo_page_t pages[OCTO_PAGE_COUNT];
    octo_view_t views[OCTO_PAGE_COUNT];
    const size_t n = octo_pages_visible(pages, OCTO_PAGE_COUNT);
    size_t count = 0;
    int index = -1;
    for (size_t i = 0; i < n; ++i) {
        if (pages[i] == OCTO_PAGE_SAVER || pages[i] == OCTO_PAGE_VOICE) {
            continue;
        }
        octo_view_t v;
        if (!page_view(pages[i], &v)) {
            continue;
        }
        if (v == s_view) {
            index = (int)count;
        }
        views[count++] = v;
    }
    if (count == 0) {
        return;
    }
    if (index < 0) {
        index = 0;
    } else {
        index = (index + dir + (int)count) % (int)count;
    }
    go_root(views[index]);
}

static void root_gesture_event(lv_event_t *event)
{
    (void)event;
    if (s_saver_shown || !is_root_view(s_view)) {
        return;
    }
    lv_indev_t *indev = lv_indev_active();
    if (indev == NULL) {
        return;
    }
    const lv_dir_t dir = lv_indev_get_gesture_dir(indev);
    if (dir == LV_DIR_LEFT) {
        lv_indev_wait_release(indev);
        cycle_root(1);
    } else if (dir == LV_DIR_RIGHT) {
        lv_indev_wait_release(indev);
        cycle_root(-1);
    }
}

static void bind_root_gestures(lv_obj_t *page)
{
    lv_obj_add_event_cb(page, root_gesture_event, LV_EVENT_GESTURE, NULL);
    lv_obj_add_event_cb(page, usage_activity_event, LV_EVENT_PRESSED, NULL);
}

/* 详情页底部「回复 »」是视图导航，不进动作队列。进入回复页时对齐语音面板的真实状态：
 * 进行中的录音/上传/识别保留，识别草稿不清空，其余情况清空输入框回到待输入。 */
static void enter_input_view(void)
{
    hide_banner();
    octo_ui_set_view(OCTO_VIEW_INPUT);
    if (s_detail_id[0] == '\0') {
        lv_textarea_set_text(s_textarea, "");
        set_voice_state(VOICE_STATE_NO_DETAIL, NULL);
    } else if (octo_audio_is_recording()) {
        s_voice_record_start = lv_tick_get();
        set_voice_state(VOICE_STATE_RECORDING, NULL);
    } else if (s_voice_state == VOICE_STATE_DONE) {
        set_voice_state(VOICE_STATE_IDLE, NULL);
    } else if (s_voice_state != VOICE_STATE_UPLOADING &&
               s_voice_state != VOICE_STATE_RECOGNIZING) {
        lv_textarea_set_text(s_textarea, "");
        set_voice_state(VOICE_STATE_IDLE, NULL);
    }
}

static void textarea_focus_event(lv_event_t *event)
{
    (void)event;
    if (s_keyboard == NULL || s_view != OCTO_VIEW_INPUT) {
        return;
    }
    set_hidden(s_record_panel, true);
    set_hidden(s_keyboard, false);
}

static void send_text_event(lv_event_t *event)
{
    (void)event;
    if (s_detail_id[0] == '\0') {
        return;
    }
    const char *text = lv_textarea_get_text(s_textarea);
    if (text == NULL || text[0] == '\0') {
        set_status_locked("回发内容为空，未发送", false);
        return;
    }
    set_status_locked("正在回发到无工具测试端…", true);
    submit(OCTO_UI_ACTION_REPLY_TEXT, s_detail_id, text);
    lv_textarea_set_text(s_textarea, "");
}

static lv_obj_t *make_button(lv_obj_t *parent, const char *label, bool primary, lv_coord_t width,
                             lv_event_cb_t callback, void *user_data)
{
    lv_obj_t *button = lv_button_create(parent);
    lv_obj_set_size(button, width, 60);
    lv_obj_set_style_radius(button, THEME_RADIUS_PILL, LV_PART_MAIN);
    lv_obj_set_style_bg_color(button, primary ? COLOR_GREEN_FILL : COLOR_CARD_2, LV_PART_MAIN);
    lv_obj_set_style_bg_color(button, primary ? COLOR_GREEN_FILL_PRESSED : COLOR_ACCENT_SOFT,
                              LV_PART_MAIN | LV_STATE_PRESSED);
    lv_obj_set_style_bg_opa(button, LV_OPA_40, LV_PART_MAIN | LV_STATE_DISABLED);
    lv_obj_set_style_border_width(button, primary ? 0 : 1, LV_PART_MAIN);
    if (primary) {
        lv_obj_add_flag(button, LV_OBJ_FLAG_USER_1);
    }
    lv_obj_set_style_border_color(button, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(button, 0, LV_PART_MAIN);
    lv_obj_add_event_cb(button, callback, LV_EVENT_CLICKED, user_data);

    lv_obj_t *text = lv_label_create(button);
    lv_obj_clear_flag(text, LV_OBJ_FLAG_CLICKABLE);
    apply_cjk_font(text);
    lv_obj_set_width(text, width - 20);
    lv_obj_set_style_text_color(text, primary ? COLOR_ON_GREEN : COLOR_INK, LV_PART_MAIN);
    lv_obj_set_style_text_color(text, COLOR_FAINT, LV_PART_MAIN | LV_STATE_DISABLED);
    lv_obj_set_style_text_align(text, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(text, LV_LABEL_LONG_DOT);
    lv_label_set_text(text, label);
    lv_obj_center(text);
    octo_design_button(button, primary);
    return button;
}

static void style_nav_shell(lv_obj_t *nav)
{
    if (nav == NULL) {
        return;
    }
    lv_obj_set_style_bg_color(nav, COLOR_CARD, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(nav, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_radius(nav, 0, LV_PART_MAIN);
    lv_obj_set_style_border_width(nav, 0, LV_PART_MAIN);
    lv_obj_set_style_outline_width(nav, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(nav, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_all(nav, 0, LV_PART_MAIN);
    if (s_nav_divider != NULL) {
        lv_obj_set_style_bg_color(s_nav_divider, COLOR_LINE, LV_PART_MAIN);
        lv_obj_set_style_bg_opa(s_nav_divider, LV_OPA_COVER, LV_PART_MAIN);
    }
}
static void style_nav_hit(lv_obj_t *button)
{
    if(!button)return;
    octo_design_button(button,false);
    lv_obj_set_style_bg_opa(button,LV_OPA_TRANSP,0);
    lv_obj_set_style_bg_color(button,COLOR_CARD_2,LV_STATE_PRESSED);
    lv_obj_set_style_bg_opa(button,LV_OPA_COVER,LV_STATE_PRESSED);
    lv_obj_set_style_border_width(button,0,0);
}

static void update_nav(void)
{
    style_nav_shell(s_nav);
    octo_brand_restyle(s_rail_brand);
    const octo_page_t active = page_of_view(s_view);
    const bool on_voice = (s_view == OCTO_VIEW_VOICE);
    for (int i = 0; i < OCTO_PAGE_COUNT; i++) {
        if (s_nav_buttons[i]) {
            const bool selected = !on_voice && (i == (int)active);
            const char *title = octo_page_title((octo_page_t)i);
            style_nav_hit(s_nav_buttons[i]);
            lv_obj_set_style_bg_color(s_nav_buttons[i], COLOR_ACCENT_SOFT, 0);
            lv_obj_set_style_bg_opa(s_nav_buttons[i], selected ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
            lv_obj_set_style_text_color(s_nav_labels[i], selected ? COLOR_ACCENT : COLOR_TEXT, 0);
            lv_obj_set_style_text_font(s_nav_labels[i],
                                       strlen(title) > 9 ? &lv_font_octo_ui_25 : &lv_font_octo_ui_29, 0);
            if (s_nav_bars[i] != NULL) {
                lv_obj_set_style_bg_color(s_nav_bars[i], COLOR_ACCENT, 0);
                set_hidden(s_nav_bars[i], !selected);
            }
        }
    }
    if (s_nav_inbox_dot != NULL) {
        lv_obj_set_style_bg_color(s_nav_inbox_dot, COLOR_ACCENT, 0);
        set_hidden(s_nav_inbox_dot, s_cache_count == 0);
    }
    if (s_rail_voice_button != NULL) {
        set_hidden(s_rail_voice_button, octo_page_hidden(OCTO_PAGE_VOICE));
        lv_obj_set_style_radius(s_rail_voice_button, octo_theme_console() ? 0 : THEME_RADIUS_PILL, 0);
        lv_obj_set_style_bg_color(s_rail_voice_button, COLOR_ACCENT, 0);
        lv_obj_set_style_bg_opa(s_rail_voice_button, LV_OPA_COVER, 0);
        lv_obj_set_style_bg_color(s_rail_voice_button,
                                  lv_color_mix(COLOR_INK, COLOR_ACCENT, 32), LV_STATE_PRESSED);
        lv_obj_set_style_border_width(s_rail_voice_button, on_voice ? 2 : 0, 0);
        lv_obj_set_style_border_color(s_rail_voice_button, COLOR_INK, 0);
        lv_obj_invalidate(s_rail_voice_button);
    }
    if (s_header_ambient != NULL) {
        set_hidden(s_header_ambient, octo_page_hidden(OCTO_PAGE_SAVER));
        octo_design_button(s_header_ambient, false);
        lv_obj_set_style_radius(s_header_ambient, octo_theme_console() ? 0 : THEME_RADIUS_NAV, 0);
        lv_obj_set_style_bg_color(s_header_ambient, COLOR_CARD_2, 0);
        lv_obj_t *lbl = lv_obj_get_child(s_header_ambient, 0);
        if (lbl != NULL) {
            lv_obj_set_style_text_font(lbl, &lv_font_octo_ui_22, 0);
            lv_obj_set_style_text_color(lbl, COLOR_MUTED, 0);
        }
    }
}

/* 视图切换只负责显隐；数据填充仍在各 show_* 入口内完成。 */
static void octo_ui_set_view(octo_view_t view)
{
    /* 离开回复页即放弃录音，不上传用户已经放弃的音频。 */
    if (s_view == OCTO_VIEW_INPUT && view != OCTO_VIEW_INPUT && octo_audio_is_recording()) {
        octo_audio_cancel();
    }
    s_view = view;
    const bool is_root = is_root_view(view);
    if (is_root && view != OCTO_VIEW_VOICE) {
        s_last_root_view = view;
    }
    set_hidden(s_personal_panel, view != OCTO_VIEW_PERSONAL);
    const bool is_overlay =
        view == OCTO_VIEW_DETAIL || view == OCTO_VIEW_INPUT || view == OCTO_VIEW_ABOUT;

    set_hidden(s_header, !is_overlay);
    set_hidden(s_header_line, !is_overlay);
    set_hidden(s_brand_box, !is_overlay);
    set_hidden(s_back_button, !is_overlay);
    set_hidden(s_view_title, !is_overlay);
    if (is_overlay) {
        const char *title = "详情";
        if (view == OCTO_VIEW_INPUT) {
            title = "回复";
        } else if (view == OCTO_VIEW_ABOUT) {
            title = "关于";
        }
        lv_label_set_text(s_view_title, title);
    }
    set_hidden(s_nav, !is_root);

    set_hidden(s_page_inbox, view != OCTO_VIEW_LIST);
    set_hidden(s_page_usage, view != OCTO_VIEW_USAGE);
    set_hidden(s_page_consumption, view != OCTO_VIEW_CONSUMPTION);
    set_hidden(s_page_settings, view != OCTO_VIEW_SETTINGS);
    set_hidden(s_page_about, view != OCTO_VIEW_ABOUT);
    set_hidden(s_card, view != OCTO_VIEW_DETAIL);
    set_hidden(s_footer, view != OCTO_VIEW_DETAIL);
    set_hidden(s_page_input, view != OCTO_VIEW_INPUT);
    set_hidden(s_pair, view != OCTO_VIEW_PAIRING);
    update_nav();
    octo_bgm_on_foreground(view == OCTO_VIEW_USAGE || view == OCTO_VIEW_SETTINGS);
    if (view == OCTO_VIEW_USAGE || view == OCTO_VIEW_SETTINGS) {
        refresh_bgm_card();
    }
    if (view == OCTO_VIEW_INPUT && s_keyboard != NULL) {
        set_hidden(s_keyboard, true);
    }
    if (!is_root) {
        s_idle_seconds = 0;
        hide_screensaver();
    } else {
        s_idle_seconds = 0;
    }
    octo_assistant_ui_set_root(view == OCTO_VIEW_VOICE);
}

static void update_badges(void)
{
    refresh_saver_badge();
    if (s_nav_inbox_dot != NULL) {
        set_hidden(s_nav_inbox_dot, s_cache_count == 0);
    }
}

/* 网络层每次下发列表都先落入 UI 缓存，保证 tab 切换可以从本地拷贝重绘。 */
static void ingest_list(const octo_ui_activity_summary_t *items, size_t count)
{
    octo_assistant_ui_attention((unsigned)count);
    const size_t incoming = count < OCTO_UI_LIST_CAPACITY ? count : OCTO_UI_LIST_CAPACITY;
    bool arrived = false;
    if (s_inbox_primed && items != NULL) {
        for (size_t index = 0; index < incoming; ++index) {
            bool known = false;
            for (size_t seen = 0; seen < s_known_count; ++seen) {
                if (strcmp(s_known_ids[seen], items[index].id) == 0) {
                    known = true;
                    break;
                }
            }
            if (!known) {
                arrived = true;
                break;
            }
        }
    }

    s_cache_count = incoming;
    s_known_count = incoming;
    for (size_t index = 0; index < s_cache_count; ++index) {
        strlcpy(s_cache[index].id, items[index].id, sizeof(s_cache[index].id));
        strlcpy(s_cache[index].title, items[index].title, sizeof(s_cache[index].title));
        strlcpy(s_cache[index].created_at, items[index].created_at,
                sizeof(s_cache[index].created_at));
        s_cache_view[index].id = s_cache[index].id;
        s_cache_view[index].title = s_cache[index].title;
        s_cache_view[index].created_at = s_cache[index].created_at;
        strlcpy(s_known_ids[index], s_cache[index].id, sizeof(s_known_ids[index]));
    }
    s_inbox_primed = true;
    update_badges();
    if (arrived) {
        octo_chime_play();
    }
}

static void render_inbox(void)
{
    const size_t count = s_cache_count;
    if (count > 0) {
        lv_label_set_text_fmt(s_hero_count, "待处理 %d 条", (int)count);
        char local_time[6];
        if (octo_local_hhmm(s_cache[0].created_at, CONFIG_OCTO_TZ_OFFSET_MINUTES, local_time,
                            sizeof(local_time))) {
            lv_label_set_text(s_hero_recent, local_time);
        } else {
            lv_label_set_text(s_hero_recent, s_cache[0].created_at);
        }
    } else {
        lv_label_set_text(s_hero_count, "");
        lv_label_set_text(s_hero_recent, "");
    }

    const bool empty = count == 0 && s_observation_count == 0;
    set_hidden(s_hero, count == 0);
    set_hidden(s_list, empty);
    set_hidden(s_empty, !empty);
    if (empty) {
        lv_label_set_text(s_empty_title, s_online ? "当前没有待办事项" : "连接中断，等待同步");
        lv_label_set_text(s_empty_hint, s_online ? "可以刷新第一页，或切换查看历史记录。" : "连接恢复后，再刷新查看已授权的事项。");
        return;
    }

    lv_obj_clean(s_list);
    memset(s_row_ids, 0, sizeof(s_row_ids));

    for (size_t index = 0; index < count; ++index) {
        strlcpy(s_row_ids[index], s_cache_view[index].id, sizeof(s_row_ids[index]));

        lv_obj_t *row = lv_obj_create(s_list);
        lv_obj_set_size(row, lv_pct(100), ui_dim(92));
        make_flex_row(row, 16);
        lv_obj_set_style_pad_all(row, 20, LV_PART_MAIN);
        style_card(row);
        lv_obj_set_style_bg_color(row, COLOR_CARD_2, LV_PART_MAIN | LV_STATE_PRESSED);
        lv_obj_clear_flag(row, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_event_cb(row, row_event, LV_EVENT_CLICKED, (void *)(uintptr_t)index);

        make_icon_chip(row, s_cache_view[index].id, s_cache_view[index].title, 52, NULL);

        lv_obj_t *title = make_label(row, s_cache_view[index].title, COLOR_INK);
        lv_obj_set_style_text_font(title, &lv_font_octo_ui_29, LV_PART_MAIN);
        lv_obj_set_flex_grow(title, 1);
        lv_label_set_long_mode(title, LV_LABEL_LONG_DOT);

        lv_obj_t *time = lv_label_create(row);
        apply_cjk_font(time);
        lv_obj_set_width(time, 96);
        lv_obj_set_style_text_color(time, COLOR_MUTED, LV_PART_MAIN);
        lv_obj_set_style_text_align(time, LV_TEXT_ALIGN_RIGHT, LV_PART_MAIN);
        lv_label_set_long_mode(time, LV_LABEL_LONG_DOT);
        /* 行内显示按 CONFIG_OCTO_TZ_OFFSET_MINUTES 换算的本地 HH:MM；无法换算（非 Z 后缀或格式
         * 异常）时原样显示完整原串、不猜测时区，宽度不够时由 LVGL 省略号截断；完整时间进详情。 */
        char local_time[6];
        if (octo_local_hhmm(s_cache_view[index].created_at, CONFIG_OCTO_TZ_OFFSET_MINUTES,
                            local_time, sizeof(local_time))) {
            lv_label_set_text(time, local_time);
        } else {
            lv_label_set_text(time, s_cache_view[index].created_at);
        }

        make_chevron(row, true, COLOR_FAINT);
    }
    refresh_list_focus();
    for (size_t index = 0; index < s_observation_count; ++index) {
        lv_obj_t *row = lv_obj_create(s_list);
        lv_obj_set_size(row, lv_pct(100), LV_SIZE_CONTENT);
        lv_obj_set_style_pad_all(row, 20, LV_PART_MAIN);
        style_card(row);
        lv_obj_clear_flag(row, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_t *label = make_label(row, s_observations[index].text, COLOR_MUTED);
        lv_obj_set_width(label, lv_pct(100));
        lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
    }

}

static void show_list_locked(const octo_ui_activity_summary_t *items, size_t count)
{
    s_detail_id[0] = '\0';
    hide_banner();
    ingest_list(items, count);
    /* 待机页、设置与关于不被新事项打断：只更新缓存与计数。 */
    if ((is_root_view(s_view) && s_view != OCTO_VIEW_LIST) || s_view == OCTO_VIEW_ABOUT || s_view == OCTO_VIEW_PAIRING) {
        return;
    }
    render_inbox();
    octo_ui_set_view(coerce_view(OCTO_VIEW_LIST));
}

/* 顶栏与待机时钟：仅在 RTC/SNTP 校时成功后显示真实时间（本地年份早于 2025 年视为未校时），
 * 未校时显示 "--:--" 与 "等待校时"；校时失败只影响时钟本身，其余功能不受影响。 */
static time_t current_rtc_time(void)
{
    return s_test_time_override != 0 ? s_test_time_override : time(NULL);
}

static bool clock_synced(time_t *now_out)
{
    const time_t now = current_rtc_time();
    const time_t local = now + (time_t)CONFIG_OCTO_TZ_OFFSET_MINUTES * 60;
    struct tm broken_down;
    gmtime_r(&local, &broken_down);
    if (broken_down.tm_year + 1900 < 2025) {
        return false;
    }
    *now_out = now;
    return true;
}

static void refresh_clock(bool force)
{
    time_t now;
    if (!clock_synced(&now)) {
        if (force || !s_clock_waiting) {
            lv_label_set_text(s_header_time, "--:--");
            lv_label_set_text(s_header_date, "");
            s_clock_waiting = true;
        }
        return;
    }

    const time_t local = now + (time_t)CONFIG_OCTO_TZ_OFFSET_MINUTES * 60;
    struct tm broken_down;
    gmtime_r(&local, &broken_down);

    char hhmm[6];
    snprintf(hhmm, sizeof(hhmm), "%02d:%02d", broken_down.tm_hour, broken_down.tm_min);
    if (force || s_clock_waiting || strcmp(lv_label_get_text(s_header_time), hhmm) != 0) {
        lv_label_set_text(s_header_time, hhmm);
        lv_label_set_text_fmt(s_header_date, "%d月%d日 %s", broken_down.tm_mon + 1,
                              broken_down.tm_mday,
                              s_weekday_names[broken_down.tm_wday % 7]);
        s_clock_waiting = false;
    }
}

/* r6 事实的窗口名称来自投影；旧快照仍可按分钟数派生。 */
static void quota_window_name(const octo_quota_window_t *window, char *out, size_t out_size)
{
    if (window->title[0] != '\0') {
        strlcpy(out, window->title, out_size);
        return;
    }
    if (window->window_minutes > 0 && window->window_minutes % 1440 == 0) {
        snprintf(out, out_size, "%d 天", window->window_minutes / 1440);
    } else if (window->window_minutes > 0 && window->window_minutes < 1440 &&
               window->window_minutes % 60 == 0) {
        snprintf(out, out_size, "%d 小时", window->window_minutes / 60);
    } else if (window->window_minutes > 0) {
        snprintf(out, out_size, "%d 分钟", window->window_minutes);
    } else {
        strlcpy(out, "窗口未知", out_size);
    }
}

static void format_reset_countdown(time_t resets_at, time_t now, char *out, size_t out_size)
{
    const long diff = (long)(resets_at - now);
    if (diff <= 0) {
        strlcpy(out, "已到期，等待重置", out_size);
        return;
    }
    const long hours = diff / 3600;
    const long minutes = (diff % 3600) / 60;
    if (hours > 0) {
        snprintf(out, out_size, "%ld 时 %ld 分后重置", hours, minutes);
    } else {
        snprintf(out, out_size, "%ld 分后重置", minutes > 0 ? minutes : 1);
    }
}

static void refresh_quota_countdowns(void)
{
    time_t now;
    if (!clock_synced(&now)) {
        return;
    }
    for (size_t index = 0; index < s_quota_countdown_count; ++index) {
        char text[32];
        format_reset_countdown(s_quota_countdowns[index].resets_at, now, text, sizeof(text));
        lv_label_set_text(s_quota_countdowns[index].label, text);
    }
}

/* 单窗口视图：名称 + 巨型百分比一行，14px 圆角用量条一行，重置倒计时 + 采样状态一行。
 * stale 行整体降饱和、采样行追加「已过期」；used_percent 为 null 时只显示「—」，不画 0%。 */
static void quota_window_view(lv_obj_t *parent, const octo_quota_window_t *window, bool compact)
{
    const lv_color_t ink = window->stale ? COLOR_FAINT : COLOR_TEXT;
    const lv_color_t meta = window->stale ? COLOR_FAINT : COLOR_MUTED;
    lv_color_t indicator = COLOR_ACCENT;
    if (window->stale) {
        indicator = COLOR_MUTED;
    } else if (window->has_value && window->used_percent >= 100.0f) {
        indicator = COLOR_RED;
    } else if (window->has_value && window->used_percent > 90.0f) {
        indicator = COLOR_AMBER;
    }
    const lv_color_t pct_color = window->stale ? COLOR_FAINT
                                 : (window->has_value && window->used_percent > 90.0f) ? indicator
                                                                                       : COLOR_INK;

    lv_obj_t *block = make_container(parent, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_set_flex_flow(block, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(block, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_row(block, compact ? 10 : 14, LV_PART_MAIN);

    lv_obj_t *head = make_container(block, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_set_flex_flow(head, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(head, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_END,
                          LV_FLEX_ALIGN_END);
    lv_obj_set_style_pad_column(head, 12, LV_PART_MAIN);
    char name[40];
    quota_window_name(window, name, sizeof(name));
    lv_obj_t *name_label = make_label(head, name, ink);
    lv_obj_set_style_text_font(name_label, compact ? &lv_font_octo_ui_25 : &lv_font_octo_ui_29,
                               LV_PART_MAIN);
    lv_obj_set_flex_grow(name_label, 1);
    lv_label_set_long_mode(name_label, LV_LABEL_LONG_DOT);

    const int rounded_pct = window->has_value
                            ? (int)(window->used_percent >= 0.0f ? window->used_percent + 0.5f
                                                                 : window->used_percent - 0.5f)
                            : -1;
    if (!compact && window->has_value && rounded_pct >= 0 && rounded_pct <= 9999) {
        /* lv_font_octo_pair_56 contains digits 0..9; pair it cleanly with '%' in ui_32. */
        lv_obj_t *pct_row = make_container(head, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
        lv_obj_set_flex_flow(pct_row, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(pct_row, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_END);
        lv_obj_set_style_pad_column(pct_row, 4, LV_PART_MAIN);

        lv_obj_t *digits = lv_label_create(pct_row);
        lv_obj_set_style_text_font(digits, &lv_font_octo_pair_56, LV_PART_MAIN);
        lv_obj_set_style_text_color(digits, pct_color, LV_PART_MAIN);
        lv_label_set_text_fmt(digits, "%d", rounded_pct);

        lv_obj_t *unit = lv_label_create(pct_row);
        lv_obj_set_style_text_font(unit, &lv_font_octo_ui_32, LV_PART_MAIN);
        lv_obj_set_style_text_color(unit, pct_color, LV_PART_MAIN);
        lv_obj_set_style_pad_bottom(unit, 6, LV_PART_MAIN);
        lv_label_set_text(unit, "%");
    } else {
        lv_obj_t *percent = lv_label_create(head);
        lv_obj_set_style_text_color(percent, pct_color, LV_PART_MAIN);
        lv_obj_set_style_text_font(percent, &lv_font_octo_ui_32, LV_PART_MAIN);
        lv_obj_set_style_text_align(percent, LV_TEXT_ALIGN_RIGHT, LV_PART_MAIN);
        if (window->has_value) {
            lv_label_set_text_fmt(percent, "%.0f%%", (double)window->used_percent);
        } else {
            lv_label_set_text(percent, "—");
        }
    }

    lv_obj_t *bar = lv_bar_create(block);
    lv_obj_set_width(bar, lv_pct(100));
    lv_obj_set_height(bar, 14);
    lv_bar_set_range(bar, 0, 100);
    lv_obj_set_style_radius(bar, 7, LV_PART_MAIN);
    lv_obj_set_style_radius(bar, 7, LV_PART_INDICATOR);
    lv_obj_set_style_bg_color(bar, COLOR_CARD_2, LV_PART_MAIN);
    lv_obj_set_style_bg_color(bar, indicator, LV_PART_INDICATOR);
    int fill = 0;
    if (window->has_value) {
        fill = window->used_percent < 0.0f    ? 0
               : window->used_percent > 100.0f ? 100
                                               : (int)window->used_percent;
    }
    lv_bar_set_value(bar, fill, LV_ANIM_OFF);

    lv_obj_t *meta_row = make_container(block, lv_pct(100), LV_SIZE_CONTENT);
    make_flex_row(meta_row, 12);

    lv_obj_t *countdown = make_label(meta_row, "", meta);
    lv_obj_set_style_text_font(countdown, &lv_font_octo_ui_25, LV_PART_MAIN);
    lv_obj_set_flex_grow(countdown, 1);
    lv_label_set_long_mode(countdown, LV_LABEL_LONG_DOT);
    time_t resets_at;
    if (parse_iso8601_utc(window->resets_at, &resets_at)) {
        if (s_quota_countdown_count <
            sizeof(s_quota_countdowns) / sizeof(s_quota_countdowns[0])) {
            s_quota_countdowns[s_quota_countdown_count].label = countdown;
            s_quota_countdowns[s_quota_countdown_count].resets_at = resets_at;
            ++s_quota_countdown_count;
        }
        time_t now;
        if (clock_synced(&now)) {
            char text[32];
            format_reset_countdown(resets_at, now, text, sizeof(text));
            lv_label_set_text(countdown, text);
        } else {
            lv_label_set_text(countdown, window->reset_description);
        }
    } else if (window->reset_description[0] != '\0') {
        lv_label_set_text(countdown, window->reset_description);
    } else if (window->stale) {
        lv_label_set_text(countdown, "数据已过期");
    }

    lv_obj_t *sampled = lv_label_create(meta_row);
    lv_obj_set_style_text_font(sampled, &lv_font_octo_ui_22, LV_PART_MAIN);
    lv_obj_set_style_text_color(sampled, COLOR_FAINT, LV_PART_MAIN);
    lv_obj_set_style_text_align(sampled, LV_TEXT_ALIGN_RIGHT, LV_PART_MAIN);
    char local_time[6];
    if (octo_local_hhmm(window->sampled_at, CONFIG_OCTO_TZ_OFFSET_MINUTES, local_time,
                        sizeof(local_time))) {
        lv_label_set_text_fmt(sampled, "%s%s", local_time,
                              window->stale ? " · 已过期" : "");
    } else if (window->sampled_at[0] != '\0') {
        lv_label_set_text_fmt(sampled, "%s%s", window->sampled_at,
                              window->stale ? " · 已过期" : "");
    } else {
        lv_label_set_text(sampled, window->stale ? "已过期" : "");
    }
}

static void quota_account_card(const octo_quota_account_t *account)
{
    lv_obj_t *card = lv_obj_create(s_quota_list);
    lv_obj_set_size(card, 528, 540);
    lv_obj_set_flex_flow(card, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(card, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(card, 28, LV_PART_MAIN);
    lv_obj_set_style_pad_row(card, 20, LV_PART_MAIN);
    style_card(card);
    lv_obj_clear_flag(card, LV_OBJ_FLAG_SCROLLABLE);

    bool opaque_id = strlen(account->account) >= 24;
    for (const char *c = account->account; *c && opaque_id; c++) {
        if (!isxdigit((unsigned char)*c) && *c != '-') {
            opaque_id = false;
        }
    }
    const char *provider_text = account->provider[0] ? account->provider : "用量";
    const char *sub_text = account->label[0] ? account->label : (!opaque_id ? account->account : "");
    if (sub_text[0] && strcmp(sub_text, provider_text) == 0) {
        sub_text = (!opaque_id && strcmp(account->account, provider_text) != 0) ? account->account : "";
    }

    lv_obj_t *card_head = make_container(card, lv_pct(100), LV_SIZE_CONTENT);
    lv_obj_set_flex_flow(card_head, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(card_head, 6, LV_PART_MAIN);

    lv_obj_t *heading = make_label(card_head, provider_text, COLOR_INK);
    lv_obj_set_style_text_font(heading, &lv_font_octo_ui_32, LV_PART_MAIN);
    lv_obj_set_width(heading, 472);
    lv_label_set_long_mode(heading, LV_LABEL_LONG_DOT);

    if (sub_text[0]) {
        lv_obj_t *sub = make_label(card_head, sub_text, COLOR_MUTED);
        lv_obj_set_style_text_font(sub, &lv_font_octo_ui_25, LV_PART_MAIN);
        lv_obj_set_width(sub, 472);
        lv_label_set_long_mode(sub, LV_LABEL_LONG_DOT);
    }

    lv_obj_t *divider = lv_obj_create(card);
    lv_obj_set_size(divider, lv_pct(100), 1);
    lv_obj_set_style_bg_color(divider, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(divider, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_width(divider, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_all(divider, 0, LV_PART_MAIN);
    lv_obj_clear_flag(divider, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

    lv_obj_t *windows_box = make_container(card, lv_pct(100), 0);
    lv_obj_set_flex_grow(windows_box, 1);
    lv_obj_set_flex_flow(windows_box, LV_FLEX_FLOW_COLUMN);
    const bool compact = account->window_count > 2;
    lv_obj_set_flex_align(windows_box,
                          compact ? LV_FLEX_ALIGN_START : LV_FLEX_ALIGN_SPACE_AROUND,
                          LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_row(windows_box, compact ? 16 : 24, LV_PART_MAIN);
    if (compact) {
        lv_obj_add_flag(windows_box, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_scroll_dir(windows_box, LV_DIR_VER);
    }

    for (size_t index = 0; index < account->window_count; ++index) {
        quota_window_view(windows_box, &account->windows[index], compact);
    }
}

/* 无数据时的诚实状态卡：明确标注原因，不展示虚构数字。 */
static void quota_state_card(const char *title, const char *detail, const char *hint)
{
    lv_obj_t *card = lv_obj_create(s_quota_list);
    lv_obj_set_size(card, 1080, 540);
    lv_obj_set_flex_flow(card, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(card, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(card, 36, LV_PART_MAIN);
    lv_obj_set_style_pad_row(card, 16, LV_PART_MAIN);
    style_card(card);
    lv_obj_clear_flag(card, LV_OBJ_FLAG_SCROLLABLE);

    lv_obj_t *title_lbl = make_label(card, title, COLOR_INK);
    lv_obj_set_style_text_font(title_lbl, &lv_font_octo_ui_32, LV_PART_MAIN);
    if (detail != NULL && detail[0] != '\0') {
        lv_obj_t *detail_label = make_label(card, detail, COLOR_MUTED);
        lv_obj_set_style_text_font(detail_label, &lv_font_octo_ui_25, LV_PART_MAIN);
        lv_obj_set_width(detail_label, 980);
        lv_label_set_long_mode(detail_label, LV_LABEL_LONG_WRAP);
    }
    if (hint != NULL && hint[0] != '\0') {
        lv_obj_t *hint_lbl = make_label(card, hint, COLOR_FAINT);
        lv_obj_set_style_text_font(hint_lbl, &lv_font_octo_ui_22, LV_PART_MAIN);
    }
}

/* 用量页眉行辅助信息：多于 2 个账号时标出组页码，并附投影时刻。 */
static void update_quota_meta(void)
{
    if (s_quota_meta == NULL) {
        return;
    }
    if (!s_quota_received) {
        lv_label_set_text(s_quota_meta, "");
        return;
    }
    const size_t total = s_quota.account_count;
    const size_t pages = (total + 1) / 2;
    if (pages > 0 && s_quota_page >= pages) {
        s_quota_page = 0;
    }
    char page_info[32];
    page_info[0] = '\0';
    if (total > 2) {
        snprintf(page_info, sizeof(page_info), "第 %u / %u 组",
                 (unsigned)(s_quota_page + 1), (unsigned)pages);
    }
    if (octo_theme_console()) {
        lv_label_set_text(s_quota_meta, page_info);
        return;
    }
    char local_time[6];
    const bool has_generated =
        octo_local_hhmm(s_quota.generated_at, CONFIG_OCTO_TZ_OFFSET_MINUTES, local_time,
                        sizeof(local_time));
    if (page_info[0] != '\0' && has_generated) {
        lv_label_set_text_fmt(s_quota_meta, "%s · 投影 %s", page_info, local_time);
    } else if (page_info[0] != '\0') {
        lv_label_set_text(s_quota_meta, page_info);
    } else if (has_generated) {
        lv_label_set_text_fmt(s_quota_meta, "投影 %s", local_time);
    } else {
        lv_label_set_text(s_quota_meta, "");
    }
}

static void render_quota(void)
{
    if (s_quota_list == NULL) {
        return;
    }
    const bool has_pager =
        !s_quota_forbidden && s_quota_received && s_quota.account_count > 2;
    if (!has_pager) {
        s_quota_page = 0;
    } else {
        const size_t pages = (s_quota.account_count + 1) / 2;
        if (s_quota_page >= pages) {
            s_quota_page = 0;
        }
    }
    set_hidden(s_quota_pager, !has_pager);
    update_quota_meta();
    lv_obj_clean(s_quota_list);
    s_quota_countdown_count = 0;

    if (s_quota_forbidden) {
        quota_state_card("未授予用量查看权限", "需要 owner 批准 quota:view 后重新连接",
                         NULL);
        return;
    }
    if (!s_quota_received) {
        quota_state_card("等待网关用量投影", "网关尚未下发用量数据",
                         "旧版网关没有用量通道，连接正常时也会保持此状态");
        return;
    }
    if (s_quota.account_count == 0 && !s_quota.sampler_configured) {
        quota_state_card("用量数据源未配置", "网关采样器未配置账号凭据", NULL);
        return;
    }
    if (s_quota.account_count == 0) {
        if (s_quota.sampler_last_error[0] != '\0') {
            char hint[48];
            hint[0] = '\0';
            char local_time[6];
            if (octo_local_hhmm(s_quota.sampler_last_success_at, CONFIG_OCTO_TZ_OFFSET_MINUTES,
                                local_time, sizeof(local_time))) {
                snprintf(hint, sizeof(hint), "上次成功采样 %s", local_time);
            }
            quota_state_card("采样失败", s_quota.sampler_last_error, hint);
        } else {
            quota_state_card("等待首次采样…", "网关已配置采样器，首个样本到达后展示", NULL);
        }
        return;
    }
    const size_t start = s_quota_page * 2;
    const size_t end = start + 2 < s_quota.account_count ? start + 2 : s_quota.account_count;
    for (size_t index = start; index < end; ++index) {
        quota_account_card(&s_quota.accounts[index]);
    }
}

static bool saver_item_waiting(const char *title)
{
    if (title == NULL || title[0] == '\0') {
        return false;
    }
    return strstr(title, "等待你确认") != NULL ||
           strstr(title, "等待你处理") != NULL ||
           strstr(title, "需要你确认") != NULL ||
           strstr(title, "待你确认") != NULL ||
           strstr(title, "待确认") != NULL ||
           strstr(title, "请确认") != NULL;
}

static size_t saver_waiting_count(void)
{
    if (!s_authenticated) {
        return 0;
    }
    size_t waiting = 0;
    for (size_t index = 0; index < s_cache_count; ++index) {
        if (saver_item_waiting(s_cache[index].title)) {
            ++waiting;
        }
    }
    return waiting;
}

static void refresh_saver_badge(void)
{
    if (s_saver_badge == NULL || s_saver_badge_label == NULL || s_saver_badge_dot == NULL) {
        return;
    }
    set_hidden(s_saver_badge, false);
    if (!s_authenticated) {
        set_hidden(s_saver_badge_dot, true);
        lv_obj_set_style_text_color(s_saver_badge_label, COLOR_MUTED, LV_PART_MAIN);
        lv_label_set_text(s_saver_badge_label, s_paired ? "等待重连" : "Anyvia");
        return;
    }
    const size_t waiting = saver_waiting_count();
    if (waiting > 0) {
        set_hidden(s_saver_badge_dot, false);
        lv_obj_set_style_bg_color(s_saver_badge_dot, COLOR_ACCENT, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_saver_badge_label, COLOR_ACCENT, LV_PART_MAIN);
        lv_label_set_text_fmt(s_saver_badge_label, "等待你确认 · %u", (unsigned)waiting);
        return;
    }
    if (s_cache_count > 0) {
        set_hidden(s_saver_badge_dot, false);
        lv_obj_set_style_bg_color(s_saver_badge_dot, COLOR_ACCENT, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_saver_badge_label, COLOR_ACCENT, LV_PART_MAIN);
        lv_label_set_text_fmt(s_saver_badge_label, "%u 项待查看", (unsigned)s_cache_count);
        return;
    }
    set_hidden(s_saver_badge_dot, true);
    lv_obj_set_style_text_color(s_saver_badge_label, COLOR_FAINT, LV_PART_MAIN);
    lv_label_set_text(s_saver_badge_label, "Anyvia · 安静");
}

static const octo_quota_window_t *pick_saver_window(const octo_quota_account_t *account)
{
    const octo_quota_window_t *best = NULL;
    for (size_t index = 0; index < account->window_count; ++index) {
        const octo_quota_window_t *window = &account->windows[index];
        if (!window->has_value) {
            continue;
        }
        if (best == NULL) {
            best = window;
            continue;
        }
        if (best->stale && !window->stale) {
            best = window;
            continue;
        }
        if (best->stale == window->stale && window->used_percent > best->used_percent) {
            best = window;
        }
    }
    if (best != NULL) {
        return best;
    }
    return account->window_count > 0 ? &account->windows[0] : NULL;
}

static bool saver_has_usage(void)
{
    if (!s_quota_received) {
        return false;
    }
    for (size_t index = 0; index < s_quota.account_count; ++index) {
        if (pick_saver_window(&s_quota.accounts[index]) != NULL) {
            return true;
        }
    }
    return false;
}

static bool saver_has_now_playing(octo_bgm_status_t *status_out)
{
    octo_bgm_status_t status;
    if (!octo_bgm_available()) {
        return false;
    }
    octo_bgm_get_status(&status);
    /* 有当前曲目就显示：暂停后仍可点条恢复，开播瞬间也不会先消失。 */
    const bool active = status.track[0] != '\0';
    if (status_out != NULL) {
        *status_out = status;
    }
    return active;
}

static void copy_track_title(char *out, size_t out_size, const char *track)
{
    if (out == NULL || out_size == 0) {
        return;
    }
    if (track == NULL || track[0] == '\0') {
        out[0] = '\0';
        return;
    }
    strlcpy(out, track, out_size);
    const size_t n = strlen(out);
    if (n >= 4) {
        const char ext0 = out[n - 4];
        const char ext1 = out[n - 3];
        const char ext2 = out[n - 2];
        const char ext3 = out[n - 1];
        if (ext0 == '.' && (ext1 == 'w' || ext1 == 'W') && (ext2 == 'a' || ext2 == 'A') &&
            (ext3 == 'v' || ext3 == 'V')) {
            out[n - 4] = '\0';
        }
    }
}

static void style_saver_nowplaying(bool with_photo)
{
    (void)with_photo;
    if (s_saver_nowplaying == NULL) {
        return;
    }
    lv_obj_set_style_bg_opa(s_saver_nowplaying, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_saver_nowplaying, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(s_saver_nowplaying, 0, LV_PART_MAIN);
    if (s_saver_nowplaying_title != NULL) {
        lv_obj_set_style_text_color(s_saver_nowplaying_title, COLOR_INK, LV_PART_MAIN);
    }
    if (s_saver_nowplaying_meta != NULL) {
        lv_obj_set_style_text_color(s_saver_nowplaying_meta, COLOR_FAINT, LV_PART_MAIN);
    }
    for (int index = 0; index < 3; ++index) {
        if (s_saver_nowplaying_eq[index] != NULL) {
            lv_obj_set_style_bg_color(s_saver_nowplaying_eq[index], COLOR_ACCENT, LV_PART_MAIN);
        }
    }
}

static void style_saver_panel(lv_obj_t *object, bool glass, lv_coord_t pad)
{
    if (object == NULL) {
        return;
    }
    lv_obj_set_style_bg_color(object, COLOR_BG, LV_PART_MAIN);
    lv_obj_set_style_border_color(object, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_radius(object, THEME_RADIUS_NAV, LV_PART_MAIN);
    if (glass) {
        lv_obj_set_style_bg_opa(object, LV_OPA_70, LV_PART_MAIN);
        lv_obj_set_style_border_width(object, 1, LV_PART_MAIN);
        lv_obj_set_style_pad_all(object, pad, LV_PART_MAIN);
    } else {
        lv_obj_set_style_bg_opa(object, LV_OPA_TRANSP, LV_PART_MAIN);
        lv_obj_set_style_border_width(object, 0, LV_PART_MAIN);
        lv_obj_set_style_pad_all(object, 0, LV_PART_MAIN);
    }
}

static void style_saver_usage_cards(bool with_photo)
{
    for (int index = 0; index < OCTO_SAVER_USAGE_ROWS; ++index) {
        lv_obj_t *row = s_saver_usage_row[index];
        if (row == NULL) {
            continue;
        }
        lv_obj_set_style_bg_color(row, COLOR_CARD, LV_PART_MAIN);
        lv_obj_set_style_bg_opa(row, with_photo ? LV_OPA_80 : LV_OPA_COVER, LV_PART_MAIN);
        lv_obj_set_style_border_width(row, 0, LV_PART_MAIN);
        lv_obj_set_style_radius(row, 22, LV_PART_MAIN);
        lv_obj_set_style_pad_hor(row, 28, LV_PART_MAIN);
        lv_obj_set_style_pad_ver(row, 26, LV_PART_MAIN);
        lv_obj_set_style_pad_row(row, 18, LV_PART_MAIN);
        lv_obj_set_style_shadow_width(row, 0, LV_PART_MAIN);
    }
}

static void set_pair_value(lv_obj_t *tens, lv_obj_t *ones, int value)
{
    if (tens == NULL || ones == NULL) {
        return;
    }
    lv_label_set_text_fmt(tens, "%d", value / 10);
    lv_label_set_text_fmt(ones, "%d", value % 10);
}

static void append_meta_part(char *text, size_t text_size, const char *part)
{
    if (part == NULL || part[0] == '\0') {
        return;
    }
    if (text[0] == '\0') {
        strlcpy(text, part, text_size);
    } else {
        strlcat(text, " · ", text_size);
        strlcat(text, part, text_size);
    }
}

static void refresh_saver_meta(void)
{
    if (s_ambient_meta == NULL) {
        return;
    }
    char weather[OCTO_WEATHER_TEXT_MAX];
    weather[0] = '\0';
    const bool have_weather = octo_weather_copy(weather, sizeof(weather));
    char text[48];
    text[0] = '\0';
    append_meta_part(text, sizeof(text), s_saver_weekday);
    if (have_weather) {
        append_meta_part(text, sizeof(text), weather);
    } else if (s_online && !saver_has_usage()) {
        append_meta_part(text, sizeof(text), "已连接");
    }
    if (text[0] == '\0') {
        set_hidden(s_ambient_meta, true);
        return;
    }
    lv_label_set_text(s_ambient_meta, text);
    set_hidden(s_ambient_meta, false);
}

static void refresh_saver_usage(void)
{
    if (s_saver_usage == NULL) {
        return;
    }
    size_t shown = 0;
    if (s_quota_received) {
        for (size_t index = 0; index < s_quota.account_count && shown < OCTO_SAVER_USAGE_ROWS;
             ++index) {
            const octo_quota_account_t *account = &s_quota.accounts[index];
            const octo_quota_window_t *window = pick_saver_window(account);
            if (window == NULL) {
                continue;
            }
            const char *name = account->label[0] != '\0'   ? account->label
                               : account->account[0] != '\0' ? account->account
                                                             : account->provider;
            char window_name[40];
            quota_window_name(window, window_name, sizeof(window_name));
            char title[128];
            snprintf(title, sizeof(title), "%s · %s", name, window_name);
            lv_label_set_text(s_saver_usage_name[shown], title);
            lv_obj_set_style_text_color(s_saver_usage_name[shown],
                                        window->stale ? COLOR_FAINT : COLOR_TEXT, LV_PART_MAIN);
            if (window->has_value) {
                lv_label_set_text_fmt(s_saver_usage_pct[shown], "%.0f%%",
                                      (double)window->used_percent);
            } else {
                lv_label_set_text(s_saver_usage_pct[shown], "—");
            }

            lv_color_t indicator = COLOR_ACCENT;
            if (window->stale) {
                indicator = COLOR_MUTED;
            } else if (window->has_value && window->used_percent >= 100.0f) {
                indicator = COLOR_RED;
            } else if (window->has_value && window->used_percent > 90.0f) {
                indicator = COLOR_AMBER;
            }
            lv_obj_set_style_text_color(s_saver_usage_pct[shown],
                                        window->stale ? COLOR_FAINT : indicator, LV_PART_MAIN);
            lv_obj_set_style_bg_color(s_saver_usage_bar[shown], COLOR_CARD_2, LV_PART_MAIN);
            lv_obj_set_style_bg_color(s_saver_usage_bar[shown], indicator, LV_PART_INDICATOR);
            int fill = 0;
            if (window->has_value) {
                fill = window->used_percent < 0.0f     ? 0
                       : window->used_percent > 100.0f ? 100
                                                       : (int)window->used_percent;
            }
            lv_bar_set_value(s_saver_usage_bar[shown], fill, LV_ANIM_OFF);
            set_hidden(s_saver_usage_row[shown], false);
            ++shown;
        }
    }
    for (size_t index = shown; index < OCTO_SAVER_USAGE_ROWS; ++index) {
        set_hidden(s_saver_usage_row[index], true);
    }
}

static void refresh_saver_nowplaying(void)
{
    if (s_saver_nowplaying == NULL) {
        return;
    }
    octo_bgm_status_t status;
    if (!saver_has_now_playing(&status)) {
        set_hidden(s_saver_nowplaying, true);
        return;
    }

    char title[OCTO_BGM_NAME_MAX];
    copy_track_title(title, sizeof(title), status.track);
    if (title[0] == '\0') {
        strlcpy(title, status.status[0] != '\0' ? status.status : "背景音乐", sizeof(title));
    }
    lv_label_set_text(s_saver_nowplaying_title, title);

    char meta[64];
    meta[0] = '\0';
    const char *folder = status.folder[0] != '\0' ? status.folder : NULL;
    if (status.filter_all && folder == NULL) {
        folder = "全部";
    }
    append_meta_part(meta, sizeof(meta), folder);
    append_meta_part(meta, sizeof(meta), status.playing ? "正在播放" : "已暂停");
    lv_label_set_text(s_saver_nowplaying_meta, meta[0] != '\0' ? meta : "正在播放");

    static const lv_coord_t eq[4][3] = {
        { 4, 12, 6 },
        { 10, 5, 12 },
        { 6, 12, 4 },
        { 12, 6, 10 },
    };
    if (status.playing) {
        s_saver_nowplaying_phase = (uint8_t)((s_saver_nowplaying_phase + 1) & 3);
    }
    const lv_coord_t *heights = eq[s_saver_nowplaying_phase];
    for (int index = 0; index < 3; ++index) {
        if (s_saver_nowplaying_eq[index] != NULL) {
            lv_obj_set_height(s_saver_nowplaying_eq[index],
                              status.playing ? heights[index] : 4);
        }
    }
    set_hidden(s_saver_nowplaying, false);
}

static lv_color_t saver_canvas_color(void)
{
    return octo_theme_skin() == OCTO_SKIN_NIGHT ? lv_color_hex(OCTO_SAVER_DARK_CHARCOAL)
                                                : COLOR_BG;
}

static void refresh_timepiece(bool force)
{
    (void)force;
    if (s_time_row == NULL || s_ambient_date == NULL) {
        return;
    }
    set_hidden(s_date_row, true);
    set_hidden(s_ambient_waiting, true);
    set_hidden(s_ambient_meta, true);
    set_hidden(s_saver_usage, true);
    set_hidden(s_saver_nowplaying, true);
    set_hidden(s_time_row, false);
    set_hidden(s_ambient_date, false);

    time_t now;
    if (!clock_synced(&now)) {
        s_saver_weekday[0] = '\0';
        strlcpy(s_saver_clock_str, "--:--", sizeof(s_saver_clock_str));
        for (int index = 0; index < 4; ++index) {
            set_hidden(s_ambient_digits[index], true);
            set_hidden(s_ambient_dashes[index], false);
        }
        lv_obj_set_style_text_color(s_ambient_date, COLOR_MUTED, LV_PART_MAIN);
        lv_label_set_text(s_ambient_date, "等待校时");
        return;
    }

    const time_t local = now + (time_t)CONFIG_OCTO_TZ_OFFSET_MINUTES * 60;
    struct tm broken_down;
    gmtime_r(&local, &broken_down);
    snprintf(s_saver_clock_str, sizeof(s_saver_clock_str), "%02d:%02d",
             broken_down.tm_hour, broken_down.tm_min);
    const char *weekday = s_weekday_names[broken_down.tm_wday % 7];
    strlcpy(s_saver_weekday, weekday, sizeof(s_saver_weekday));
    set_pair_value(s_date_month[0], s_date_month[1], broken_down.tm_mon + 1);
    set_pair_value(s_date_day[0], s_date_day[1], broken_down.tm_mday);

    const int digit_offsets[4] = { 0, 1, 3, 4 };
    for (int index = 0; index < 4; ++index) {
        char glyph[2] = { s_saver_clock_str[digit_offsets[index]], '\0' };
        lv_label_set_text(s_ambient_digits[index], glyph);
        set_hidden(s_ambient_digits[index], false);
        set_hidden(s_ambient_dashes[index], true);
    }

    char weather[OCTO_WEATHER_TEXT_MAX];
    weather[0] = '\0';
    const bool have_weather = octo_weather_copy(weather, sizeof(weather)) && weather[0] != '\0';
    lv_obj_set_style_text_color(s_ambient_date, COLOR_TEXT, LV_PART_MAIN);
    if (have_weather) {
        lv_label_set_text_fmt(s_ambient_date, "%d月%d日 %s · %s",
                              broken_down.tm_mon + 1, broken_down.tm_mday, weekday, weather);
    } else {
        lv_label_set_text_fmt(s_ambient_date, "%d月%d日 %s",
                              broken_down.tm_mon + 1, broken_down.tm_mday, weekday);
    }
    (void)saver_has_usage;
    (void)refresh_saver_usage;
    (void)refresh_saver_meta;
    (void)refresh_saver_nowplaying;
}

static void layout_timepiece(bool with_photo)
{
    (void)with_photo;
    if (s_saver == NULL || s_timepiece == NULL || s_saver_stage == NULL) {
        return;
    }
    lv_obj_set_style_bg_color(s_saver, saver_canvas_color(), LV_PART_MAIN);
    set_hidden(s_saver_image, true);
    set_hidden(s_saver_veil, true);
    set_hidden(s_timepiece_ring, true);
    set_hidden(s_date_row, true);
    set_hidden(s_ambient_waiting, true);
    set_hidden(s_ambient_meta, true);
    set_hidden(s_saver_usage, true);
    set_hidden(s_saver_nowplaying, true);

    /* 62 : 38 Horizontal Braun Desk Chronometer (1280x720, top-right (1209,56) unobstructed):
     * Left Zone:  x = 76..760  (w = 684), y = 286..434 (h = 148, vertically centered)
     * Divider:    x = 780..782 (w = 2),   y = 296..424 (h = 128)
     * Right Zone: x = 804..1176 (w = 372), y = 292..428 (h = 136) */
    lv_obj_set_pos(s_saver_stage, 76, 286);
    lv_obj_set_size(s_saver_stage, 684, OCTO_SAVER_DIGIT_H);
    lv_obj_set_pos(s_timepiece, 0, 0);
    lv_obj_set_size(s_timepiece, 684, OCTO_SAVER_DIGIT_H);
    style_saver_panel(s_timepiece, false, 0);
    style_saver_panel(s_saver_usage, false, 0);
    style_saver_usage_cards(false);
    style_saver_nowplaying(false);
    if (s_saver_divider != NULL) {
        lv_obj_set_pos(s_saver_divider, 780, 296);
        lv_obj_set_size(s_saver_divider, 2, 128);
        lv_obj_set_style_bg_color(s_saver_divider, COLOR_LINE, LV_PART_MAIN);
        lv_obj_set_style_bg_opa(s_saver_divider, LV_OPA_70, LV_PART_MAIN);
        set_hidden(s_saver_divider, false);
    }
    if (s_saver_right != NULL) {
        lv_obj_set_pos(s_saver_right, 804, 292);
        lv_obj_set_size(s_saver_right, 372, 136);
        set_hidden(s_saver_right, false);
    }
}

static void hide_screensaver(void)
{
    s_idle_seconds=0;
    lv_display_trigger_activity(NULL);
    octo_ambient_hide();
    if (!s_saver_shown) {
        octo_photos_set_active(false);
        s_wake_chime_pending = false;
        return;
    }
    s_saver_shown = false;
    set_hidden(s_saver, true);
    octo_photos_set_active(false);
    if (s_wake_chime_pending) {
        s_wake_chime_pending = false;
        if (octo_theme_wake_chime()) {
            octo_chime_play();
        }
    }
}

static void ambient_leave(void) { s_idle_seconds = 0; lv_display_trigger_activity(NULL); hide_screensaver(); }
static void ambient_navigate(octo_page_t page){octo_view_t view;if(page_view(page,&view)){ambient_leave();go_root(view);}}

static void show_screensaver(void)
{
    if (s_saver == NULL || octo_page_hidden(OCTO_PAGE_SAVER)) {
        return;
    }
    s_saver_shown = true;
    octo_photos_set_active(false);
    octo_ambient_hide();
    layout_timepiece(false);
    set_hidden(s_saver, false);
    lv_obj_move_foreground(s_saver);
    refresh_timepiece(true);
    refresh_saver_badge();
}

static void saver_click_event(lv_event_t *event)
{
    (void)event;
    if (octo_ambient_is_editing()) {
        return;
    }
    s_idle_seconds = 0;
    s_wake_chime_pending = true;
    hide_screensaver();
    if ((!s_paired && !s_authenticated && s_pair_has_code) || s_view == OCTO_VIEW_PAIRING) {
        octo_ui_set_view(OCTO_VIEW_PAIRING);
        render_pair_view();
        return;
    }
    go_root(s_last_root_view);
}

static void saver_badge_click_event(lv_event_t *event)
{
    lv_event_stop_bubbling(event);
    if (octo_ambient_is_editing()) {
        return;
    }
    s_idle_seconds = 0;
    s_wake_chime_pending = true;
    if (s_authenticated && s_cache_count > 0) {
        hide_screensaver();
        s_detail_id[0] = '\0';
        hide_banner();
        memset(&s_personal, 0, sizeof(s_personal));
        if (s_list_history) {
            s_list_history = false;
            submit(OCTO_UI_ACTION_PAGE_FIRST, NULL, NULL);
        }
        render_inbox();
        octo_ui_set_view(OCTO_VIEW_LIST);
        return;
    }
    saver_click_event(NULL);
}

static void saver_nowplaying_click(lv_event_t *event)
{
    lv_event_stop_bubbling(event);
    octo_bgm_toggle_play();
    refresh_saver_nowplaying();
}

static void usage_activity_event(lv_event_t *event)
{
    (void)event;
    if (s_saver_shown) {
        return;
    }
    s_idle_seconds = 0;
}

static void clock_timer(lv_timer_t *timer)
{
    octo_device_status_t status;
    octo_device_status_copy(&status);
    if (memcmp(&status, &s_device_status, sizeof(status)) != 0) {
        s_device_status = status;
        lv_area_t area = {1176, 24, 1239, 87};
        lv_obj_invalidate_area(s_screen, &area);
    }
    if(s_personal_panel&&!lv_obj_has_flag(s_personal_panel,LV_OBJ_FLAG_HIDDEN)){
        bool expired=lv_tick_get()-s_personal_fetched>=12000;
        for(unsigned i=0;i<s_personal.count;i++)if(s_personal.cases[i].expires_at<=time(NULL)*1000.0)expired=true;
        if(expired&&s_personal.count){memset(&s_personal,0,sizeof(s_personal));render_personal();}
        if(lv_tick_get()-s_personal_poll>=5000){s_personal_poll=lv_tick_get();submit(OCTO_UI_ACTION_PERSONAL_REFRESH,NULL,NULL);}
    }
    (void)timer;
    refresh_clock(false);
    if (s_view == OCTO_VIEW_USAGE) {
        refresh_quota_countdowns();
    }
    if (s_view == OCTO_VIEW_USAGE || s_view == OCTO_VIEW_SETTINGS) {
        refresh_bgm_card();
    }
    if (s_saver_shown) {
        refresh_timepiece(false);
        refresh_saver_badge();
        octo_ambient_tick();
    } else if (s_view == OCTO_VIEW_VOICE || octo_assistant_ui_is_open() ||
               s_view == OCTO_VIEW_PAIRING || input_busy()) {
        /* Active-Work Hold (§4.3): never auto-enter standby while Voice assistant
         * is open/recording/transcribing/drafting or while pairing is in progress. */
        s_idle_seconds = 0;
    } else if (is_root_view(s_view)) {
        s_idle_seconds += 1;
        const uint32_t idle_sec = octo_theme_idle_sec();
        if (idle_sec > 0 && s_idle_seconds >= idle_sec) {
            show_screensaver();
        }
    }
}
static void header_ambient_event(lv_event_t *event){(void)event;octo_ui_open_ambient();}
static void create_header(lv_obj_t *screen)
{
    lv_obj_t *header = s_header = make_container(screen, 1112, 64);
    lv_obj_set_pos(header, 40, 24);
    s_brand_box = make_container(header, 212, 64);
    s_brand_mark = octo_brand_create(s_brand_box);
    lv_obj_align(s_brand_mark, LV_ALIGN_LEFT_MID, 0, 0);
    s_brand_label = make_label(s_brand_box, "Anyvia", COLOR_INK);
    lv_obj_set_style_text_font(s_brand_label, &lv_font_octo_ui_32, 0);
    lv_obj_align(s_brand_label, LV_ALIGN_LEFT_MID, 60, 0);
    s_back_button = make_button(header, "返回", false, 120, button_event,
                                (void *)(uintptr_t)OCTO_UI_ACTION_BACK);
    lv_obj_set_pos(s_back_button, 232, 0);
    lv_obj_set_height(s_back_button, 64);
    s_view_title = make_label(header, "详情", COLOR_INK);
    lv_obj_set_style_text_font(s_view_title, &lv_font_octo_ui_32, 0);
    lv_obj_set_pos(s_view_title, 372, 12);
    lv_obj_set_width(s_view_title, 160);
    lv_obj_t *meta = s_header_meta = make_container(header, 560, 64);
    lv_obj_set_pos(meta, 552, 0);
    make_flex_row(meta, 12);
    lv_obj_set_flex_align(meta, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    s_status_dot = lv_obj_create(meta);
    lv_obj_remove_style_all(s_status_dot);
    lv_obj_set_size(s_status_dot, 8, 8);
    lv_obj_set_style_radius(s_status_dot, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(s_status_dot, LV_OPA_COVER, 0);
    s_status = make_label(meta, "正在连接", COLOR_MUTED);
    lv_obj_set_size(s_status, 340, 48);
    lv_label_set_long_mode(s_status, LV_LABEL_LONG_DOT);
    lv_obj_set_style_text_align(s_status, LV_TEXT_ALIGN_RIGHT, 0);
    lv_obj_t *clock = make_container(meta, 184, 64);
    s_header_time = make_label(clock, "--:--", COLOR_INK);
    lv_obj_align(s_header_time, LV_ALIGN_TOP_RIGHT, 0, 0);
    s_header_date = make_label(clock, "", COLOR_MUTED);
    lv_obj_set_style_text_font(s_header_date, &lv_font_octo_ui_22, 0);
    lv_obj_set_size(s_header_date, 184, 26);
    lv_label_set_long_mode(s_header_date, LV_LABEL_LONG_DOT);
    lv_obj_align(s_header_date, LV_ALIGN_BOTTOM_RIGHT, 0, 0);
    s_header_line = make_container(screen, 1200, 1);
    lv_obj_set_pos(s_header_line, 40, 96);
    lv_obj_set_style_bg_opa(s_header_line, LV_OPA_COVER, 0);
    lv_obj_set_style_bg_color(s_header_line, COLOR_LINE, 0);
    set_hidden(s_header, true);
    set_hidden(s_header_line, true);
}

static void render_personal(void)
{
    if(!s_personal_text)return;
    lv_obj_clean(s_personal_text);
    if(!s_personal.count){
        lv_obj_t *card=lv_obj_create(s_personal_text);lv_obj_set_size(card,1080,240);style_card(card);
        lv_obj_set_style_pad_all(card,32,0);lv_obj_set_flex_flow(card,LV_FLEX_FLOW_COLUMN);lv_obj_set_style_pad_row(card,24,0);
        lv_obj_t *title=make_label(card,!s_online?"连接中断，摘要已清空":s_personal.authorized?"暂时没有共享摘要":"等待共享许可",COLOR_INK);
        lv_obj_set_style_text_font(title,octo_design_font(2),0);
        lv_obj_t *note=make_label(card,s_personal.authorized?"在本人设备共享后，这里会显示标签与状态。":"只显示你明确共享到这台设备的内容。",COLOR_MUTED);
        lv_obj_set_width(note,980);lv_label_set_long_mode(note,LV_LABEL_LONG_WRAP);
        return;
    }
    for(unsigned i=0;i<s_personal.count;i++){
        const octo_summary_case_t *item=&s_personal.cases[i];
        lv_obj_t *row=lv_obj_create(s_personal_text);lv_obj_set_size(row,1080,LV_SIZE_CONTENT);
        lv_obj_set_style_min_height(row,88,0);style_card(row);lv_obj_set_style_pad_all(row,24,0);
        make_flex_row(row,24);lv_obj_clear_flag(row,LV_OBJ_FLAG_SCROLLABLE|LV_OBJ_FLAG_CLICKABLE);
        lv_obj_t *label=make_label(row,item->label,COLOR_INK);lv_obj_set_width(label,740);
        lv_obj_set_style_text_font(label,octo_design_font(1),0);lv_label_set_long_mode(label,LV_LABEL_LONG_WRAP);
        const char *state=octo_summary_state(item->state);
        label=make_label(row,state?state:"状态未知",COLOR_MUTED);lv_obj_set_flex_grow(label,1);
        lv_obj_set_style_text_align(label,LV_TEXT_ALIGN_RIGHT,0);
    }
    if(s_personal.truncated)make_label(s_personal_text,"更多摘要请在本人设备查看",COLOR_MUTED);
}
void octo_ui_open_personal(void)
{
    hide_screensaver();
    if(!s_personal_panel){
        s_personal_panel=make_container(lv_screen_active(),1080,672);lv_obj_set_pos(s_personal_panel,168,24);
        lv_obj_t *title=make_label(s_personal_panel,"个人摘要",COLOR_INK);lv_obj_set_pos(title,0,8);lv_obj_set_style_text_font(title,&lv_font_octo_ui_32,0);
        lv_obj_add_flag(title,LV_OBJ_FLAG_USER_4);
        lv_obj_t *scope=make_label(s_personal_panel,"只读共享 · 标签与状态",COLOR_MUTED);lv_obj_set_pos(scope,200,14);
        s_personal_text=make_container(s_personal_panel,1080,596);lv_obj_set_pos(s_personal_text,0,76);
        lv_obj_set_flex_flow(s_personal_text,LV_FLEX_FLOW_COLUMN);lv_obj_set_style_pad_row(s_personal_text,12,0);
        lv_obj_add_flag(s_personal_text,LV_OBJ_FLAG_SCROLLABLE);lv_obj_set_scroll_dir(s_personal_text,LV_DIR_VER);
    }
    octo_ui_set_view(OCTO_VIEW_PERSONAL);memset(&s_personal,0,sizeof(s_personal));render_personal();
    s_personal_poll=lv_tick_get();submit(OCTO_UI_ACTION_PERSONAL_REFRESH,NULL,NULL);
}

void octo_ui_open_attention(void){hide_screensaver();memset(&s_personal,0,sizeof(s_personal));octo_ui_set_view(OCTO_VIEW_LIST);render_inbox();submit(OCTO_UI_ACTION_PAGE_FIRST,NULL,NULL);}
void octo_ui_open_usage(void){hide_screensaver();octo_ui_set_view(OCTO_VIEW_USAGE);}

void octo_ui_open_ambient(void){if(!input_busy()&&s_view!=OCTO_VIEW_PAIRING&&(!octo_assistant_ui_is_open()||octo_assistant_ui_can_idle()))show_screensaver();}
void octo_ui_open_voice(void){hide_screensaver();octo_ui_set_view(OCTO_VIEW_VOICE);octo_assistant_ui_open();}
void octo_ui_open_consumption(void){hide_screensaver();octo_ui_set_view(OCTO_VIEW_CONSUMPTION);}
void octo_ui_open_settings(void){hide_screensaver();octo_ui_set_view(OCTO_VIEW_SETTINGS);}
void octo_ui_voice_selected(void){octo_ui_set_view(OCTO_VIEW_VOICE);}
void octo_ui_cycle_page(bool reverse){cycle_root(reverse?-1:1);}
void octo_ui_set_console(bool enabled){if(octo_theme_console()!=enabled){octo_theme_toggle_console();apply_theme();}refresh_settings();}
void octo_ui_focus_navigation(bool visible){
    set_hidden(s_nav,!visible);
    if(visible){
        update_nav();
        /* Voice status refreshes must not raise internal navigation over standby. */
        if(!s_saver_shown)lv_obj_move_foreground(s_nav);
    }
}
void octo_ui_open_ambient_editor(void){if(!octo_audio_is_recording()){show_screensaver();octo_ambient_set_navigation(ambient_navigate);octo_ambient_show(s_saver,ambient_leave);octo_ambient_edit();}}
static void create_inbox_page(lv_obj_t *screen)
{
    s_page_inbox = make_container(screen, 1080, 672);
    lv_obj_set_pos(s_page_inbox, 168, 24);
    lv_obj_t *title = make_label(s_page_inbox, "事项", COLOR_INK);
    lv_obj_set_pos(title, 0, 8);
    lv_obj_set_style_text_font(title, &lv_font_octo_ui_32, 0);
    lv_obj_add_flag(title, LV_OBJ_FLAG_USER_4);

    lv_obj_t *body = make_container(s_page_inbox, 1080, 596);
    lv_obj_set_pos(body, 0, 76);
    lv_obj_set_flex_flow(body, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(body, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_row(body, 14, 0);

    s_hero = lv_obj_create(body);
    lv_obj_set_size(s_hero, 1080, 60);
    make_flex_row(s_hero, 16);
    lv_obj_set_flex_align(s_hero, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_hor(s_hero, 24, 0);
    lv_obj_set_style_radius(s_hero, THEME_RADIUS, 0);
    lv_obj_set_style_bg_color(s_hero, COLOR_ACCENT_SOFT, 0);
    lv_obj_set_style_bg_opa(s_hero, LV_OPA_COVER, 0);
    lv_obj_set_style_border_width(s_hero, 0, 0);
    lv_obj_set_style_shadow_width(s_hero, 0, 0);
    lv_obj_clear_flag(s_hero, LV_OBJ_FLAG_SCROLLABLE);
    s_hero_count = make_label(s_hero, "", COLOR_ACCENT);
    lv_obj_set_style_text_font(s_hero_count, &lv_font_octo_ui_29, 0);
    s_hero_recent = make_label(s_hero, "", COLOR_MUTED);
    lv_obj_set_style_text_font(s_hero_recent, &lv_font_octo_ui_25, 0);
    set_hidden(s_hero, true);

    s_list = make_container(body, 1080, 0);
    lv_obj_set_flex_grow(s_list, 1);
    lv_obj_set_flex_flow(s_list, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(s_list, 10, 0);
    lv_obj_add_flag(s_list, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_scroll_dir(s_list, LV_DIR_VER);

    s_empty = make_container(body, 1080, 0);
    lv_obj_set_flex_grow(s_empty, 1);
    lv_obj_set_flex_flow(s_empty, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_empty, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(s_empty, 36, 0);
    lv_obj_set_style_pad_row(s_empty, 20, 0);
    style_card(s_empty);
    s_empty_title = make_label(s_empty, "当前没有待办事项", COLOR_INK);
    lv_obj_set_style_text_font(s_empty_title, &lv_font_octo_ui_32, 0);
    s_empty_hint = make_label(s_empty, "可以刷新第一页，或切换查看历史记录。", COLOR_MUTED);
    lv_obj_set_style_text_font(s_empty_hint, &lv_font_octo_ui_25, 0);

    lv_obj_t *pager = make_container(body, 1080, 68);
    make_flex_row(pager, 16);
    lv_obj_t *btn_first = make_button(pager, "刷新第一页", false, 240, button_event,
                                      (void *)OCTO_UI_ACTION_PAGE_FIRST);
    lv_obj_set_height(btn_first, 68);
    lv_obj_t *btn_next = make_button(pager, "下一页", false, 180, button_event,
                                     (void *)OCTO_UI_ACTION_PAGE_NEXT);
    lv_obj_set_height(btn_next, 68);
    lv_obj_t *btn_hist = make_button(pager, "未读 / 含历史", false, 280, button_event,
                                     (void *)OCTO_UI_ACTION_HISTORY);
    lv_obj_set_height(btn_hist, 68);
    bind_root_gestures(s_page_inbox);
}


static void refresh_bgm_card(void)
{
    if (s_bgm_card != NULL) {
        set_hidden(s_bgm_card, !octo_bgm_available());
    }
    if (s_bgm_folder == NULL || !octo_bgm_available()) {
        return;
    }
    octo_bgm_status_t status;
    octo_bgm_get_status(&status);
    if (status.filter_all) {
        lv_label_set_text(s_bgm_folder, "全部");
    } else {
        lv_label_set_text(s_bgm_folder, status.folder[0] != '\0' ? status.folder : "—");
    }
    if (status.track[0] != '\0') {
        lv_label_set_text(s_bgm_track, status.track);
    } else {
        lv_label_set_text(s_bgm_track, status.status);
    }
    if (s_bgm_order != NULL) {
        lv_label_set_text(s_bgm_order, status.shuffle ? "随机" : "顺序");
    }
    lv_label_set_text_fmt(s_bgm_volume, "%d", status.volume);
    lv_label_set_text(s_bgm_play, status.playing ? "暂停" : "播放");
}

static void bgm_play_event(lv_event_t *event)
{
    (void)event;
    octo_bgm_toggle_play();
    refresh_bgm_card();
}

static void bgm_prev_folder_event(lv_event_t *event)
{
    (void)event;
    octo_bgm_prev_folder();
    refresh_bgm_card();
}

static void bgm_next_folder_event(lv_event_t *event)
{
    (void)event;
    octo_bgm_next_folder();
    refresh_bgm_card();
}

static void bgm_shuffle_event(lv_event_t *event)
{
    (void)event;
    octo_bgm_toggle_shuffle();
    refresh_bgm_card();
}

static void bgm_volume_down_event(lv_event_t *event)
{
    (void)event;
    octo_bgm_volume_down();
    refresh_bgm_card();
}

static void bgm_volume_up_event(lv_event_t *event)
{
    (void)event;
    octo_bgm_volume_up();
    refresh_bgm_card();
}

static lv_obj_t *make_bar_button(lv_obj_t *parent, const char *label, bool primary,
                                 lv_coord_t width, lv_event_cb_t callback)
{
    lv_obj_t *button = make_button(parent, label, primary, width, callback, NULL);
    lv_obj_set_size(button, width, 48);
    lv_obj_t *text = lv_obj_get_child(button, 0);
    if (text != NULL) {
        lv_obj_set_width(text, width - 12);
    }
    return button;
}

static void create_bgm_card(lv_obj_t *parent)
{
    lv_obj_t *music = lv_obj_create(parent);
    s_bgm_card = music;
    lv_obj_set_size(music, 1080, 80);
    make_flex_row(music, 12);
    lv_obj_set_flex_align(music, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_hor(music, 16, LV_PART_MAIN);
    style_card(music);
    lv_obj_clear_flag(music, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_flag(music, LV_OBJ_FLAG_HIDDEN);

    make_eyebrow(music, "背景音乐", COLOR_FAINT);
    make_bar_button(music, "<", false, 48, bgm_prev_folder_event);
    s_bgm_folder = make_label(music, "—", COLOR_INK);
    lv_obj_set_width(s_bgm_folder, 140);
    lv_label_set_long_mode(s_bgm_folder, LV_LABEL_LONG_DOT);
    lv_obj_clear_flag(s_bgm_folder, LV_OBJ_FLAG_CLICKABLE);
    make_bar_button(music, ">", false, 48, bgm_next_folder_event);

    s_bgm_track = make_label(music, "正在查找音乐", COLOR_TEXT);
    lv_obj_set_flex_grow(s_bgm_track, 1);
    lv_label_set_long_mode(s_bgm_track, LV_LABEL_LONG_DOT);
    lv_obj_clear_flag(s_bgm_track, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_t *order_button = make_bar_button(music, "顺序", false, 72, bgm_shuffle_event);
    s_bgm_order = lv_obj_get_child(order_button, 0);

    lv_obj_t *play_button = make_bar_button(music, "播放", true, 88, bgm_play_event);
    s_bgm_play = lv_obj_get_child(play_button, 0);
    make_bar_button(music, "-", false, 48, bgm_volume_down_event);
    s_bgm_volume = make_label(music, "36", COLOR_INK);
    lv_obj_set_width(s_bgm_volume, 40);
    lv_obj_set_style_text_align(s_bgm_volume, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_obj_clear_flag(s_bgm_volume, LV_OBJ_FLAG_CLICKABLE);
    make_bar_button(music, "+", false, 48, bgm_volume_up_event);
}

/* 待机/用量页（默认落地页）：眉行（「用量」+ 采样节奏/投影时刻），
 * 其下整页余量给可滚动的用量卡列表。网关未下发投影时显示诚实的等待卡。 */
static void render_consumption(void)
{
    if(!s_consumption_plot)return;
    if(s_consumption_pick>=(int)s_consumption.count)s_consumption_pick=-1;
    octo_glance_source_t view;octo_glance_project(&s_consumption,s_consumption_pick,&view);
    const bool available=s_consumption.authorized&&s_consumption.configured;
    bool partial=false,stale=false,failed=false;
    for(unsigned i=0;i<s_consumption.count;i++)if(s_consumption_pick<0||s_consumption_pick==(int)i){
        partial|=s_consumption.sources[i].partial;stale|=s_consumption.sources[i].stale;failed|=s_consumption.sources[i].failed;
    }
    uint64_t total=0,maximum=1;bool known=false,missing=false;
    for(unsigned source=0;source<s_consumption.count;source++)if(s_consumption_pick<0||s_consumption_pick==(int)source){
        for(int day=0;day<30;day++)if(s_consumption_day<0||s_consumption_day==day){
            const octo_glance_day_t *item=&s_consumption.sources[source].days[day];
            if(!(s_consumption_money?item->cost_known:item->tokens_known))partial=true;
        }
    }
    for(int i=0;i<30;i++){
        const octo_glance_day_t *day=&view.days[i];bool has=s_consumption_money?day->cost_known:day->tokens_known;
        uint64_t value=s_consumption_money?day->usd_micro:day->tokens;
        if(has&&value>maximum)maximum=value;
        if(s_consumption_day<0||s_consumption_day==i){if(has&&available){total+=value;known=true;}else missing=true;}
    }
    lv_label_set_text(lv_obj_get_child(s_consumption_source,0),s_consumption_pick<0?"来源：合计":view.tool);
    lv_label_set_text(lv_obj_get_child(s_consumption_mode,0),s_consumption_money?"费用 / USD":"Token");
    char date[64];snprintf(date,sizeof(date),s_consumption_day<0?"日期：最近 30 天":"日期：%s",s_consumption_day<0?"":view.days[s_consumption_day].date);
    lv_label_set_text(lv_obj_get_child(s_consumption_date,0),date);
    const char *note=!s_consumption.authorized?"等待查看权限":!s_consumption.configured?"数据来源未配置":failed?"来源读取失败 · 已知统计可能不完整":stale?"数据已过期，请等待来源更新":partial||missing?"部分统计 · 未知日期没有补成零":"只显示已授权来源的已知记录";
    lv_label_set_text(s_consumption_note,note);lv_obj_set_style_text_color(s_consumption_note,partial||missing||stale||failed?COLOR_AMBER:COLOR_MUTED,0);
    lv_obj_clean(s_consumption_plot);octo_design_surface(s_consumption_plot);
    lv_obj_t *label=make_label(s_consumption_plot,s_consumption_day<0?"已知记录合计":"所选日期",COLOR_MUTED);lv_obj_set_pos(label,24,20);
    char number[48];if(known)octo_glance_number(number,sizeof(number),total,s_consumption_money);else snprintf(number,sizeof(number),"—");
    label=make_label(s_consumption_plot,number,COLOR_INK);lv_obj_set_pos(label,24,80);lv_obj_set_width(label,312);
    lv_obj_set_style_text_font(label,known?&lv_font_consumption_64:&lv_font_octo_ui_32,0);
    label=make_label(s_consumption_plot,s_consumption_money?"费用 / USD":"Token",COLOR_MUTED);lv_obj_set_pos(label,24,168);
    if(known)octo_glance_number(number,sizeof(number),maximum,s_consumption_money);else number[0]=0;
    label=make_label(s_consumption_plot,number,COLOR_MUTED);lv_obj_set_pos(label,340,8);lv_obj_set_style_text_font(label,&lv_font_octo_ui_22,0);
    lv_obj_t *line=make_container(s_consumption_plot,716,1);lv_obj_set_pos(line,340,232);lv_obj_set_style_bg_color(line,COLOR_LINE,0);lv_obj_set_style_bg_opa(line,LV_OPA_COVER,0);
    if(available)for(int i=0;i<30;i++){
        const octo_glance_day_t *day=&view.days[i];bool has=s_consumption_money?day->cost_known:day->tokens_known;
        uint64_t value=s_consumption_money?day->usd_micro:day->tokens;
        if(!has||!value)continue;
        int height=(int)((double)value/(double)maximum*180);
        lv_obj_t *bar=make_container(s_consumption_plot,16,LV_MAX(1,height));lv_obj_set_pos(bar,344+i*24,232-height);
        lv_obj_set_style_bg_color(bar,COLOR_ACCENT,0);lv_obj_set_style_bg_opa(bar,s_consumption_day<0||s_consumption_day==i?LV_OPA_COVER:LV_OPA_40,0);lv_obj_set_style_radius(bar,3,0);
    }
    label=make_label(s_consumption_plot,view.days[0].date,COLOR_MUTED);lv_obj_set_pos(label,340,248);lv_obj_set_style_text_font(label,&lv_font_octo_ui_22,0);
    label=make_label(s_consumption_plot,view.days[29].date,COLOR_MUTED);lv_obj_set_size(label,200,32);lv_obj_set_pos(label,856,248);lv_obj_set_style_text_font(label,&lv_font_octo_ui_22,0);lv_obj_set_style_text_align(label,LV_TEXT_ALIGN_RIGHT,0);
}
static void consumption_source_event(lv_event_t *event)
{
    (void)event;s_consumption_pick++;if(s_consumption_pick>=(int)s_consumption.count)s_consumption_pick=-1;
    s_consumption_day=-1;render_consumption();
}

static void consumption_redraw(void *unused) { (void)unused; render_consumption(); }
static void consumption_mode_event(lv_event_t *event){(void)event;s_consumption_money=!s_consumption_money;render_consumption();}
static void consumption_date_event(lv_event_t *event){(void)event;s_consumption_day=s_consumption_day<0?29:s_consumption_day-1;render_consumption();}
static void consumption_plot_event(lv_event_t *event)
{
    (void)event;lv_indev_t *input=lv_indev_active();if(!input)return;
    lv_point_t point;lv_indev_get_point(input,&point);lv_area_t area;lv_obj_get_coords(s_consumption_plot,&area);
    int x=point.x-area.x1-340;if(x<0||x>=716)return;
    int day=LV_CLAMP(0,x/24,29);s_consumption_day=s_consumption_day==day?-1:day;
    lv_async_call(consumption_redraw,NULL);
}
static void create_consumption_page(lv_obj_t *screen)
{
    s_page_consumption=make_container(screen,1080,672);lv_obj_set_pos(s_page_consumption,168,24);
    lv_obj_t *title=make_label(s_page_consumption,"消耗",COLOR_INK);lv_obj_set_pos(title,0,8);lv_obj_set_style_text_font(title,&lv_font_octo_ui_32,0);
    lv_obj_add_flag(title,LV_OBJ_FLAG_USER_4);
    s_consumption_source=make_button(s_page_consumption,"来源：合计",false,360,consumption_source_event,NULL);lv_obj_set_pos(s_consumption_source,0,76);
    s_consumption_mode=make_button(s_page_consumption,"Token",false,200,consumption_mode_event,NULL);lv_obj_set_pos(s_consumption_mode,376,76);
    s_consumption_date=make_button(s_page_consumption,"日期：最近 30 天",false,488,consumption_date_event,NULL);lv_obj_set_pos(s_consumption_date,592,76);
    s_consumption_plot=make_container(s_page_consumption,1080,320);lv_obj_set_pos(s_consumption_plot,0,156);lv_obj_add_flag(s_consumption_plot,LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(s_consumption_plot,consumption_plot_event,LV_EVENT_CLICKED,NULL);
    s_consumption_note=make_label(s_page_consumption,"",COLOR_MUTED);lv_obj_set_pos(s_consumption_note,0,492);lv_obj_set_width(s_consumption_note,1080);lv_label_set_long_mode(s_consumption_note,LV_LABEL_LONG_WRAP);
    bind_root_gestures(s_page_consumption);render_consumption();
}

static void quota_prev_event(lv_event_t *event)
{
    (void)event;
    const size_t pages = (s_quota.account_count + 1) / 2;
    if (pages <= 1) {
        return;
    }
    s_quota_page = (s_quota_page + pages - 1) % pages;
    render_quota();
}

static void quota_next_event(lv_event_t *event)
{
    (void)event;
    const size_t pages = (s_quota.account_count + 1) / 2;
    if (pages <= 1) {
        return;
    }
    s_quota_page = (s_quota_page + 1) % pages;
    render_quota();
}

static void create_usage_page(lv_obj_t *screen)
{
    s_page_usage = make_container(screen, 1080, 672);
    lv_obj_set_pos(s_page_usage, 168, 24);
    lv_obj_set_flex_flow(s_page_usage, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_page_usage, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START,
                          LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_row(s_page_usage, 20, LV_PART_MAIN);

    /* Top heading row stays within x = 168..1152 (width 984) so x = 1160..1248
     * stays 100% clear for the persistent Battery+Wi-Fi badge at (1209, 56). */
    lv_obj_t *head_row = make_container(s_page_usage, 984, 64);
    make_flex_row(head_row, 16);
    lv_obj_set_flex_align(head_row, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);

    lv_obj_t *title_box = make_container(head_row, LV_SIZE_CONTENT, 64);
    make_flex_row(title_box, 16);
    lv_obj_t *eyebrow = make_eyebrow(title_box, "用量", COLOR_INK);
    lv_obj_set_style_text_font(eyebrow, &lv_font_octo_ui_32, 0);
    lv_obj_add_flag(eyebrow, LV_OBJ_FLAG_USER_4);
    s_quota_meta = make_label(title_box, "", COLOR_FAINT);
    lv_obj_set_style_text_font(s_quota_meta, &lv_font_octo_ui_22, 0);

    s_quota_pager = make_container(head_row, LV_SIZE_CONTENT, 64);
    make_flex_row(s_quota_pager, 12);
    s_quota_prev_btn = make_button(s_quota_pager, "← 上一组", false, 168, quota_prev_event, NULL);
    lv_obj_set_height(s_quota_prev_btn, 64);
    s_quota_next_btn = make_button(s_quota_pager, "下一组 →", false, 168, quota_next_event, NULL);
    lv_obj_set_height(s_quota_next_btn, 64);
    set_hidden(s_quota_pager, true);

    s_quota_list = lv_obj_create(s_page_usage);
    lv_obj_set_size(s_quota_list, 1080, 564);
    lv_obj_set_flex_flow(s_quota_list, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_column(s_quota_list, 24, 0);
    lv_obj_set_flex_align(s_quota_list, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START,
                          LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(s_quota_list, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_quota_list, 0, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_quota_list, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_quota_list, 0, LV_PART_MAIN);
    lv_obj_clear_flag(s_quota_list, LV_OBJ_FLAG_SCROLLABLE);
    bind_root_gestures(s_page_usage);
    bind_root_gestures(s_quota_list);
    render_quota();
}

/* 详情卡：图标 + 标题在上，正文居中，元信息行靠弹性空间锚定在卡片底部。 */
static lv_obj_t *make_divider(lv_obj_t *parent)
{
    lv_obj_t *divider = lv_obj_create(parent);
    lv_obj_set_size(divider, lv_pct(100), 1);
    lv_obj_set_style_bg_color(divider, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_border_width(divider, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_all(divider, 0, LV_PART_MAIN);
    lv_obj_clear_flag(divider, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
    return divider;
}

static lv_obj_t *make_meta_row(lv_obj_t *parent, const char *name, lv_obj_t **value_out)
{
    lv_obj_t *row = make_container(parent, lv_pct(100), LV_SIZE_CONTENT);
    make_flex_row(row, 24);
    lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);

    lv_obj_t *label = make_label(row, name, COLOR_FAINT);
    lv_obj_set_width(label, 96);
    lv_obj_t *value = make_label(row, "", COLOR_MUTED);
    lv_obj_set_flex_grow(value, 1);
    lv_label_set_long_mode(value, LV_LABEL_LONG_WRAP);
    *value_out = value;
    return row;
}

static void detail_voice_reply_event(lv_event_t *event)
{
    (void)event;
    octo_ui_open_voice();
}

static void create_detail_view(lv_obj_t *screen)
{
    s_card = lv_obj_create(screen);
    lv_obj_add_flag(s_card, LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_size(s_card, 1200, 484);
    lv_obj_set_pos(s_card, 40, 112);
    lv_obj_set_flex_flow(s_card, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_card, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(s_card, 32, LV_PART_MAIN);
    lv_obj_set_style_pad_row(s_card, 20, LV_PART_MAIN);
    style_card(s_card);
    lv_obj_set_scroll_dir(s_card, LV_DIR_VER);

    lv_obj_t *head = make_container(s_card, lv_pct(100), LV_SIZE_CONTENT);
    make_flex_row(head, 20);
    make_icon_chip(head, "", "", 56, &s_detail_icon_text);

    s_title = make_label(head, "", COLOR_INK);
    lv_obj_set_style_text_font(s_title, &lv_font_octo_ui_32, 0);
    lv_obj_set_flex_grow(s_title, 1);
    lv_label_set_long_mode(s_title, LV_LABEL_LONG_WRAP);

    make_divider(s_card);

    s_body = make_label(s_card, "", COLOR_TEXT);
    lv_obj_set_style_text_font(s_body, &lv_font_octo_ui_29, 0);
    lv_obj_set_width(s_body, lv_pct(100));
    lv_obj_set_style_text_line_space(s_body, 12, LV_PART_MAIN);
    lv_label_set_long_mode(s_body, LV_LABEL_LONG_WRAP);

    lv_obj_t *spacer = make_container(s_card, 8, 8);
    lv_obj_set_flex_grow(spacer, 1);

    make_divider(s_card);
    make_meta_row(s_card, "时间", &s_meta_time);
    s_meta_id_row = make_meta_row(s_card, "编号", &s_meta_id);
    set_hidden(s_meta_id_row, true);

    /* 底部单行双大键（76px 高）：左「标为已读」，右「口述回应」直达语音助手。 */
    s_footer = make_container(screen, 1200, 80);
    lv_obj_add_flag(s_footer, LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_pos(s_footer, 40, 616);
    make_flex_row(s_footer, 24);
    lv_obj_set_flex_align(s_footer, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_move_foreground(s_footer);

    s_read_button = make_button(s_footer, "标为已读", true, 360, button_event,
                                (void *)(uintptr_t)OCTO_UI_ACTION_READ);
    lv_obj_set_size(s_read_button, 360, 76);
    lv_obj_set_style_text_font(lv_obj_get_child(s_read_button, 0), &lv_font_octo_ui_29, 0);

    s_voice_reply_button = make_button(s_footer, "口述回应", false, 360,
                                       detail_voice_reply_event, NULL);
    lv_obj_set_size(s_voice_reply_button, 360, 76);
    lv_obj_set_style_bg_color(s_voice_reply_button, COLOR_ACCENT, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_voice_reply_button, 0, LV_PART_MAIN);
    lv_obj_set_style_text_font(lv_obj_get_child(s_voice_reply_button, 0), &lv_font_octo_ui_29, 0);
    lv_obj_set_style_text_color(lv_obj_get_child(s_voice_reply_button, 0), COLOR_ON_ACCENT,
                                LV_PART_MAIN);

    /* Hidden compatibility button for external test harnesses referencing s_dismiss_button. */
    s_dismiss_button = make_button(screen, "关闭", false, 160, button_event,
                                   (void *)(uintptr_t)OCTO_UI_ACTION_DISMISS);
    set_hidden(s_dismiss_button, true);
    s_reply_button = NULL;
    s_reply2_button = NULL;
}

/* 回复页：单行输入框 + 语音按钮 + 发送按钮 + 屏幕键盘，文本与语音共用一个出口。
 * 录音期间键盘让位给同区域的录音面板；识别文本作为可编辑草稿填入输入框，
 * 点发送才走 reply.submit 进无工具测试端（网关 reply.submit ≤4000，设备侧收紧到
 * OCTO_UI_FREE_REPLY_MAX）。屏幕键盘只有英文/数字布局，中文短回复走固定回发按钮。 */
static void create_input_view(lv_obj_t *screen)
{
    s_page_input = make_container(screen, 1200, 544);
    lv_obj_add_flag(s_page_input, LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_pos(s_page_input,40,124);

    lv_obj_t *compose_row = make_container(s_page_input, 1200, 64);
    lv_obj_align(compose_row, LV_ALIGN_TOP_MID, 0, 0);
    make_flex_row(compose_row, 16);

    s_textarea = lv_textarea_create(compose_row);
    lv_obj_set_flex_grow(s_textarea, 1);
    lv_obj_set_height(s_textarea, 64);
    apply_cjk_font(s_textarea);
    lv_textarea_set_one_line(s_textarea, true);
    lv_textarea_set_max_length(s_textarea, OCTO_UI_FREE_REPLY_MAX);
    lv_textarea_set_placeholder_text(s_textarea, "输入短回复，或使用语音转写");
    lv_obj_set_style_radius(s_textarea, THEME_RADIUS, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_textarea, COLOR_CARD_2, LV_PART_MAIN);
    lv_obj_set_style_border_color(s_textarea, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_textarea, 1, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_textarea, COLOR_INK, LV_PART_MAIN);
    lv_obj_set_style_pad_ver(s_textarea, 18, LV_PART_MAIN);

    s_mic_button = make_button(compose_row, "语音", false, 104, mic_button_event, NULL);
    lv_obj_set_width(lv_obj_get_child(s_mic_button, 0), 100);

    s_send_button = make_button(compose_row, "发送", true, 160, send_text_event, NULL);

    s_keyboard = lv_keyboard_create(s_page_input);
    lv_obj_add_flag(s_keyboard, LV_OBJ_FLAG_HIDDEN);
    lv_obj_set_size(s_keyboard, 1200, 424);
    lv_obj_align(s_keyboard, LV_ALIGN_BOTTOM_MID, 0, -8);
    lv_keyboard_set_textarea(s_keyboard, s_textarea);
    lv_obj_set_style_bg_opa(s_keyboard, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_keyboard, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_row(s_keyboard, 8, LV_PART_MAIN);
    lv_obj_set_style_pad_column(s_keyboard, 8, LV_PART_MAIN);
    lv_obj_set_style_text_font(s_keyboard, &lv_font_octo_ui_22, LV_PART_ITEMS);
    lv_obj_set_style_bg_color(s_keyboard, COLOR_CARD_2, LV_PART_ITEMS);
    lv_obj_set_style_bg_color(s_keyboard, COLOR_ACCENT_SOFT,
                              LV_PART_ITEMS | LV_STATE_PRESSED);
    lv_obj_set_style_text_color(s_keyboard, COLOR_INK, LV_PART_ITEMS);
    lv_obj_set_style_radius(s_keyboard, THEME_RADIUS, LV_PART_ITEMS);
    lv_obj_set_style_shadow_width(s_keyboard, 0, LV_PART_ITEMS);
    lv_obj_add_event_cb(s_textarea, textarea_focus_event, LV_EVENT_FOCUSED, NULL);
    lv_obj_add_event_cb(s_textarea, textarea_focus_event, LV_EVENT_CLICKED, NULL);

    /* 录音面板：与键盘同区域互换，状态眉题 + 进度/已录时长 + 停止/重试/返回。 */
    s_record_panel = make_container(s_page_input, 1200, 424);
    lv_obj_align(s_record_panel, LV_ALIGN_BOTTOM_MID, 0, -8);
    lv_obj_set_flex_flow(s_record_panel, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_record_panel, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(s_record_panel, 16, LV_PART_MAIN);

    s_voice_eyebrow = make_eyebrow(s_record_panel, "语音", COLOR_FAINT);

    lv_obj_t *progress_row = make_container(s_record_panel, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
    make_flex_row(progress_row, 12);
    s_voice_progress = lv_bar_create(progress_row);
    lv_obj_set_size(s_voice_progress, 480, 10);
    lv_bar_set_range(s_voice_progress, 0, OCTO_AUDIO_MAX_DURATION_MS);
    lv_obj_set_style_radius(s_voice_progress, 5, LV_PART_MAIN);
    lv_obj_set_style_radius(s_voice_progress, 5, LV_PART_INDICATOR);
    lv_obj_set_style_bg_color(s_voice_progress, COLOR_CARD_2, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_voice_progress, COLOR_ACCENT, LV_PART_INDICATOR);
    s_voice_elapsed = make_label(progress_row, "", COLOR_MUTED);

    s_voice_detail = make_label(s_record_panel, "", COLOR_MUTED);
    lv_obj_t *volume_row=make_container(s_record_panel, 224, 68);
    for(int i=0;i<13;++i){
        s_input_volume_bars[i]=lv_obj_create(volume_row);
        lv_obj_remove_style_all(s_input_volume_bars[i]);
        lv_obj_set_size(s_input_volume_bars[i],6,4);
        lv_obj_set_pos(s_input_volume_bars[i],10+i*16,32);
        lv_obj_set_style_bg_color(s_input_volume_bars[i],COLOR_ACCENT,0);
        lv_obj_set_style_bg_opa(s_input_volume_bars[i],LV_OPA_COVER,0);
        lv_obj_set_style_radius(s_input_volume_bars[i],3,0);
        lv_obj_remove_flag(s_input_volume_bars[i],LV_OBJ_FLAG_CLICKABLE|LV_OBJ_FLAG_SCROLLABLE);
    }
    lv_obj_set_width(s_voice_detail, 760);
    lv_obj_set_style_text_align(s_voice_detail, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(s_voice_detail, LV_LABEL_LONG_WRAP);
    lv_obj_add_flag(s_voice_detail, LV_OBJ_FLAG_HIDDEN);

    lv_obj_t *panel_buttons = make_container(s_record_panel, LV_SIZE_CONTENT, 60);
    make_flex_row(panel_buttons, 16);
    s_voice_stop_button = make_button(panel_buttons, "停止", true, 200, voice_stop_event, NULL);
    lv_obj_add_flag(s_voice_stop_button, LV_OBJ_FLAG_USER_2);
    lv_obj_set_style_bg_color(s_voice_stop_button, COLOR_RED, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_voice_stop_button, COLOR_RED, LV_PART_MAIN | LV_STATE_PRESSED);
    lv_obj_set_style_text_color(lv_obj_get_child(s_voice_stop_button, 0), COLOR_ON_ACCENT,
                                LV_PART_MAIN);
    s_voice_retry_button =
        make_button(panel_buttons, "重试", false, 200, voice_retry_event, NULL);
    s_voice_back_button =
        make_button(panel_buttons, "返回", false, 200, voice_panel_back_event, NULL);

    lv_obj_add_flag(s_record_panel, LV_OBJ_FLAG_HIDDEN);

    s_voice_timer = lv_timer_create(voice_progress_timer, 100, NULL);
    lv_timer_pause(s_voice_timer);
}

/* 语音面板：点按起停（180 秒自动封顶），录音中键盘让位给面板；识别文本作为草稿
 * 填入输入框，与固定回发同权，仍只进网关的无工具测试端。 */
static void voice_progress_timer(lv_timer_t *timer)
{
    (void)timer;
    if (s_voice_state != VOICE_STATE_RECORDING) {
        return;
    }
    const uint32_t elapsed = lv_tick_elaps(s_voice_record_start);
    const uint32_t shown =
        elapsed > OCTO_AUDIO_MAX_DURATION_MS ? OCTO_AUDIO_MAX_DURATION_MS : elapsed;
    lv_bar_set_value(s_voice_progress, (int32_t)shown, LV_ANIM_OFF);
    lv_label_set_text_fmt(s_voice_elapsed, "%lu.%lu 秒", (unsigned long)(shown / 1000),
                          (unsigned long)(shown % 1000 / 100));
    s_input_volume_level=(s_input_volume_level*2+octo_audio_level()*3)/5;
    for(int i=0;i<13;++i){
        const int height=4+s_input_volume_level*(7-abs(i-6))*60/700;
        lv_obj_set_height(s_input_volume_bars[i],height);
        lv_obj_set_y(s_input_volume_bars[i],34-height/2);
    }
}

/* 语音面板状态机：录音/上传/识别期间面板替换键盘、回复控件全部禁用；失败与
 * 识别服务未配置态给出重试/返回。仅在持有显示锁时调用。 */
static void set_voice_state(voice_state_t state, const char *detail)
{
    s_voice_state = state;
    const bool recording = state == VOICE_STATE_RECORDING;
    const bool busy = recording || state == VOICE_STATE_UPLOADING ||
                      state == VOICE_STATE_RECOGNIZING;
    const bool panel = state != VOICE_STATE_IDLE && state != VOICE_STATE_DONE &&
                       state != VOICE_STATE_NO_DETAIL;

    set_hidden(s_record_panel, !panel);
    if (panel) {
        set_hidden(s_keyboard, true);
    }

    if (panel) {
        const char *eyebrow = "语音";
        switch (state) {
        case VOICE_STATE_RECORDING:
            eyebrow = "语音 · 录音中";
            break;
        case VOICE_STATE_UPLOADING:
            eyebrow = "语音 · 上传中";
            break;
        case VOICE_STATE_RECOGNIZING:
            eyebrow = "语音 · 识别中";
            break;
        case VOICE_STATE_FAILED:
            eyebrow = "语音 · 失败";
            break;
        case VOICE_STATE_UNCONFIGURED:
            eyebrow = "语音 · 识别服务未配置";
            break;
        default:
            break;
        }
        lv_label_set_text(s_voice_eyebrow, eyebrow);
    }

    set_hidden(s_voice_progress, !recording);
    set_hidden(s_voice_elapsed, !recording);
    if (recording) {
        lv_timer_resume(s_voice_timer);
    } else {
        lv_timer_pause(s_voice_timer);
    }
    set_hidden(s_voice_stop_button, !recording);
    set_hidden(s_voice_retry_button, state != VOICE_STATE_FAILED);
    set_hidden(s_voice_back_button,
               state != VOICE_STATE_FAILED && state != VOICE_STATE_UNCONFIGURED);

    if (state == VOICE_STATE_UNCONFIGURED && detail == NULL) {
        detail = "网关未配置语音识别服务";
    }
    if (state == VOICE_STATE_FAILED && detail == NULL) {
        detail = "语音识别失败，请重试";
    }
    if (panel && detail != NULL) {
        lv_label_set_text(s_voice_detail, detail);
        lv_obj_set_style_text_color(s_voice_detail,
                                    state == VOICE_STATE_FAILED ? COLOR_RED : COLOR_MUTED,
                                    LV_PART_MAIN);
        set_hidden(s_voice_detail, false);
    } else {
        set_hidden(s_voice_detail, true);
    }

    if (busy) {
        lv_obj_add_state(s_mic_button, LV_STATE_DISABLED);
        lv_obj_add_state(s_send_button, LV_STATE_DISABLED);
        lv_obj_add_state(s_textarea, LV_STATE_DISABLED);
    } else {
        lv_obj_clear_state(s_send_button, LV_STATE_DISABLED);
        lv_obj_clear_state(s_textarea, LV_STATE_DISABLED);
        /* 语音入口必须有详情上下文（正常只能从详情页进入，双保险）。 */
        if (s_detail_id[0] != '\0') {
            lv_obj_clear_state(s_mic_button, LV_STATE_DISABLED);
        } else {
            lv_obj_add_state(s_mic_button, LV_STATE_DISABLED);
        }
    }
}

static void mic_button_event(lv_event_t *event)
{
    (void)event;
    if (s_detail_id[0] == '\0') {
        set_voice_state(VOICE_STATE_NO_DETAIL, NULL);
        return;
    }
    if (octo_audio_start(s_detail_id) == ESP_OK) {
        strlcpy(s_voice_detail_id, s_detail_id, sizeof(s_voice_detail_id));
        s_voice_record_start = lv_tick_get();
        lv_bar_set_value(s_voice_progress, 0, LV_ANIM_OFF);
        lv_label_set_text(s_voice_elapsed, "0.0 秒");
        set_voice_state(VOICE_STATE_RECORDING, NULL);
    } else {
        set_voice_state(VOICE_STATE_FAILED, "录音启动失败，请重试");
    }
}

static void voice_stop_event(lv_event_t *event)
{
    (void)event;
    if (s_voice_state != VOICE_STATE_RECORDING) {
        return;
    }
    octo_audio_stop();
    set_voice_state(VOICE_STATE_UPLOADING, NULL);
}

static void voice_retry_event(lv_event_t *event)
{
    (void)event;
    if (s_detail_id[0] == '\0') {
        return;
    }
    strlcpy(s_voice_detail_id, s_detail_id, sizeof(s_voice_detail_id));
    set_voice_state(VOICE_STATE_UPLOADING, NULL);
    submit(OCTO_UI_ACTION_AUDIO_UPLOAD, s_detail_id, NULL);
}

static void voice_panel_back_event(lv_event_t *event)
{
    (void)event;
    set_voice_state(VOICE_STATE_IDLE, NULL);
}

/* Caller holds the LVGL lock. A small device keeps the pending or successful
 * pairing visible until the user explicitly cancels or acknowledges it. */
static void render_pair_view(void)
{
    const bool waiting = s_pair_state == PAIR_WAITING;
    const bool cancelled = s_pair_state == PAIR_CANCELLED;
    const bool success = s_pair_state == PAIR_SUCCESS;
    set_hidden(s_pair_digits, !waiting || !s_pair_has_code);
    set_hidden(s_pair_meta, !waiting || !s_pair_has_code);
    set_hidden(s_pair_cancel, !waiting);
    set_hidden(s_pair_close, !waiting);
    set_hidden(s_pair_retry, !cancelled);
    set_hidden(s_pair_done, !success);
    lv_label_set_text(s_pair_title, success ? "配对成功" : cancelled ? "已取消配对" :
                      s_pair_state == PAIR_CANCELLING ? "正在取消配对" :
                      s_pair_has_code ? "等待网关同意" : "正在连接网关");
    lv_label_set_text(s_pair_sub, success ? "这台设备已连接网关" : cancelled ?
                      (s_pair_approval_saved ? "网关已同意，凭据已保存" : "如果电脑刚刚同意，请在电脑核对授权") :
                      s_pair_cancel_error ? "取消未完成，请重试" :
                      s_pair_has_code ? "请在电脑上核对配对码并同意" : "请稍候");
    lv_label_set_text(s_pair_foot, success ? "确认后返回首页" : cancelled ?
                      (s_pair_retry_error ? "连接未启动，请重试" : "可重新连接") :
                      s_pair_state == PAIR_CANCELLING ? "正在关闭连接" : "可取消或关闭配对");
}

static void pair_cancel_event(lv_event_t *event)
{
    (void)event;
    if (s_pair_state != PAIR_WAITING) return;
    s_pair_state = PAIR_CANCELLING; s_pair_cancel_error = false; render_pair_view();
    submit(OCTO_UI_ACTION_PAIR_CANCEL, NULL, NULL);
}

static void pair_retry_event(lv_event_t *event)
{
    (void)event;
    if (s_pair_state != PAIR_CANCELLED) return;
    s_pair_state = PAIR_WAITING; s_pair_has_code = false; s_pair_cancel_error = false;
    s_pair_retry_error = false; render_pair_view();
    submit(OCTO_UI_ACTION_PAIR_RETRY, NULL, NULL);
}

static void pair_done_event(lv_event_t *event)
{
    (void)event;
    if (s_pair_state != PAIR_SUCCESS) return;
    s_pair_state = PAIR_WAITING;
    submit(OCTO_UI_ACTION_PAIR_ACK, NULL, NULL);
    render_inbox(); octo_ui_set_view(coerce_view(OCTO_VIEW_USAGE));
}

static void create_pair_view(lv_obj_t *screen)
{
    s_pair = make_container(screen, 1200, 560);
    lv_obj_set_pos(s_pair, 40, 108);
    lv_obj_set_flex_flow(s_pair, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_pair, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(s_pair, 10, LV_PART_MAIN);
    lv_obj_add_flag(s_pair, LV_OBJ_FLAG_HIDDEN);

    s_pair_ring = make_ring(s_pair, 48);
    s_pair_title = make_label(s_pair, "连接到你的设备", COLOR_INK);
    s_pair_sub = make_label(s_pair, "在电脑上批准这个配对码", COLOR_MUTED);

    lv_obj_t *digits = make_container(s_pair, 812, 128); s_pair_digits = digits;
    lv_obj_set_flex_flow(digits, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(digits, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_column(digits, 14, LV_PART_MAIN);

    for (int index = 0; index < 6; ++index) {
        lv_obj_t *cell = lv_obj_create(digits);
        lv_obj_set_size(cell, 108, 120);
        style_card(cell);
        lv_obj_clear_flag(cell, LV_OBJ_FLAG_SCROLLABLE);

        lv_obj_t *digit = lv_label_create(cell);
        lv_obj_set_style_text_font(digit, &lv_font_octo_pair_56, LV_PART_MAIN);
        lv_obj_set_style_text_color(digit, COLOR_ACCENT, LV_PART_MAIN);
        lv_label_set_text(digit, "0");
        lv_obj_center(digit);
        s_digit_labels[index] = digit;
    }

    s_pair_meta = make_label(s_pair, "", COLOR_FAINT);
    s_pair_foot = make_label(s_pair, "", COLOR_FAINT);
    lv_obj_t *actions = make_container(s_pair, 560, 60);
    lv_obj_set_flex_flow(actions, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(actions, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_column(actions, 16, LV_PART_MAIN);
    s_pair_cancel = make_button(actions, "取消配对", false, 200, pair_cancel_event, NULL);
    s_pair_close = make_button(actions, "关闭", false, 160, pair_cancel_event, NULL);
    s_pair_retry = make_button(actions, "重新连接", true, 220, pair_retry_event, NULL);
    s_pair_done = make_button(actions, "完成", true, 180, pair_done_event, NULL);
    render_pair_view();
}

static void refresh_settings(void)
{
    if (s_set_skin_val != NULL) {
        lv_label_set_text(s_set_skin_val, octo_theme_skin_name());
        lv_obj_set_style_text_color(s_set_skin_val, COLOR_ACCENT, LV_PART_MAIN);
    }
    if (s_set_style_val != NULL) {
        lv_label_set_text(s_set_style_val, octo_theme_style_name());
        lv_obj_set_style_text_color(s_set_style_val, COLOR_ACCENT, LV_PART_MAIN);
    }
    if (s_set_idle_val != NULL) {
        lv_label_set_text(s_set_idle_val, octo_theme_idle_label());
        lv_obj_set_style_text_color(s_set_idle_val, COLOR_ACCENT, LV_PART_MAIN);
    }
    if (s_set_wake_val != NULL) {
        lv_label_set_text(s_set_wake_val, octo_theme_wake_chime() ? "开" : "关");
        lv_obj_set_style_text_color(s_set_wake_val, COLOR_ACCENT, LV_PART_MAIN);
    }
    if (s_set_photo_val != NULL) {
        lv_label_set_text(s_set_photo_val, "已停用");
        lv_obj_set_style_text_color(s_set_photo_val, COLOR_MUTED, LV_PART_MAIN);
    }
    if (s_set_font_val != NULL) {
        lv_label_set_text(s_set_font_val, octo_theme_font_step_label());
        lv_obj_set_style_text_color(s_set_font_val, COLOR_ACCENT, LV_PART_MAIN);
    }
    if (s_set_gateway_val != NULL) {
        lv_label_set_text(s_set_gateway_val, s_online ? "已连接" : "等待重连");
        lv_obj_set_style_text_color(s_set_gateway_val, s_online ? COLOR_GREEN : COLOR_MUTED,
                                    LV_PART_MAIN);
    }
    if (s_set_pages_val != NULL && s_pages_box != NULL) {
        lv_label_set_text(s_set_pages_val,
                          lv_obj_has_flag(s_pages_box, LV_OBJ_FLAG_HIDDEN) ? "展开" : "收起");
        lv_obj_set_style_text_color(s_set_pages_val, COLOR_ACCENT, LV_PART_MAIN);
    }
    if (s_about_gateway != NULL) {
        lv_label_set_text(s_about_gateway, s_online ? "已连接" : "未连接");
        lv_obj_set_style_text_color(s_about_gateway, s_online ? COLOR_GREEN : COLOR_RED,
                                    LV_PART_MAIN);
    }
    refresh_page_rows();
}

static void settings_activate(set_row_t row)
{
    if (row == SET_ROW_SKIN) {
        octo_theme_cycle_skin();
        apply_theme();
    } else if (row == SET_ROW_STYLE) {
        octo_theme_toggle_console();
        apply_theme();
    } else if (row == SET_ROW_AMBIENT) {
        show_screensaver();
        octo_ambient_set_navigation(ambient_navigate);
        octo_ambient_show(s_saver, ambient_leave);
        octo_ambient_edit();
    } else if (row == SET_ROW_IDLE) {
        octo_theme_cycle_idle();
        s_idle_seconds = 0;
        refresh_settings();
    } else if (row == SET_ROW_WAKE) {
        octo_theme_toggle_wake_chime();
        refresh_settings();
        if (octo_theme_wake_chime()) {
            octo_chime_play();
        }
    } else if (row == SET_ROW_PHOTOS) {
        refresh_settings();
    } else if (row == SET_ROW_FONT) {
        octo_theme_cycle_font_step();
        apply_font_step_live();
    } else if (row == SET_ROW_PAGES) {
        const bool hidden = lv_obj_has_flag(s_pages_box, LV_OBJ_FLAG_HIDDEN);
        set_hidden(s_pages_box, !hidden);
        refresh_settings();
        if (hidden) {
            lv_obj_scroll_to_view(s_pages_box, LV_ANIM_OFF);
        }
    } else if (row == SET_ROW_GATEWAY || row == SET_ROW_ABOUT) {
        hide_banner();
        octo_ui_set_view(OCTO_VIEW_ABOUT);
    }
}

/* 字体档位切换后立即生效：遍历对象树替换 UI 字库、重算设置行高并重建列表行与定高卡。 */
static void apply_font_step_live(void)
{
    if (s_page_settings != NULL) {
        restyle_font_tree(lv_obj_get_screen(s_page_settings));
    }
    if (s_ambient_date != NULL) {
        lv_obj_set_style_text_font(s_ambient_date, &lv_font_octo_ui_32, LV_PART_MAIN);
    }
    if (s_saver_badge_label != NULL) {
        lv_obj_set_style_text_font(s_saver_badge_label, &lv_font_octo_ui_29, LV_PART_MAIN);
    }
    for (int i = 0; i <= SET_ROW_ABOUT; ++i) {
        if (s_set_item[i] != NULL) {
            lv_obj_set_height(s_set_item[i], ui_dim(72));
        }
    }
    rebuild_nav();
    render_inbox();
    render_quota();
    refresh_settings();
}

static void settings_row_event(lv_event_t *event)
{
    const set_row_t row = (set_row_t)(uintptr_t)lv_event_get_user_data(event);
    lv_obj_t *items[32];
    const int n = collect_settings_focus(items);
    for (int i = 0; i < n; ++i) {
        if (items[i] == s_set_item[row]) {
            s_settings_focus = i;
            break;
        }
    }
    settings_activate(row);
    refresh_settings_focus();
}
static lv_obj_t *make_settings_row(lv_obj_t *parent,const char *label,lv_obj_t **value_out,set_row_t row)
{
    lv_obj_t *item=make_container(parent,496,64);make_flex_row(item,16);
    lv_obj_set_style_pad_hor(item,16,0);
    lv_obj_set_style_radius(item,THEME_RADIUS_NAV,0);
    lv_obj_add_flag(item,LV_OBJ_FLAG_USER_2);
    lv_obj_add_flag(item,LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(item,settings_row_event,LV_EVENT_CLICKED,(void*)(uintptr_t)row);
    lv_obj_t *name=make_label(item,label,COLOR_INK);lv_obj_clear_flag(name,LV_OBJ_FLAG_CLICKABLE);
    lv_obj_t *value=make_label(item,"",COLOR_ACCENT);lv_obj_set_flex_grow(value,1);
    lv_obj_set_style_text_align(value,LV_TEXT_ALIGN_RIGHT,0);lv_obj_clear_flag(value,LV_OBJ_FLAG_CLICKABLE);
    if(value_out)*value_out=value;
    s_set_item[row]=item;
    return item;
}


static void make_about_kv(lv_obj_t *parent, const char *key, const char *value, lv_obj_t **value_out)
{
    lv_obj_t *row = make_container(parent, lv_pct(100), LV_SIZE_CONTENT);
    make_flex_row(row, 24);
    lv_obj_t *name = make_label(row, key, COLOR_FAINT);
    lv_obj_set_width(name, 120);
    lv_obj_t *val = make_label(row, value, COLOR_INK);
    lv_obj_set_flex_grow(val, 1);
    if (value_out != NULL) {
        *value_out = val;
    }
}
static lv_obj_t *settings_group(lv_obj_t *parent,const char *name)
{
    lv_obj_t *group=lv_obj_create(parent);lv_obj_set_size(group,528,LV_SIZE_CONTENT);style_card(group);
    lv_obj_add_flag(group,LV_OBJ_FLAG_USER_3);lv_obj_set_style_pad_all(group,16,0);
    lv_obj_set_flex_flow(group,LV_FLEX_FLOW_COLUMN);lv_obj_set_style_pad_row(group,6,0);
    lv_obj_clear_flag(group,LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_t *label=make_label(group,name,COLOR_ACCENT);lv_obj_set_style_text_font(label,octo_design_font(0),0);
    return group;
}
static void create_settings_page(lv_obj_t *screen)
{
    s_page_settings = make_container(screen, 1080, 672);
    lv_obj_set_pos(s_page_settings, 168, 24);
    /* Keep child 0 as the direct heading label so console/theme assertions hold. */
    lv_obj_t *title = make_label(s_page_settings, "设置", COLOR_INK);
    lv_obj_set_pos(title, 0, 8);
    lv_obj_set_style_text_font(title, &lv_font_octo_ui_32, 0);
    lv_obj_add_flag(title, LV_OBJ_FLAG_USER_4);

    s_settings_list = make_container(s_page_settings, 1080, 596);
    lv_obj_set_pos(s_settings_list, 0, 76);
    lv_obj_set_flex_flow(s_settings_list, LV_FLEX_FLOW_ROW_WRAP);
    lv_obj_set_style_pad_row(s_settings_list, 20, 0);
    lv_obj_set_style_pad_column(s_settings_list, 24, 0);
    lv_obj_add_flag(s_settings_list, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_scroll_dir(s_settings_list, LV_DIR_VER);

    lv_obj_t *group = settings_group(s_settings_list, "显示与阅读");
    make_settings_row(group, "界面风格", &s_set_style_val, SET_ROW_STYLE);
    make_settings_row(group, "配色", &s_set_skin_val, SET_ROW_SKIN);
    make_settings_row(group, "字号", &s_set_font_val, SET_ROW_FONT);

    group = settings_group(s_settings_list, "待机与提醒");
    make_settings_row(group, "闲置时间", &s_set_idle_val, SET_ROW_IDLE);
    make_settings_row(group, "待机布局", NULL, SET_ROW_AMBIENT);
    make_settings_row(group, "唤醒提示音", &s_set_wake_val, SET_ROW_WAKE);
    /* Hide dead legacy photo screensaver row so SD JPEG decoder stays off. */
    set_hidden(make_settings_row(group, "闲置照片", &s_set_photo_val, SET_ROW_PHOTOS), true);

    group = settings_group(s_settings_list, "连接与设备");
    make_settings_row(group, "网关连接", &s_set_gateway_val, SET_ROW_GATEWAY);
    make_settings_row(group, "关于本机", NULL, SET_ROW_ABOUT);

    group = settings_group(s_settings_list, "导航栏页面");
    make_settings_row(group, "页面显隐 / 排序", &s_set_pages_val, SET_ROW_PAGES);

    s_pages_box = make_container(s_settings_list, 1080, LV_SIZE_CONTENT);
    lv_obj_set_flex_flow(s_pages_box, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(s_pages_box, 12, 0);
    rebuild_page_rows();
    set_hidden(s_pages_box, true);
    create_bgm_card(s_settings_list);
    bind_root_gestures(s_page_settings);
    refresh_settings();
    refresh_bgm_card();
}


/* 页面配置行：序号+名称 + 右侧状态 + 上移/下移触屏按钮；行体点按=切换显隐，
 * 键盘聚焦后 ←/→ 调序、ENTER 切换显隐（与 BGM 卡同套焦点模型）。 */
static lv_obj_t *make_page_row(lv_obj_t *parent, octo_page_t page, int index)
{
    lv_obj_t *item = lv_obj_create(parent);
    lv_obj_set_size(item, 1080, ui_dim(88));
    make_flex_row(item, 12);
    lv_obj_set_style_pad_hor(item, 24, LV_PART_MAIN);
    style_card(item);
    lv_obj_clear_flag(item, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(item, page_row_event, LV_EVENT_CLICKED, (void *)(uintptr_t)page);

    char label[32];
    snprintf(label, sizeof(label), "%d. %s", index + 1, octo_page_title(page));
    lv_obj_t *name = make_label(item, label, COLOR_INK);
    lv_obj_clear_flag(name, LV_OBJ_FLAG_CLICKABLE);

    lv_obj_t *value = make_label(item, "", COLOR_ACCENT);
    lv_obj_set_flex_grow(value, 1);
    lv_obj_set_style_text_align(value, LV_TEXT_ALIGN_RIGHT, LV_PART_MAIN);
    lv_obj_clear_flag(value, LV_OBJ_FLAG_CLICKABLE);

    if (octo_page_can_hide(page)) {
        make_button(item, "上移", false, 96, page_move_event,
                    (void *)(uintptr_t)((unsigned)page << 1));
        make_button(item, "下移", false, 96, page_move_event,
                    (void *)(uintptr_t)(((unsigned)page << 1) | 1u));
    } else {
        lv_obj_t *fixed = make_label(item, "常驻", COLOR_FAINT);
        lv_obj_clear_flag(fixed, LV_OBJ_FLAG_CLICKABLE);
    }

    const int slot = s_page_row_count;
    s_page_row[slot] = item;
    s_page_row_val[slot] = value;
    s_page_row_id[slot] = page;
    s_page_row_count++;
    return item;
}

static void refresh_page_rows(void)
{
    for (int i = 0; i < s_page_row_count; ++i) {
        const octo_page_t page = s_page_row_id[i];
        lv_label_set_text(s_page_row_val[i],
                          !octo_page_can_hide(page) ? "" : octo_page_hidden(page) ? "隐藏" : "显示");
    }
}

static void rebuild_page_rows(void)
{
    if (s_pages_box == NULL) {
        return;
    }
    lv_obj_clean(s_pages_box);
    s_page_row_count = 0;
    octo_page_t order[OCTO_PAGE_COUNT];
    const size_t n = octo_pages_order(order, OCTO_PAGE_COUNT);
    for (size_t i = 0; i < n; ++i) {
        make_page_row(s_pages_box, order[i], (int)i);
    }
    refresh_page_rows();
}

/* 显隐切换后重建导航与行；若屏保/当前页受影响由各自守卫兜底。 */
static void page_row_activate(octo_page_t page)
{
    if (!octo_page_can_hide(page)) {
        return;
    }
    octo_page_set_hidden(page, !octo_page_hidden(page));
    rebuild_nav();
    refresh_page_rows();
    refresh_settings_focus();
}

static void page_row_event(lv_event_t *event)
{
    if (lv_event_get_target(event) != lv_event_get_current_target(event)) {
        return; /* 行内按钮（上移/下移）不触发行切换 */
    }
    const octo_page_t page = (octo_page_t)(uintptr_t)lv_event_get_user_data(event);
    lv_obj_t *items[32];
    const int n = collect_settings_focus(items);
    for (int i = 0; i < n; ++i) {
        if (items[i] == lv_event_get_current_target(event)) {
            s_settings_focus = i;
            break;
        }
    }
    page_row_activate(page);
}

static void page_move_event(lv_event_t *event)
{
    lv_event_stop_bubbling(event);
    const uintptr_t data = (uintptr_t)lv_event_get_user_data(event);
    const octo_page_t page = (octo_page_t)(data >> 1);
    const int delta = (data & 1u) ? 1 : -1;
    octo_page_move(page, delta);
    rebuild_page_rows();
    rebuild_nav();
    refresh_settings_focus();
}

static void create_about_page(lv_obj_t *screen)
{
    s_page_about = lv_obj_create(screen);
    lv_obj_set_size(s_page_about, 1200, 560);
    lv_obj_set_pos(s_page_about, 40, 112);
    lv_obj_set_flex_flow(s_page_about, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_page_about, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START,
                          LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(s_page_about, 32, LV_PART_MAIN);
    lv_obj_set_style_pad_row(s_page_about, 18, LV_PART_MAIN);
    style_card(s_page_about);
    lv_obj_set_scroll_dir(s_page_about, LV_DIR_VER);
    lv_obj_add_flag(s_page_about, LV_OBJ_FLAG_HIDDEN);

    make_eyebrow(s_page_about, "设备信息", COLOR_FAINT);
    make_about_kv(s_page_about, "设备", "Anyvia Tab5", NULL);
    make_about_kv(s_page_about, "屏幕", "1280x720", NULL);
    make_about_kv(s_page_about, "芯片", "ESP32-P4", NULL);
    make_about_kv(s_page_about, "网关", "未连接", &s_about_gateway);
}

/* Vector microphone glyph in COLOR_ON_ACCENT for the narrow 144px rail's pure-icon
 * Anyvia voice action button (no "问" word, no wrapped "Anyvia" text). */
static void draw_rail_mic_icon(lv_event_t *event)
{
    lv_layer_t *layer = lv_event_get_layer(event);
    lv_area_t box;
    lv_obj_get_coords(lv_event_get_target(event), &box);
    const int cx = (box.x1 + box.x2) / 2;
    const int cy = (box.y1 + box.y2) / 2;
    const lv_color_t ink = COLOR_ON_ACCENT;

    lv_draw_rect_dsc_t cap;
    lv_draw_rect_dsc_init(&cap);
    cap.bg_color = ink;
    cap.bg_opa = LV_OPA_COVER;
    cap.radius = LV_RADIUS_CIRCLE;
    cap.border_width = 0;
    lv_area_t head = { cx - 6, cy - 16, cx + 5, cy + 5 };
    lv_draw_rect(layer, &cap, &head);

    lv_draw_arc_dsc_t cup;
    lv_draw_arc_dsc_init(&cup);
    cup.center = (lv_point_t){ cx, cy - 2 };
    cup.radius = 12;
    cup.width = 3;
    cup.rounded = true;
    cup.start_angle = 0;
    cup.end_angle = 180;
    cup.color = ink;
    cup.opa = LV_OPA_COVER;
    lv_draw_arc(layer, &cup);

    lv_draw_line_dsc_t stem;
    lv_draw_line_dsc_init(&stem);
    stem.color = ink;
    stem.width = 3;
    stem.round_start = stem.round_end = true;
    stem.p1 = (lv_point_precise_t){ cx, cy + 10 };
    stem.p2 = (lv_point_precise_t){ cx, cy + 16 };
    lv_draw_line(layer, &stem);
    stem.p1 = (lv_point_precise_t){ cx - 7, cy + 16 };
    stem.p2 = (lv_point_precise_t){ cx + 7, cy + 16 };
    lv_draw_line(layer, &stem);
}

static void rail_voice_event(lv_event_t *event)
{
    (void)event;
    octo_ui_open_voice();
}

static lv_obj_t *make_nav_tab(lv_obj_t *parent, octo_view_t view, lv_coord_t height)
{
    const octo_page_t page = page_of_view(view);
    const char *title = octo_page_title(page);
    lv_obj_t *button = lv_button_create(parent);
    lv_obj_remove_style_all(button);
    lv_obj_add_flag(button, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_size(button, 120, height);
    lv_obj_add_event_cb(button, nav_event, LV_EVENT_CLICKED, (void *)(uintptr_t)view);

    lv_obj_t *bar = lv_obj_create(button);
    lv_obj_remove_style_all(bar);
    lv_obj_set_size(bar, 4, 32);
    lv_obj_align(bar, LV_ALIGN_LEFT_MID, 0, 0);
    lv_obj_set_style_radius(bar, 2, 0);
    lv_obj_set_style_bg_opa(bar, LV_OPA_COVER, 0);
    lv_obj_set_style_bg_color(bar, COLOR_ACCENT, 0);
    lv_obj_clear_flag(bar, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);

    lv_obj_t *label = make_label(button, title, COLOR_TEXT);
    lv_obj_set_style_text_font(label,
                               strlen(title) > 9 ? &lv_font_octo_ui_25 : &lv_font_octo_ui_29, 0);
    lv_obj_clear_flag(label, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_center(label);

    s_nav_buttons[page] = button;
    s_nav_labels[page] = label;
    s_nav_bars[page] = bar;
    if (view == OCTO_VIEW_USAGE) {
        s_nav_usage_button = button;
    } else if (view == OCTO_VIEW_LIST) {
        s_nav_inbox_button = button;
        lv_obj_t *dot = lv_obj_create(button);
        lv_obj_remove_style_all(dot);
        lv_obj_set_size(dot, 8, 8);
        lv_obj_set_style_radius(dot, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_opa(dot, LV_OPA_COVER, 0);
        lv_obj_set_style_bg_color(dot, COLOR_ACCENT, 0);
        lv_obj_align(dot, LV_ALIGN_TOP_RIGHT, -10, 10);
        lv_obj_clear_flag(dot, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);
        set_hidden(dot, s_cache_count == 0);
        s_nav_inbox_dot = dot;
    } else if (view == OCTO_VIEW_CONSUMPTION) {
        s_nav_consumption_button = button;
    } else if (view == OCTO_VIEW_SETTINGS) {
        s_nav_settings_button = button;
    }
    return button;
}

/* 左侧 144px 宽触控导轨（x=0..144, y=0..720）：顶部 Anyvia 徽标，中部大触控业务页，
 * 底部纯图标铜色语音主按钮（72px 高）+ 紧凑待机键（52px 高）。 */
static void create_nav(lv_obj_t *screen)
{
    s_nav = make_container(screen, 144, 720);
    lv_obj_set_pos(s_nav, 0, 0);
    s_nav_divider = make_container(s_nav, 1, 720);
    lv_obj_set_pos(s_nav_divider, 143, 0);
    lv_obj_set_style_bg_opa(s_nav_divider, LV_OPA_COVER, 0);
    lv_obj_set_style_bg_color(s_nav_divider, COLOR_LINE, 0);

    s_rail_brand = octo_brand_create(s_nav);
    lv_obj_set_pos(s_rail_brand, 48, 22);

    s_nav_tabs = make_container(s_nav, 120, 468);
    lv_obj_set_pos(s_nav_tabs, 12, 84);
    lv_obj_set_flex_flow(s_nav_tabs, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_nav_tabs, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(s_nav_tabs, 12, 0);

    s_rail_voice_button = lv_button_create(s_nav);
    lv_obj_remove_style_all(s_rail_voice_button);
    lv_obj_add_flag(s_rail_voice_button, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_pos(s_rail_voice_button, 12, 568);
    lv_obj_set_size(s_rail_voice_button, 120, 72);
    lv_obj_add_event_cb(s_rail_voice_button, rail_voice_event, LV_EVENT_CLICKED, NULL);
    lv_obj_add_event_cb(s_rail_voice_button, draw_rail_mic_icon, LV_EVENT_DRAW_MAIN, NULL);

    s_header_ambient = make_button(s_nav, "待机", false, 120, header_ambient_event, NULL);
    lv_obj_set_pos(s_header_ambient, 12, 650);
    lv_obj_set_size(s_header_ambient, 120, 52);
    lv_obj_t *standby_lbl = lv_obj_get_child(s_header_ambient, 0);
    if (standby_lbl != NULL) {
        lv_obj_set_width(standby_lbl, 108);
        lv_obj_set_style_text_font(standby_lbl, &lv_font_octo_ui_22, 0);
        lv_obj_center(standby_lbl);
    }

    rebuild_nav();
}

/* 左侧导轨中部标签按可见业务页顺序重建：隐藏页移除、顺序即用户顺序。 */
static void rebuild_nav(void)
{
    if (s_nav == NULL || s_nav_tabs == NULL) {
        return;
    }
    s_nav_usage_button = NULL;
    s_nav_usage_dot = NULL;
    s_nav_inbox_button = NULL;
    s_nav_inbox_dot = NULL;
    s_nav_consumption_button = NULL;
    s_nav_consumption_dot = NULL;
    s_nav_settings_button = NULL;
    s_nav_settings_dot = NULL;
    memset(s_nav_buttons, 0, sizeof(s_nav_buttons));
    memset(s_nav_labels, 0, sizeof(s_nav_labels));
    memset(s_nav_bars, 0, sizeof(s_nav_bars));
    lv_obj_clean(s_nav_tabs);
    octo_page_t pages[OCTO_PAGE_COUNT];
    const size_t n = octo_pages_visible(pages, OCTO_PAGE_COUNT);
    size_t slots = 0;
    for (size_t i = 0; i < n; ++i) {
        octo_view_t v;
        if (pages[i] != OCTO_PAGE_SAVER && pages[i] != OCTO_PAGE_VOICE && page_view(pages[i], &v)) {
            ++slots;
        }
    }
    const lv_coord_t tab_h = slots <= 3 ? 88 : 76;
    lv_obj_set_style_pad_row(s_nav_tabs, slots <= 3 ? 14 : 10, 0);
    for (size_t i = 0; i < n; ++i) {
        octo_view_t v;
        if (pages[i] != OCTO_PAGE_SAVER && pages[i] != OCTO_PAGE_VOICE && page_view(pages[i], &v)) {
            make_nav_tab(s_nav_tabs, v, tab_h);
        }
    }
    update_nav();
}

/* 操作反馈做成居中的柔和 pill，下一次视图切换时收起。 */
static void create_banner(lv_obj_t *screen)
{
    s_banner = lv_label_create(screen);
    apply_cjk_font(s_banner);
    lv_obj_set_width(s_banner, 480);
    lv_obj_set_style_text_color(s_banner, COLOR_GREEN, LV_PART_MAIN);
    lv_obj_set_style_text_align(s_banner, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_banner, COLOR_BANNER, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_banner, LV_OPA_90, LV_PART_MAIN);
    lv_obj_set_style_radius(s_banner, 24, LV_PART_MAIN);
    lv_obj_set_style_pad_ver(s_banner, 14, LV_PART_MAIN);
    lv_label_set_long_mode(s_banner, LV_LABEL_LONG_WRAP);
    lv_label_set_text(s_banner, "");
    lv_obj_align(s_banner, LV_ALIGN_CENTER, 0, 0);
    lv_obj_add_flag(s_banner, LV_OBJ_FLAG_HIDDEN);
    lv_obj_move_foreground(s_banner);
}

static lv_obj_t *make_colon(lv_obj_t *parent)
{
    lv_obj_t *colon = make_container(parent, OCTO_SAVER_SEP_W, OCTO_SAVER_DIGIT_H);
    lv_obj_clear_flag(colon, LV_OBJ_FLAG_CLICKABLE);
    for (int index = 0; index < 2; ++index) {
        lv_obj_t *dot = lv_obj_create(colon);
        lv_obj_set_size(dot, 10, 10);
        lv_obj_set_style_radius(dot, LV_RADIUS_CIRCLE, LV_PART_MAIN);
        lv_obj_set_style_bg_color(dot, COLOR_INK, LV_PART_MAIN);
        lv_obj_set_style_bg_opa(dot, LV_OPA_70, LV_PART_MAIN);
        lv_obj_set_style_border_width(dot, 0, LV_PART_MAIN);
        lv_obj_set_style_shadow_width(dot, 0, LV_PART_MAIN);
        lv_obj_clear_flag(dot, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_align(dot, index == 0 ? LV_ALIGN_TOP_MID : LV_ALIGN_BOTTOM_MID, 0,
                     index == 0 ? 36 : -36);
    }
    return colon;
}

static lv_obj_t *make_pair_digit(lv_obj_t *parent, lv_obj_t **dash_out)
{
    lv_obj_t *cell = make_container(parent, OCTO_SAVER_DIGIT_W, OCTO_SAVER_DIGIT_H);
    lv_obj_clear_flag(cell, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_t *digit = lv_label_create(cell);
    lv_obj_set_style_text_font(digit, &lv_font_octo_pair_140, LV_PART_MAIN);
    lv_obj_set_style_text_color(digit, COLOR_INK, LV_PART_MAIN);
    lv_label_set_text(digit, "0");
    lv_obj_center(digit);
    lv_obj_clear_flag(digit, LV_OBJ_FLAG_CLICKABLE);

    if (dash_out != NULL) {
        lv_obj_t *dash = lv_obj_create(cell);
        lv_obj_set_size(dash, 52, 8);
        lv_obj_set_style_radius(dash, 4, LV_PART_MAIN);
        lv_obj_set_style_bg_color(dash, COLOR_INK, LV_PART_MAIN);
        lv_obj_set_style_bg_opa(dash, LV_OPA_80, LV_PART_MAIN);
        lv_obj_set_style_border_width(dash, 0, LV_PART_MAIN);
        lv_obj_set_style_shadow_width(dash, 0, LV_PART_MAIN);
        lv_obj_clear_flag(dash, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_center(dash);
        lv_obj_add_flag(dash, LV_OBJ_FLAG_HIDDEN);
        *dash_out = dash;
    }
    return digit;
}

static lv_obj_t *make_lock_pair(lv_obj_t *parent, lv_obj_t **digits, lv_obj_t **dashes)
{
    lv_obj_t *pair = make_container(parent, LV_SIZE_CONTENT, OCTO_SAVER_DIGIT_H);
    make_flex_row(pair, 0);
    lv_obj_clear_flag(pair, LV_OBJ_FLAG_CLICKABLE);
    digits[0] = make_pair_digit(pair, dashes != NULL ? &dashes[0] : NULL);
    digits[1] = make_pair_digit(pair, dashes != NULL ? &dashes[1] : NULL);
    return pair;
}

static lv_obj_t *make_lock_unit(lv_obj_t *parent, const char *text, lv_obj_t **label_out)
{
    lv_obj_t *slot = make_container(parent, OCTO_SAVER_UNIT_W, OCTO_SAVER_DIGIT_H);
    lv_obj_clear_flag(slot, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_t *label = make_label(slot, text, COLOR_MUTED);
    lv_obj_center(label);
    if (label_out != NULL) {
        *label_out = label;
    }
    return slot;
}

static void create_timepiece(lv_obj_t *parent)
{
    s_timepiece = lv_obj_create(parent);
    lv_obj_set_size(s_timepiece, 684, OCTO_SAVER_DIGIT_H);
    lv_obj_set_flex_flow(s_timepiece, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_timepiece, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(s_timepiece, 0, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_timepiece, COLOR_BG, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_timepiece, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_color(s_timepiece, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_timepiece, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_timepiece, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(s_timepiece, 0, LV_PART_MAIN);
    lv_obj_clear_flag(s_timepiece, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

    lv_obj_t *ring_box = make_container(s_timepiece, 40, 40);
    lv_obj_clear_flag(ring_box, LV_OBJ_FLAG_CLICKABLE);
    s_timepiece_ring = ring_box;
    make_ring(ring_box, 40);
    lv_obj_add_flag(ring_box, LV_OBJ_FLAG_HIDDEN);

    s_clock_stack = make_container(s_timepiece, LV_SIZE_CONTENT, OCTO_SAVER_DIGIT_H);
    lv_obj_set_flex_flow(s_clock_stack, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_clock_stack, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                          LV_FLEX_ALIGN_CENTER);
    lv_obj_clear_flag(s_clock_stack, LV_OBJ_FLAG_CLICKABLE);

    s_date_row = make_container(s_clock_stack, LV_SIZE_CONTENT, OCTO_SAVER_DIGIT_H);
    make_flex_row(s_date_row, 10);
    lv_obj_clear_flag(s_date_row, LV_OBJ_FLAG_CLICKABLE);
    make_lock_pair(s_date_row, s_date_month, NULL);
    make_lock_unit(s_date_row, "月", &s_date_month_unit);
    make_lock_pair(s_date_row, s_date_day, NULL);
    lv_obj_add_flag(s_date_row, LV_OBJ_FLAG_HIDDEN);

    s_time_row = make_container(s_clock_stack, LV_SIZE_CONTENT, OCTO_SAVER_DIGIT_H);
    make_flex_row(s_time_row, 4);
    lv_obj_clear_flag(s_time_row, LV_OBJ_FLAG_CLICKABLE);
    make_lock_pair(s_time_row, s_ambient_digits, s_ambient_dashes);
    make_colon(s_time_row);
    make_lock_pair(s_time_row, s_ambient_digits + 2, s_ambient_dashes + 2);

    s_ambient_waiting = make_label(s_timepiece, "等待校时", COLOR_FAINT);
    lv_obj_clear_flag(s_ambient_waiting, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_flag(s_ambient_waiting, LV_OBJ_FLAG_HIDDEN);

    s_ambient_meta = make_label(s_timepiece, "", COLOR_FAINT);
    lv_obj_set_style_text_letter_space(s_ambient_meta, 2, LV_PART_MAIN);
    lv_obj_clear_flag(s_ambient_meta, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_flag(s_ambient_meta, LV_OBJ_FLAG_HIDDEN);
}

static void create_saver_usage(lv_obj_t *parent)
{
    s_saver_usage = lv_obj_create(parent);
    lv_obj_set_size(s_saver_usage, OCTO_SAVER_USAGE_W, LV_SIZE_CONTENT);
    lv_obj_set_flex_flow(s_saver_usage, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_saver_usage, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START,
                          LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_row(s_saver_usage, 24, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_saver_usage, COLOR_BG, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_saver_usage, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_color(s_saver_usage, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_saver_usage, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_saver_usage, THEME_RADIUS_NAV, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(s_saver_usage, 0, LV_PART_MAIN);
    lv_obj_clear_flag(s_saver_usage, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_flag(s_saver_usage, LV_OBJ_FLAG_HIDDEN);

    for (int index = 0; index < OCTO_SAVER_USAGE_ROWS; ++index) {
        lv_obj_t *row = make_container(s_saver_usage, lv_pct(100), LV_SIZE_CONTENT);
        lv_obj_set_flex_flow(row, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START,
                              LV_FLEX_ALIGN_START);
        lv_obj_set_style_bg_color(row, COLOR_CARD, LV_PART_MAIN);
        lv_obj_set_style_bg_opa(row, LV_OPA_COVER, LV_PART_MAIN);
        lv_obj_set_style_radius(row, 22, LV_PART_MAIN);
        lv_obj_set_style_pad_hor(row, 28, LV_PART_MAIN);
        lv_obj_set_style_pad_ver(row, 26, LV_PART_MAIN);
        lv_obj_set_style_pad_row(row, 18, LV_PART_MAIN);
        lv_obj_clear_flag(row, LV_OBJ_FLAG_CLICKABLE);
        s_saver_usage_row[index] = row;

        lv_obj_t *head = make_container(row, lv_pct(100), LV_SIZE_CONTENT);
        make_flex_row(head, 16);
        lv_obj_t *name = make_label(head, "", COLOR_TEXT);
        lv_obj_set_flex_grow(name, 1);
        lv_label_set_long_mode(name, LV_LABEL_LONG_DOT);
        s_saver_usage_name[index] = name;

        lv_obj_t *pct = lv_label_create(head);
        apply_cjk_font(pct);
        lv_obj_set_style_text_color(pct, COLOR_ACCENT, LV_PART_MAIN);
        lv_obj_set_style_text_align(pct, LV_TEXT_ALIGN_RIGHT, LV_PART_MAIN);
        lv_label_set_text(pct, "");
        s_saver_usage_pct[index] = pct;

        lv_obj_t *bar = lv_bar_create(row);
        lv_obj_set_width(bar, lv_pct(100));
        lv_obj_set_height(bar, 6);
        lv_bar_set_range(bar, 0, 100);
        lv_obj_set_style_radius(bar, 4, LV_PART_MAIN);
        lv_obj_set_style_radius(bar, 4, LV_PART_INDICATOR);
        lv_obj_set_style_bg_color(bar, COLOR_CARD_2, LV_PART_MAIN);
        lv_obj_set_style_bg_color(bar, COLOR_ACCENT, LV_PART_INDICATOR);
        s_saver_usage_bar[index] = bar;
        set_hidden(row, true);
    }
}

static void create_screensaver(lv_obj_t *screen)
{
    s_saver = lv_obj_create(screen);
    lv_obj_set_pos(s_saver, 0, 0);
    lv_obj_set_size(s_saver, 1280, 720);
    lv_obj_set_style_bg_color(s_saver, saver_canvas_color(), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_saver, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_saver, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_all(s_saver, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_saver, 0, LV_PART_MAIN);
    lv_obj_clear_flag(s_saver, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_flag(s_saver, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_event_cb(s_saver, saver_click_event, LV_EVENT_CLICKED, NULL);

    s_saver_image = lv_image_create(s_saver);
    lv_obj_set_size(s_saver_image, OCTO_PHOTOS_WIDTH, OCTO_PHOTOS_HEIGHT);
    lv_obj_center(s_saver_image);
    lv_obj_clear_flag(s_saver_image, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_flag(s_saver_image, LV_OBJ_FLAG_HIDDEN);

    s_saver_veil = lv_obj_create(s_saver);
    lv_obj_set_size(s_saver_veil, 1280, 720);
    lv_obj_set_style_bg_color(s_saver_veil, COLOR_BG, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_saver_veil, LV_OPA_40, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_saver_veil, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_saver_veil, 0, LV_PART_MAIN);
    lv_obj_clear_flag(s_saver_veil, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_flag(s_saver_veil, LV_OBJ_FLAG_HIDDEN);

    /* Left Zone (x = 76..760, y = 286..434): giant tabular clock. */
    s_saver_stage = make_container(s_saver, 684, OCTO_SAVER_DIGIT_H);
    lv_obj_set_pos(s_saver_stage, 76, 286);
    lv_obj_clear_flag(s_saver_stage, LV_OBJ_FLAG_CLICKABLE);

    create_timepiece(s_saver_stage);
    create_saver_usage(s_saver);

    /* Subtle 2px vertical divider at x = 780. */
    s_saver_divider = lv_obj_create(s_saver);
    lv_obj_set_pos(s_saver_divider, 780, 296);
    lv_obj_set_size(s_saver_divider, 2, 128);
    lv_obj_set_style_bg_color(s_saver_divider, COLOR_LINE, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_saver_divider, LV_OPA_70, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_saver_divider, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_saver_divider, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(s_saver_divider, 0, LV_PART_MAIN);
    lv_obj_clear_flag(s_saver_divider, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

    /* Right Zone (x = 804..1176, y = 292..428): Line 1 date/weekday + Line 2 presence cue. */
    s_saver_right = make_container(s_saver, 372, 136);
    lv_obj_set_pos(s_saver_right, 804, 292);
    lv_obj_add_flag(s_saver_right, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_EVENT_BUBBLE);

    s_ambient_date = lv_label_create(s_saver_right);
    lv_obj_set_pos(s_ambient_date, 0, 10);
    lv_obj_set_width(s_ambient_date, 372);
    lv_obj_set_style_text_font(s_ambient_date, &lv_font_octo_ui_32, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_ambient_date, COLOR_TEXT, LV_PART_MAIN);
    lv_label_set_long_mode(s_ambient_date, LV_LABEL_LONG_DOT);
    lv_label_set_text(s_ambient_date, "等待校时");
    lv_obj_clear_flag(s_ambient_date, LV_OBJ_FLAG_CLICKABLE);

    s_saver_badge = make_container(s_saver_right, 368, 68);
    lv_obj_set_pos(s_saver_badge, 0, 64);
    make_flex_row(s_saver_badge, 12);
    lv_obj_set_style_bg_opa(s_saver_badge, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_saver_badge, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_saver_badge, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_all(s_saver_badge, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(s_saver_badge, 0, LV_PART_MAIN);
    lv_obj_add_flag(s_saver_badge, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(s_saver_badge, saver_badge_click_event, LV_EVENT_CLICKED, NULL);

    s_saver_badge_dot = lv_obj_create(s_saver_badge);
    lv_obj_set_size(s_saver_badge_dot, 10, 10);
    lv_obj_set_style_radius(s_saver_badge_dot, LV_RADIUS_CIRCLE, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_saver_badge_dot, COLOR_ACCENT, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_saver_badge_dot, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_saver_badge_dot, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(s_saver_badge_dot, 0, LV_PART_MAIN);
    lv_obj_clear_flag(s_saver_badge_dot, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_flag(s_saver_badge_dot, LV_OBJ_FLAG_HIDDEN);

    s_saver_badge_label = lv_label_create(s_saver_badge);
    lv_obj_set_width(s_saver_badge_label, 340);
    lv_obj_set_style_text_font(s_saver_badge_label, &lv_font_octo_ui_29, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_saver_badge_label, COLOR_MUTED, LV_PART_MAIN);
    lv_label_set_long_mode(s_saver_badge_label, LV_LABEL_LONG_DOT);
    lv_label_set_text(s_saver_badge_label, "Anyvia");
    lv_obj_clear_flag(s_saver_badge_label, LV_OBJ_FLAG_CLICKABLE);

    s_saver_nowplaying = make_container(s_saver, OCTO_SAVER_NOWPLAYING_W, LV_SIZE_CONTENT);
    make_flex_row(s_saver_nowplaying, 12);
    lv_obj_set_style_pad_ver(s_saver_nowplaying, 8, LV_PART_MAIN);
    lv_obj_align(s_saver_nowplaying, LV_ALIGN_TOP_LEFT, 40, 28);
    lv_obj_add_flag(s_saver_nowplaying, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_flag(s_saver_nowplaying, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_event_cb(s_saver_nowplaying, saver_nowplaying_click, LV_EVENT_CLICKED, NULL);

    lv_obj_t *eq = make_container(s_saver_nowplaying, 16, 22);
    make_flex_row(eq, 3);
    lv_obj_set_flex_align(eq, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_END);
    lv_obj_clear_flag(eq, LV_OBJ_FLAG_CLICKABLE);
    for (int index = 0; index < 3; ++index) {
        lv_obj_t *bar = lv_obj_create(eq);
        lv_obj_set_size(bar, 3, 8);
        lv_obj_set_style_radius(bar, 2, LV_PART_MAIN);
        lv_obj_set_style_bg_color(bar, COLOR_ACCENT, LV_PART_MAIN);
        lv_obj_set_style_border_width(bar, 0, LV_PART_MAIN);
        lv_obj_set_style_shadow_width(bar, 0, LV_PART_MAIN);
        lv_obj_clear_flag(bar, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        s_saver_nowplaying_eq[index] = bar;
    }

    s_saver_nowplaying_title = make_label(s_saver_nowplaying, "", COLOR_INK);
    lv_obj_set_width(s_saver_nowplaying_title, 520);
    lv_label_set_long_mode(s_saver_nowplaying_title, LV_LABEL_LONG_DOT);
    lv_obj_clear_flag(s_saver_nowplaying_title, LV_OBJ_FLAG_CLICKABLE);
    s_saver_nowplaying_meta = make_label(s_saver_nowplaying, "", COLOR_FAINT);
    lv_obj_set_width(s_saver_nowplaying_meta, 160);
    lv_label_set_long_mode(s_saver_nowplaying_meta, LV_LABEL_LONG_DOT);
    lv_obj_clear_flag(s_saver_nowplaying_meta, LV_OBJ_FLAG_CLICKABLE);

    /* Pre-create hidden ambient editor layer so octo_ambient_edit() works directly. */
    octo_ambient_set_navigation(ambient_navigate);
    octo_ambient_show(s_saver, ambient_leave);
    octo_ambient_hide();
}

static void restyle_button(lv_obj_t *button)
{
    if (button == s_voice_reply_button) {
        lv_obj_set_style_radius(button, THEME_RADIUS_PILL, LV_PART_MAIN);
        lv_obj_set_style_bg_color(button, COLOR_ACCENT, LV_PART_MAIN);
        lv_obj_set_style_bg_color(button, lv_color_mix(COLOR_INK, COLOR_ACCENT, 28),
                                  LV_PART_MAIN | LV_STATE_PRESSED);
        lv_obj_set_style_border_width(button, 0, LV_PART_MAIN);
        lv_obj_t *caption = lv_obj_get_child(button, 0);
        if (caption != NULL) {
            lv_obj_set_style_text_font(caption, &lv_font_octo_ui_29, LV_PART_MAIN);
            lv_obj_set_style_text_color(caption, COLOR_ON_ACCENT, LV_PART_MAIN);
        }
        return;
    }
    const bool primary = lv_obj_has_flag(button, LV_OBJ_FLAG_USER_1);
    const bool danger = lv_obj_has_flag(button, LV_OBJ_FLAG_USER_2);
    lv_obj_set_style_radius(button, THEME_RADIUS_PILL, LV_PART_MAIN);
    if (danger) {
        lv_obj_set_style_bg_color(button, COLOR_RED, LV_PART_MAIN);
        lv_obj_set_style_bg_color(button, COLOR_RED, LV_PART_MAIN | LV_STATE_PRESSED);
    } else if (primary) {
        lv_obj_set_style_bg_color(button, COLOR_GREEN_FILL, LV_PART_MAIN);
        lv_obj_set_style_bg_color(button, COLOR_GREEN_FILL_PRESSED, LV_PART_MAIN | LV_STATE_PRESSED);
        lv_obj_set_style_border_width(button, 0, LV_PART_MAIN);
    } else {
        lv_obj_set_style_bg_color(button, COLOR_CARD_2, LV_PART_MAIN);
        lv_obj_set_style_bg_color(button, COLOR_ACCENT_SOFT, LV_PART_MAIN | LV_STATE_PRESSED);
        lv_obj_set_style_border_width(button, 1, LV_PART_MAIN);
        lv_obj_set_style_border_color(button, COLOR_LINE, LV_PART_MAIN);
    }
    lv_obj_t *text = lv_obj_get_child(button, 0);
    if (text != NULL) {
        if (button == s_read_button) {
            lv_obj_set_style_text_font(text, &lv_font_octo_ui_29, LV_PART_MAIN);
        }
        lv_obj_set_style_text_color(text, danger ? COLOR_ON_ACCENT : (primary ? COLOR_ON_GREEN : COLOR_INK),
                                    LV_PART_MAIN);
        lv_obj_set_style_text_color(text, COLOR_FAINT, LV_PART_MAIN | LV_STATE_DISABLED);
    }
}

static void restyle_buttons_under(lv_obj_t *root)
{
    if (root == NULL) {
        return;
    }
    const uint32_t count = lv_obj_get_child_cnt(root);
    for (uint32_t index = 0; index < count; ++index) {
        lv_obj_t *child = lv_obj_get_child(root, index);
        if (lv_obj_check_type(child, &lv_button_class)) {
            restyle_button(child);
        } else {
            restyle_buttons_under(child);
        }
    }
}

static void tint_colon_row(lv_obj_t *row)
{
    if (row == NULL || lv_obj_get_child_cnt(row) < 2) {
        return;
    }
    lv_obj_t *colon = lv_obj_get_child(row, 1);
    const uint32_t dots = lv_obj_get_child_cnt(colon);
    for (uint32_t dot_i = 0; dot_i < dots; ++dot_i) {
        lv_obj_set_style_bg_color(lv_obj_get_child(colon, dot_i), COLOR_INK, LV_PART_MAIN);
    }
}

static void tint_hero_labels(lv_obj_t *root)
{
    if (root == NULL) {
        return;
    }
    const uint32_t count = lv_obj_get_child_cnt(root);
    for (uint32_t index = 0; index < count; ++index) {
        lv_obj_t *child = lv_obj_get_child(root, index);
        if (child == s_hero_count || child == s_hero_recent) {
            continue;
        }
        if (lv_obj_check_type(child, &lv_label_class)) {
            lv_obj_set_style_text_color(child, COLOR_ON_ACCENT_SOFT, LV_PART_MAIN);
        } else {
            tint_hero_labels(child);
        }
    }
}
static void restyle_settings_labels(lv_obj_t *root)
{
    for(uint32_t i=0;i<lv_obj_get_child_count(root);i++){
        lv_obj_t *child=lv_obj_get_child(root,i);
        if(lv_obj_check_type(child,&lv_label_class))lv_obj_set_style_text_color(child,COLOR_INK,0);
        else {if(lv_obj_has_flag(child,LV_OBJ_FLAG_USER_3))style_card(child);restyle_settings_labels(child);}
    }
}
static void restyle_settings_page(void)
{
    if(!s_settings_list)return;
    restyle_settings_labels(s_settings_list);rebuild_page_rows();refresh_settings();
}


static uint32_t remap_color(uint32_t value,const octo_theme_t *old,const octo_theme_t *now,bool text)
{
    /* High contrast deliberately shares white ink and borders, and black canvas
     * and button ink. Resolve text roles first instead of turning ink into a
     * border color when leaving that palette. */
    if(text){
        const uint32_t a[]={old->ink,old->text,old->muted,old->faint,old->accent,old->on_accent,old->on_accent_soft,old->green,old->on_green,old->red,old->amber};
        const uint32_t b[]={now->ink,now->text,now->muted,now->faint,now->accent,now->on_accent,now->on_accent_soft,now->green,now->on_green,now->red,now->amber};
        for(unsigned i=0;i<sizeof(a)/sizeof(a[0]);i++)if(value==a[i])return b[i];
    }
    const uint32_t a[]={old->bg,old->card,old->card2,old->line,old->ink,old->text,old->muted,old->faint,old->accent,old->accent_soft,old->on_accent,old->on_accent_soft,old->green,old->green_fill,old->green_fill_pressed,old->on_green,old->red,old->amber,old->banner_bg};
    const uint32_t b[]={now->bg,now->card,now->card2,now->line,now->ink,now->text,now->muted,now->faint,now->accent,now->accent_soft,now->on_accent,now->on_accent_soft,now->green,now->green_fill,now->green_fill_pressed,now->on_green,now->red,now->amber,now->banner_bg};
    for(unsigned i=0;i<sizeof(a)/sizeof(a[0]);i++)if(value==a[i])return b[i];
    return value;
}
static void retheme_tree(lv_obj_t *object,const octo_theme_t *old,const octo_theme_t *now)
{
    lv_obj_set_style_bg_color(object,lv_color_hex(remap_color(lv_color_to_u32(lv_obj_get_style_bg_color(object,0))&0xffffff,old,now,false)),0);
    lv_obj_set_style_text_color(object,lv_color_hex(remap_color(lv_color_to_u32(lv_obj_get_style_text_color(object,0))&0xffffff,old,now,true)),0);
    lv_obj_set_style_border_color(object,lv_color_hex(remap_color(lv_color_to_u32(lv_obj_get_style_border_color(object,0))&0xffffff,old,now,false)),0);
    for(uint32_t i=0;i<lv_obj_get_child_count(object);i++)retheme_tree(lv_obj_get_child(object,i),old,now);
}
static octo_theme_t s_applied_theme;
static void apply_theme(void)
{
    if(s_applied_theme.ink)retheme_tree(s_screen,&s_applied_theme,octo_theme());
    s_applied_theme=*octo_theme();
    octo_brand_restyle(s_brand_mark);
    octo_brand_restyle(s_rail_brand);
    lv_label_set_text(s_brand_label,"Anyvia");
    lv_obj_set_width(s_brand_box,212);
    lv_obj_set_style_text_font(s_brand_label,&lv_font_octo_ui_32,0);
    if (s_header_line != NULL) {
        lv_obj_set_style_bg_color(s_header_line, COLOR_LINE, 0);
    }
    render_consumption();
    if (s_screen != NULL) {
        lv_obj_set_style_bg_color(s_screen, COLOR_BG, LV_PART_MAIN);
    }
    if (s_brand_label != NULL) {
        lv_obj_set_style_text_color(s_brand_label, COLOR_INK, LV_PART_MAIN);
    }
    tint_ring(s_brand_ring);
    tint_ring(s_empty_ring);
    tint_ring(s_pair_ring);
    if (s_timepiece_ring != NULL) {
        tint_ring(lv_obj_get_child(s_timepiece_ring, 0));
    }
    if (s_empty_title != NULL) {
        lv_obj_set_style_text_color(s_empty_title, COLOR_INK, LV_PART_MAIN);
    }
    if (s_empty_hint != NULL) {
        lv_obj_set_style_text_color(s_empty_hint, COLOR_MUTED, LV_PART_MAIN);
    }
    if (s_view_title != NULL) {
        lv_obj_set_style_text_color(s_view_title, COLOR_MUTED, LV_PART_MAIN);
    }
    if (s_status != NULL) {
        lv_obj_set_style_text_color(s_status, COLOR_MUTED, LV_PART_MAIN);
    }
    if (s_header_time != NULL) {
        lv_obj_set_style_text_color(s_header_time, COLOR_INK, LV_PART_MAIN);
    }
    if (s_header_date != NULL) {
        lv_obj_set_style_text_color(s_header_date, COLOR_FAINT, LV_PART_MAIN);
    }
    if (s_quota_meta != NULL) {
        lv_obj_set_style_text_color(s_quota_meta, COLOR_FAINT, LV_PART_MAIN);
    }
    if (s_back_button != NULL) {
        lv_obj_set_style_radius(s_back_button, THEME_RADIUS_PILL, LV_PART_MAIN);
        lv_obj_set_style_bg_color(s_back_button, COLOR_CARD_2, LV_PART_MAIN);
        lv_obj_set_style_bg_color(s_back_button, COLOR_ACCENT_SOFT, LV_PART_MAIN | LV_STATE_PRESSED);
        lv_obj_set_style_border_color(s_back_button, COLOR_LINE, LV_PART_MAIN);
    }
    if (s_hero != NULL) {
        lv_obj_set_style_radius(s_hero, THEME_RADIUS, LV_PART_MAIN);
        lv_obj_set_style_bg_color(s_hero, COLOR_ACCENT_SOFT, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_hero_count, COLOR_ACCENT, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_hero_recent, COLOR_MUTED, LV_PART_MAIN);
        tint_hero_labels(s_hero);
    }
    if (s_list != NULL) {
        lv_obj_set_style_bg_color(s_list, COLOR_LINE, LV_PART_SCROLLBAR);
    }
    if (s_quota_list != NULL) {
        lv_obj_set_style_bg_color(s_quota_list, COLOR_LINE, LV_PART_SCROLLBAR);
    }
    if (s_bgm_card != NULL) {
        style_card(s_bgm_card);
    }
    if (s_bgm_folder != NULL) {
        lv_obj_set_style_text_color(s_bgm_folder, COLOR_INK, LV_PART_MAIN);
    }
    if (s_bgm_track != NULL) {
        lv_obj_set_style_text_color(s_bgm_track, COLOR_TEXT, LV_PART_MAIN);
    }
    if (s_bgm_order != NULL) {
        lv_obj_set_style_text_color(s_bgm_order, COLOR_INK, LV_PART_MAIN);
    }
    if (s_bgm_volume != NULL) {
        lv_obj_set_style_text_color(s_bgm_volume, COLOR_INK, LV_PART_MAIN);
    }
    if (s_card != NULL) {
        style_card(s_card);
        lv_obj_set_style_text_color(s_title, COLOR_INK, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_body, COLOR_TEXT, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_meta_time, COLOR_MUTED, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_meta_id, COLOR_MUTED, LV_PART_MAIN);
    }
    if (s_textarea != NULL) {
        lv_obj_set_style_radius(s_textarea, THEME_RADIUS, LV_PART_MAIN);
        lv_obj_set_style_bg_color(s_textarea, COLOR_CARD_2, LV_PART_MAIN);
        lv_obj_set_style_border_color(s_textarea, COLOR_LINE, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_textarea, COLOR_INK, LV_PART_MAIN);
    }
    if (s_keyboard != NULL) {
        octo_design_keyboard(s_keyboard);
        lv_obj_set_style_bg_color(s_keyboard, COLOR_CARD_2, LV_PART_ITEMS);
        lv_obj_set_style_bg_color(s_keyboard, COLOR_ACCENT_SOFT, LV_PART_ITEMS | LV_STATE_PRESSED);
        lv_obj_set_style_text_color(s_keyboard, COLOR_INK, LV_PART_ITEMS);
        lv_obj_set_style_radius(s_keyboard, THEME_RADIUS, LV_PART_ITEMS);
    }
    if (s_voice_progress != NULL) {
        lv_obj_set_style_bg_color(s_voice_progress, COLOR_CARD_2, LV_PART_MAIN);
        lv_obj_set_style_bg_color(s_voice_progress, COLOR_ACCENT, LV_PART_INDICATOR);
    }
    if (s_voice_eyebrow != NULL) {
        lv_obj_set_style_text_color(s_voice_eyebrow, COLOR_FAINT, LV_PART_MAIN);
    }
    if (s_voice_elapsed != NULL) {
        lv_obj_set_style_text_color(s_voice_elapsed, COLOR_MUTED, LV_PART_MAIN);
    }
    if (s_voice_detail != NULL) {
        lv_obj_set_style_text_color(s_voice_detail, COLOR_MUTED, LV_PART_MAIN);
    }
    if (s_pair_title != NULL) {
        lv_obj_set_style_text_color(s_pair_title, COLOR_INK, LV_PART_MAIN);
    }
    if (s_pair_sub != NULL) {
        lv_obj_set_style_text_color(s_pair_sub, COLOR_MUTED, LV_PART_MAIN);
    }
    if (s_pair_meta != NULL) {
        lv_obj_set_style_text_color(s_pair_meta, COLOR_FAINT, LV_PART_MAIN);
    }
    if (s_pair_foot != NULL) {
        lv_obj_set_style_text_color(s_pair_foot, COLOR_FAINT, LV_PART_MAIN);
    }
    for (int index = 0; index < 6; ++index) {
        if (s_digit_labels[index] == NULL) {
            continue;
        }
        lv_obj_set_style_text_color(s_digit_labels[index], COLOR_ACCENT, LV_PART_MAIN);
        style_card(lv_obj_get_parent(s_digit_labels[index]));
    }
    if (s_nav != NULL) {
        style_nav_shell(s_nav);
        style_nav_hit(s_nav_usage_button);
        style_nav_hit(s_nav_inbox_button);
        style_nav_hit(s_nav_consumption_button);
        style_nav_hit(s_nav_settings_button);
    }
    if (s_banner != NULL) {
        lv_obj_set_style_text_color(s_banner, COLOR_GREEN, LV_PART_MAIN);
        lv_obj_set_style_bg_color(s_banner, COLOR_BANNER, LV_PART_MAIN);
        lv_obj_set_style_radius(s_banner, THEME_RADIUS_NAV, LV_PART_MAIN);
    }
    if (s_saver != NULL) {
        lv_obj_set_style_bg_color(s_saver, saver_canvas_color(), LV_PART_MAIN);
        lv_obj_set_style_bg_color(s_saver_veil, COLOR_BG, LV_PART_MAIN);
        lv_obj_set_style_bg_color(s_timepiece, COLOR_BG, LV_PART_MAIN);
        lv_obj_set_style_border_color(s_timepiece, COLOR_LINE, LV_PART_MAIN);
        lv_obj_set_style_radius(s_timepiece, 0, LV_PART_MAIN);
        if (s_saver_divider != NULL) {
            lv_obj_set_style_bg_color(s_saver_divider, COLOR_LINE, LV_PART_MAIN);
        }
        if (s_saver_usage != NULL) {
            lv_obj_set_style_bg_color(s_saver_usage, COLOR_BG, LV_PART_MAIN);
            lv_obj_set_style_border_color(s_saver_usage, COLOR_LINE, LV_PART_MAIN);
            lv_obj_set_style_radius(s_saver_usage, THEME_RADIUS_NAV, LV_PART_MAIN);
        }
        style_saver_usage_cards(false);
        style_saver_nowplaying(false);
        if (s_date_month_unit != NULL) {
            lv_obj_set_style_text_color(s_date_month_unit, COLOR_MUTED, LV_PART_MAIN);
        }
        if (s_date_day_unit != NULL) {
            lv_obj_set_style_text_color(s_date_day_unit, COLOR_MUTED, LV_PART_MAIN);
        }
        if (s_ambient_date != NULL) {
            lv_obj_set_style_text_font(s_ambient_date, &lv_font_octo_ui_32, LV_PART_MAIN);
            lv_obj_set_style_text_color(s_ambient_date, COLOR_TEXT, LV_PART_MAIN);
        }
        lv_obj_set_style_text_color(s_ambient_waiting, COLOR_FAINT, LV_PART_MAIN);
        lv_obj_set_style_text_color(s_ambient_meta, COLOR_FAINT, LV_PART_MAIN);
        if (s_saver_badge != NULL) {
            lv_obj_set_style_bg_opa(s_saver_badge, LV_OPA_TRANSP, LV_PART_MAIN);
            lv_obj_set_style_radius(s_saver_badge, 0, LV_PART_MAIN);
        }
        if (s_saver_badge_dot != NULL) {
            lv_obj_set_style_bg_color(s_saver_badge_dot, COLOR_ACCENT, LV_PART_MAIN);
        }
        if (s_saver_badge_label != NULL) {
            lv_obj_set_style_text_font(s_saver_badge_label, &lv_font_octo_ui_29, LV_PART_MAIN);
        }
        for (int index = 0; index < 2; ++index) {
            lv_obj_set_style_text_color(s_date_month[index], COLOR_INK, LV_PART_MAIN);
            lv_obj_set_style_text_color(s_date_day[index], COLOR_INK, LV_PART_MAIN);
        }
        for (int index = 0; index < 4; ++index) {
            lv_obj_set_style_text_color(s_ambient_digits[index], COLOR_INK, LV_PART_MAIN);
            if (s_ambient_dashes[index] != NULL) {
                lv_obj_set_style_bg_color(s_ambient_dashes[index], COLOR_INK, LV_PART_MAIN);
            }
        }
        tint_colon_row(s_time_row);
        refresh_timepiece(true);
        refresh_saver_badge();
        if (s_saver_shown) {
            layout_timepiece(false);
        }
    }
    restyle_buttons_under(s_page_usage);
    restyle_buttons_under(s_page_inbox);
    restyle_buttons_under(s_bgm_card);
    restyle_buttons_under(s_footer);
    restyle_buttons_under(s_page_input);
    restyle_settings_page();
    set_status_locked(NULL, s_online);
    update_nav();
    render_inbox();
    render_quota();
    if (s_view == OCTO_VIEW_DETAIL && s_detail_id[0] != '\0') {
        const size_t index = icon_palette_index(s_detail_id);
        lv_obj_set_style_bg_color(lv_obj_get_parent(s_detail_icon_text),
                                  lv_color_hex(octo_theme()->icon_bg[index]), LV_PART_MAIN);
        lv_obj_set_style_text_color(s_detail_icon_text, lv_color_hex(octo_theme()->icon_fg[index]),
                                    LV_PART_MAIN);
    }
    refresh_list_focus();
    refresh_settings_focus();
    lv_obj_t *pages[]={s_page_settings,s_page_inbox,s_page_usage,s_page_consumption,s_page_about,s_personal_panel};
    for(unsigned i=0;i<sizeof(pages)/sizeof(pages[0]);i++)if(pages[i]&&lv_obj_get_child_count(pages[i])){
        lv_obj_t *caption=lv_obj_get_child(pages[i],0);
        if(!lv_obj_check_type(caption,&lv_label_class)&&lv_obj_get_child_count(caption))caption=lv_obj_get_child(caption,0);
        if(lv_obj_check_type(caption,&lv_label_class))lv_obj_add_flag(caption,LV_OBJ_FLAG_USER_4);
    }
    octo_console_tree(s_screen);
    if(s_personal_panel)render_personal();
    lv_obj_invalidate(s_screen);
}

static int collect_settings_focus(lv_obj_t **out)
{
    int n = 0;
    static const set_row_t order[] = {
        SET_ROW_STYLE, SET_ROW_SKIN, SET_ROW_FONT,
        SET_ROW_IDLE, SET_ROW_AMBIENT, SET_ROW_WAKE,
        SET_ROW_GATEWAY, SET_ROW_ABOUT, SET_ROW_PAGES,
    };
    for (size_t i = 0; i < sizeof(order) / sizeof(order[0]); ++i) {
        lv_obj_t *item = s_set_item[order[i]];
        if (item != NULL && !lv_obj_has_flag(item, LV_OBJ_FLAG_HIDDEN)) {
            out[n++] = item;
        }
    }
    for (int i = 0; i < s_page_row_count && !lv_obj_has_flag(s_pages_box, LV_OBJ_FLAG_HIDDEN); ++i) {
        out[n++] = s_page_row[i];
    }
    if (s_bgm_card != NULL && !lv_obj_has_flag(s_bgm_card, LV_OBJ_FLAG_HIDDEN)) {
        out[n++] = s_bgm_card;
    }
    return n;
}

/* 焦点是否落在某条「页面」行上；返回行下标供调序用，未命中返回 -1。 */
static int focused_page_row(void)
{
    lv_obj_t *items[32];
    const int n = collect_settings_focus(items);
    if (s_settings_focus < 0 || s_settings_focus >= n) {
        return -1;
    }
    for (int i = 0; i < s_page_row_count; ++i) {
        if (s_page_row[i] == items[s_settings_focus]) {
            return i;
        }
    }
    return -1;
}

static void refresh_list_focus(void)
{
    if (s_list == NULL) {
        return;
    }
    const int count = (int)s_cache_count;
    if (count <= 0) {
        s_list_focus = 0;
        return;
    }
    if (s_list_focus < 0) {
        s_list_focus = 0;
    }
    if (s_list_focus >= count) {
        s_list_focus = count - 1;
    }
    for (int i = 0; i < count; ++i) {
        apply_card_focus(lv_obj_get_child(s_list, i), i == s_list_focus);
    }
    if (s_view == OCTO_VIEW_LIST) {
        lv_obj_t *row = lv_obj_get_child(s_list, s_list_focus);
        if (row != NULL) {
            lv_obj_scroll_to_view(row, LV_ANIM_ON);
        }
    }
}

static void refresh_settings_focus(void)
{
    lv_obj_t *items[32];
    const int n = collect_settings_focus(items);
    if (n <= 0) {
        return;
    }
    if (s_settings_focus < 0) {
        s_settings_focus = 0;
    }
    if (s_settings_focus >= n) {
        s_settings_focus = n - 1;
    }
    for (int i = 0; i < n; ++i) {
        apply_card_focus(items[i], i == s_settings_focus);
    }
    if (s_view == OCTO_VIEW_SETTINGS) {
        lv_obj_scroll_to_view(items[s_settings_focus], LV_ANIM_ON);
    }
}

static void handle_media_key(octo_key_id_t id)
{
    if (!octo_bgm_available()) {
        return;
    }
    if (id == OCTO_KEY_VOL_UP) {
        octo_bgm_volume_up();
    } else if (id == OCTO_KEY_VOL_DOWN) {
        octo_bgm_volume_down();
    } else if (id == OCTO_KEY_PLAY) {
        octo_bgm_toggle_play();
    }
    refresh_bgm_card();
}

static bool input_busy(void)
{
    return octo_audio_is_recording() || s_voice_state == VOICE_STATE_RECORDING ||
           s_voice_state == VOICE_STATE_UPLOADING || s_voice_state == VOICE_STATE_RECOGNIZING;
}

static void handle_input_key(const octo_key_event_t *event)
{
    if (event->id == OCTO_KEY_ESC) {
        go_back();
        return;
    }
    if (input_busy()) {
        return;
    }
    if (event->id == OCTO_KEY_ENTER) {
        send_text_event(NULL);
        return;
    }
    if (s_textarea == NULL) {
        return;
    }
    if (event->id == OCTO_KEY_BACKSPACE) {
        lv_textarea_delete_char(s_textarea);
        return;
    }
    if (event->id == OCTO_KEY_LEFT) {
        lv_textarea_cursor_left(s_textarea);
        return;
    }
    if (event->id == OCTO_KEY_RIGHT) {
        lv_textarea_cursor_right(s_textarea);
        return;
    }
    if (event->id == OCTO_KEY_HOME) {
        lv_textarea_set_cursor_pos(s_textarea, 0);
        return;
    }
    if (event->id == OCTO_KEY_END) {
        lv_textarea_set_cursor_pos(s_textarea, LV_TEXTAREA_CURSOR_LAST);
        return;
    }
    if (event->id == OCTO_KEY_SPACE) {
        lv_textarea_add_text(s_textarea, " ");
        return;
    }
    if (event->id == OCTO_KEY_CHAR && event->ch != 0) {
        char text[2] = { event->ch, '\0' };
        lv_textarea_add_text(s_textarea, text);
    }
}

static void handle_list_key(const octo_key_event_t *event)
{
    if (event->id == OCTO_KEY_LEFT || (event->id == OCTO_KEY_TAB && event->shift)) {
        cycle_root(-1);
        return;
    }
    if (event->id == OCTO_KEY_RIGHT || event->id == OCTO_KEY_TAB) {
        cycle_root(1);
        return;
    }
    if (event->id == OCTO_KEY_PAGE_UP) {
        submit(OCTO_UI_ACTION_PAGE_FIRST, NULL, NULL);
        return;
    }
    if (event->id == OCTO_KEY_PAGE_DOWN) {
        submit(OCTO_UI_ACTION_PAGE_NEXT, NULL, NULL);
        return;
    }
    if (s_cache_count == 0) {
        return;
    }
    if (event->id == OCTO_KEY_UP && s_list_focus > 0) {
        s_list_focus--;
        refresh_list_focus();
        return;
    }
    if (event->id == OCTO_KEY_DOWN && s_list_focus + 1 < (int)s_cache_count) {
        s_list_focus++;
        refresh_list_focus();
        return;
    }
    if (event->id == OCTO_KEY_HOME) {
        s_list_focus = 0;
        refresh_list_focus();
        return;
    }
    if (event->id == OCTO_KEY_END) {
        s_list_focus = (int)s_cache_count - 1;
        refresh_list_focus();
        return;
    }
    if (event->id == OCTO_KEY_ENTER && s_list_focus >= 0 && s_list_focus < (int)s_cache_count &&
        s_row_ids[s_list_focus][0] != '\0') {
        submit(OCTO_UI_ACTION_OPEN, s_row_ids[s_list_focus], NULL);
    }
}

static void handle_usage_key(const octo_key_event_t *event)
{
    if (event->id == OCTO_KEY_LEFT || (event->id == OCTO_KEY_TAB && event->shift)) {
        cycle_root(-1);
        return;
    }
    if (event->id == OCTO_KEY_RIGHT || event->id == OCTO_KEY_TAB) {
        cycle_root(1);
        return;
    }
    if (event->id == OCTO_KEY_UP || event->id == OCTO_KEY_PAGE_UP) {
        quota_prev_event(NULL);
        return;
    }
    if (event->id == OCTO_KEY_DOWN || event->id == OCTO_KEY_PAGE_DOWN) {
        quota_next_event(NULL);
        return;
    }
    if (event->id == OCTO_KEY_ENTER) {
        octo_ui_open_voice();
    }
}

static bool settings_focus_is_bgm(void)
{
    lv_obj_t *items[32];
    const int n = collect_settings_focus(items);
    return n > 0 && s_settings_focus >= 0 && s_settings_focus < n &&
           items[s_settings_focus] == s_bgm_card;
}

static void handle_settings_key(const octo_key_event_t *event)
{
    if (event->id == OCTO_KEY_TAB) {
        cycle_root(event->shift ? -1 : 1);
        return;
    }
    if ((event->id == OCTO_KEY_LEFT || event->id == OCTO_KEY_RIGHT) && settings_focus_is_bgm()) {
        if (event->id == OCTO_KEY_LEFT) {
            octo_bgm_volume_down();
        } else {
            octo_bgm_volume_up();
        }
        refresh_bgm_card();
        return;
    }
    if (event->id == OCTO_KEY_LEFT || event->id == OCTO_KEY_RIGHT) {
        const int row = focused_page_row();
        if (row >= 0) {
            /* 「页面」行上 ←/→ 调整该页在导航里的顺序，焦点跟随条目移动。 */
            const int delta = event->id == OCTO_KEY_LEFT ? -1 : 1;
            octo_page_move(s_page_row_id[row], delta);
            rebuild_page_rows();
            rebuild_nav();
            s_settings_focus += delta;
            refresh_settings_focus();
            return;
        }
        cycle_root(event->id == OCTO_KEY_LEFT ? -1 : 1);
        return;
    }
    lv_obj_t *items[32];
    const int n = collect_settings_focus(items);
    if (n <= 0) {
        return;
    }
    if (event->id == OCTO_KEY_UP && s_settings_focus > 0) {
        s_settings_focus--;
        refresh_settings_focus();
        return;
    }
    if (event->id == OCTO_KEY_DOWN && s_settings_focus + 1 < n) {
        s_settings_focus++;
        refresh_settings_focus();
        return;
    }
    if (event->id == OCTO_KEY_HOME) {
        s_settings_focus = 0;
        refresh_settings_focus();
        return;
    }
    if (event->id == OCTO_KEY_END) {
        s_settings_focus = n - 1;
        refresh_settings_focus();
        return;
    }
    if (event->id == OCTO_KEY_ENTER) {
        lv_obj_t *item = items[s_settings_focus];
        if (item == s_bgm_card) {
            octo_bgm_toggle_play();
            refresh_bgm_card();
            return;
        }
        for (int i = 0; i < s_page_row_count; ++i) {
            if (s_page_row[i] == item) {
                page_row_activate(s_page_row_id[i]);
                return;
            }
        }
        for (int row = 0; row <= SET_ROW_ABOUT; ++row) {
            if (s_set_item[row] == item) {
                settings_activate((set_row_t)row);
                refresh_settings_focus();
                return;
            }
        }
    }
}

static void handle_key(const octo_key_event_t *event)
{
    if (event == NULL || event->id == OCTO_KEY_NONE) {
        return;
    }
    s_idle_seconds = 0;
    if (s_saver_shown) {
        s_wake_chime_pending = true;
        hide_screensaver();
        return;
    }
    if (octo_assistant_ui_key(event)) {
        return;
    }
    if (event->id == OCTO_KEY_VOL_UP || event->id == OCTO_KEY_VOL_DOWN ||
        event->id == OCTO_KEY_PLAY) {
        handle_media_key(event->id);
        return;
    }
    if (s_view == OCTO_VIEW_PAIRING) {
        if (event->id == OCTO_KEY_ESC) pair_cancel_event(NULL);
        else if (event->id == OCTO_KEY_ENTER && s_pair_state == PAIR_CANCELLED) pair_retry_event(NULL);
        else if (event->id == OCTO_KEY_ENTER && s_pair_state == PAIR_SUCCESS) pair_done_event(NULL);
        return;
    }
    if (s_view == OCTO_VIEW_PERSONAL) {
        if(event->id==OCTO_KEY_TAB)cycle_root(event->shift?-1:1);
        else if(event->id==OCTO_KEY_UP||event->id==OCTO_KEY_DOWN)lv_obj_scroll_by(s_personal_text,0,event->id==OCTO_KEY_UP?100:-100,LV_ANIM_ON);
        return;
    }
    if (s_view == OCTO_VIEW_INPUT) {
        handle_input_key(event);
        return;
    }
    if (s_view == OCTO_VIEW_DETAIL) {
        if (event->id == OCTO_KEY_ESC) {
            go_back();
        } else if (event->id == OCTO_KEY_ENTER) {
            enter_input_view();
        } else if (event->id == OCTO_KEY_UP || event->id == OCTO_KEY_DOWN) {
            if (s_card != NULL) {
                lv_obj_scroll_by(s_card, 0, event->id == OCTO_KEY_DOWN ? -120 : 120, LV_ANIM_ON);
            }
        }
        return;
    }
    if (s_view == OCTO_VIEW_ABOUT) {
        if (event->id == OCTO_KEY_ESC) {
            go_back();
        } else if (event->id == OCTO_KEY_UP || event->id == OCTO_KEY_DOWN) {
            if (s_page_about != NULL) {
                lv_obj_scroll_by(s_page_about, 0, event->id == OCTO_KEY_DOWN ? -120 : 120,
                                 LV_ANIM_ON);
            }
        }
        return;
    }
    if (s_view == OCTO_VIEW_LIST) {
        handle_list_key(event);
        return;
    }
    if (s_view == OCTO_VIEW_USAGE) {
        handle_usage_key(event);
        return;
    }
    if (s_view == OCTO_VIEW_CONSUMPTION) {
        if(event->id==OCTO_KEY_TAB)cycle_root(event->shift?-1:1);
        else if(event->id==OCTO_KEY_LEFT)cycle_root(-1);
        else if(event->id==OCTO_KEY_RIGHT)cycle_root(1);
        else if(event->id==OCTO_KEY_ENTER || event->id==OCTO_KEY_SPACE)consumption_source_event(NULL);
        return;
    }
    if (s_view == OCTO_VIEW_SETTINGS) {
        handle_settings_key(event);
    }
}

static void keys_timer(lv_timer_t *timer)
{
    (void)timer;
    octo_key_event_t event;
    while (octo_keys_take(&event)) {
        handle_key(&event);
    }
}

static void create_full_ui(lv_obj_t *screen)
{
    s_screen = screen;
    lv_obj_add_event_cb(screen, draw_device_status, LV_EVENT_DRAW_POST, NULL);
    octo_theme_start();
    lv_obj_set_style_bg_color(screen, COLOR_BG, LV_PART_MAIN);
    lv_obj_set_style_pad_all(screen, 0, LV_PART_MAIN);
    lv_obj_clear_flag(screen, LV_OBJ_FLAG_SCROLLABLE);

    create_header(screen);
    octo_console_attach(screen);
    create_inbox_page(screen);
    create_usage_page(screen);
    create_consumption_page(screen);
    create_settings_page(screen);
    create_about_page(screen);
    create_detail_view(screen);
    create_input_view(screen);
    create_pair_view(screen);
    create_nav(screen);
    create_banner(screen);
    octo_assistant_ui_create(screen);
    create_screensaver(screen);
    s_applied_theme=*octo_theme();
    apply_theme();
    octo_ui_set_view(coerce_view(OCTO_VIEW_USAGE));
    update_badges();
    lv_timer_create(keys_timer, 30, NULL);
}
#endif

esp_err_t octo_ui_start(octo_ui_action_handler_t action_handler)
{
    s_action_handler = action_handler;
    lv_display_t *display = bsp_display_start();
    if (display == NULL) {
        ESP_LOGE(TAG, "Tab5 display initialization failed");
        return ESP_FAIL;
    }
    /* BSP 原生面板坐标是 720x1280 竖屏；横屏布局需显式旋转 90°。
     * 实机若上下颠倒，改用 LV_DISPLAY_ROTATION_270 即可。 */
    bsp_display_rotate(display, LV_DISPLAY_ROTATION_90);
    if (!bsp_display_lock(0)) {
        return ESP_ERR_TIMEOUT;
    }

    lv_obj_t *screen = lv_disp_get_scr_act(display);
#if CONFIG_OCTO_UI_STAGE_MINIMAL
    lv_obj_set_style_bg_color(screen, lv_color_hex(0x0b101c), LV_PART_MAIN);
    lv_obj_clear_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_t *label = lv_label_create(screen);
    lv_obj_set_style_text_font(label, &lv_font_octo_stage1_40, LV_PART_MAIN);
    lv_obj_set_style_text_color(label, lv_color_hex(0x8aa5ff), LV_PART_MAIN);
    lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_obj_set_style_text_line_space(label, 12, LV_PART_MAIN);
    lv_label_set_text(label, "Anyvia Tab5\n最小上屏阶段\nESP-IDF 5.5 · 官方 Tab5 BSP");
    lv_obj_center(label);
#else
    create_full_ui(screen);
    lv_timer_create(clock_timer, 1000, NULL);
#endif
    bsp_display_unlock();
    ESP_ERROR_CHECK(bsp_display_backlight_on());
    s_ready = true;

#if CONFIG_OCTO_UI_STAGE_FULL
    octo_ui_show_empty();
#endif
#if CONFIG_OCTO_UI_STAGE_MINIMAL
    ESP_LOGI(TAG, "Tab5 display ready (stage1-minimal)");
#else
    ESP_LOGI(TAG, "Tab5 display ready (stage2-full, landscape ambient UI)");
#endif
    return ESP_OK;
}

void octo_ui_set_status(const char *status, bool online)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || s_status == NULL || !bsp_display_lock(1000)) {
        return;
    }
    if(!online){
        memset(&s_personal,0,sizeof(s_personal));render_personal();
        if(s_view==OCTO_VIEW_PAIRING && s_pair_state==PAIR_SUCCESS){
            s_pair_state=PAIR_WAITING;s_pair_has_code=false;render_pair_view();
        }
    }
    set_status_locked(status, online);
    bsp_display_unlock();
#else
    (void)status;
    (void)online;
#endif
}

void octo_ui_set_authenticated(bool authenticated, bool paired)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        s_authenticated = authenticated;
        s_paired = paired;
        if (!authenticated && !paired) {
            s_cache_count = 0;
            s_known_count = 0;
        }
        return;
    }
    s_authenticated = authenticated;
    s_paired = paired;
    if (!authenticated) {
        memset(&s_personal, 0, sizeof(s_personal));
        render_personal();
        if (!paired) {
            s_cache_count = 0;
            s_known_count = 0;
            render_inbox();
        }
    }
    update_badges();
    bsp_display_unlock();
#else
    (void)authenticated;
    (void)paired;
#endif
}

void octo_ui_show_pairing(const char *code, const char *expires_at)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    if (s_view==OCTO_VIEW_PAIRING && s_pair_state==PAIR_CANCELLING) { bsp_display_unlock(); return; }
    s_authenticated = false;
    s_paired = false;
    s_detail_id[0] = '\0';
    hide_banner();
    octo_ui_set_view(OCTO_VIEW_PAIRING);
    s_pair_state = PAIR_WAITING; s_pair_has_code = true; s_pair_cancel_error = false;
    refresh_saver_badge();

    const bool six_digits = code != NULL && strlen(code) == 6;
    for (int index = 0; index < 6; ++index) {
        char glyph[2] = { six_digits && isdigit((unsigned char)code[index]) ? code[index] : '-',
                          '\0' };
        lv_label_set_text(s_digit_labels[index], glyph);
    }

    char local_time[6];
    if (octo_local_hhmm(expires_at, CONFIG_OCTO_TZ_OFFSET_MINUTES, local_time,
                        sizeof(local_time))) {
        lv_label_set_text_fmt(s_pair_meta, "有效至 %s", local_time);
    } else {
        lv_label_set_text_fmt(s_pair_meta, "有效至 %s", expires_at);
    }
    render_pair_view();
    bsp_display_unlock();
#else
    (void)code;
    (void)expires_at;
#endif
}

void octo_ui_pairing_cancelled(bool approval_saved)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) return;
    s_pair_state = PAIR_CANCELLED; s_pair_approval_saved = approval_saved; s_pair_retry_error = false;
    octo_ui_set_view(OCTO_VIEW_PAIRING); render_pair_view(); bsp_display_unlock();
#else
    (void)approval_saved;
#endif
}

void octo_ui_pairing_cancel_failed(void)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) return;
    s_pair_state = PAIR_WAITING; s_pair_cancel_error = true;
    octo_ui_set_view(OCTO_VIEW_PAIRING); render_pair_view(); bsp_display_unlock();
#endif
}

void octo_ui_pairing_retry_failed(void)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) return;
    s_pair_state = PAIR_CANCELLED; s_pair_retry_error = true;
    octo_ui_set_view(OCTO_VIEW_PAIRING); render_pair_view(); bsp_display_unlock();
#endif
}

void octo_ui_pairing_success(void)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) return;
    if (s_view==OCTO_VIEW_PAIRING && (s_pair_state==PAIR_CANCELLING || s_pair_state==PAIR_CANCELLED)) { bsp_display_unlock(); return; }
    s_paired = true;
    s_authenticated = true;
    s_online = true;
    s_pair_state = PAIR_SUCCESS;
    refresh_saver_badge();
    octo_ui_set_view(OCTO_VIEW_PAIRING); render_pair_view(); bsp_display_unlock();
#endif
}

void octo_ui_personal_update(const octo_summary_t *snapshot){
    if(!s_ready||!bsp_display_lock(1000))return;
    if(!s_personal_panel||lv_obj_has_flag(s_personal_panel,LV_OBJ_FLAG_HIDDEN)){bsp_display_unlock();return;}
    s_personal=*snapshot;s_personal_fetched=lv_tick_get();render_personal();
    ESP_LOGI(TAG,"personal summary authorized=%u count=%u revision=%lu",s_personal.authorized,s_personal.count,s_personal.count?(unsigned long)s_personal.cases[0].revision:0);
    bsp_display_unlock();
}
void octo_ui_show_list(const octo_ui_activity_summary_t *items, size_t count)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    const bool detail_context = s_view == OCTO_VIEW_DETAIL || s_view == OCTO_VIEW_INPUT;
    if (detail_context && s_detail_id[0] != '\0') {
        bool still_open = false;
        for (size_t index = 0; index < count; ++index) {
            if (strcmp(items[index].id, s_detail_id) == 0) {
                still_open = true;
                break;
            }
        }
        if (still_open) {
            ingest_list(items, count);
            bsp_display_unlock();
            return;
        }
    }
    show_list_locked(items, count);
    bsp_display_unlock();
#else
    (void)items;
    (void)count;
#endif
}

void octo_ui_return_to_list(const octo_ui_activity_summary_t *items, size_t count)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    show_list_locked(items, count);
    bsp_display_unlock();
#else
    (void)items;
    (void)count;
#endif
}

void octo_ui_show_detail(const char *id, const char *title, const char *body, const char *created_at)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    strlcpy(s_detail_id, id, sizeof(s_detail_id));
    hide_banner();
    octo_ui_set_view(OCTO_VIEW_DETAIL);

    const size_t index = icon_palette_index(id);
    lv_obj_set_style_bg_color(lv_obj_get_parent(s_detail_icon_text),
                              lv_color_hex(octo_theme()->icon_bg[index]), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_detail_icon_text, lv_color_hex(octo_theme()->icon_fg[index]),
                                LV_PART_MAIN);
    char glyph[5];
    first_glyph(title, glyph, sizeof(glyph));
    lv_label_set_text(s_detail_icon_text, glyph);

    lv_label_set_text(s_title, title);
    lv_label_set_text(s_body, body);
    char local_time[6];
    if (octo_local_hhmm(created_at, CONFIG_OCTO_TZ_OFFSET_MINUTES, local_time, sizeof(local_time))) {
        char suffix[12];
        utc_suffix(suffix, sizeof(suffix));
        lv_label_set_text_fmt(s_meta_time, "%s · %s", local_time, suffix);
    } else {
        /* 无法确认是 UTC 的串原样展示、不加时区标注，避免误导。 */
        lv_label_set_text(s_meta_time, created_at);
    }
    lv_label_set_text(s_meta_id, id);
    lv_obj_scroll_to_y(s_card, 0, LV_ANIM_OFF);
    lv_obj_clear_state(s_read_button, LV_STATE_DISABLED);
    lv_obj_clear_state(s_dismiss_button, LV_STATE_DISABLED);
    lv_obj_move_foreground(s_footer);
    bsp_display_unlock();
#else
    (void)id;
    (void)title;
    (void)body;
    (void)created_at;
#endif
}

void octo_ui_show_empty(void)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    show_list_locked(NULL, 0);
    bsp_display_unlock();
#endif
}

void octo_ui_show_feedback(const char *message)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    if (s_banner != NULL && message != NULL) {
        lv_label_set_text(s_banner, message);
        lv_obj_clear_flag(s_banner, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(s_banner);
    }
    if (message != NULL) {
        set_status_locked(message, true);
    }
    bsp_display_unlock();
#else
    octo_ui_set_status(message, true);
#endif
}

void octo_ui_restore_action(octo_ui_action_t action, const char *status)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    if (action == OCTO_UI_ACTION_READ && s_read_button != NULL) {
        lv_obj_clear_state(s_read_button, LV_STATE_DISABLED);
    } else if (action == OCTO_UI_ACTION_DISMISS && s_dismiss_button != NULL) {
        lv_obj_clear_state(s_dismiss_button, LV_STATE_DISABLED);
    }
    set_status_locked(status, false);
    bsp_display_unlock();
#else
    (void)action;
    (void)status;
#endif
}

void octo_ui_quota_update(const octo_quota_snapshot_t *snap)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || snap == NULL || !bsp_display_lock(1000)) {
        return;
    }
    memcpy(&s_quota, snap, sizeof(s_quota));
    s_quota_received = true;
    s_quota_forbidden = false;
    render_quota();
    if (s_saver_shown) {
        layout_timepiece(false);
        refresh_timepiece(true);
    }
    bsp_display_unlock();
#else
    (void)snap;
#endif
}

void octo_ui_quota_forbidden(void)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    memset(&s_quota, 0, sizeof(s_quota));
    s_quota_received = true;
    s_quota_forbidden = true;
    render_quota();
    if (s_saver_shown) {
        layout_timepiece(false);
        refresh_timepiece(true);
    }
    bsp_display_unlock();
#endif
}

#if CONFIG_OCTO_UI_STAGE_FULL
void octo_ui_assistant_closed(void)
{
    octo_view_t target = s_last_root_view;
    if (target == OCTO_VIEW_VOICE || !is_root_view(target)) {
        target = OCTO_VIEW_USAGE;
    }
    target = coerce_view(target);
    if (target == OCTO_VIEW_VOICE) {
        target = OCTO_VIEW_SETTINGS;
    }
    go_root(target);
}
#endif

void octo_ui_voice_event(octo_ui_voice_event_t event, const char *text)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    /* 草稿结果只作用于发起录音的那条事项，离开回复页或换了事项后迟到的结果不改输入框。 */
    if (s_view != OCTO_VIEW_INPUT || strcmp(s_voice_detail_id, s_detail_id) != 0) {
        bsp_display_unlock();
        return;
    }
    switch (event) {
    case OCTO_UI_VOICE_UPLOADING:
        set_voice_state(VOICE_STATE_UPLOADING, NULL);
        break;
    case OCTO_UI_VOICE_RECOGNIZING:
        set_voice_state(VOICE_STATE_RECOGNIZING, NULL);
        break;
    case OCTO_UI_VOICE_RECOGNIZED:
        /* 草稿模式：识别文本填入输入框（空则替换、非空则空格追加），
         * 由用户确认后点发送才进入无工具测试端。 */
        if (text != NULL && text[0] != '\0') {
            const char *current = lv_textarea_get_text(s_textarea);
            if (current != NULL && current[0] != '\0') {
                lv_textarea_add_text(s_textarea, " ");
            }
            lv_textarea_add_text(s_textarea, text);
            lv_obj_add_state(s_textarea, LV_STATE_FOCUSED);
        }
        set_voice_state(VOICE_STATE_DONE, NULL);
        break;
    case OCTO_UI_VOICE_UNCONFIGURED:
        set_voice_state(VOICE_STATE_UNCONFIGURED, text);
        break;
    case OCTO_UI_VOICE_FAILED:
        set_voice_state(VOICE_STATE_FAILED, text);
        break;
    }
    bsp_display_unlock();
#else
    (void)event;
    (void)text;
#endif
}

void octo_ui_show_history_page(const octo_ui_activity_summary_t *items, size_t count)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) return;
    s_inbox_primed = false;
    show_list_locked(items, count);
    bsp_display_unlock();
#else
    (void)items;
    (void)count;
#endif
}

void octo_ui_observations_update(const octo_ui_observation_t *items, size_t count)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) return;
    s_observation_count = count <= 16 ? count : 0;
    memset(s_observations, 0, sizeof(s_observations));
    if (items && s_observation_count) memcpy(s_observations, items, s_observation_count * sizeof(*items));
    render_inbox();
    bsp_display_unlock();
#else
    (void)items;
    (void)count;
#endif
}


static lv_obj_t *presentation_image;
static lv_image_dsc_t presentation_descriptor;
static uint8_t *presentation_pixels;
void octo_ui_presentation_poster(const uint8_t *pixels, unsigned width, unsigned height) {
    if (width > 96 || height > 96 || !bsp_display_lock(1000)) return;
    if (presentation_image == NULL) {
        presentation_image = lv_image_create(lv_layer_top());
        lv_obj_remove_flag(presentation_image, LV_OBJ_FLAG_CLICKABLE);
        /* The top layer is painted after the screen's status indicator.
         * Keep the optional avatar in the gap between the brand and Back,
         * including the largest 96px image at its half-size display scale. */
        lv_obj_align(presentation_image, LV_ALIGN_TOP_LEFT, 280, 8);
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
    bsp_display_unlock();
}

void octo_ui_consumption_update(const octo_glance_t *snapshot)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !snapshot || !bsp_display_lock(0)) return;
    s_consumption=*snapshot;
    render_consumption();
    bsp_display_unlock();
#else
    (void)snapshot;
#endif
}
