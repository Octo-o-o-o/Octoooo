/*
 * Anyvia Mosaico UI — 480x480 方形触屏（CO5300 AMOLED + CST9220）。
 * 布局按 Tab5 同等功能裁剪：状态条 + 多屏导航（收件箱/详情/助手/用量/诊断）。
 * 所有对外 octo_ui_* 都在显示锁内操作；网络回调直接调用即可。
 */

#include "octo_ui.h"

#include <stdio.h>
#include <string.h>
#include <time.h>

#include "esp_lv_adapter.h"
#include "esp_log.h"
#include "lvgl.h"
#include "consumption_glance.h"
#include "mosaico_board.h"
#include "octo_assistant_ui.h"
#include "octo_audio.h"
#include "octo_network.h"

/* 中文字体：Montserrat 内置字体没有 CJK 字形，LV_SYMBOL_* 图标只在 Montserrat
 * 里存在。屏幕根节点统一挂思源黑体 16px（含 ASCII），需要大号的控件再单独
 * 覆盖；凡含 LV_SYMBOL 的文本一律换成纯文本，避免方块乱码。 */
LV_FONT_DECLARE(lv_font_source_han_sans_sc_16_cjk);
#define OCTO_FONT_MAIN (&lv_font_source_han_sans_sc_16_cjk)

static const char *TAG = "octo_ui";

static octo_ui_action_handler_t s_handler;
static bool s_ready;

/* 屏幕与常驻控件 */
static lv_obj_t *s_scr_inbox;
static lv_obj_t *s_scr_detail;
static lv_obj_t *s_scr_assist;
static lv_obj_t *s_scr_quota;
static lv_obj_t *s_scr_diag;
static lv_obj_t *s_scr_pair;
static lv_obj_t *s_status_label;
static lv_obj_t *s_clock_label;
static lv_obj_t *s_battery_label;
static lv_obj_t *s_list;
static lv_obj_t *s_obs_list;
static lv_obj_t *s_empty_label;
static lv_obj_t *s_detail_title;
static lv_obj_t *s_detail_body;
static lv_obj_t *s_detail_meta;
static lv_obj_t *s_reply_btn2;
static lv_obj_t *s_pair_code;
static lv_obj_t *s_pair_expiry;
static lv_obj_t *s_quota_box;
static lv_obj_t *s_diag_label;
static lv_obj_t *s_feedback_label;
static lv_obj_t *s_voice_label;
static lv_timer_t *s_clock_timer;
static lv_obj_t *s_scr_saver;
static lv_obj_t *s_saver_clock;
static lv_obj_t *s_saver_sub;
static bool s_saver_active;
static bool s_disp_off;
static esp_lcd_panel_handle_t s_panel;

static char s_detail_id[37];
/* 列表按钮回调用的 id 缓存：入参数组归网络层所有，槽位刷新后指针内容会变，
 * 这里与 Tab5 一样落一份静态拷贝，保证点击永远发送当时那行的 id。 */
#define OCTO_UI_LIST_MAX 16
static char s_row_ids[OCTO_UI_LIST_MAX][37];
static bool s_online;
static octo_quota_snapshot_t s_quota;
static bool s_quota_seen;
static octo_ui_diag_t s_diag;
static bool s_diag_seen;
static int s_battery_pct = -1;
static bool s_battery_charging;
static uint32_t s_voice_record_start;

static lv_obj_t *s_textarea;

static void ui_lock(void) { esp_lv_adapter_lock(-1); }
static void ui_unlock(void) { esp_lv_adapter_unlock(); }

static void saver_enter(void);

static void send_action(octo_ui_action_t action, const char *activity_id, const char *text)
{
    if (s_handler != NULL) {
        s_handler(action, activity_id, text);
    }
}

static void set_battery_locked(void)
{
    if (s_battery_label == NULL) {
        return;
    }
    if (s_battery_pct < 0) {
        lv_label_set_text(s_battery_label, "--%");
        return;
    }
    char text[24];
    snprintf(text, sizeof(text), "%s%d%%", s_battery_charging ? "充 " : "", s_battery_pct);
    lv_label_set_text(s_battery_label, text);
}

static void clock_tick(lv_timer_t *timer)
{
    (void)timer;
    if (s_clock_label == NULL) {
        return;
    }
    const time_t now = time(NULL);
    struct tm tm_utc;
    gmtime_r(&now, &tm_utc);
    const time_t local = now + CONFIG_OCTO_TZ_OFFSET_MINUTES * 60;
    struct tm tm_local;
    gmtime_r(&local, &tm_local);
    char text[8];
    if (now < 1767225600) {
        snprintf(text, sizeof(text), "--:--");
    } else {
        snprintf(text, sizeof(text), "%02d:%02d", tm_local.tm_hour, tm_local.tm_min);
    }
    (void)tm_utc;
    lv_label_set_text(s_clock_label, text);
    if (octo_audio_is_recording() && s_voice_label != NULL) {
        const uint32_t elapsed = lv_tick_elaps(s_voice_record_start);
        char voice[48];
        snprintf(voice, sizeof(voice), "录音中 %lu.%lu s（松开发送）",
                 (unsigned long)(elapsed / 1000), (unsigned long)((elapsed % 1000) / 100));
        lv_label_set_text(s_voice_label, voice);
    }

    /* 待机屏：AMOLED 黑底时钟，黑像素熄灭即省电。屏保期间页面被网络回调
     * 切走（如配对码到达）时退出屏保态并保证面板重新上电。 */
    if (s_saver_active) {
        if (lv_screen_active() != s_scr_saver) {
            s_saver_active = false;
            if (s_disp_off && s_panel != NULL) {
                esp_lcd_panel_disp_on_off(s_panel, true);
                s_disp_off = false;
            }
            return;
        }
        if (s_saver_clock != NULL) {
            lv_label_set_text(s_saver_clock, text);
        }
        if (s_saver_sub != NULL && now >= 1767225600) {
            char sub[80];
            snprintf(sub, sizeof(sub), "%04d-%02d-%02d · %s%d%%",
                     tm_local.tm_year + 1900, tm_local.tm_mon + 1, tm_local.tm_mday,
                     s_battery_charging ? "充 " : "", s_battery_pct < 0 ? 0 : s_battery_pct);
            lv_label_set_text(s_saver_sub, sub);
        }
#if CONFIG_OCTO_SAVER_DISPLAY_OFF_SEC > 0
        if (!s_disp_off && s_panel != NULL &&
            lv_display_get_inactive_time(lv_display_get_default()) >=
                (uint32_t)CONFIG_OCTO_SAVER_DISPLAY_OFF_SEC * 1000 &&
            esp_lcd_panel_disp_on_off(s_panel, false) == ESP_OK) {
            s_disp_off = true;
        }
#endif
        return;
    }
    if (s_scr_saver != NULL &&
        lv_display_get_inactive_time(lv_display_get_default()) >=
            (uint32_t)CONFIG_OCTO_SAVER_IDLE_SEC * 1000 &&
        lv_screen_active() != s_scr_pair &&
        !octo_assistant_ui_is_open() &&
        !octo_audio_is_recording()) {
        saver_enter();
    }
}

/* ---------------- 收件箱 ---------------- */

static void show_screen(lv_obj_t *scr)
{
    lv_screen_load(scr);
    octo_assistant_ui_set_root(scr == s_scr_inbox);
}

static void back_to_inbox(lv_event_t *e)
{
    (void)e;
    send_action(OCTO_UI_ACTION_BACK, NULL, NULL);
}

static void nav_btn_cb(lv_event_t *e)
{
    const uintptr_t which = (uintptr_t)lv_event_get_user_data(e);
    switch (which) {
    case 0:
        send_action(OCTO_UI_ACTION_PAGE_FIRST, NULL, NULL);
        break;
    case 1:
        send_action(OCTO_UI_ACTION_PAGE_NEXT, NULL, NULL);
        break;
    case 2:
        send_action(OCTO_UI_ACTION_HISTORY, NULL, NULL);
        break;
    case 3:
        /* 助手屏由 ui_open 内部 lv_screen_load；不能再走 show_screen，
         * 否则 set_root(false) 会立刻把它关掉。 */
        octo_assistant_ui_open();
        break;
    case 4:
        show_screen(s_scr_quota);
        break;
    case 5:
        show_screen(s_scr_diag);
        break;
    }
}

static void activity_btn_cb(lv_event_t *e)
{
    const char *id = (const char *)lv_event_get_user_data(e);
    if (id != NULL && strnlen(id, 37) == 36) {
        send_action(OCTO_UI_ACTION_OPEN, id, NULL);
    }
}

static lv_obj_t *make_nav_button(lv_obj_t *parent, const char *label, uintptr_t which)
{
    lv_obj_t *btn = lv_button_create(parent);
    lv_obj_set_height(btn, 48);
    lv_obj_set_flex_grow(btn, 1);
    lv_obj_t *text = lv_label_create(btn);
    lv_label_set_text(text, label);
    lv_obj_center(text);
    lv_obj_add_event_cb(btn, nav_btn_cb, LV_EVENT_CLICKED, (void *)which);
    return btn;
}

static void build_status_bar(lv_obj_t *scr)
{
    lv_obj_t *bar = lv_obj_create(scr);
    lv_obj_set_size(bar, LV_PCT(100), 40);
    lv_obj_align(bar, LV_ALIGN_TOP_LEFT, 0, 0);
    lv_obj_set_flex_flow(bar, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(bar, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_hor(bar, 10, 0);
    lv_obj_set_style_pad_ver(bar, 4, 0);
    lv_obj_remove_flag(bar, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_radius(bar, 0, 0);

    s_status_label = lv_label_create(bar);
    lv_label_set_text(s_status_label, "启动中");
    lv_obj_set_flex_grow(s_status_label, 1);
    lv_label_set_long_mode(s_status_label, LV_LABEL_LONG_DOT);

    s_battery_label = lv_label_create(bar);
    lv_label_set_text(s_battery_label, "--%");

    s_clock_label = lv_label_create(bar);
    lv_label_set_text(s_clock_label, "--:--");
}

static void build_inbox_screen(void)
{
    s_scr_inbox = lv_obj_create(NULL);
    lv_obj_set_style_text_font(s_scr_inbox, OCTO_FONT_MAIN, 0);
    lv_obj_set_flex_flow(s_scr_inbox, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_all(s_scr_inbox, 0, 0);
    lv_obj_set_style_pad_row(s_scr_inbox, 0, 0);

    build_status_bar(s_scr_inbox);

    s_list = lv_list_create(s_scr_inbox);
    lv_obj_set_width(s_list, LV_PCT(100));
    lv_obj_set_flex_grow(s_list, 1);
    lv_obj_set_style_pad_ver(s_list, 4, 0);

    s_empty_label = lv_label_create(s_scr_inbox);
    lv_label_set_text(s_empty_label, "暂无事项\n下拉刷新或等待网关推送");
    lv_obj_set_style_text_align(s_empty_label, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_align(s_empty_label, LV_ALIGN_CENTER, 0, -20);
    lv_obj_add_flag(s_empty_label, LV_OBJ_FLAG_HIDDEN);

    /* 来源/用量观察行（只读，页内附加展示） */
    s_obs_list = lv_label_create(s_scr_inbox);
    lv_obj_set_width(s_obs_list, LV_PCT(100));
    lv_obj_set_height(s_obs_list, LV_SIZE_CONTENT);
    lv_obj_set_style_pad_hor(s_obs_list, 10, 0);
    lv_obj_set_style_text_color(s_obs_list, lv_palette_main(LV_PALETTE_GREY), 0);
    lv_obj_set_style_text_font(s_obs_list, OCTO_FONT_MAIN, 0);
    lv_label_set_text(s_obs_list, "");

    lv_obj_t *row1 = lv_obj_create(s_scr_inbox);
    lv_obj_set_size(row1, LV_PCT(100), 52);
    lv_obj_set_flex_flow(row1, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(row1, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(row1, 4, 0);
    lv_obj_set_style_pad_ver(row1, 2, 0);
    lv_obj_set_style_pad_column(row1, 6, 0);
    lv_obj_remove_flag(row1, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_border_width(row1, 0, 0);
    lv_obj_set_style_bg_opa(row1, LV_OPA_TRANSP, 0);
    make_nav_button(row1, "首页", 0);
    make_nav_button(row1, "下一页", 1);
    make_nav_button(row1, "历史", 2);

    lv_obj_t *row2 = lv_obj_create(s_scr_inbox);
    lv_obj_set_size(row2, LV_PCT(100), 52);
    lv_obj_set_flex_flow(row2, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(row2, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(row2, 4, 0);
    lv_obj_set_style_pad_ver(row2, 2, 0);
    lv_obj_set_style_pad_column(row2, 6, 0);
    lv_obj_remove_flag(row2, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_border_width(row2, 0, 0);
    lv_obj_set_style_bg_opa(row2, LV_OPA_TRANSP, 0);
    make_nav_button(row2, "助手", 3);
    make_nav_button(row2, "用量", 4);
    make_nav_button(row2, "诊断", 5);

    s_voice_label = lv_label_create(s_scr_inbox);
    lv_obj_set_width(s_voice_label, LV_PCT(100));
    lv_obj_set_height(s_voice_label, LV_SIZE_CONTENT);
    lv_obj_set_style_text_align(s_voice_label, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_text_color(s_voice_label, lv_palette_main(LV_PALETTE_RED), 0);
    lv_label_set_text(s_voice_label, "");
}

/* ---------------- 详情 ---------------- */

static void detail_btn_cb(lv_event_t *e)
{
    const uintptr_t which = (uintptr_t)lv_event_get_user_data(e);
    switch (which) {
    case 0:
        send_action(OCTO_UI_ACTION_READ, s_detail_id, NULL);
        break;
    case 1:
        send_action(OCTO_UI_ACTION_DISMISS, s_detail_id, NULL);
        break;
    case 2:
        send_action(OCTO_UI_ACTION_REPLY, s_detail_id, NULL);
        break;
    case 3:
        send_action(OCTO_UI_ACTION_REPLY_2, s_detail_id, NULL);
        break;
    }
}

static void voice_btn_cb(lv_event_t *e)
{
    const lv_event_code_t code = lv_event_get_code(e);
    if (code == LV_EVENT_PRESSED && !octo_audio_is_recording()) {
        if (octo_audio_start(s_detail_id) == ESP_OK) {
            s_voice_record_start = lv_tick_get();
            lv_label_set_text(s_voice_label, "录音中（松开发送）");
        }
    } else if ((code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST) &&
               octo_audio_is_recording() && !octo_audio_is_assistant()) {
        octo_audio_stop();
        lv_label_set_text(s_voice_label, "录音完成，正在上传");
    }
}

static void reply_send_cb(lv_event_t *e)
{
    (void)e;
    const char *text = lv_textarea_get_text(s_textarea);
    if (text == NULL || text[0] == '\0' || strnlen(text, OCTO_UI_FREE_REPLY_MAX + 1) > OCTO_UI_FREE_REPLY_MAX) {
        octo_ui_show_feedback("回发为空或超长");
        return;
    }
    send_action(OCTO_UI_ACTION_REPLY_TEXT, s_detail_id, text);
    lv_textarea_set_text(s_textarea, "");
}

static lv_obj_t *make_action_button(lv_obj_t *parent, const char *label, uintptr_t which)
{
    lv_obj_t *btn = lv_button_create(parent);
    lv_obj_set_height(btn, 52);
    lv_obj_set_flex_grow(btn, 1);
    lv_obj_t *text = lv_label_create(btn);
    lv_label_set_text(text, label);
    lv_obj_center(text);
    lv_obj_add_event_cb(btn, detail_btn_cb, LV_EVENT_CLICKED, (void *)which);
    return btn;
}

static void build_detail_screen(void)
{
    s_scr_detail = lv_obj_create(NULL);
    lv_obj_set_style_text_font(s_scr_detail, OCTO_FONT_MAIN, 0);
    lv_obj_set_flex_flow(s_scr_detail, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_all(s_scr_detail, 0, 0);
    lv_obj_set_style_pad_row(s_scr_detail, 0, 0);

    lv_obj_t *top = lv_obj_create(s_scr_detail);
    lv_obj_set_size(top, LV_PCT(100), 48);
    lv_obj_set_flex_flow(top, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_all(top, 4, 0);
    lv_obj_set_style_border_width(top, 0, 0);
    lv_obj_set_style_bg_opa(top, LV_OPA_TRANSP, 0);
    lv_obj_remove_flag(top, LV_OBJ_FLAG_SCROLLABLE);

    lv_obj_t *back = lv_button_create(top);
    lv_obj_set_height(back, 40);
    lv_obj_set_width(back, 80);
    lv_obj_t *back_label = lv_label_create(back);
    lv_label_set_text(back_label, "< 返回");
    lv_obj_center(back_label);
    lv_obj_add_event_cb(back, back_to_inbox, LV_EVENT_CLICKED, NULL);

    s_detail_meta = lv_label_create(top);
    lv_obj_set_flex_grow(s_detail_meta, 1);
    lv_obj_set_style_text_align(s_detail_meta, LV_TEXT_ALIGN_RIGHT, 0);

    s_detail_title = lv_label_create(s_scr_detail);
    lv_obj_set_width(s_detail_title, LV_PCT(100));
    lv_obj_set_style_pad_hor(s_detail_title, 10, 0);
    /* 标题限一行省略号：长标题不再挤压正文滚动区（480px 上正文只剩 ~190px）。 */
    lv_label_set_long_mode(s_detail_title, LV_LABEL_LONG_DOT);

    lv_obj_t *body_scroll = lv_obj_create(s_scr_detail);
    lv_obj_set_width(body_scroll, LV_PCT(100));
    lv_obj_set_flex_grow(body_scroll, 1);
    lv_obj_set_style_pad_all(body_scroll, 8, 0);
    s_detail_body = lv_label_create(body_scroll);
    lv_obj_set_width(s_detail_body, LV_PCT(100));
    lv_label_set_long_mode(s_detail_body, LV_LABEL_LONG_WRAP);
    lv_obj_align(s_detail_body, LV_ALIGN_TOP_LEFT, 0, 0);

    /* 无物理键盘、小屏不挂软键盘：文本由「语音」转写填充 textarea，再点发送。
     * textarea 常驻可见，占位符即操作提示。 */
    s_textarea = lv_textarea_create(s_scr_detail);
    lv_obj_set_width(s_textarea, LV_PCT(100));
    lv_obj_set_height(s_textarea, 72);
    lv_textarea_set_placeholder_text(s_textarea, "按住「语音」转写回发（仅进 test-inbox）");
    lv_textarea_set_max_length(s_textarea, OCTO_UI_FREE_REPLY_MAX);

    lv_obj_t *row1 = lv_obj_create(s_scr_detail);
    lv_obj_set_size(row1, LV_PCT(100), 56);
    lv_obj_set_flex_flow(row1, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(row1, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(row1, 4, 0);
    lv_obj_set_style_pad_ver(row1, 2, 0);
    lv_obj_set_style_pad_column(row1, 6, 0);
    lv_obj_remove_flag(row1, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_border_width(row1, 0, 0);
    lv_obj_set_style_bg_opa(row1, LV_OPA_TRANSP, 0);
    make_action_button(row1, "已读", 0);
    make_action_button(row1, "关闭", 1);
    make_action_button(row1, "回发", 2);

    lv_obj_t *row2 = lv_obj_create(s_scr_detail);
    lv_obj_set_size(row2, LV_PCT(100), 56);
    lv_obj_set_flex_flow(row2, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(row2, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(row2, 4, 0);
    lv_obj_set_style_pad_ver(row2, 2, 0);
    lv_obj_set_style_pad_column(row2, 6, 0);
    lv_obj_remove_flag(row2, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_border_width(row2, 0, 0);
    lv_obj_set_style_bg_opa(row2, LV_OPA_TRANSP, 0);

    s_reply_btn2 = make_action_button(row2, "回发2", 3);

    lv_obj_t *mic = lv_button_create(row2);
    lv_obj_set_height(mic, 48);
    lv_obj_set_flex_grow(mic, 1);
    lv_obj_t *mic_label = lv_label_create(mic);
    lv_label_set_text(mic_label, "语音");
    lv_obj_center(mic_label);
    lv_obj_add_event_cb(mic, voice_btn_cb, LV_EVENT_PRESSED, NULL);
    lv_obj_add_event_cb(mic, voice_btn_cb, LV_EVENT_RELEASED, NULL);
    lv_obj_add_event_cb(mic, voice_btn_cb, LV_EVENT_PRESS_LOST, NULL);

    lv_obj_t *send = lv_button_create(row2);
    lv_obj_set_height(send, 48);
    lv_obj_set_flex_grow(send, 1);
    lv_obj_t *send_label = lv_label_create(send);
    lv_label_set_text(send_label, "发送");
    lv_obj_center(send_label);
    lv_obj_add_event_cb(send, reply_send_cb, LV_EVENT_CLICKED, NULL);
}

/* ---------------- 配对 ---------------- */

static void build_pair_screen(void)
{
    s_scr_pair = lv_obj_create(NULL);
    lv_obj_set_style_text_font(s_scr_pair, OCTO_FONT_MAIN, 0);
    lv_obj_set_flex_flow(s_scr_pair, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_scr_pair, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(s_scr_pair, 16, 0);
    lv_obj_set_style_pad_row(s_scr_pair, 12, 0);

    lv_obj_t *title = lv_label_create(s_scr_pair);
    lv_label_set_text(title, "在网关控制台批准此设备");

    s_pair_code = lv_label_create(s_scr_pair);
    lv_obj_set_style_text_font(s_pair_code, &lv_font_montserrat_48, 0);
    lv_label_set_text(s_pair_code, "------");

    s_pair_expiry = lv_label_create(s_scr_pair);
    lv_obj_set_style_text_color(s_pair_expiry, lv_palette_main(LV_PALETTE_GREY), 0);
    lv_label_set_text(s_pair_expiry, "");
}

/* ---------------- 用量 ---------------- */

static void build_quota_screen(void)
{
    s_scr_quota = lv_obj_create(NULL);
    lv_obj_set_style_text_font(s_scr_quota, OCTO_FONT_MAIN, 0);
    lv_obj_set_flex_flow(s_scr_quota, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_all(s_scr_quota, 0, 0);
    lv_obj_set_style_pad_row(s_scr_quota, 0, 0);

    lv_obj_t *top = lv_obj_create(s_scr_quota);
    lv_obj_set_size(top, LV_PCT(100), 48);
    lv_obj_set_flex_flow(top, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_all(top, 4, 0);
    lv_obj_set_style_border_width(top, 0, 0);
    lv_obj_set_style_bg_opa(top, LV_OPA_TRANSP, 0);
    lv_obj_remove_flag(top, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_t *back = lv_button_create(top);
    lv_obj_set_height(back, 40);
    lv_obj_set_width(back, 80);
    lv_obj_t *bl = lv_label_create(back);
    lv_label_set_text(bl, "< 返回");
    lv_obj_center(bl);
    lv_obj_add_event_cb(back, back_to_inbox, LV_EVENT_CLICKED, NULL);
    lv_obj_t *t = lv_label_create(top);
    lv_label_set_text(t, "订阅用量（只读）");
    lv_obj_set_flex_grow(t, 1);
    lv_obj_set_style_text_align(t, LV_TEXT_ALIGN_RIGHT, 0);

    lv_obj_t *scroll = lv_obj_create(s_scr_quota);
    lv_obj_set_width(scroll, LV_PCT(100));
    lv_obj_set_flex_grow(scroll, 1);
    lv_obj_set_flex_flow(scroll, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_all(scroll, 8, 0);
    lv_obj_set_style_pad_row(scroll, 8, 0);
    s_quota_box = scroll;

    lv_obj_t *hint = lv_label_create(s_scr_quota);
    lv_obj_set_style_pad_all(hint, 8, 0);
    lv_obj_set_style_text_color(hint, lv_palette_main(LV_PALETTE_GREY), 0);
    lv_label_set_text(hint, "未知用量不会显示为 0；离线会如实标注过期。");
}

static void render_quota_locked(void)
{
    if (s_quota_box == NULL) {
        return;
    }
    lv_obj_clean(s_quota_box);
    if (!s_quota_seen || s_quota.account_count == 0) {
        lv_obj_t *l = lv_label_create(s_quota_box);
        lv_label_set_text(l, "暂无用量数据\n等待网关 quota.sync 或快照分页");
        return;
    }
    for (size_t a = 0; a < s_quota.account_count; ++a) {
        const octo_quota_account_t *account = &s_quota.accounts[a];
        lv_obj_t *head = lv_label_create(s_quota_box);
        char head_text[160];
        snprintf(head_text, sizeof(head_text), "%s · %s%s", account->provider,
                 account->label[0] != '\0' ? account->label : account->account,
                 account->label[0] != '\0' ? "" : "");
        lv_label_set_text(head, head_text);
        for (size_t w = 0; w < account->window_count; ++w) {
            const octo_quota_window_t *window = &account->windows[w];
            lv_obj_t *row = lv_obj_create(s_quota_box);
            lv_obj_set_width(row, LV_PCT(100));
            lv_obj_set_height(row, LV_SIZE_CONTENT);
            lv_obj_set_style_pad_all(row, 4, 0);
            lv_obj_set_flex_flow(row, LV_FLEX_FLOW_COLUMN);
            lv_obj_set_style_pad_row(row, 2, 0);
            lv_obj_t *name = lv_label_create(row);
            char name_text[120];
            snprintf(name_text, sizeof(name_text), "%s%s%s",
                     window->title[0] ? window->title : window->key,
                     window->stale ? "（过期）" : "",
                     window->reset_description[0] ? "" : "");
            lv_label_set_text(name, name_text);
            lv_obj_t *bar = lv_bar_create(row);
            lv_obj_set_width(bar, LV_PCT(100));
            lv_obj_set_height(bar, 10);
            if (window->has_value) {
                int pct = (int)(window->used_percent + 0.5f);
                if (pct < 0) pct = 0;
                if (pct > 100) pct = 100;
                lv_bar_set_value(bar, pct, LV_ANIM_OFF);
                lv_obj_t *val = lv_label_create(row);
                char val_text[96];
                snprintf(val_text, sizeof(val_text), "%.1f%%%s%s", window->used_percent,
                         window->resets_at[0] ? " 重置 " : "",
                         window->resets_at[0] ? window->resets_at : "");
                lv_label_set_text(val, val_text);
            } else {
                lv_bar_set_value(bar, 0, LV_ANIM_OFF);
                lv_obj_t *val = lv_label_create(row);
                lv_label_set_text(val, "未知（未采样）");
            }
        }
    }
}

/* ---------------- 诊断 ---------------- */

static void build_diag_screen(void)
{
    s_scr_diag = lv_obj_create(NULL);
    lv_obj_set_style_text_font(s_scr_diag, OCTO_FONT_MAIN, 0);
    lv_obj_set_flex_flow(s_scr_diag, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_all(s_scr_diag, 0, 0);
    lv_obj_set_style_pad_row(s_scr_diag, 0, 0);

    lv_obj_t *top = lv_obj_create(s_scr_diag);
    lv_obj_set_size(top, LV_PCT(100), 48);
    lv_obj_set_flex_flow(top, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_all(top, 4, 0);
    lv_obj_set_style_border_width(top, 0, 0);
    lv_obj_set_style_bg_opa(top, LV_OPA_TRANSP, 0);
    lv_obj_remove_flag(top, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_t *back = lv_button_create(top);
    lv_obj_set_height(back, 40);
    lv_obj_set_width(back, 80);
    lv_obj_t *bl = lv_label_create(back);
    lv_label_set_text(bl, "< 返回");
    lv_obj_center(bl);
    lv_obj_add_event_cb(back, back_to_inbox, LV_EVENT_CLICKED, NULL);
    lv_obj_t *t = lv_label_create(top);
    lv_label_set_text(t, "设备诊断");
    lv_obj_set_flex_grow(t, 1);
    lv_obj_set_style_text_align(t, LV_TEXT_ALIGN_RIGHT, 0);

    s_diag_label = lv_label_create(s_scr_diag);
    lv_obj_set_width(s_diag_label, LV_PCT(100));
    lv_obj_set_flex_grow(s_diag_label, 1);
    lv_obj_set_style_pad_all(s_diag_label, 10, 0);
    lv_label_set_text(s_diag_label, "等待传感器首轮采样…");
}

static void render_diag_locked(void)
{
    if (s_diag_label == NULL || !s_diag_seen) {
        return;
    }
    char text[768];
    const octo_ui_diag_t *d = &s_diag;
    int off = snprintf(text, sizeof(text),
                       "电池: %s%d%% %d mV %d mA %s\n"
                       "IMU: %s  a=(%.2f, %.2f, %.2f) g\n"
                       "      g=(%.1f, %.1f, %.1f) dps\n"
                       "磁力计1: %s (%.1f, %.1f, %.1f) uT-raw\n"
                       "磁力计2: %s (%.1f, %.1f, %.1f) uT-raw\n"
                       "NAND: %s\n堆内存: %u B / 最低 %u B\nIP: %s\n运行: %u s",
                       d->gauge_ok ? "" : "未知 ",
                       d->battery_percent, d->battery_mv, d->battery_ma,
                       d->battery_charging ? "充电中" : "",
                       d->imu_ok ? "在线" : "离线",
                       (double)d->ax, (double)d->ay, (double)d->az,
                       (double)d->gx, (double)d->gy, (double)d->gz,
                       d->mag_ok[0] ? "在线" : "离线",
                       (double)d->mag_x[0], (double)d->mag_y[0], (double)d->mag_z[0],
                       d->mag_ok[1] ? "在线" : "离线",
                       (double)d->mag_x[1], (double)d->mag_y[1], (double)d->mag_z[1],
                       d->nand_mounted ? "已挂载 /nand" : "未挂载",
                       d->heap_free, d->heap_min_free,
                       d->ip[0] ? d->ip : "无",
                       d->uptime_s);
    (void)off;
    lv_label_set_text(s_diag_label, text);
}

/* ---------------- 待机屏 ----------------
 * Tab5 在用量待机页上叠加 SD 卡照片屏保；Mosaico 无 SD 卡（SPI NAND 的 FAT
 * 挂载待真机验证），且 AMOLED 更适合黑底时钟——像素熄灭省电且防烧屏。
 * 60s 无触摸进入；点按唤醒回收件箱；配对/助手/录音中不进入。 */

static void saver_wake_cb(lv_event_t *e)
{
    (void)e;
    if (s_disp_off && s_panel != NULL) {
        esp_lcd_panel_disp_on_off(s_panel, true);
        s_disp_off = false;
    }
    s_saver_active = false;
    show_screen(s_scr_inbox);
}

static void saver_enter(void)
{
    if (s_saver_active || s_scr_saver == NULL) {
        return;
    }
    s_saver_active = true;
    lv_screen_load(s_scr_saver);
}

static void build_saver_screen(void)
{
    s_scr_saver = lv_obj_create(NULL);
    lv_obj_set_style_text_font(s_scr_saver, OCTO_FONT_MAIN, 0);
    lv_obj_set_style_bg_color(s_scr_saver, lv_color_black(), 0);
    lv_obj_set_flex_flow(s_scr_saver, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_scr_saver, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(s_scr_saver, 18, 0);
    lv_obj_add_flag(s_scr_saver, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(s_scr_saver, saver_wake_cb, LV_EVENT_CLICKED, NULL);

    s_saver_clock = lv_label_create(s_scr_saver);
    lv_obj_set_style_text_font(s_saver_clock, &lv_font_montserrat_48, 0);
    lv_obj_set_style_text_color(s_saver_clock, lv_color_white(), 0);
    lv_label_set_text(s_saver_clock, "--:--");

    s_saver_sub = lv_label_create(s_scr_saver);
    lv_obj_set_style_text_color(s_saver_sub, lv_palette_lighten(LV_PALETTE_GREY, 2), 0);
    lv_label_set_text(s_saver_sub, "");

    lv_obj_t *hint = lv_label_create(s_scr_saver);
    lv_obj_set_style_text_color(hint, lv_palette_darken(LV_PALETTE_GREY, 2), 0);
    lv_label_set_text(hint, "点按唤醒");
}

/* ---------------- 对外接口 ---------------- */

esp_err_t octo_ui_start(octo_ui_action_handler_t action_handler)
{
    s_handler = action_handler;

    esp_lv_adapter_config_t adapter_config = ESP_LV_ADAPTER_DEFAULT_CONFIG();
    adapter_config.task_priority = 4;
    adapter_config.task_stack_size = 8 * 1024;
    adapter_config.task_core_id = 1;
    adapter_config.tick_period_ms = 5;
    adapter_config.task_max_delay_ms = 500;
    esp_err_t err = esp_lv_adapter_init(&adapter_config);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_lv_adapter_init failed: %s", esp_err_to_name(err));
        return err;
    }

    mosaico_lcd_t lcd;
    err = mosaico_board_lcd(&lcd);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "LCD handle unavailable");
        return err;
    }
    s_panel = lcd.panel;
    esp_lv_adapter_display_config_t disp_cfg =
        ESP_LV_ADAPTER_DISPLAY_SPI_WITH_PSRAM_TE_DEFAULT_CONFIG(
            lcd.panel, lcd.io, 480, 480, ESP_LV_ADAPTER_ROTATE_0, 43, 40000000, 4, 16);
    lv_display_t *disp = esp_lv_adapter_register_display(&disp_cfg);
    if (disp == NULL) {
        ESP_LOGE(TAG, "register display failed");
        return ESP_FAIL;
    }
    lv_display_set_default(disp);

    mosaico_touch_t touch;
    if (mosaico_board_touch(&touch) == ESP_OK) {
        const esp_lv_adapter_touch_config_t touch_cfg =
            ESP_LV_ADAPTER_TOUCH_DEFAULT_CONFIG(disp, touch.touch);
        if (esp_lv_adapter_register_touch(&touch_cfg) == NULL) {
            ESP_LOGW(TAG, "touch registration failed");
        }
    } else {
        ESP_LOGW(TAG, "touch handle unavailable");
    }

    err = esp_lv_adapter_start();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "esp_lv_adapter_start failed: %s", esp_err_to_name(err));
        return err;
    }

    ui_lock();
    /* 顶层图层（反馈条/海报）也走同一字体。 */
    lv_obj_set_style_text_font(lv_layer_top(), OCTO_FONT_MAIN, 0);
    build_inbox_screen();
    build_detail_screen();
    build_pair_screen();
    build_quota_screen();
    build_diag_screen();
    build_saver_screen();
    s_scr_assist = lv_obj_create(NULL);
    octo_assistant_ui_create(s_scr_assist);
    if (CONFIG_OCTO_REPLY_TEXT_2[0] == '\0') {
        lv_obj_add_flag(s_reply_btn2, LV_OBJ_FLAG_HIDDEN);
    }
    lv_screen_load(s_scr_inbox);
    s_clock_timer = lv_timer_create(clock_tick, 1000, NULL);
    ui_unlock();

    s_ready = true;
    ESP_LOGI(TAG, "UI ready (480x480, TE sync on GPIO43)");
    return ESP_OK;
}

void octo_ui_set_status(const char *status, bool online)
{
    if (!s_ready) {
        return;
    }
    ui_lock();
    s_online = online;
    if (s_status_label != NULL && status != NULL) {
        char text[96];
        snprintf(text, sizeof(text), "%s%s", online ? "" : "[!] ", status);
        lv_label_set_text(s_status_label, text);
    }
    ui_unlock();
}

void octo_ui_show_pairing(const char *code, const char *expires_at)
{
    if (!s_ready) {
        return;
    }
    ui_lock();
    lv_label_set_text(s_pair_code, code != NULL ? code : "------");
    if (expires_at != NULL) {
        char text[96];
        snprintf(text, sizeof(text), "有效期至 %s（UTC）", expires_at);
        lv_label_set_text(s_pair_expiry, text);
    }
    lv_screen_load(s_scr_pair);
    ui_unlock();
}

void octo_ui_show_list(const octo_ui_activity_summary_t *items, size_t count)
{
    if (!s_ready) {
        return;
    }
    ui_lock();
    lv_obj_clean(s_list);
    if (items == NULL || count == 0) {
        lv_obj_remove_flag(s_empty_label, LV_OBJ_FLAG_HIDDEN);
    } else {
        lv_obj_add_flag(s_empty_label, LV_OBJ_FLAG_HIDDEN);
        if (count > OCTO_UI_LIST_MAX) {
            count = OCTO_UI_LIST_MAX;
        }
        for (size_t i = 0; i < count; ++i) {
            lv_obj_t *btn = lv_list_add_button(s_list, NULL,
                                               items[i].title != NULL ? items[i].title : "(无标题)");
            lv_obj_t *title = lv_obj_get_child(btn, 1);
            lv_label_set_long_mode(title, LV_LABEL_LONG_SCROLL_CIRCULAR);
            char meta[48];
            if (items[i].created_at != NULL && strlen(items[i].created_at) >= 16) {
                /* 列表行只显示本地 HH:MM，详情页保留完整 ISO UTC。 */
                const int hh = (items[i].created_at[11] - '0') * 10 + items[i].created_at[12] - '0';
                const int mm = (items[i].created_at[14] - '0') * 10 + items[i].created_at[15] - '0';
                const int total = (hh * 60 + mm + CONFIG_OCTO_TZ_OFFSET_MINUTES + 1440) % 1440;
                snprintf(meta, sizeof(meta), "  %02d:%02d", total / 60, total % 60);
                lv_obj_t *time_label = lv_label_create(btn);
                lv_label_set_text(time_label, meta);
                lv_obj_set_style_text_color(time_label, lv_palette_main(LV_PALETTE_GREY), 0);
                lv_obj_align(time_label, LV_ALIGN_RIGHT_MID, 0, 0);
            }
            strlcpy(s_row_ids[i], items[i].id != NULL ? items[i].id : "", sizeof(s_row_ids[i]));
            lv_obj_add_event_cb(btn, activity_btn_cb, LV_EVENT_CLICKED, (void *)s_row_ids[i]);
        }
    }
    if (lv_screen_active() != s_scr_inbox && lv_screen_active() != s_scr_detail &&
        lv_screen_active() != s_scr_pair) {
        /* 列表数据到达时若用户在助手/用量/诊断页，不强制跳回。 */
    } else if (lv_screen_active() != s_scr_pair) {
        show_screen(s_scr_inbox);
    }
    ui_unlock();
}

void octo_ui_return_to_list(const octo_ui_activity_summary_t *items, size_t count)
{
    octo_ui_show_list(items, count);
    if (!s_ready) {
        return;
    }
    ui_lock();
    if (lv_screen_active() == s_scr_detail) {
        lv_screen_load(s_scr_inbox);
    }
    ui_unlock();
}

void octo_ui_show_detail(const char *id, const char *title, const char *body, const char *created_at)
{
    if (!s_ready) {
        return;
    }
    ui_lock();
    strlcpy(s_detail_id, id != NULL ? id : "", sizeof(s_detail_id));
    lv_label_set_text(s_detail_title, title != NULL ? title : "(无标题)");
    lv_label_set_text(s_detail_body, body != NULL ? body : "");
    lv_label_set_text(s_detail_meta, created_at != NULL ? created_at : "");
    lv_textarea_set_text(s_textarea, "");
    lv_label_set_text(s_voice_label, "");
    lv_screen_load(s_scr_detail);
    ui_unlock();
}

void octo_ui_show_empty(void)
{
    octo_ui_show_list(NULL, 0);
}

void octo_ui_show_feedback(const char *message)
{
    if (!s_ready || message == NULL) {
        return;
    }
    ui_lock();
    if (s_feedback_label == NULL) {
        s_feedback_label = lv_label_create(lv_layer_top());
        lv_obj_set_style_bg_opa(s_feedback_label, LV_OPA_80, 0);
        lv_obj_set_style_bg_color(s_feedback_label, lv_palette_darken(LV_PALETTE_GREY, 2), 0);
        lv_obj_set_style_text_color(s_feedback_label, lv_color_white(), 0);
        lv_obj_set_style_pad_all(s_feedback_label, 10, 0);
        lv_obj_set_style_radius(s_feedback_label, 8, 0);
        lv_obj_align(s_feedback_label, LV_ALIGN_BOTTOM_MID, 0, -16);
    }
    lv_label_set_text(s_feedback_label, message);
    lv_obj_remove_flag(s_feedback_label, LV_OBJ_FLAG_HIDDEN);
    ui_unlock();
}

void octo_ui_restore_action(octo_ui_action_t action, const char *status)
{
    (void)action;
    octo_ui_set_status(status, false);
}

void octo_ui_quota_update(const octo_quota_snapshot_t *snap)
{
    if (!s_ready) {
        return;
    }
    ui_lock();
    s_quota_seen = true;
    if (snap != NULL) {
        s_quota = *snap;
    } else {
        memset(&s_quota, 0, sizeof(s_quota));
    }
    render_quota_locked();
    ui_unlock();
}

void octo_ui_quota_forbidden(void)
{
    if (!s_ready) {
        return;
    }
    ui_lock();
    s_quota_seen = true;
    memset(&s_quota, 0, sizeof(s_quota));
    render_quota_locked();
    ui_unlock();
}

void octo_ui_voice_event(octo_ui_voice_event_t event, const char *text)
{
    if (!s_ready) {
        return;
    }
    ui_lock();
    switch (event) {
    case OCTO_UI_VOICE_UPLOADING:
        lv_label_set_text(s_voice_label, "正在上传语音");
        break;
    case OCTO_UI_VOICE_RECOGNIZING:
        lv_label_set_text(s_voice_label, "识别中…");
        break;
    case OCTO_UI_VOICE_RECOGNIZED:
        lv_label_set_text(s_voice_label, "");
        if (text != NULL && s_textarea != NULL) {
            const char *current = lv_textarea_get_text(s_textarea);
            if (current != NULL && current[0] != '\0') {
                lv_textarea_add_text(s_textarea, " ");
            }
            lv_textarea_add_text(s_textarea, text);
            lv_obj_remove_flag(s_textarea, LV_OBJ_FLAG_HIDDEN);
            lv_obj_add_state(s_textarea, LV_STATE_FOCUSED);
        }
        break;
    case OCTO_UI_VOICE_UNCONFIGURED:
        lv_label_set_text(s_voice_label, "网关未配置语音识别");
        break;
    case OCTO_UI_VOICE_FAILED:
        lv_label_set_text(s_voice_label, text != NULL ? text : "语音失败");
        break;
    }
    ui_unlock();
}

void octo_ui_show_history_page(const octo_ui_activity_summary_t *items, size_t count)
{
    octo_ui_show_list(items, count);
}

void octo_ui_observations_update(const octo_ui_observation_t *items, size_t count)
{
    if (!s_ready || s_obs_list == NULL) {
        return;
    }
    ui_lock();
    if (items == NULL || count == 0) {
        lv_label_set_text(s_obs_list, "");
    } else {
        char text[768];
        size_t used = 0;
        for (size_t i = 0; i < count && used < sizeof(text) - 96; ++i) {
            used += snprintf(text + used, sizeof(text) - used, "%s%s",
                             i ? "  |  " : "", items[i].text);
        }
        lv_label_set_text(s_obs_list, text);
    }
    ui_unlock();
}

void octo_ui_presentation_poster(const uint8_t *pixels, unsigned width, unsigned height)
{
    if (!s_ready || width > 96 || height > 96) {
        return;
    }
    ui_lock();
    /* canvas 持有像素缓冲、不走解码缓存，换帧无需 cache drop
     *（lv_image_cache_drop 在 LVGL 9.6 里已不是公开 API）。 */
    static lv_obj_t *poster;
    static uint8_t *mem;
    if (poster == NULL) {
        poster = lv_canvas_create(lv_layer_top());
        lv_obj_remove_flag(poster, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_align(poster, LV_ALIGN_TOP_RIGHT, -8, 44);
    }
    uint8_t *next = NULL;
    if (pixels != NULL && width > 0 && height > 0) {
        next = malloc(width * height * 2);
        if (next != NULL) {
            memcpy(next, pixels, width * height * 2);
        }
    }
    if (next != NULL) {
        lv_canvas_set_buffer(poster, next, (int32_t)width, (int32_t)height,
                             LV_COLOR_FORMAT_RGB565);
        lv_obj_remove_flag(poster, LV_OBJ_FLAG_HIDDEN);
        free(mem);
        mem = next;
    } else {
        lv_obj_add_flag(poster, LV_OBJ_FLAG_HIDDEN);
    }
    ui_unlock();
}

void octo_ui_consumption_update(const octo_glance_t *snapshot)
{
    /* consumption glance 的完整大字号布局依赖定制的 64 号 consumption 字体；
     * Mosaico 首版在用量页展示账号/窗口投影，glance 快照暂不进主屏。 */
    (void)snapshot;
}

void octo_ui_battery_update(int percent, bool charging)
{
    s_battery_pct = percent;
    s_battery_charging = charging;
    if (!s_ready) {
        return;
    }
    ui_lock();
    set_battery_locked();
    ui_unlock();
}

void octo_ui_diag_update(const octo_ui_diag_t *diag)
{
    if (!s_ready || diag == NULL) {
        return;
    }
    ui_lock();
    s_diag = *diag;
    s_diag_seen = true;
    render_diag_locked();
    ui_unlock();
}

/* octo_assistant_ui.c 关闭助手时回调：回到收件箱并恢复状态。 */
void octo_ui_assistant_closed(void)
{
    if (!s_ready) {
        return;
    }
    ui_lock();
    if (lv_screen_active() == s_scr_assist) {
        lv_screen_load(s_scr_inbox);
    }
    ui_unlock();
}
