#include "octo_assistant_ui.h"

#include <stdio.h>
#include <string.h>

#include "octo_keys.h"

#include "bsp/esp-bsp.h"
#include "esp_log.h"
#include "octo_audio.h"
#include "octo_speech.h"
#include "octo_bgm.h"
#include "octo_theme.h"

LV_FONT_DECLARE(lv_font_octo_ui_22);

static const char *TAG = "octo_assistant";

typedef enum {
    A_READY,
    A_RECORDING,
    A_UPLOADING,
    A_RECOGNIZING,
    A_PROCESSING,
    A_REPLY,
    A_CONFIRMING,
    A_EXECUTING,
    A_FAILED,
} assistant_phase_t;

static const char *const PHASE_TEXT[] = {
    "待命", "正在录音", "正在上传", "已收到 · 正在识别", "已识别 · 正在处理",
    "已完成", "需要你确认", "正在提交", "没有完成",
};

static lv_obj_t *s_entry, *s_panel, *s_back, *s_title, *s_phase, *s_phase_dot, *s_phase_label;
static lv_obj_t *s_focus, *s_headline, *s_support, *s_note;
static lv_obj_t *s_progress, *s_elapsed, *s_record_cap;
static lv_obj_t *s_context, *s_context_label, *s_transcript_box, *s_transcript;
static lv_obj_t *s_processing;
static lv_obj_t *s_reply_area, *s_reply_box, *s_reply, *s_scroll_cue;
static lv_obj_t *s_decision, *s_confirm_question, *s_confirm_target, *s_confirm_note;
static lv_obj_t *s_confirm_yes, *s_confirm_no, *s_mic, *s_cancel;
static assistant_phase_t s_phase_id;
static bool s_open;
static bool s_round_cancelled;
static int s_confirm_choice = 1;
static uint32_t s_phase_tick, s_record_tick;
static oac_status_t s_status;
static char s_confirm_target_text[256];

static void hidden(lv_obj_t *object, bool hide)
{
    if (hide) lv_obj_add_flag(object, LV_OBJ_FLAG_HIDDEN);
    else lv_obj_clear_flag(object, LV_OBJ_FLAG_HIDDEN);
}

static void copy_text(char *dest, size_t dest_sz, const char *src)
{
    if (dest == NULL || dest_sz == 0) return;
    if (src == NULL) {
        dest[0] = 0;
        return;
    }
    size_t length = strlen(src);
    if (length >= dest_sz) length = dest_sz - 1;
    memcpy(dest, src, length);
    dest[length] = 0;
}

static lv_obj_t *text(lv_obj_t *parent, const char *value)
{
    lv_obj_t *label = lv_label_create(parent);
    lv_obj_set_style_text_font(label, &lv_font_octo_ui_22, LV_PART_MAIN);
    lv_label_set_text(label, value);
    return label;
}

static void clear_chrome(lv_obj_t *object)
{
    lv_obj_set_style_pad_all(object, 0, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(object, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(object, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(object, 0, LV_PART_MAIN);
    lv_obj_clear_flag(object, LV_OBJ_FLAG_SCROLLABLE);
}

static lv_obj_t *box(lv_obj_t *parent, lv_coord_t x, lv_coord_t y, lv_coord_t w, lv_coord_t h)
{
    lv_obj_t *object = lv_obj_create(parent);
    lv_obj_set_pos(object, x, y);
    lv_obj_set_size(object, w, h);
    clear_chrome(object);
    return object;
}

static void place_button(lv_obj_t *object, lv_coord_t x, lv_coord_t y, lv_coord_t w, lv_coord_t h)
{
    lv_obj_set_pos(object, x, y);
    lv_obj_set_size(object, w, h);
    lv_obj_t *caption = lv_obj_get_child(object, 0);
    if (caption != NULL) {
        lv_obj_set_width(caption, w - 24);
        lv_obj_center(caption);
    }
}

static lv_obj_t *button(lv_obj_t *parent, const char *label, lv_coord_t x, lv_coord_t y, lv_coord_t w, lv_coord_t h,
                        lv_event_cb_t callback, void *user_data)
{
    lv_obj_t *object = lv_button_create(parent);
    place_button(object, x, y, w, h);
    lv_obj_add_event_cb(object, callback, LV_EVENT_CLICKED, user_data);
    lv_obj_t *caption = text(object, label);
    lv_obj_clear_flag(caption, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_width(caption, w - 24);
    lv_obj_set_style_text_align(caption, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(caption, LV_LABEL_LONG_DOT);
    lv_obj_center(caption);
    return object;
}

static void button_text(lv_obj_t *object, const char *label)
{
    lv_label_set_text(lv_obj_get_child(object, 0), label);
}

static void pill(lv_obj_t *object)
{
    lv_coord_t height = lv_obj_get_height(object);
    lv_obj_set_style_radius(object, height > 0 ? height / 2 : 36, LV_PART_MAIN);
}

static void style_primary(lv_obj_t *object, uint32_t fill, uint32_t ink)
{
    pill(object);
    lv_obj_set_style_bg_color(object, lv_color_hex(fill), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(object, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_width(object, 1, LV_PART_MAIN);
    lv_obj_set_style_border_color(object, lv_color_hex(fill), LV_PART_MAIN);
    lv_obj_set_style_shadow_width(object, 0, LV_PART_MAIN);
    lv_obj_set_style_text_color(lv_obj_get_child(object, 0), lv_color_hex(ink), LV_PART_MAIN);
}

static void style_secondary(lv_obj_t *object)
{
    const octo_theme_t *theme = octo_theme();
    pill(object);
    lv_obj_set_style_bg_opa(object, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_bg_color(object, lv_color_hex(theme->card2), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(object, LV_OPA_COVER, LV_PART_MAIN | LV_STATE_PRESSED);
    lv_obj_set_style_border_width(object, 1, LV_PART_MAIN);
    lv_obj_set_style_border_color(object, lv_color_hex(theme->line), LV_PART_MAIN);
    lv_obj_set_style_shadow_width(object, 0, LV_PART_MAIN);
    lv_obj_set_style_text_color(lv_obj_get_child(object, 0), lv_color_hex(theme->text), LV_PART_MAIN);
}

static void style_ghost(lv_obj_t *object)
{
    const octo_theme_t *theme = octo_theme();
    pill(object);
    lv_obj_set_style_bg_opa(object, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_bg_color(object, lv_color_hex(theme->card), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(object, LV_OPA_COVER, LV_PART_MAIN | LV_STATE_PRESSED);
    lv_obj_set_style_border_width(object, 0, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(object, 0, LV_PART_MAIN);
    lv_obj_set_style_text_color(lv_obj_get_child(object, 0), lv_color_hex(theme->text), LV_PART_MAIN);
}

static void style_card(lv_obj_t *object)
{
    const octo_theme_t *theme = octo_theme();
    lv_obj_set_style_radius(object, theme->radius, LV_PART_MAIN);
    lv_obj_set_style_bg_color(object, lv_color_hex(theme->card), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(object, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_color(object, lv_color_hex(theme->line), LV_PART_MAIN);
    lv_obj_set_style_border_width(object, 1, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(object, 0, LV_PART_MAIN);
}

static const char *refusal(void)
{
    if (s_status.received && !s_status.supported) return "当前网关不支持语音助手。";
    if (s_status.received && !s_status.stt_configured) return "语音识别服务未配置，请在电脑端设置。";
    if (s_status.received && !s_status.voice_input) return "此设备没有语音输入权限。";
    return NULL;
}

static bool can_cancel_round(void)
{
    return s_phase_id == A_RECORDING || s_phase_id == A_UPLOADING || s_phase_id == A_RECOGNIZING
        || s_phase_id == A_PROCESSING || s_phase_id == A_CONFIRMING;
}

static bool awaiting_gateway(void)
{
    return s_phase_id == A_UPLOADING || s_phase_id == A_RECOGNIZING || s_phase_id == A_PROCESSING
        || s_phase_id == A_EXECUTING;
}

static void update_scroll_cue(void)
{
    if (s_scroll_cue == NULL || s_reply_box == NULL) return;
    if (s_phase_id != A_REPLY) {
        hidden(s_scroll_cue, true);
        return;
    }
    lv_obj_update_layout(s_reply_box);
    const int32_t remain = lv_obj_get_scroll_bottom(s_reply_box);
    const int32_t top = lv_obj_get_scroll_top(s_reply_box);
    const bool overflow = (remain + top) > 4;
    hidden(s_scroll_cue, !overflow || remain <= 4);
}

static void scroll_event(lv_event_t *event)
{
    (void)event;
    update_scroll_cue();
}

static void apply_layout(void)
{
    const char *blocked = s_phase_id == A_READY ? refusal() : NULL;
    const bool invitation = s_phase_id == A_READY && blocked == NULL;
    const bool unavailable = s_phase_id == A_READY && blocked != NULL;
    const bool recording = s_phase_id == A_RECORDING;
    const bool upload = s_phase_id == A_UPLOADING;
    const bool recognize = s_phase_id == A_RECOGNIZING;
    const bool processing = s_phase_id == A_PROCESSING;
    const bool reply = s_phase_id == A_REPLY;
    const bool confirm = s_phase_id == A_CONFIRMING;
    const bool executing = s_phase_id == A_EXECUTING;
    const bool failed = s_phase_id == A_FAILED;
    const bool focus = invitation || unavailable || recording || upload || recognize || failed || executing;
    const bool note = (invitation && (s_round_cancelled || !s_status.received)) || executing;
    const bool context = processing || reply || confirm;
    const bool mic = recording || invitation || reply || failed;
    const bool cancel = recording || upload || recognize || processing;

    hidden(s_focus, !focus);
    hidden(s_note, !note);
    hidden(s_progress, !recording);
    hidden(s_elapsed, !recording);
    hidden(s_record_cap, !recording);
    hidden(s_context, !context);
    hidden(s_processing, !processing);
    hidden(s_reply_area, !reply);
    hidden(s_decision, !confirm);
    hidden(s_confirm_yes, !confirm);
    hidden(s_confirm_no, !confirm);
    hidden(s_mic, !mic);
    hidden(s_cancel, !cancel);
    if (!reply) hidden(s_scroll_cue, true);

    if (recording) lv_obj_set_y(s_focus, 248);
    else if (upload || recognize) lv_obj_set_y(s_focus, 276);
    else lv_obj_set_y(s_focus, 259);

    if (recording) place_button(s_cancel, 828, 600, 144, 72);
    else if (cancel) place_button(s_cancel, 552, 600, 176, 72);

    if (reply) update_scroll_cue();
}

/* 皮肤可能在设置页切换，每次打开和阶段变化都按当前主题重设颜色。 */
static void restyle(void)
{
    const octo_theme_t *theme = octo_theme();
    const bool failed = s_phase_id == A_FAILED;
    lv_obj_set_style_bg_color(s_panel, lv_color_hex(theme->bg), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_panel, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_panel, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_panel, 0, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_title, lv_color_hex(theme->text), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_phase_label, lv_color_hex(failed ? theme->red : theme->accent), LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_phase_dot, lv_color_hex(failed ? theme->red : theme->accent), LV_PART_MAIN);
    lv_obj_set_style_radius(s_phase_dot, LV_RADIUS_CIRCLE, LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_phase_dot, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_headline, lv_color_hex(theme->ink), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_support, lv_color_hex(failed ? theme->red : theme->muted), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_note, lv_color_hex(s_round_cancelled ? theme->text : theme->muted), LV_PART_MAIN);
    if (s_phase_id == A_EXECUTING) {
        lv_obj_set_style_text_color(s_support, lv_color_hex(theme->text), LV_PART_MAIN);
        lv_obj_set_style_text_color(s_note, lv_color_hex(theme->muted), LV_PART_MAIN);
    }
    lv_obj_set_style_border_color(s_context, lv_color_hex(theme->line), LV_PART_MAIN);
    lv_obj_set_style_border_width(s_context, 0, LV_PART_MAIN);
    lv_obj_set_style_border_side(s_context, LV_BORDER_SIDE_BOTTOM, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_context, 1, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_context_label, lv_color_hex(theme->muted), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_transcript, lv_color_hex(theme->text), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_processing, lv_color_hex(theme->muted), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_reply_box, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_reply_box, 0, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_reply, lv_color_hex(theme->ink), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_scroll_cue, lv_color_hex(theme->muted), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_confirm_question, lv_color_hex(theme->ink), LV_PART_MAIN);
    style_card(s_confirm_target);
    lv_obj_set_style_text_color(s_confirm_target, lv_color_hex(theme->text), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_confirm_note, lv_color_hex(theme->muted), LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_progress, lv_color_hex(theme->line), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_progress, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_progress, lv_color_hex(theme->red), LV_PART_INDICATOR);
    lv_obj_set_style_radius(s_progress, 3, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_elapsed, lv_color_hex(theme->text), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_record_cap, lv_color_hex(theme->muted), LV_PART_MAIN);
    style_ghost(s_back);
    style_primary(s_entry, theme->accent, theme->on_accent);
    style_primary(s_mic, s_phase_id == A_RECORDING ? theme->red : theme->accent, theme->on_accent);
    style_secondary(s_cancel);
    pill(s_confirm_yes);
    pill(s_confirm_no);
    lv_obj_set_style_bg_opa(s_confirm_yes, LV_OPA_TRANSP, LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_confirm_yes, lv_color_hex(theme->card), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_confirm_yes, LV_OPA_COVER, LV_PART_MAIN | LV_STATE_PRESSED);
    lv_obj_set_style_border_width(s_confirm_yes, s_confirm_choice == 0 ? 3 : 1, LV_PART_MAIN);
    lv_obj_set_style_border_color(s_confirm_yes, lv_color_hex(s_confirm_choice == 0 ? theme->accent : theme->on_accent_soft), LV_PART_MAIN);
    lv_obj_set_style_text_color(lv_obj_get_child(s_confirm_yes, 0), lv_color_hex(theme->accent), LV_PART_MAIN);
    lv_obj_set_style_bg_color(s_confirm_no, lv_color_hex(theme->ink), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_confirm_no, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_confirm_no, s_confirm_choice == 1 ? 3 : 1, LV_PART_MAIN);
    lv_obj_set_style_border_color(s_confirm_no, lv_color_hex(s_confirm_choice == 1 ? theme->accent : theme->ink), LV_PART_MAIN);
    lv_obj_set_style_text_color(lv_obj_get_child(s_confirm_no, 0), lv_color_hex(theme->on_accent), LV_PART_MAIN);
}

static void apply_confirm_text(const char *text)
{
    char question[256] = {0};
    char target[256] = {0};
    char note[256] = {0};
    s_confirm_target_text[0] = 0;
    if (text == NULL || text[0] == 0) {
        copy_text(note, sizeof(note), "只有点按确认才会修改事项。");
    } else {
        const char *line = text;
        const char *newline = strchr(line, '\n');
        if (newline == NULL) {
            copy_text(question, sizeof(question), line);
            copy_text(note, sizeof(note), "只有点按确认才会修改事项。");
        } else {
            size_t length = (size_t)(newline - line);
            if (length >= sizeof(question)) length = sizeof(question) - 1;
            memcpy(question, line, length);
            question[length] = 0;
            line = newline + 1;
            newline = strchr(line, '\n');
            if (newline == NULL) {
                if (strstr(line, "「") != NULL || strstr(line, "」") != NULL) {
                    copy_text(target, sizeof(target), line);
                    copy_text(note, sizeof(note), "只有点按确认才会修改事项。");
                } else {
                    copy_text(note, sizeof(note), line);
                }
            } else {
                length = (size_t)(newline - line);
                if (length >= sizeof(target)) length = sizeof(target) - 1;
                memcpy(target, line, length);
                target[length] = 0;
                copy_text(note, sizeof(note), newline + 1);
            }
        }
    }
    copy_text(s_confirm_target_text, sizeof(s_confirm_target_text), target);
    lv_label_set_text(s_confirm_question, question);
    lv_label_set_text(s_confirm_target, target);
    lv_label_set_text(s_confirm_note, note[0] ? note : "只有点按确认才会修改事项。");
    hidden(s_confirm_target, target[0] == 0);
}

static void set_phase(assistant_phase_t phase, const char *detail)
{
    s_phase_id = phase;
    s_phase_tick = lv_tick_get();
    lv_label_set_text(s_phase_label, PHASE_TEXT[phase]);
    if (phase == A_RECORDING) button_text(s_mic, "说完了，发送");
    else if (phase == A_FAILED) button_text(s_mic, "再说一次");
    else if (phase == A_REPLY) button_text(s_mic, "继续提问");
    else button_text(s_mic, "开始说话");

    const char *blocked = refusal();
    if (phase == A_READY && blocked != NULL) {
        lv_label_set_text(s_headline, "暂时无法使用语音");
        lv_label_set_text(s_support, blocked);
    } else if (phase == A_READY) {
        lv_label_set_text(s_headline, "想了解哪项任务？");
        lv_label_set_text(s_support, "查看任务进展与未读事项。");
        if (s_round_cancelled) lv_label_set_text(s_note, "已取消，本轮不会继续处理。");
        else lv_label_set_text(s_note, "正在确认语音服务状态，也可以直接尝试。");
    } else if (phase == A_RECORDING) {
        lv_label_set_text(s_headline, "正在听……");
        lv_label_set_text(s_support, "说完后，点下方发送。");
    } else if (phase == A_UPLOADING) {
        lv_label_set_text(s_headline, "正在上传录音");
        lv_label_set_text(s_support, "请稍候，可以取消本轮。");
    } else if (phase == A_RECOGNIZING) {
        lv_label_set_text(s_headline, "正在识别你的话");
        lv_label_set_text(s_support, "请稍候，可以取消本轮。");
    } else if (phase == A_PROCESSING) {
        lv_label_set_text(s_processing, "正在等待网关回复。");
    } else if (phase == A_EXECUTING) {
        lv_label_set_text(s_headline, "正在提交修改。");
        lv_label_set_text(s_support, s_confirm_target_text[0] ? s_confirm_target_text : "");
        lv_label_set_text(s_note, "返回只会关闭此页面，不会撤销已提交的操作。");
    } else if (phase == A_FAILED) {
        lv_label_set_text(s_headline, "这次没有完成");
        lv_label_set_text(s_support, detail != NULL && detail[0] ? detail : "没有完成，请重试。");
    }

    apply_layout();
    restyle();
    ESP_LOGI(TAG, "phase=%s", PHASE_TEXT[phase]);
}

static void close_panel(bool restore_host)
{
    if (!s_open) return;
    if (octo_audio_is_recording()) octo_audio_cancel();
    /* 提交已发出后返回只关页面，不再发送 assistant.cancel。 */
    if (can_cancel_round()) octo_network_assistant_cancel();
    s_open = false;
    hidden(s_panel, true);
    if (restore_host) octo_ui_assistant_closed();
}

void octo_assistant_ui_open(void)
{
    if (s_panel == NULL || s_open) return;
    s_open = true;
    s_round_cancelled = false;
    memset(&s_status, 0, sizeof(s_status));
    s_confirm_target_text[0] = 0;
    octo_bgm_on_foreground(false);
    hidden(s_entry, true);
    hidden(s_panel, false);
    lv_obj_move_foreground(s_panel);
    lv_label_set_text(s_transcript, "");
    lv_label_set_text(s_reply, "");
    lv_obj_scroll_to_y(s_reply_box, 0, LV_ANIM_OFF);
    octo_network_assistant_new_conversation();
    octo_network_assistant_request_status();
    set_phase(A_READY, NULL);
}

static void entry_event(lv_event_t *event)
{
    (void)event;
    octo_assistant_ui_open();
}

static void back_event(lv_event_t *event)
{
    (void)event;
    close_panel(true);
}

static void mic_event(lv_event_t *event)
{
    (void)event;
    if (s_phase_id == A_RECORDING) {
        octo_audio_stop();
        set_phase(A_UPLOADING, NULL);
        return;
    }
    const char *blocked = refusal();
    if (blocked != NULL) {
        set_phase(A_READY, NULL);
        return;
    }
    octo_speech_cancel();
    if (octo_audio_start_assistant() != ESP_OK) {
        set_phase(A_FAILED, "麦克风暂时不可用，请稍后重试。");
        return;
    }
    s_round_cancelled = false;
    s_record_tick = lv_tick_get();
    lv_bar_set_value(s_progress, 0, LV_ANIM_OFF);
    lv_label_set_text(s_elapsed, "0.0 秒");
    lv_label_set_text(s_transcript, "");
    /* 新一轮开始即清掉上一轮回复，避免本轮失败时仍显示旧答案；追问上下文由网关按 conversation_id 保留。 */
    lv_label_set_text(s_reply, "");
    lv_obj_scroll_to_y(s_reply_box, 0, LV_ANIM_OFF);
    set_phase(A_RECORDING, NULL);
}

static void cancel_event(lv_event_t *event)
{
    (void)event;
    if (octo_audio_is_recording()) octo_audio_cancel();
    else octo_network_assistant_cancel();
    s_round_cancelled = true;
    set_phase(A_READY, NULL);
}

static void confirm_event(lv_event_t *event)
{
    const bool accept = lv_event_get_user_data(event) != NULL;
    octo_network_assistant_confirm(accept);
    set_phase(A_EXECUTING, NULL);
}

static void tick(lv_timer_t *timer)
{
    (void)timer;
    if (!s_open) return;
    const uint32_t now = lv_tick_get();
    if (s_phase_id == A_RECORDING) {
        uint32_t elapsed = now - s_record_tick;
        if (elapsed > OCTO_AUDIO_MAX_DURATION_MS) elapsed = OCTO_AUDIO_MAX_DURATION_MS;
        lv_bar_set_value(s_progress, (int32_t)elapsed, LV_ANIM_OFF);
        lv_label_set_text_fmt(s_elapsed, "%lu.%lu 秒", (unsigned long)(elapsed / 1000), (unsigned long)(elapsed % 1000 / 100));
        /* 录满 15 秒由音频任务自动停止，界面随之进入上传。 */
        if (elapsed > 300 && !octo_audio_is_recording()) set_phase(A_UPLOADING, NULL);
    } else if (awaiting_gateway() && now - s_phase_tick > 45000) {
        if (s_phase_id != A_EXECUTING) octo_network_assistant_cancel();
        set_phase(A_FAILED, "等待网关结果超时，请重试。");
    } else if (s_phase_id == A_REPLY) {
        update_scroll_cue();
    }
}

void octo_assistant_ui_event(const oac_event_t *event, const oac_status_t *status)
{
    if (event == NULL || status == NULL || s_panel == NULL || !bsp_display_lock(1000)) return;
    s_status = *status;
    if (s_open) {
        switch (event->kind) {
        case OAC_EVENT_STATUS:
            if (s_phase_id == A_READY) set_phase(A_READY, NULL);
            break;
        case OAC_EVENT_ACCEPTED:
            set_phase(A_RECOGNIZING, NULL);
            break;
        case OAC_EVENT_RECOGNIZED:
            lv_label_set_text(s_transcript, event->text);
            set_phase(A_PROCESSING, NULL);
            break;
        case OAC_EVENT_REPLY:
        case OAC_EVENT_ACTION_RESULT:
            lv_label_set_text(s_reply, event->text[0] ? event->text : "网关返回了空回复。");
            octo_speech_on_reply();
            lv_obj_scroll_to_y(s_reply_box, 0, LV_ANIM_OFF);
            set_phase(A_REPLY, NULL);
            break;
        case OAC_EVENT_CONFIRM:
            apply_confirm_text(event->text);
            button_text(s_confirm_yes, event->options[0][0] ? event->options[0] : "确认");
            button_text(s_confirm_no, event->options[1][0] ? event->options[1] : "取消");
            s_confirm_choice = 1;
            set_phase(A_CONFIRMING, NULL);
            break;
        case OAC_EVENT_UNCONFIGURED:
            set_phase(A_READY, NULL);
            break;
        case OAC_EVENT_FAILED:
            set_phase(A_FAILED, event->text[0] ? event->text : "没有完成，请重试。");
            break;
        case OAC_EVENT_CANCELLED:
            if (can_cancel_round()) {
                s_round_cancelled = true;
                set_phase(A_READY, NULL);
            }
            break;
        default:
            break;
        }
    }
    bsp_display_unlock();
}

void octo_assistant_ui_set_root(bool root_view)
{
    if (s_entry == NULL) return;
    if (!root_view) close_panel(false);
    hidden(s_entry, !root_view || s_open);
    if (root_view && !s_open) lv_obj_move_foreground(s_entry);
}

bool octo_assistant_ui_is_open(void)
{
    return s_open;
}

bool octo_assistant_ui_key(const octo_key_event_t *event)
{
    if (!s_open || event == NULL) {
        return false;
    }
    if (event->id == OCTO_KEY_VOL_UP || event->id == OCTO_KEY_VOL_DOWN || event->id == OCTO_KEY_PLAY) {
        return false;
    }
    if (s_phase_id == A_CONFIRMING) {
        if (event->id == OCTO_KEY_LEFT || event->id == OCTO_KEY_RIGHT) {
            s_confirm_choice = event->id == OCTO_KEY_LEFT ? 0 : 1;
            restyle();
            return true;
        }
        if (event->id == OCTO_KEY_ENTER) {
            octo_network_assistant_confirm(s_confirm_choice == 0);
            set_phase(A_EXECUTING, NULL);
            return true;
        }
        if (event->id == OCTO_KEY_ESC) {
            cancel_event(NULL);
            return true;
        }
        return true;
    }
    if (s_phase_id == A_REPLY) {
        if (event->id == OCTO_KEY_UP || event->id == OCTO_KEY_PAGE_UP) {
            lv_obj_scroll_by(s_reply_box, 0, event->id == OCTO_KEY_PAGE_UP ? 160 : 80, LV_ANIM_ON);
            update_scroll_cue();
            return true;
        }
        if (event->id == OCTO_KEY_DOWN || event->id == OCTO_KEY_PAGE_DOWN) {
            lv_obj_scroll_by(s_reply_box, 0, event->id == OCTO_KEY_PAGE_DOWN ? -160 : -80, LV_ANIM_ON);
            update_scroll_cue();
            return true;
        }
    }
    if (event->id == OCTO_KEY_ESC) {
        if (s_phase_id == A_EXECUTING) {
            close_panel(true);
        } else if (can_cancel_round()) {
            cancel_event(NULL);
        } else {
            close_panel(true);
        }
        return true;
    }
    if (event->id == OCTO_KEY_ENTER || event->id == OCTO_KEY_SPACE) {
        if (s_phase_id == A_READY || s_phase_id == A_RECORDING || s_phase_id == A_REPLY || s_phase_id == A_FAILED) {
            if (s_phase_id != A_READY || refusal() == NULL) mic_event(NULL);
        }
        return true;
    }
    return true;
}

void octo_assistant_ui_create(lv_obj_t *screen)
{
    /* 入口停在底栏三点导航上方，尺寸对齐 Demo 的 200×64。 */
    s_entry = button(screen, "语音助手", 1280 - 40 - 200, 580, 200, 64, entry_event, NULL);

    s_panel = box(screen, 0, 0, 1280, 720);
    lv_obj_set_style_bg_opa(s_panel, LV_OPA_COVER, LV_PART_MAIN);

    s_back = button(s_panel, "返回", 40, 28, 132, 64, back_event, NULL);
    s_title = text(s_panel, "语音助手");
    lv_obj_set_pos(s_title, 400, 36);
    lv_obj_set_width(s_title, 480);
    lv_obj_set_style_text_align(s_title, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);

    s_phase = box(s_panel, 800, 36, 432, 48);
    lv_obj_set_flex_flow(s_phase, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(s_phase, LV_FLEX_ALIGN_END, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_column(s_phase, 10, LV_PART_MAIN);
    s_phase_dot = lv_obj_create(s_phase);
    lv_obj_set_size(s_phase_dot, 6, 6);
    lv_obj_clear_flag(s_phase_dot, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_set_style_border_width(s_phase_dot, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_all(s_phase_dot, 0, LV_PART_MAIN);
    s_phase_label = text(s_phase, PHASE_TEXT[A_READY]);

    s_focus = box(s_panel, 160, 259, 960, 280);
    lv_obj_set_flex_flow(s_focus, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_focus, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(s_focus, 16, LV_PART_MAIN);
    s_headline = text(s_focus, "");
    lv_obj_set_width(s_headline, 960);
    lv_obj_set_style_text_align(s_headline, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(s_headline, LV_LABEL_LONG_WRAP);
    s_support = text(s_focus, "");
    lv_obj_set_width(s_support, 960);
    lv_obj_set_style_text_align(s_support, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(s_support, LV_LABEL_LONG_WRAP);
    s_note = text(s_focus, "");
    lv_obj_set_width(s_note, 960);
    lv_obj_set_style_text_align(s_note, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(s_note, LV_LABEL_LONG_WRAP);

    s_progress = lv_bar_create(s_panel);
    lv_obj_set_pos(s_progress, 464, 407);
    lv_obj_set_size(s_progress, 352, 3);
    lv_bar_set_range(s_progress, 0, OCTO_AUDIO_MAX_DURATION_MS);
    s_elapsed = text(s_panel, "0.0 秒");
    lv_obj_set_pos(s_elapsed, 464, 425);
    s_record_cap = text(s_panel, "最长 15 秒");
    lv_obj_set_pos(s_record_cap, 640, 425);
    lv_obj_set_width(s_record_cap, 176);
    lv_obj_set_style_text_align(s_record_cap, LV_TEXT_ALIGN_RIGHT, LV_PART_MAIN);

    s_context = box(s_panel, 176, 141, 928, 121);
    lv_obj_set_flex_flow(s_context, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_context, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
    lv_obj_set_style_pad_row(s_context, 10, LV_PART_MAIN);
    s_context_label = text(s_context, "你说");
    s_transcript_box = lv_obj_create(s_context);
    lv_obj_set_size(s_transcript_box, 928, 68);
    clear_chrome(s_transcript_box);
    lv_obj_set_scroll_dir(s_transcript_box, LV_DIR_VER);
    lv_obj_add_flag(s_transcript_box, LV_OBJ_FLAG_SCROLLABLE);
    s_transcript = text(s_transcript_box, "");
    lv_obj_set_width(s_transcript, 908);
    lv_label_set_long_mode(s_transcript, LV_LABEL_LONG_WRAP);

    s_processing = text(s_panel, "正在等待网关回复。");
    lv_obj_set_pos(s_processing, 176, 373);
    lv_obj_set_width(s_processing, 928);
    lv_obj_set_style_text_align(s_processing, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);

    s_reply_area = box(s_panel, 176, 299, 928, 248);
    s_reply_box = lv_obj_create(s_reply_area);
    lv_obj_set_pos(s_reply_box, 0, 0);
    lv_obj_set_size(s_reply_box, 928, 248);
    lv_obj_set_style_pad_all(s_reply_box, 0, LV_PART_MAIN);
    lv_obj_set_style_pad_right(s_reply_box, 18, LV_PART_MAIN);
    lv_obj_set_scroll_dir(s_reply_box, LV_DIR_VER);
    lv_obj_add_event_cb(s_reply_box, scroll_event, LV_EVENT_SCROLL, NULL);
    s_reply = text(s_reply_box, "");
    lv_obj_set_width(s_reply, 892);
    lv_label_set_long_mode(s_reply, LV_LABEL_LONG_WRAP);
    lv_obj_set_style_text_line_space(s_reply, 10, LV_PART_MAIN);
    s_scroll_cue = text(s_panel, "向上滑动，查看完整回复");
    lv_obj_set_pos(s_scroll_cue, 176, 554);
    lv_obj_set_width(s_scroll_cue, 928);
    lv_obj_set_style_text_align(s_scroll_cue, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);

    s_decision = box(s_panel, 240, 302, 800, 270);
    lv_obj_set_flex_flow(s_decision, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_flex_align(s_decision, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(s_decision, 22, LV_PART_MAIN);
    s_confirm_question = text(s_decision, "");
    lv_obj_set_width(s_confirm_question, 800);
    lv_obj_set_style_text_align(s_confirm_question, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(s_confirm_question, LV_LABEL_LONG_WRAP);
    s_confirm_target = text(s_decision, "");
    lv_obj_set_width(s_confirm_target, 752);
    lv_obj_set_style_pad_ver(s_confirm_target, 20, LV_PART_MAIN);
    lv_obj_set_style_pad_hor(s_confirm_target, 24, LV_PART_MAIN);
    lv_obj_set_style_text_align(s_confirm_target, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(s_confirm_target, LV_LABEL_LONG_WRAP);
    s_confirm_note = text(s_decision, "");
    lv_obj_set_width(s_confirm_note, 800);
    lv_obj_set_style_text_align(s_confirm_note, LV_TEXT_ALIGN_CENTER, LV_PART_MAIN);
    lv_label_set_long_mode(s_confirm_note, LV_LABEL_LONG_WRAP);

    s_confirm_yes = button(s_panel, "确认", 344, 600, 286, 72, confirm_event, (void *)1);
    s_confirm_no = button(s_panel, "取消", 650, 600, 286, 72, confirm_event, NULL);
    s_mic = button(s_panel, "开始说话", 476, 600, 328, 72, mic_event, NULL);
    s_cancel = button(s_panel, "取消", 552, 600, 176, 72, cancel_event, NULL);

    lv_timer_create(tick, 100, NULL);
    hidden(s_panel, true);
    set_phase(A_READY, NULL);
}
