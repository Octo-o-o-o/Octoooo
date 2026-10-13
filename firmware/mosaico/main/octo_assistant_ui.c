/*
 * Mosaico 助手视图（480x480 触屏）：状态、按住说话、转写/回复文本、
 * 确认/取消、项目与会话目标下拉、提交/重试/撤回/队列轮询。
 * 协议与 Tab5 一致；布局为小屏重写，不含物理键盘路径。
 */

#include "octo_assistant_ui.h"

#include <stdio.h>
#include <string.h>

#include "esp_lv_adapter.h"
#include "esp_log.h"
#include "esp_random.h"
#include "lvgl.h"
#include "octo_assistant_client.h"
#include "octo_audio.h"

/* 与 octo_ui.c 一致：默认字体换成思源黑体 16px，日志里全是中文。 */
LV_FONT_DECLARE(lv_font_source_han_sans_sc_16_cjk);
#define OCTO_FONT_MAIN (&lv_font_source_han_sans_sc_16_cjk)

static lv_obj_t *s_screen;
static lv_obj_t *s_status;
static lv_obj_t *s_log;
static lv_obj_t *s_mic;
static lv_obj_t *s_mic_label;
static lv_obj_t *s_confirm_row;
static lv_obj_t *s_confirm_accept;
static lv_obj_t *s_confirm_reject;
static lv_obj_t *s_target;
static lv_obj_t *s_question;
static lv_obj_t *s_ops;
static lv_obj_t *s_queue_label;
static bool s_open;
static bool s_root_visible;
static uint32_t s_voice_record_start;

static octo_agent_project_t s_projects[OCTO_AGENT_PROJECT_MAX];
static octo_agent_session_t s_sessions[OCTO_AGENT_SESSION_MAX];
static unsigned s_project_count;
static unsigned s_session_count;
static bool s_catalog_loaded;

static void ui_lock(void) { esp_lv_adapter_lock(-1); }
static void ui_unlock(void) { esp_lv_adapter_unlock(); }

static void log_append(const char *prefix, const char *text)
{
    if (s_log == NULL || text == NULL) {
        return;
    }
    const char *current = lv_label_get_text(s_log);
    char next[1600];
    snprintf(next, sizeof(next), "%s%s%s%s", current != NULL ? current : "",
             current != NULL && current[0] != '\0' ? "\n" : "",
             prefix != NULL ? prefix : "", text);
    lv_label_set_text(s_log, next);
    lv_obj_scroll_to_view_recursive(s_log, LV_ANIM_ON);
}

static void set_status(const char *text)
{
    if (s_status != NULL && text != NULL) {
        lv_label_set_text(s_status, text);
    }
}

static bool project_round(void)
{
    return s_target != NULL && lv_dropdown_get_selected(s_target) > 0;
}

bool octo_assistant_ui_project_round(void)
{
    return s_open && project_round();
}

static void close_assistant(void)
{
    if (octo_audio_is_recording()) {
        octo_audio_cancel();
    }
    s_open = false;
    octo_ui_assistant_closed();
}

static void back_cb(lv_event_t *e)
{
    (void)e;
    close_assistant();
}

static void new_conv_cb(lv_event_t *e)
{
    (void)e;
    octo_network_assistant_new_conversation();
    log_append("[本机] ", "已开始新会话");
}

static void cancel_cb(lv_event_t *e)
{
    (void)e;
    octo_network_assistant_cancel();
}

static void confirm_cb(lv_event_t *e)
{
    const bool accept = (bool)(uintptr_t)lv_event_get_user_data(e);
    octo_network_assistant_confirm(accept);
    lv_obj_add_flag(s_confirm_row, LV_OBJ_FLAG_HIDDEN);
}

static void mic_cb(lv_event_t *e)
{
    const lv_event_code_t code = lv_event_get_code(e);
    if (code == LV_EVENT_PRESSED && !octo_audio_is_recording()) {
        if (octo_audio_start_assistant() == ESP_OK) {
            s_voice_record_start = lv_tick_get();
            lv_label_set_text(s_mic_label, "松开结束");
            log_append("[本机] ", "录音中…");
        }
    } else if ((code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST) &&
               octo_audio_is_recording() && octo_audio_is_assistant()) {
        octo_audio_stop();
        lv_label_set_text(s_mic_label, "按住说话");
    }
}

/* 通用助手模式下提问框/操作行整体隐藏，日志区拿回纵向空间；选中项目/会话才出现。 */
static void target_visibility_refresh(void)
{
    if (s_question == NULL || s_ops == NULL) {
        return;
    }
    const bool hide = !project_round();
    lv_obj_set_flag(s_question, LV_OBJ_FLAG_HIDDEN, hide);
    lv_obj_set_flag(s_ops, LV_OBJ_FLAG_HIDDEN, hide);
}

static void target_changed_cb(lv_event_t *e)
{
    (void)e;
    target_visibility_refresh();
}

static void target_refresh(void)
{
    if (s_target == NULL) {
        return;
    }
    char options[1200];
    size_t used = snprintf(options, sizeof(options), "通用助手");
    for (unsigned i = 0; i < s_project_count && used < sizeof(options) - 80; ++i) {
        used += snprintf(options + used, sizeof(options) - used, "\n项目: %s", s_projects[i].name);
    }
    for (unsigned i = 0; i < s_session_count && used < sizeof(options) - 80; ++i) {
        used += snprintf(options + used, sizeof(options) - used, "\n会话: %s", s_sessions[i].title);
    }
    lv_dropdown_set_options(s_target, options);
    target_visibility_refresh();
}

static void submit_cb(lv_event_t *e)
{
    (void)e;
    if (!project_round()) {
        log_append("[本机] ", "通用助手直接按住说话即可");
        return;
    }
    const char *text = lv_textarea_get_text(s_question);
    if (text == NULL || text[0] == '\0') {
        log_append("[本机] ", "请先输入或语音转写问题");
        return;
    }
    const unsigned sel = lv_dropdown_get_selected(s_target);
    char request_id[37];
    uint8_t random16[16];
    for (unsigned i = 0; i < sizeof(random16); ++i) random16[i] = (uint8_t)esp_random();
    oac_uuid4(request_id, random16);
    const char *project_id = NULL;
    const char *revision = NULL;
    const char *session_id = NULL;
    if (sel >= 1 && sel <= s_project_count) {
        project_id = s_projects[sel - 1].id;
        revision = s_projects[sel - 1].revision;
    } else if (sel > s_project_count && sel <= s_project_count + s_session_count) {
        session_id = s_sessions[sel - 1 - s_project_count].id;
    }
    octo_network_agent_submit(project_id, revision, session_id, request_id, text);
    log_append("[本机] ", "提问已提交，等待队列状态");
}

static void retry_cb(lv_event_t *e)
{
    (void)e;
    octo_network_agent_retry();
    log_append("[本机] ", "已请求重发上一笔提交");
}

static void queue_cb(lv_event_t *e)
{
    (void)e;
    octo_network_agent_queue();
}

static void withdraw_cb(lv_event_t *e)
{
    (void)e;
    octo_network_agent_withdraw();
    log_append("[本机] ", "已请求撤回排队中的提问");
}

void octo_assistant_ui_create(lv_obj_t *screen)
{
    s_screen = screen;
    lv_obj_set_style_text_font(screen, OCTO_FONT_MAIN, 0);
    lv_obj_set_flex_flow(screen, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_all(screen, 0, 0);
    lv_obj_set_style_pad_row(screen, 0, 0);

    lv_obj_t *top = lv_obj_create(screen);
    lv_obj_set_size(top, LV_PCT(100), 44);
    lv_obj_set_flex_flow(top, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_all(top, 4, 0);
    lv_obj_set_style_border_width(top, 0, 0);
    lv_obj_set_style_bg_opa(top, LV_OPA_TRANSP, 0);
    lv_obj_remove_flag(top, LV_OBJ_FLAG_SCROLLABLE);

    lv_obj_t *back = lv_button_create(top);
    lv_obj_set_height(back, 36);
    lv_obj_set_width(back, 72);
    lv_obj_t *bl = lv_label_create(back);
    lv_label_set_text(bl, "< 关闭");
    lv_obj_center(bl);
    lv_obj_add_event_cb(back, back_cb, LV_EVENT_CLICKED, NULL);

    s_status = lv_label_create(top);
    lv_obj_set_flex_grow(s_status, 1);
    lv_obj_set_style_text_align(s_status, LV_TEXT_ALIGN_RIGHT, 0);
    lv_label_set_text(s_status, "助手待连接");

    s_log = lv_label_create(screen);
    lv_obj_set_width(s_log, LV_PCT(100));
    lv_obj_set_flex_grow(s_log, 1);
    lv_obj_set_style_pad_all(s_log, 10, 0);
    lv_label_set_text(s_log, "");
    lv_obj_set_style_text_font(s_log, OCTO_FONT_MAIN, 0);

    s_queue_label = lv_label_create(screen);
    lv_obj_set_width(s_queue_label, LV_PCT(100));
    lv_obj_set_style_pad_hor(s_queue_label, 10, 0);
    lv_obj_set_style_text_color(s_queue_label, lv_palette_main(LV_PALETTE_GREY), 0);
    lv_label_set_text(s_queue_label, "");

    s_confirm_row = lv_obj_create(screen);
    lv_obj_set_size(s_confirm_row, LV_PCT(100), 52);
    lv_obj_set_flex_flow(s_confirm_row, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(s_confirm_row, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(s_confirm_row, 4, 0);
    lv_obj_set_style_pad_column(s_confirm_row, 6, 0);
    lv_obj_set_style_border_width(s_confirm_row, 0, 0);
    lv_obj_set_style_bg_opa(s_confirm_row, LV_OPA_TRANSP, 0);
    lv_obj_remove_flag(s_confirm_row, LV_OBJ_FLAG_SCROLLABLE);

    s_confirm_accept = lv_button_create(s_confirm_row);
    lv_obj_set_height(s_confirm_accept, 44);
    lv_obj_set_flex_grow(s_confirm_accept, 1);
    lv_obj_t *al = lv_label_create(s_confirm_accept);
    lv_label_set_text(al, "确认执行");
    lv_obj_center(al);
    lv_obj_add_event_cb(s_confirm_accept, confirm_cb, LV_EVENT_CLICKED, (void *)(uintptr_t)true);

    s_confirm_reject = lv_button_create(s_confirm_row);
    lv_obj_set_height(s_confirm_reject, 44);
    lv_obj_set_flex_grow(s_confirm_reject, 1);
    lv_obj_t *rl = lv_label_create(s_confirm_reject);
    lv_label_set_text(rl, "取消");
    lv_obj_center(rl);
    lv_obj_add_event_cb(s_confirm_reject, confirm_cb, LV_EVENT_CLICKED, (void *)(uintptr_t)false);
    lv_obj_add_flag(s_confirm_row, LV_OBJ_FLAG_HIDDEN);

    lv_obj_t *mic_row = lv_obj_create(screen);
    lv_obj_set_size(mic_row, LV_PCT(100), 64);
    lv_obj_set_flex_flow(mic_row, LV_FLEX_FLOW_ROW);
    lv_obj_set_style_pad_all(mic_row, 4, 0);
    lv_obj_set_style_pad_column(mic_row, 6, 0);
    lv_obj_set_style_border_width(mic_row, 0, 0);
    lv_obj_set_style_bg_opa(mic_row, LV_OPA_TRANSP, 0);
    lv_obj_remove_flag(mic_row, LV_OBJ_FLAG_SCROLLABLE);

    s_mic = lv_button_create(mic_row);
    lv_obj_set_height(s_mic, 56);
    lv_obj_set_flex_grow(s_mic, 2);
    s_mic_label = lv_label_create(s_mic);
    lv_label_set_text(s_mic_label, "按住说话");
    lv_obj_center(s_mic_label);
    lv_obj_add_event_cb(s_mic, mic_cb, LV_EVENT_PRESSED, NULL);
    lv_obj_add_event_cb(s_mic, mic_cb, LV_EVENT_RELEASED, NULL);
    lv_obj_add_event_cb(s_mic, mic_cb, LV_EVENT_PRESS_LOST, NULL);

    lv_obj_t *new_btn = lv_button_create(mic_row);
    lv_obj_set_height(new_btn, 56);
    lv_obj_set_flex_grow(new_btn, 1);
    lv_obj_t *nl = lv_label_create(new_btn);
    lv_label_set_text(nl, "新会话");
    lv_obj_center(nl);
    lv_obj_add_event_cb(new_btn, new_conv_cb, LV_EVENT_CLICKED, NULL);

    lv_obj_t *cancel_btn = lv_button_create(mic_row);
    lv_obj_set_height(cancel_btn, 56);
    lv_obj_set_flex_grow(cancel_btn, 1);
    lv_obj_t *cl = lv_label_create(cancel_btn);
    lv_label_set_text(cl, "取消");
    lv_obj_center(cl);
    lv_obj_add_event_cb(cancel_btn, cancel_cb, LV_EVENT_CLICKED, NULL);

    /* 项目/会话目标 + 输入 + 队列操作 */
    s_target = lv_dropdown_create(screen);
    lv_obj_set_width(s_target, LV_PCT(100));
    lv_obj_set_style_pad_hor(s_target, 10, 0);
    lv_dropdown_set_options(s_target, "通用助手");
    lv_obj_set_style_max_height(lv_dropdown_get_list(s_target), 240, 0);
    lv_obj_add_event_cb(s_target, target_changed_cb, LV_EVENT_VALUE_CHANGED, NULL);

    s_question = lv_textarea_create(screen);
    lv_obj_set_width(s_question, LV_PCT(100));
    lv_obj_set_height(s_question, 64);
    lv_obj_set_style_pad_hor(s_question, 10, 0);
    lv_textarea_set_placeholder_text(s_question, "选中项目/会话后，按住说话转写或点按输入");
    lv_textarea_set_max_length(s_question, 240);

    s_ops = lv_obj_create(screen);
    lv_obj_set_size(s_ops, LV_PCT(100), 52);
    lv_obj_set_flex_flow(s_ops, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(s_ops, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_all(s_ops, 4, 0);
    lv_obj_set_style_pad_column(s_ops, 6, 0);
    lv_obj_set_style_border_width(s_ops, 0, 0);
    lv_obj_set_style_bg_opa(s_ops, LV_OPA_TRANSP, 0);
    lv_obj_remove_flag(s_ops, LV_OBJ_FLAG_SCROLLABLE);

    const char *labels[4] = { "提交", "重试", "队列", "撤回" };
    lv_event_cb_t cbs[4] = { submit_cb, retry_cb, queue_cb, withdraw_cb };
    for (int i = 0; i < 4; ++i) {
        lv_obj_t *b = lv_button_create(s_ops);
        lv_obj_set_height(b, 44);
        lv_obj_set_flex_grow(b, 1);
        lv_obj_t *l = lv_label_create(b);
        lv_label_set_text(l, labels[i]);
        lv_obj_center(l);
        lv_obj_add_event_cb(b, cbs[i], LV_EVENT_CLICKED, NULL);
    }
    /* 初始即通用助手态：隐藏项目提问控件，等下拉选择后再出现。 */
    target_visibility_refresh();
}

void octo_assistant_ui_open(void)
{
    if (!s_root_visible || s_screen == NULL) {
        return;
    }
    ui_lock();
    s_open = true;
    target_refresh();
    set_status("助手已打开");
    log_append("[本机] ", "首次进入会自动拉取项目目录");
    lv_screen_load(s_screen);
    ui_unlock();
    octo_network_agent_catalog();
    if (octo_network_agent_pending()) {
        log_append("[本机] ", "存在未确认的项目提交，可点“重试”续发");
    }
    octo_network_assistant_request_status();
}

void octo_assistant_ui_set_root(bool root_view)
{
    s_root_visible = root_view;
    if (!root_view && s_open) {
        close_assistant();
    }
}

bool octo_assistant_ui_is_open(void)
{
    return s_open;
}

void octo_assistant_ui_event(const oac_event_t *event, const oac_status_t *status)
{
    if (!s_open || event == NULL) {
        return;
    }
    ui_lock();
    if (status != NULL && status->received) {
        char line[200];
        snprintf(line, sizeof(line), "助手%s · STT %s · %s%s",
                 status->supported ? "在线" : "不支持",
                 status->stt_configured ? "已配置" : "未配置",
                 status->voice_input ? "可语音 " : "",
                 status->assistant_query ? "可查询" : "");
        set_status(line);
    }
    switch (event->kind) {
    case OAC_EVENT_STATUS:
        break;
    case OAC_EVENT_ACCEPTED:
        set_status("已收到语音，识别中…");
        break;
    case OAC_EVENT_RECOGNIZED:
        log_append("[我] ", event->text);
        if (project_round() && s_question != NULL) {
            const char *current = lv_textarea_get_text(s_question);
            if (current != NULL && current[0] != '\0') lv_textarea_add_text(s_question, " ");
            lv_textarea_add_text(s_question, event->text);
        }
        break;
    case OAC_EVENT_TRANSCRIBED:
        log_append("[转写] ", event->text);
        if (s_question != NULL) {
            const char *current = lv_textarea_get_text(s_question);
            if (current != NULL && current[0] != '\0') lv_textarea_add_text(s_question, " ");
            lv_textarea_add_text(s_question, event->text);
        }
        break;
    case OAC_EVENT_REPLY:
        log_append("[助手] ", event->text);
        set_status("助手回复");
        break;
    case OAC_EVENT_CONFIRM:
        lv_label_set_text(lv_obj_get_child(s_confirm_accept, 0),
                          event->options[0][0] ? event->options[0] : "确认执行");
        lv_label_set_text(lv_obj_get_child(s_confirm_reject, 0),
                          event->options[1][0] ? event->options[1] : "取消");
        lv_obj_remove_flag(s_confirm_row, LV_OBJ_FLAG_HIDDEN);
        set_status("等待确认");
        break;
    case OAC_EVENT_ACTION_RESULT:
        log_append("[动作] ", event->text);
        break;
    case OAC_EVENT_UNCONFIGURED:
        set_status("网关未启用助手");
        break;
    case OAC_EVENT_FAILED:
        log_append("[失败] ", event->text[0] ? event->text : event->code);
        set_status("本轮失败");
        break;
    case OAC_EVENT_CANCELLED:
        set_status("已取消");
        break;
    default:
        break;
    }
    lv_label_set_text(s_mic_label, "按住说话");
    ui_unlock();
}

void octo_assistant_ui_catalog(const octo_agent_project_t *projects, unsigned project_count,
                               const octo_agent_session_t *sessions, unsigned session_count, const char *note)
{
    ui_lock();
    s_catalog_loaded = true;
    s_project_count = project_count <= OCTO_AGENT_PROJECT_MAX ? project_count : OCTO_AGENT_PROJECT_MAX;
    s_session_count = session_count <= OCTO_AGENT_SESSION_MAX ? session_count : OCTO_AGENT_SESSION_MAX;
    for (unsigned i = 0; i < s_project_count; ++i) s_projects[i] = projects[i];
    for (unsigned i = 0; i < s_session_count; ++i) s_sessions[i] = sessions[i];
    target_refresh();
    if (note != NULL) {
        log_append("[目录] ", note);
    }
    char line[96];
    snprintf(line, sizeof(line), "%u 项目 / %u 会话可提问", s_project_count, s_session_count);
    set_status(line);
    ui_unlock();
}

void octo_assistant_ui_project_done(const char *session_id)
{
    ui_lock();
    log_append("[项目] ", session_id != NULL && session_id[0] ? "已派发，进入会话" : "已派发");
    lv_label_set_text(s_queue_label, "已派发");
    ui_unlock();
}

void octo_assistant_ui_project_failed(const char *detail)
{
    ui_lock();
    log_append("[项目] ", detail != NULL ? detail : "提交失败");
    lv_label_set_text(s_queue_label, "提交失败");
    ui_unlock();
}

void octo_assistant_ui_queue_state(const char *state, const char *reason, const char *result)
{
    ui_lock();
    char line[224];
    snprintf(line, sizeof(line), "队列：%s%s%s%s%s",
             state != NULL ? state : "未知",
             reason != NULL && reason[0] ? " · " : "",
             reason != NULL && reason[0] ? reason : "",
             result != NULL && result[0] ? "\n结果: " : "",
             result != NULL && result[0] ? result : "");
    lv_label_set_text(s_queue_label, line);
    ui_unlock();
}
