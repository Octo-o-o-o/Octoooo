#include "octo_ui.h"

#include <stdint.h>
#include <string.h>

#include "bsp/esp-bsp.h"
#include "esp_log.h"
#include "lvgl.h"

static const char *TAG = "octo_ui";

static bool s_ready;
static octo_ui_action_handler_t s_action_handler;

#if CONFIG_OCTO_UI_STAGE_FULL
static lv_obj_t *s_status;
static lv_obj_t *s_title;
static lv_obj_t *s_body;
static lv_obj_t *s_meta;
static lv_obj_t *s_read_button;
static lv_obj_t *s_reply_button;
static char s_activity_id[37];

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

static void button_event(lv_event_t *event)
{
    if (s_action_handler == NULL || s_activity_id[0] == '\0') {
        return;
    }

    const octo_ui_action_t action = (octo_ui_action_t)(uintptr_t)lv_event_get_user_data(event);
    if (action == OCTO_UI_ACTION_READ) {
        lv_obj_add_state(s_read_button, LV_STATE_DISABLED);
        lv_label_set_text(s_status, "正在同步已读状态…");
    } else {
        lv_label_set_text(s_status, "正在回发到无工具测试端…");
    }
    s_action_handler(action, s_activity_id);
}

static lv_obj_t *make_button(lv_obj_t *parent, const char *label, octo_ui_action_t action, bool primary)
{
    lv_obj_t *button = lv_button_create(parent);
    lv_obj_set_size(button, 260, 68);
    lv_obj_set_style_radius(button, 18, LV_PART_MAIN);
    lv_obj_set_style_bg_color(button, primary ? COLOR_ACCENT : COLOR_CARD, LV_PART_MAIN);
    lv_obj_set_style_border_color(button, COLOR_MUTED, LV_PART_MAIN);
    lv_obj_set_style_border_width(button, primary ? 0 : 1, LV_PART_MAIN);
    lv_obj_add_event_cb(button, button_event, LV_EVENT_CLICKED, (void *)(uintptr_t)action);

    lv_obj_t *text = lv_label_create(button);
    apply_cjk_font(text);
    lv_obj_set_width(text, 220);
    lv_obj_set_style_text_color(text, primary ? COLOR_BACKGROUND : COLOR_TEXT, LV_PART_MAIN);
    lv_obj_set_style_text_align(text, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(text, LV_LABEL_LONG_DOT);
    lv_label_set_text_fmt(text, "%s%s", action == OCTO_UI_ACTION_REPLY ? "回发：" : "", label);
    lv_obj_center(text);
    return button;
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

    s_status = lv_label_create(header);
    apply_cjk_font(s_status);
    lv_obj_set_style_text_color(s_status, COLOR_OFFLINE, LV_PART_MAIN);
    lv_label_set_text(s_status, "正在启动");
    lv_obj_align(s_status, LV_ALIGN_RIGHT_MID, 0, 0);

    lv_obj_t *card = lv_obj_create(screen);
    lv_obj_set_size(card, 1200, 430);
    lv_obj_align(card, LV_ALIGN_CENTER, 0, 4);
    lv_obj_set_flex_flow(card, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(card, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_all(card, 36, LV_PART_MAIN);
    lv_obj_set_style_pad_row(card, 20, LV_PART_MAIN);
    lv_obj_set_style_radius(card, 28, LV_PART_MAIN);
    lv_obj_set_style_bg_color(card, COLOR_CARD, LV_PART_MAIN);
    lv_obj_set_style_border_width(card, 0, LV_PART_MAIN);
    lv_obj_set_scroll_dir(card, LV_DIR_VER);

    s_title = lv_label_create(card);
    apply_cjk_font(s_title);
    lv_obj_set_width(s_title, lv_pct(100));
    lv_obj_set_style_text_color(s_title, COLOR_ACCENT, LV_PART_MAIN);
    lv_label_set_long_mode(s_title, LV_LABEL_LONG_WRAP);

    s_body = lv_label_create(card);
    apply_cjk_font(s_body);
    lv_obj_set_width(s_body, lv_pct(100));
    lv_obj_set_style_text_color(s_body, COLOR_TEXT, LV_PART_MAIN);
    lv_obj_set_style_text_line_space(s_body, 8, LV_PART_MAIN);
    lv_label_set_long_mode(s_body, LV_LABEL_LONG_WRAP);

    s_meta = lv_label_create(card);
    apply_cjk_font(s_meta);
    lv_obj_set_width(s_meta, lv_pct(100));
    lv_obj_set_style_text_color(s_meta, COLOR_MUTED, LV_PART_MAIN);
    lv_label_set_long_mode(s_meta, LV_LABEL_LONG_WRAP);

    lv_obj_t *footer = lv_obj_create(screen);
    lv_obj_set_size(footer, 1200, 84);
    lv_obj_align(footer, LV_ALIGN_BOTTOM_MID, 0, -20);
    lv_obj_set_flex_flow(footer, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(footer, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(footer, 8, LV_PART_MAIN);
    lv_obj_set_style_pad_column(footer, 18, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(footer, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(footer, 0, LV_PART_MAIN);
    lv_obj_clear_flag(footer, LV_OBJ_FLAG_SCROLLABLE);

    s_reply_button = make_button(footer, CONFIG_OCTO_REPLY_TEXT, OCTO_UI_ACTION_REPLY, false);
    s_read_button = make_button(footer, "标为已读", OCTO_UI_ACTION_READ, true);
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
    ESP_LOGI(TAG, "Tab5 display ready (stage2-full)");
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
    s_activity_id[0] = '\0';
    lv_label_set_text(s_title, "需要 owner 批准配对");
    lv_label_set_text_fmt(s_body, "配对码：%s", code);
    lv_label_set_text_fmt(s_meta, "过期时间：%s", expires_at);
    lv_obj_add_flag(s_read_button, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(s_reply_button, LV_OBJ_FLAG_HIDDEN);
    bsp_display_unlock();
#else
    (void)code;
    (void)expires_at;
#endif
}

void octo_ui_show_activity(const char *id, const char *title, const char *body, const char *created_at)
{
#if CONFIG_OCTO_UI_STAGE_FULL
    if (!s_ready || !bsp_display_lock(1000)) {
        return;
    }
    strlcpy(s_activity_id, id, sizeof(s_activity_id));
    lv_label_set_text(s_title, title);
    lv_label_set_text(s_body, body);
    lv_label_set_text_fmt(s_meta, "%s\nActivity %s", created_at, id);
    lv_obj_clear_flag(s_read_button, LV_OBJ_FLAG_HIDDEN);
    lv_obj_clear_flag(s_reply_button, LV_OBJ_FLAG_HIDDEN);
    lv_obj_clear_state(s_read_button, LV_STATE_DISABLED);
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
    s_activity_id[0] = '\0';
    lv_label_set_text(s_title, "Activity 收件箱");
    lv_label_set_text(s_body, "暂无未读事项");
    lv_label_set_text(s_meta, "新事项会通过安全配对后的 WebSocket 实时显示");
    lv_obj_add_flag(s_read_button, LV_OBJ_FLAG_HIDDEN);
    lv_obj_add_flag(s_reply_button, LV_OBJ_FLAG_HIDDEN);
    bsp_display_unlock();
#endif
}

void octo_ui_show_feedback(const char *message)
{
    octo_ui_set_status(message, true);
}
