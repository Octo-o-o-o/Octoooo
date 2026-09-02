#include "octo_ui.h"

#include <ctype.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "bsp/esp-bsp.h"
#include "esp_log.h"
#include "lvgl.h"

static const char *TAG = "octo_ui";

static bool s_ready;
static octo_ui_action_handler_t s_action_handler;

#if CONFIG_OCTO_UI_STAGE_FULL
#define OCTO_UI_LIST_CAPACITY 16

static lv_obj_t *s_status;
static lv_obj_t *s_count;
static lv_obj_t *s_list;
static lv_obj_t *s_card;
static lv_obj_t *s_title;
static lv_obj_t *s_body;
static lv_obj_t *s_meta;
static lv_obj_t *s_footer;
static lv_obj_t *s_back_button;
static lv_obj_t *s_read_button;
static lv_obj_t *s_dismiss_button;
static lv_obj_t *s_reply_button;
static lv_obj_t *s_reply2_button;
static char s_detail_id[37];
static char s_row_ids[OCTO_UI_LIST_CAPACITY][37];

typedef enum {
    OCTO_VIEW_LIST,
    OCTO_VIEW_DETAIL,
    OCTO_VIEW_PAIRING,
} octo_view_t;

static octo_view_t s_view = OCTO_VIEW_LIST;

#define COLOR_BACKGROUND lv_color_hex(0x12110f)
#define COLOR_CARD lv_color_hex(0x25231f)
#define COLOR_TEXT lv_color_hex(0xf2ede4)
#define COLOR_MUTED lv_color_hex(0xa9a195)
#define COLOR_ACCENT lv_color_hex(0xffb84d)
#define COLOR_ONLINE lv_color_hex(0x70d69b)
#define COLOR_OFFLINE lv_color_hex(0xee7b68)

static void apply_cjk_font(lv_obj_t *object)
{
    lv_obj_set_style_text_font(object, &lv_font_source_han_sans_sc_16_cjk, LV_PART_MAIN);
}

static bool reply2_configured(void)
{
    return strlen(CONFIG_OCTO_REPLY_TEXT_2) > 0;
}

static void submit(octo_ui_action_t action, const char *activity_id)
{
    if (s_action_handler != NULL) {
        s_action_handler(action, activity_id);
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

static void row_event(lv_event_t *event)
{
    const size_t index = (size_t)(uintptr_t)lv_event_get_user_data(event);
    if (index >= OCTO_UI_LIST_CAPACITY || s_row_ids[index][0] == '\0') {
        return;
    }
    submit(OCTO_UI_ACTION_OPEN, s_row_ids[index]);
}

static void button_event(lv_event_t *event)
{
    const octo_ui_action_t action = (octo_ui_action_t)(uintptr_t)lv_event_get_user_data(event);
    if (action == OCTO_UI_ACTION_BACK) {
        submit(OCTO_UI_ACTION_BACK, NULL);
        return;
    }
    if (s_detail_id[0] == '\0') {
        return;
    }

    if (action == OCTO_UI_ACTION_READ) {
        lv_obj_add_state(s_read_button, LV_STATE_DISABLED);
        lv_label_set_text(s_status, "正在同步已读状态…");
    } else if (action == OCTO_UI_ACTION_DISMISS) {
        lv_obj_add_state(s_dismiss_button, LV_STATE_DISABLED);
        lv_label_set_text(s_status, "正在同步关闭状态…");
    } else {
        lv_label_set_text(s_status, "正在回发到无工具测试端…");
    }
    submit(action, s_detail_id);
}

static lv_obj_t *make_button(lv_obj_t *parent, const char *label, octo_ui_action_t action,
                             bool primary, lv_coord_t width)
{
    lv_obj_t *button = lv_button_create(parent);
    lv_obj_set_size(button, width, 68);
    lv_obj_set_style_radius(button, 18, LV_PART_MAIN);
    lv_obj_set_style_bg_color(button, primary ? COLOR_ACCENT : COLOR_CARD, LV_PART_MAIN);
    lv_obj_set_style_border_color(button, COLOR_MUTED, LV_PART_MAIN);
    lv_obj_set_style_border_width(button, primary ? 0 : 1, LV_PART_MAIN);
    lv_obj_add_event_cb(button, button_event, LV_EVENT_CLICKED, (void *)(uintptr_t)action);

    lv_obj_t *text = lv_label_create(button);
    apply_cjk_font(text);
    lv_obj_set_width(text, width - 24);
    lv_obj_set_style_text_color(text, primary ? COLOR_BACKGROUND : COLOR_TEXT, LV_PART_MAIN);
    lv_obj_set_style_text_align(text, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(text, LV_LABEL_LONG_DOT);
    lv_label_set_text(text, label);
    lv_obj_center(text);
    return button;
}

static void set_card_mode(bool visible)
{
    if (visible) {
        lv_obj_clear_flag(s_card, LV_OBJ_FLAG_HIDDEN);
        lv_obj_clear_flag(s_footer, LV_OBJ_FLAG_HIDDEN);
    } else {
        lv_obj_add_flag(s_card, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(s_footer, LV_OBJ_FLAG_HIDDEN);
    }
}

static void show_list_locked(const octo_ui_activity_summary_t *items, size_t count)
{
    s_view = OCTO_VIEW_LIST;
    s_detail_id[0] = '\0';
    set_card_mode(false);
    lv_label_set_text_fmt(s_count, "未读 %d", (int)count);

    if (count == 0) {
        lv_obj_add_flag(s_list, LV_OBJ_FLAG_HIDDEN);
        lv_label_set_text(s_title, "Activity 收件箱");
        lv_label_set_text(s_body, "暂无未读事项");
        lv_label_set_text(s_meta, "新事项会通过安全配对后的 WebSocket 实时显示");
        set_card_mode(true);
        lv_obj_add_flag(s_footer, LV_OBJ_FLAG_HIDDEN);
        return;
    }

    lv_obj_clear_flag(s_list, LV_OBJ_FLAG_HIDDEN);
    lv_obj_clean(s_list);
    memset(s_row_ids, 0, sizeof(s_row_ids));

    for (size_t index = 0; index < count && index < OCTO_UI_LIST_CAPACITY; ++index) {
        strlcpy(s_row_ids[index], items[index].id, sizeof(s_row_ids[index]));

        lv_obj_t *row = lv_obj_create(s_list);
        lv_obj_set_size(row, 1160, 96);
        lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_all(row, 18, LV_PART_MAIN);
        lv_obj_set_style_pad_column(row, 16, LV_PART_MAIN);
        lv_obj_set_style_radius(row, 18, LV_PART_MAIN);
        lv_obj_set_style_bg_color(row, COLOR_CARD, LV_PART_MAIN);
        lv_obj_set_style_border_width(row, 0, LV_PART_MAIN);
        lv_obj_clear_flag(row, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_event_cb(row, row_event, LV_EVENT_CLICKED, (void *)(uintptr_t)index);

        lv_obj_t *title = lv_label_create(row);
        apply_cjk_font(title);
        lv_obj_set_flex_grow(title, 1);
        lv_obj_set_style_text_color(title, COLOR_TEXT, LV_PART_MAIN);
        lv_label_set_long_mode(title, LV_LABEL_LONG_DOT);
        lv_label_set_text(title, items[index].title);

        lv_obj_t *time = lv_label_create(row);
        apply_cjk_font(time);
        lv_obj_set_width(time, 150);
        lv_obj_set_style_text_color(time, COLOR_MUTED, LV_PART_MAIN);
        lv_obj_set_style_text_align(time, LV_TEXT_ALIGN_RIGHT, LV_PART_MAIN);
        lv_label_set_long_mode(time, LV_LABEL_LONG_DOT);
        /* 行内显示按 CONFIG_OCTO_TZ_OFFSET_MINUTES 换算的本地 HH:MM；无法换算（非 Z 后缀或格式
         * 异常）时原样显示完整原串、不猜测时区，宽度不够时由 LVGL 省略号截断；完整时间进详情。 */
        char local_time[6];
        if (octo_local_hhmm(items[index].created_at, CONFIG_OCTO_TZ_OFFSET_MINUTES, local_time,
                            sizeof(local_time))) {
            lv_label_set_text(time, local_time);
        } else {
            lv_label_set_text(time, items[index].created_at);
        }
    }
}

static void create_full_ui(lv_obj_t *screen)
{
    lv_obj_set_style_bg_color(screen, COLOR_BACKGROUND, LV_PART_MAIN);
    lv_obj_set_style_pad_all(screen, 0, LV_PART_MAIN);
    lv_obj_clear_flag(screen, LV_OBJ_FLAG_SCROLLABLE);

    lv_obj_t *header = lv_obj_create(screen);
    lv_obj_set_size(header, 1200, 72);
    lv_obj_align(header, LV_ALIGN_TOP_MID, 0, 20);
    lv_obj_set_style_bg_opa(header, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(header, 0, LV_PART_MAIN);
    lv_obj_clear_flag(header, LV_OBJ_FLAG_SCROLLABLE);

    lv_obj_t *brand = lv_label_create(header);
    lv_obj_set_style_text_font(brand, &lv_font_montserrat_24, LV_PART_MAIN);
    lv_obj_set_style_text_color(brand, COLOR_TEXT, LV_PART_MAIN);
    lv_label_set_text(brand, "Octoooo · Tab5");
    lv_obj_align(brand, LV_ALIGN_LEFT_MID, 0, 0);

    s_count = lv_label_create(header);
    apply_cjk_font(s_count);
    lv_obj_set_style_text_color(s_count, COLOR_ACCENT, LV_PART_MAIN);
    lv_label_set_text(s_count, "未读 0");
    lv_obj_align_to(s_count, brand, LV_ALIGN_OUT_RIGHT_MID, 24, 0);

    s_status = lv_label_create(header);
    apply_cjk_font(s_status);
    lv_obj_set_style_text_color(s_status, COLOR_OFFLINE, LV_PART_MAIN);
    lv_label_set_text(s_status, "正在启动");
    lv_obj_align(s_status, LV_ALIGN_RIGHT_MID, 0, 0);

    s_list = lv_obj_create(screen);
    lv_obj_set_size(s_list, 1200, 556);
    lv_obj_align(s_list, LV_ALIGN_TOP_MID, 0, 108);
    lv_obj_set_flex_flow(s_list, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_list, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(s_list, 20, LV_PART_MAIN);
    lv_obj_set_style_pad_row(s_list, 12, LV_PART_MAIN);
    lv_obj_set_style_radius(s_list, 24, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_list, COLOR_BACKGROUND, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_list, 0, LV_PART_MAIN);
    lv_obj_set_scroll_dir(s_list, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(s_list, LV_SCROLLBAR_MODE_AUTO);

    s_card = lv_obj_create(screen);
    lv_obj_set_size(s_card, 1200, 430);
    lv_obj_align(s_card, LV_ALIGN_CENTER, 0, -24);
    lv_obj_set_flex_flow(s_card, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_card, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(s_card, 36, LV_PART_MAIN);
    lv_obj_set_style_pad_row(s_card, 20, LV_PART_MAIN);
    lv_obj_set_style_radius(s_card, 28, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_card, COLOR_CARD, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_card, 0, LV_PART_MAIN);
    lv_obj_set_scroll_dir(s_card, LV_DIR_VER);

    s_title = lv_label_create(s_card);
    apply_cjk_font(s_title);
    lv_obj_set_width(s_title, lv_pct(100));
    lv_obj_set_style_text_color(s_title, COLOR_ACCENT, LV_PART_MAIN);
    lv_label_set_long_mode(s_title, LV_LABEL_LONG_WRAP);

    s_body = lv_label_create(s_card);
    apply_cjk_font(s_body);
    lv_obj_set_width(s_body, lv_pct(100));
    lv_obj_set_style_text_color(s_body, COLOR_TEXT, LV_PART_MAIN);
    lv_obj_set_style_text_line_space(s_body, 8, LV_PART_MAIN);
    lv_label_set_long_mode(s_body, LV_LABEL_LONG_WRAP);

    s_meta = lv_label_create(s_card);
    apply_cjk_font(s_meta);
    lv_obj_set_width(s_meta, lv_pct(100));
    lv_obj_set_style_text_color(s_meta, COLOR_MUTED, LV_PART_MAIN);
    lv_label_set_long_mode(s_meta, LV_LABEL_LONG_WRAP);

    s_footer = lv_obj_create(screen);
    lv_obj_set_size(s_footer, 1200, 84);
    lv_obj_align(s_footer, LV_ALIGN_BOTTOM_MID, 0, -16);
    lv_obj_set_flex_flow(s_footer, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(s_footer, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(s_footer, 8, LV_PART_MAIN);
    lv_obj_set_style_pad_column(s_footer, 10, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_footer, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_footer, 0, LV_PART_MAIN);
    lv_obj_clear_flag(s_footer, LV_OBJ_FLAG_SCROLLABLE);

    s_back_button = make_button(s_footer, "← 返回", OCTO_UI_ACTION_BACK, false, 160);
    s_read_button = make_button(s_footer, "标为已读", OCTO_UI_ACTION_READ, true, 240);
    s_dismiss_button = make_button(s_footer, "关闭", OCTO_UI_ACTION_DISMISS, false, 160);
    s_reply_button = make_button(s_footer, "回发：" CONFIG_OCTO_REPLY_TEXT,
                                 OCTO_UI_ACTION_REPLY, false, 250);
    if (reply2_configured()) {
        s_reply2_button = make_button(s_footer, "回发：" CONFIG_OCTO_REPLY_TEXT_2,
                                      OCTO_UI_ACTION_REPLY_2, false, 250);
    } else {
        s_reply2_button = NULL;
    }
    (void)s_back_button;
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
    lv_obj_set_style_bg_color(screen, lv_color_hex(0x12110f), LV_PART_MAIN);
    lv_obj_clear_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_t *label = lv_label_create(screen);
    lv_obj_set_style_text_font(label, &lv_font_source_han_sans_sc_16_cjk, LV_PART_MAIN);
    lv_obj_set_style_text_color(label, lv_color_hex(0xffb84d), LV_PART_MAIN);
    lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_text(label, "Octoooo Tab5\n最小上屏阶段\nESP-IDF 5.5 · 官方 Tab5 BSP");
    lv_obj_center(label);
#else
    create_full_ui(screen);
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
    ESP_LOGI(TAG, "Tab5 display ready (stage2-full, landscape list UI)");
#endif
    return ESP_OK;
}

void octo_ui_set_status(const char *status, bool online)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || s_status == NULL || !bsp_display_lock(1000)) {
        return;
    }
    lv_label_set_text(s_status, status);
    lv_obj_set_style_text_color(s_status, online ? COLOR_ONLINE : COLOR_OFFLINE, LV_PART_MAIN);
    bsp_display_unlock();
#else
    (void)status;
    (void)online;
#endif
}

void octo_ui_show_pairing(const char *code, const char *expires_at)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    s_view = OCTO_VIEW_PAIRING;
    s_detail_id[0] = '\0';
    lv_obj_add_flag(s_list, LV_OBJ_FLAG_HIDDEN);
    lv_label_set_text(s_title, "需要 owner 批准配对");
    lv_label_set_text_fmt(s_body, "配对码：%s", code);
    lv_label_set_text_fmt(s_meta, "过期时间：%s", expires_at);
    set_card_mode(true);
    lv_obj_add_flag(s_footer, LV_OBJ_FLAG_HIDDEN);
    bsp_display_unlock();
#else
    (void)code;
    (void)expires_at;
#endif
}

void octo_ui_show_list(const octo_ui_activity_summary_t *items, size_t count)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    if (s_view == OCTO_VIEW_DETAIL && s_detail_id[0] != '\0') {
        bool still_open = false;
        for (size_t index = 0; index < count; ++index) {
            if (strcmp(items[index].id, s_detail_id) == 0) {
                still_open = true;
                break;
            }
        }
        if (still_open) {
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

void octo_ui_show_detail(const char *id, const char *title, const char *body, const char *created_at)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    s_view = OCTO_VIEW_DETAIL;
    strlcpy(s_detail_id, id, sizeof(s_detail_id));
    lv_obj_add_flag(s_list, LV_OBJ_FLAG_HIDDEN);
    lv_label_set_text(s_title, title);
    lv_label_set_text(s_body, body);
    /* 详情保留 ISO 原文；尾随 Z 即 UTC，为不熟悉 ISO 的读者标注。 */
    const size_t created_length = strlen(created_at);
    const bool created_utc = created_length > 0 && created_at[created_length - 1] == 'Z';
    lv_label_set_text_fmt(s_meta, "%s%s\nActivity %s", created_at, created_utc ? " UTC" : "", id);
    lv_obj_clear_state(s_read_button, LV_STATE_DISABLED);
    lv_obj_clear_state(s_dismiss_button, LV_STATE_DISABLED);
    set_card_mode(true);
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
    octo_ui_set_status(message, true);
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
    if (s_status != NULL && status != NULL) {
        lv_label_set_text(s_status, status);
        lv_obj_set_style_text_color(s_status, COLOR_OFFLINE, LV_PART_MAIN);
    }
    bsp_display_unlock();
#else
    (void)action;
    (void)status;
#endif
}
