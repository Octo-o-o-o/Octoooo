#include "octo_assistant_ui.h"
#include "octo_ui.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "octo_keys.h"

#include "bsp/esp-bsp.h"
#include "esp_log.h"
#include "esp_random.h"
#include "octo_assistant_client.h"
#include "octo_audio.h"
#include "octo_speech.h"
#include "octo_bgm.h"
#include "octo_theme.h"
#include "octo_design.h"
#include "octo_console.h"
#include "octo_brand.h"

LV_FONT_DECLARE(lv_font_octo_ui_22);
LV_FONT_DECLARE(lv_font_octo_ui_32);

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
    A_SUBMITTING,
    A_PROJECT_DONE,
    A_DRAFT,
} assistant_phase_t;

static const char *const PHASE_TEXT[] = {
    "待命", "正在录音", "正在上传", "已收到 · 正在识别", "已识别 · 正在处理",
    "已完成", "需要你确认", "正在提交", "没有完成", "正在发送", "项目已接收", "核对文字 · 尚未发送",
};

static lv_obj_t *s_entry, *s_panel, *s_back, *s_title, *s_phase, *s_phase_dot, *s_phase_label;
static lv_obj_t *s_brand_mark,*s_picker_brand,*s_picker_brand_title;
static lv_obj_t *s_attention_button;
static unsigned s_attention_count;
void octo_assistant_ui_attention(unsigned count){s_attention_count=count;}

static lv_obj_t *s_focus, *s_headline, *s_support, *s_note;
static lv_obj_t *s_progress, *s_elapsed, *s_record_cap;
static lv_obj_t *s_meter[13];
static int s_meter_level;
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
static uint32_t s_status_tick, s_check_tick;
static char s_status_error[160], s_catalog_error[160];
static const char *refusal(void);
static char s_confirm_target_text[256];

/* 项目提问：目标目录、选中项与 pending 请求（设备重启前保留在内存；断电按送达未知对待）。 */
static octo_agent_project_t s_projects[OCTO_AGENT_PROJECT_MAX];
static octo_agent_session_t s_sessions[OCTO_AGENT_SESSION_MAX];
static unsigned s_project_count, s_session_count;
static int s_target = -1;              /* -1 通用助手；0.. 项目；project_count.. 会话 */
static int s_picker_sel;
static bool s_picker_open;
static bool s_catalog_loaded;
static bool s_target_chosen;
static lv_obj_t *s_target_btn, *s_picker, *s_picker_list, *s_withdraw;
static char s_project_session[40];
static bool s_project_has_result, s_result_completed;
static lv_obj_t *s_listen, *s_stop_listen;
static void set_phase(assistant_phase_t phase, const char *detail);
static void stop_queue_poll(void);
static bool s_pending_live;
static lv_timer_t *s_queue_timer;
static lv_obj_t *s_draft, *s_draft_keyboard;
static octo_agent_project_t s_record_project;
static char s_record_session[40];
static bool can_cancel_round(void);
static lv_obj_t *s_task_surface,*s_page_heading,*s_target_meta,*s_draft_keys,*s_draft_again,*s_draft_continue,*s_draft_note,*s_discard;
static bool s_keyboard_visible=false,s_appending;
static void cancel_event(lv_event_t *event);
static int s_discard_action,s_picker_group;
static void discard_show(int action);
static void apply_layout(void);
static bool draft_can_send(void)
{
    const char *value=lv_textarea_get_text(s_draft);
    if(!value||strlen(value)>=OAC_TEXT_MAX)return false;
    while(*value==' '||*value=='\n'||*value=='\r'||*value=='\t')value++;
    return *value!=0;
}
static void draft_changed(lv_event_t *event)
{
    (void)event;
    if(s_phase_id!=A_DRAFT)return;
    if(draft_can_send()&&refusal()==NULL)lv_obj_remove_state(s_mic,LV_STATE_DISABLED);
    else lv_obj_add_state(s_mic,LV_STATE_DISABLED);
}
static const octo_theme_t *focus_theme(void){return octo_theme();}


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
    lv_obj_set_style_text_font(label, octo_design_font(0), LV_PART_MAIN);
    lv_label_set_text(label, value);
    lv_obj_set_style_text_color(label,lv_color_hex(octo_theme()->ink),0);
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
    octo_design_button(object,false);
    return object;
}

static void button_text(lv_obj_t *object, const char *label)
{
    lv_label_set_text(lv_obj_get_child(object, 0), label);
}
static void pill(lv_obj_t *object){lv_obj_set_style_radius(object,12,LV_PART_MAIN);}
static void style_primary(lv_obj_t *object,uint32_t fill,uint32_t ink){octo_design_button(object,true);lv_obj_set_style_bg_color(object,lv_color_hex(fill),0);lv_obj_set_style_text_color(lv_obj_get_child(object,0),lv_color_hex(ink),0);}
static void style_secondary(lv_obj_t *object){octo_design_button(object,false);}
static void style_ghost(lv_obj_t *object){octo_design_button(object,false);lv_obj_set_style_bg_opa(object,LV_OPA_TRANSP,0);lv_obj_set_style_border_width(object,0,0);}


static void style_card(lv_obj_t *object)
{
    const octo_theme_t *theme = focus_theme();
    lv_obj_set_style_radius(object, theme->radius, LV_PART_MAIN);
    lv_obj_set_style_bg_color(object, lv_color_hex(theme->card), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(object, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_color(object, lv_color_hex(theme->line), LV_PART_MAIN);
    lv_obj_set_style_border_width(object, 1, LV_PART_MAIN);
    lv_obj_set_style_shadow_width(object, 0, LV_PART_MAIN);
}

static const char *refusal(void)
{
    if (!s_status.received) return s_status_error[0] ? s_status_error : "正在检查网关连接与语音权限，请稍候。";
    if (lv_tick_get()-s_status_tick>30000) return "连接状态待确认，正在重新检查。";
    if (s_status.received && !s_status.supported) return "当前网关不支持语音助手。";
    if (s_status.received && !s_status.stt_configured) return "语音识别服务未配置，请在电脑端设置。";
    if (s_status.received && !s_status.voice_input) return "此设备没有语音输入权限。";
    if (s_target_chosen && s_target<0 && !s_status.assistant_query) return "此设备没有通用助手提问权限，请在电脑端检查授权。";
    if (!s_catalog_loaded) return s_catalog_error[0] ? s_catalog_error : "正在获取授权项目与会话，请稍候。";
    return NULL;
}

static unsigned target_total(void)
{
    return s_status.received && s_catalog_loaded && lv_tick_get()-s_status_tick<=30000 ? 1 + s_project_count + s_session_count : 0;
}

static const char *target_label(void)
{
    if (!s_target_chosen) return "选择接收方";
    if (s_target < 0) return "通用助手 ←→";
    if ((unsigned)s_target < s_project_count) return s_projects[s_target].name;
    const unsigned index = (unsigned)s_target - s_project_count;
    if (index < s_session_count) return s_sessions[index].title;
    return "通用助手 ←→";
}

/* 录音走的是助手音频还是 agent-input 转写：选中项目/会话目标时为转写。 */
bool octo_assistant_ui_project_round(void)
{
    /* Bind upload to the recipient captured when recording started. */
    return s_record_project.id[0] != '\0' || s_record_session[0] != '\0';
}

static bool picker_select(int index)
{
    if (octo_network_agent_pending()) { octo_network_agent_queue(); return false; }
    octo_speech_cancel();
    stop_queue_poll();
    lv_label_set_text(s_reply, "");
    const int total = (int)target_total();
    if (total <= 0) return false;
    if (index < 0) index = total - 1;
    if (index >= total) index = 0;
    s_target = index - 1;
    s_target_chosen = true;
    if (s_target < 0 || (unsigned)s_target < s_project_count) {
        s_project_session[0] = '\0';
    } else {
        copy_text(s_project_session, sizeof(s_project_session), s_sessions[s_target - (int)s_project_count].id);
    }
    lv_label_set_text(lv_obj_get_child(s_target_btn, 0), target_label());
    set_phase(A_READY, NULL);
    ESP_LOGI(TAG,"recipient selected index=%d chosen=%d",s_target,s_target_chosen);
    return true;
}

static void picker_row_event(lv_event_t *event)
{
    if (!picker_select((int)(intptr_t)lv_event_get_user_data(event))) return;
    s_picker_open = false;
    hidden(s_picker, true);
    hidden(s_target_btn, false);
    apply_layout();
}
static void picker_group_event(lv_event_t *event);
static void show_picker(void)
{
    octo_speech_cancel();
    if(s_picker_open){s_picker_open=false;hidden(s_picker,true);apply_layout();return;}
    const octo_theme_t *theme=focus_theme();
    lv_obj_set_style_bg_color(s_picker,lv_color_hex(theme->bg),0);
    lv_obj_clean(s_picker_list);
    const int total=(int)target_total();
    int rows=0;
    for(int i=0;i<total;i++){
        const bool general=i==0,project=i>0&&(unsigned)(i-1)<s_project_count;
        if((s_picker_group==0&&!general)||(s_picker_group==1&&!project)||(s_picker_group==2&&(general||project)))continue;
        char caption[200];
        if(general)snprintf(caption,sizeof(caption),"通用助手\n仅查询已授权信息");
        else if(project)snprintf(caption,sizeof(caption),"%s\n授权项目 · 版本 %.8s",s_projects[i-1].name,s_projects[i-1].revision);
        else snprintf(caption,sizeof(caption),"%s\n已绑定会话",s_sessions[i-1-s_project_count].title);
        lv_obj_t *row=button(s_picker_list,caption,0,rows*112,1200,100,picker_row_event,(void*)(intptr_t)i);
        style_secondary(row);
        lv_obj_t *label=lv_obj_get_child(row,0);lv_obj_set_style_text_align(label,LV_TEXT_ALIGN_LEFT,0);
        lv_label_set_long_mode(label,LV_LABEL_LONG_WRAP);lv_obj_set_width(label,1136);lv_obj_align(label,LV_ALIGN_LEFT_MID,24,0);
        if(s_target_chosen&&i==s_target+1)lv_obj_set_style_bg_color(row,lv_color_hex(theme->accent_soft),0);
        rows++;
    }
    if(!rows){const char *blocked=refusal();lv_obj_t *label=text(s_picker_list,blocked?blocked:"当前分类没有可用接收方");lv_obj_set_pos(label,24,40);lv_obj_set_style_text_color(label,lv_color_hex(theme->muted),0);}
    s_picker_sel=s_target+1;s_picker_open=true;hidden(s_picker,false);lv_obj_move_foreground(s_picker);octo_console_tree(s_picker);
    octo_ui_focus_navigation(false);
}
static void picker_group_event(lv_event_t *event){s_picker_group=(int)(intptr_t)lv_event_get_user_data(event);s_picker_open=false;show_picker();}


static void target_event(lv_event_t *event)
{
    (void)event;
    if (s_pending_live || s_phase_id == A_SUBMITTING || can_cancel_round()) return;
    show_picker();
}

static const char *queue_label(const char *state, const char *reason)
{
    if (state == NULL) return "状态未知";
    if (strcmp(state, "queued") == 0) return "已排队，等待原生轮次";
    if (strcmp(state, "dispatching") == 0) return "正在发送";
    if (strcmp(state, "delivered") == 0) return "原生已接收，正在等待结果";
    if (strcmp(state, "completed") == 0) return "原生轮次已结束";
    if (strcmp(state, "delivery_unknown") == 0) return "送达待核对 · 不会自动重发";
    if (strcmp(state, "cancelled") == 0) return "已撤回";
    if (strcmp(state, "expired") == 0) return "已过期，未发送";
    (void)reason;
    return "未完成";
}

static void queue_poll(lv_timer_t *timer)
{
    (void)timer;
    if (!s_open || s_phase_id != A_PROJECT_DONE) return;
    octo_network_agent_queue();
}

static void start_queue_poll(void)
{
    if (s_queue_timer == NULL) s_queue_timer = lv_timer_create(queue_poll, 2000, NULL);
    lv_timer_resume(s_queue_timer);
}

static void stop_queue_poll(void)
{
    if (s_queue_timer != NULL) lv_timer_pause(s_queue_timer);
}

static bool can_cancel_round(void)
{
    return s_phase_id == A_RECORDING || s_phase_id == A_UPLOADING || s_phase_id == A_RECOGNIZING
        || s_phase_id == A_PROCESSING || s_phase_id == A_CONFIRMING || s_phase_id == A_DRAFT;
}

static bool awaiting_gateway(void)
{
    return s_phase_id == A_UPLOADING || s_phase_id == A_RECOGNIZING || s_phase_id == A_PROCESSING
        || s_phase_id == A_EXECUTING;
}

static void update_scroll_cue(void)
{
    if (s_scroll_cue == NULL || s_reply_box == NULL) return;
    if (s_phase_id != A_REPLY && !(s_phase_id == A_PROJECT_DONE && s_project_has_result)) {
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
    lv_label_set_text(s_title,"Anyvia");
    lv_obj_set_style_text_font(s_title,&lv_font_octo_ui_32,0);
    const bool ready=s_phase_id==A_READY;
    const bool recording=s_phase_id==A_RECORDING;
    const bool draft=s_phase_id==A_DRAFT;
    const bool reply=s_phase_id==A_REPLY||(s_phase_id==A_PROJECT_DONE&&s_project_has_result);
    const bool confirm=s_phase_id==A_CONFIRMING;
    const bool progress=s_phase_id==A_UPLOADING||s_phase_id==A_RECOGNIZING||s_phase_id==A_PROCESSING;
    const bool done=s_phase_id==A_PROJECT_DONE;
    const bool failed=s_phase_id==A_FAILED;
    const bool sending=s_phase_id==A_EXECUTING||s_phase_id==A_SUBMITTING;
    hidden(s_task_surface,draft||reply||confirm||s_picker_open);
    hidden(s_focus,draft||reply||confirm||s_phase_id==A_PROCESSING||s_picker_open);
    hidden(s_page_heading,s_picker_open);
    const char *heading=ready?"语音":recording?"正在听":draft?"核对后发送":reply?"回复":confirm?"确认修改":failed?"本次没有完成":done?"请求状态":"正在处理";
    lv_label_set_text(s_page_heading,heading);
    hidden(s_brand_mark,ready||s_picker_open);
    hidden(s_title,ready||s_picker_open);
    hidden(s_back,s_picker_open);
    lv_obj_set_x(s_title,100);
    lv_obj_set_x(s_brand_mark,40);
    if(ready){
        lv_obj_set_pos(s_page_heading,168,36);
        place_button(s_back,288,24,120,64);
    }else{
        lv_obj_set_pos(s_page_heading,40,120);
        place_button(s_back,248,24,120,64);
    }
    hidden(s_draft,!draft);hidden(s_draft_keyboard,!draft||!s_keyboard_visible);
    hidden(s_draft_keys,!draft);hidden(s_draft_again,!draft);hidden(s_draft_continue,!draft);hidden(s_draft_note,!draft||s_keyboard_visible);
    button_text(s_draft_keys,s_keyboard_visible?"收起键盘":"显示键盘");
    hidden(s_note,!ready||s_status.received);
    hidden(s_progress,!recording);hidden(s_elapsed,!recording);hidden(s_record_cap,!recording);
    for(int i=0;i<13;i++)hidden(s_meter[i],!recording);
    hidden(s_context,!(reply||s_phase_id==A_PROCESSING));
    hidden(s_processing,s_phase_id!=A_PROCESSING);
    hidden(s_reply_area,!reply);hidden(s_decision,!confirm);
    hidden(s_confirm_yes,!confirm);hidden(s_confirm_no,!confirm);
    hidden(s_mic,!(ready||recording||draft||reply||failed||done)||sending);
    hidden(s_cancel,!(recording||draft||progress));
    hidden(s_withdraw,!done||s_result_completed);
    hidden(s_listen,!done||!s_result_completed);hidden(s_stop_listen,!done||!s_result_completed);
    hidden(s_target_btn,s_picker_open);
    if(ready){
        lv_obj_set_pos(s_task_surface,168,116);lv_obj_set_size(s_task_surface,1080,564);
        place_button(s_target_btn,200,148,1016,136);
        place_button(s_mic,872,340,344,80);
        lv_obj_set_pos(s_focus,200,320);lv_obj_set_size(s_focus,648,220);
        lv_obj_set_width(s_headline,624);lv_obj_set_width(s_support,624);lv_obj_set_width(s_note,624);
        if(octo_theme_console()&&s_target_chosen&&refusal()==NULL){
            place_button(s_target_btn,200,164,640,320);place_button(s_mic,872,284,344,80);hidden(s_focus,true);hidden(s_note,true);
        }
    }
    else{
        lv_obj_set_pos(s_task_surface,40,216);lv_obj_set_size(s_task_surface,1200,368);
        place_button(s_target_btn,40,184,1200,64);place_button(s_mic,896,616,344,72);
        lv_obj_set_pos(s_focus,72,310);lv_obj_set_size(s_focus,1136,248);
        lv_obj_set_width(s_headline,720);lv_obj_set_width(s_support,720);lv_obj_set_width(s_note,720);
    }
    lv_obj_t *target_label_obj=lv_obj_get_child(s_target_btn,0);
    lv_obj_set_style_text_align(target_label_obj,LV_TEXT_ALIGN_LEFT,0);
    lv_obj_set_width(target_label_obj,ready&&octo_theme_console()&&s_target_chosen&&refusal()==NULL?592:(ready?968:1144));lv_obj_align(target_label_obj,LV_ALIGN_TOP_LEFT,24,ready&&octo_theme_console()&&s_target_chosen&&refusal()==NULL?64:ready?16:10);
    lv_obj_set_style_text_font(target_label_obj,octo_design_font(1),0);
    char meta[128];
    if(!s_target_chosen)snprintf(meta,sizeof(meta),"通用助手、授权项目或已绑定会话");
    else if(s_target<0)snprintf(meta,sizeof(meta),"通用助手 · 查询已授权信息");
    else if((unsigned)s_target<s_project_count)snprintf(meta,sizeof(meta),"授权项目 · 版本 %.8s",s_projects[s_target].revision);
    else snprintf(meta,sizeof(meta),"已绑定会话");
    lv_label_set_text(s_target_meta,meta);hidden(s_target_meta,!ready);
    if(ready)lv_obj_set_pos(s_target_meta,24,octo_theme_console()&&s_target_chosen&&refusal()==NULL?136:72);
    place_button(s_cancel,40,616,184,72);
    if(draft){lv_obj_set_pos(s_draft,40,264);lv_obj_set_size(s_draft,1200,s_keyboard_visible?112:300);}
    if(refusal()!=NULL)lv_obj_add_state(s_draft_continue,LV_STATE_DISABLED);
    else lv_obj_remove_state(s_draft_continue,LV_STATE_DISABLED);
    if((draft&&!draft_can_send())||((ready||draft||failed||reply||done)&&refusal()!=NULL))lv_obj_add_state(s_mic,LV_STATE_DISABLED);
    else lv_obj_remove_state(s_mic,LV_STATE_DISABLED);
    if(!reply)hidden(s_scroll_cue,true);else update_scroll_cue();
    if(!ready){s_picker_open=false;hidden(s_picker,true);}
    if(s_open)octo_ui_focus_navigation(ready&&!s_picker_open);
    octo_console_tree(s_panel);
    /* The optional keyboard stays a quiet text action in either design style. */
    lv_obj_remove_state(s_draft_keys,LV_STATE_USER_1);
    style_ghost(s_draft_keys);
    lv_obj_set_style_outline_width(s_draft_keys,0,0);
}


/* 皮肤可能在设置页切换，每次打开和阶段变化都按当前主题重设颜色。 */
static void restyle(void)
{
    octo_brand_restyle(s_brand_mark);
    octo_brand_restyle(s_picker_brand);
    lv_label_set_text(s_picker_brand_title,"Anyvia");
    lv_obj_set_style_text_font(s_picker_brand_title,&lv_font_octo_ui_32,0);
    lv_label_set_text(s_title,"Anyvia");
    lv_obj_set_style_text_font(s_title,&lv_font_octo_ui_32,0);
    const octo_theme_t *theme = focus_theme();
    const bool failed = s_phase_id == A_FAILED;
    octo_design_surface(s_task_surface);
    lv_obj_set_style_text_color(s_page_heading,lv_color_hex(theme->ink),0);
    style_secondary(s_target_btn);lv_obj_set_style_text_color(s_target_meta,lv_color_hex(theme->muted),0);
    style_secondary(s_draft_again);style_secondary(s_draft_continue);
    style_ghost(s_draft_keys);lv_obj_set_style_outline_width(s_draft_keys,0,0);
    lv_obj_set_style_text_font(lv_obj_get_child(s_draft_keys,0),&lv_font_octo_ui_22,0);
    lv_obj_set_style_text_color(lv_obj_get_child(s_draft_keys,0),lv_color_hex(theme->muted),0);
    lv_obj_set_style_text_color(s_draft_note,lv_color_hex(theme->muted),0);
    lv_obj_set_style_bg_color(s_draft,lv_color_hex(theme->card),0);
    lv_obj_set_style_text_color(s_draft,lv_color_hex(theme->ink),0);
    lv_obj_set_style_border_color(s_draft,lv_color_hex(theme->line),0);
    lv_obj_set_style_text_font(s_draft,octo_design_font(1),0);
    lv_obj_set_style_bg_color(s_draft_keyboard,lv_color_hex(theme->bg),0);
    lv_obj_set_style_bg_color(s_draft_keyboard,lv_color_hex(theme->card2),LV_PART_ITEMS);
    lv_obj_set_style_bg_color(s_draft_keyboard,lv_color_hex(theme->accent_soft),LV_PART_ITEMS|LV_STATE_PRESSED);
    lv_obj_set_style_text_color(s_draft_keyboard,lv_color_hex(theme->ink),LV_PART_ITEMS);
    lv_obj_set_style_text_font(s_draft_keyboard,octo_design_font(0),LV_PART_ITEMS);
    octo_design_keyboard(s_draft_keyboard);
    lv_obj_set_style_text_font(s_support,octo_design_font(0),0);
    lv_obj_set_style_text_font(s_reply,octo_design_font(1),0);
    lv_obj_set_style_text_font(s_transcript,octo_design_font(0),0);
    lv_obj_set_style_bg_color(s_panel, lv_color_hex(theme->bg), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(s_panel, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_border_width(s_panel, 0, LV_PART_MAIN);
    lv_obj_set_style_radius(s_panel, 0, LV_PART_MAIN);
    lv_obj_set_style_text_color(s_title, lv_color_hex(theme->text), LV_PART_MAIN);
    lv_obj_set_style_text_color(s_picker_brand_title,lv_color_hex(theme->text),0);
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
    for (unsigned i=0; i<13; ++i) lv_obj_set_style_bg_color(s_meter[i], lv_color_hex(theme->accent), LV_PART_MAIN);
    style_secondary(s_back);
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
    if (phase != A_PROJECT_DONE) { s_project_has_result = false; s_result_completed = false; }
    if(phase==A_DRAFT&&s_phase_id!=A_DRAFT)s_keyboard_visible=false;
    s_phase_id = phase;
    s_phase_tick = lv_tick_get();
    lv_label_set_text(s_phase_label, PHASE_TEXT[phase]);
    if (phase == A_RECORDING) button_text(s_mic, "结束说话，核对文字");
    else if (phase == A_DRAFT) button_text(s_mic, "确认发送");
    else if (phase == A_FAILED && s_pending_live) button_text(s_mic, "核对原请求 / 重试");
    else if (phase == A_FAILED) button_text(s_mic, "再说一次");
    else if (phase == A_REPLY) button_text(s_mic, "继续提问");
    else if (phase == A_PROJECT_DONE) button_text(s_mic, "再问一句");
    else button_text(s_mic, "开始说话");
    if(phase==A_READY&&!s_target_chosen)button_text(s_mic,"选择接收方");

    const char *blocked = refusal();
    if (phase == A_READY && blocked != NULL) {
        lv_label_set_text(s_headline, "暂时无法使用语音");
        lv_label_set_text(s_support, blocked);
        lv_label_set_text(s_note,"确认连接、权限和接收方后即可开始。");
    } else if (phase == A_READY) {
        lv_label_set_text(s_headline, s_target_chosen?"说给这个接收方":"先选择接收方");
        lv_label_set_text(s_support, s_target_chosen ? "当前接收方已选定，转写后先核对文字。" : "先选择接收方，再开始说话。");
        if (s_round_cancelled) lv_label_set_text(s_note, "已取消，本轮不会继续处理。");
        else lv_label_set_text(s_note, s_project_count||s_session_count ? "接收方来自当前设备的授权目录。" : "授权目录已确认，当前没有项目或绑定会话。");
    } else if (phase == A_RECORDING) {
        lv_label_set_text(s_headline, "正在听……");
        lv_label_set_text(s_support, s_appending?"继续说话，原草稿会保留。":s_target >= 0 ? "结束后先核对文字，确认才派发。" : "仅查询已授权信息。");
    } else if (phase == A_DRAFT) {
        lv_label_set_text(s_draft_note,detail&&detail[0]?detail:"继续录音会保留原文，结束后再核对。");
    } else if (phase == A_UPLOADING) {
        lv_label_set_text(s_headline, "正在上传录音");
        lv_label_set_text(s_support, "请稍候，可以取消本轮。");
    } else if (phase == A_RECOGNIZING) {
        lv_label_set_text(s_headline, "正在识别你的话");
        lv_label_set_text(s_support, "请稍候，可以取消本轮。");
    } else if (phase == A_PROCESSING) {
        lv_label_set_text(s_processing, "正在等待网关回复。");
    } else if (phase == A_SUBMITTING) {
        lv_label_set_text(s_headline, "已识别 · 正在提交");
        lv_label_set_text(s_support, "已明确发送，正在等待原请求回执。");
    } else if (phase == A_PROJECT_DONE) {
        lv_label_set_text(s_headline, "问题已保存");
        lv_label_set_text(s_support, "已排队，等待原生轮次");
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
    apply_layout();
    ESP_LOGI(TAG, "phase=%s", PHASE_TEXT[phase]);
}

static void close_panel(bool restore_host)
{
    if (!s_open) return;
    s_appending=false;
    if (octo_audio_is_recording()) octo_audio_cancel();
    /* 提交已发出后返回只关页面，不再发送 assistant.cancel。 */
    if (can_cancel_round()) octo_network_assistant_cancel();
    lv_textarea_set_text(s_draft, "");
    stop_queue_poll();
    s_picker_open = false;
    s_open = false;
    octo_speech_cancel();
    octo_speech_set_ui_muted(false);
    hidden(s_panel, true);
    hidden(s_discard, true);
    if (restore_host) octo_ui_assistant_closed();
}

void octo_assistant_ui_open(void)
{
    if (s_panel == NULL || s_open) return;
    s_open = true;
    octo_ui_voice_selected();
    octo_speech_set_ui_muted(true);
    s_round_cancelled = false;
    s_appending=false;
    s_picker_open = false;
    hidden(s_picker, true);
    memset(&s_status, 0, sizeof(s_status));
    s_status_error[0]=s_catalog_error[0]=0;
    s_catalog_loaded=false;
    s_check_tick=lv_tick_get();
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
    octo_network_agent_catalog();
    set_phase(A_READY, NULL);
    /* 重启恢复的未完成提交：如实提示并允许原 request_id 重试（网关幂等）。 */
    if (octo_network_agent_pending()) {
        s_pending_live = true;
        set_phase(A_FAILED, "上次的项目提问可能未送达，可以重试提交。");
        octo_network_agent_queue();
    }
}

static void entry_event(lv_event_t *event)
{
    (void)event;
    octo_assistant_ui_open();
}

static void back_event(lv_event_t *event)
{
    (void)event;
    if(s_appending){cancel_event(NULL);return;}
    if(s_phase_id==A_DRAFT&&lv_textarea_get_text(s_draft)[0]){discard_show(1);return;}
    close_panel(true);
}

static void listen_event(lv_event_t *event) {
    (void)event;
    lv_label_set_text(s_support, octo_network_agent_listen() ? "已请求授权音频；未获许可时保留文字。" : "当前结果暂不可收听，请核对连接和许可。");
}
static void stop_listen_event(lv_event_t *event) {
    (void)event; octo_speech_cancel(); lv_label_set_text(s_support, "已停止收听；不会停止 Agent。");
}
static void withdraw_event(lv_event_t *event)
{
    (void)event;
    octo_network_agent_withdraw();
    lv_label_set_text(s_support, "正在撤回排队中的提问……");
}

static void mic_event(lv_event_t *event)
{
    octo_speech_cancel();
    (void)event;
    if(s_phase_id!=A_READY&&s_phase_id!=A_RECORDING&&s_phase_id!=A_DRAFT&&s_phase_id!=A_REPLY&&s_phase_id!=A_FAILED&&s_phase_id!=A_PROJECT_DONE)return;
    if (s_phase_id == A_RECORDING) {
        octo_audio_stop();
        set_phase(A_UPLOADING, NULL);
        return;
    }
    if (refusal()!=NULL) {
        if(s_phase_id==A_READY)set_phase(A_READY,NULL);
        else {lv_label_set_text(s_support,refusal());apply_layout();}
        return;
    }
    if (!s_target_chosen && !s_pending_live) { show_picker(); return; }
    if (s_phase_id == A_DRAFT) {
        const char *draft = lv_textarea_get_text(s_draft);
        if (draft == NULL || draft[0] == '\0' || strlen(draft) >= OAC_TEXT_MAX) return;
        const char *nonspace=draft;while(*nonspace==' '||*nonspace=='\n'||*nonspace=='\r'||*nonspace=='\t')nonspace++;
        if(!*nonspace)return;
        if (!s_record_project.id[0] && !s_record_session[0]) return;
        char request_id[OAC_ID_LEN]; uint8_t random16[16];
        for (unsigned i = 0; i < sizeof(random16); ++i) random16[i] = (uint8_t)esp_random();
        oac_uuid4(request_id, random16);
        set_phase(A_SUBMITTING, NULL);
        octo_network_agent_submit(s_record_project.id[0] ? s_record_project.id : NULL,
            s_record_project.id[0] ? s_record_project.revision : NULL,
            s_record_session[0] ? s_record_session : NULL, request_id, draft);
        return;
    }
    if (s_phase_id == A_FAILED && s_pending_live) {
        s_pending_live = false;
        octo_network_agent_retry();
        set_phase(A_SUBMITTING, NULL);
        return;
    }
    const char *blocked = refusal();
    if (blocked != NULL) {
        set_phase(A_READY, NULL);
        return;
    }
    octo_speech_cancel();
    memset(&s_record_project, 0, sizeof(s_record_project));
    copy_text(s_record_session, sizeof(s_record_session), s_project_session);
    if (!s_record_session[0] && s_target >= 0 && (unsigned)s_target < s_project_count) s_record_project = s_projects[s_target];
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
    if(s_phase_id==A_DRAFT&&lv_textarea_get_text(s_draft)[0]){discard_show(0);return;}
    if (octo_audio_is_recording()) octo_audio_cancel();
    else octo_network_assistant_cancel();
    s_round_cancelled = true;
    if(s_appending){s_appending=false;set_phase(A_DRAFT,"已取消继续录音，原草稿已保留。");return;}
    lv_textarea_set_text(s_draft, "");
    set_phase(A_READY, NULL);
}

static void confirm_event(lv_event_t *event)
{
    if(s_phase_id!=A_CONFIRMING)return;
    const bool accept = lv_event_get_user_data(event) != NULL;
    octo_network_assistant_confirm(accept);
    set_phase(A_EXECUTING, NULL);
}

void octo_assistant_ui_catalog(const octo_agent_project_t *projects, unsigned project_count,
                               const octo_agent_session_t *sessions, unsigned session_count, const char *note)
{
    if (!s_open || !bsp_display_lock(1000)) return;
    if (can_cancel_round() || s_phase_id == A_SUBMITTING) { bsp_display_unlock(); return; }
    if(projects==NULL||sessions==NULL){
        s_catalog_loaded=false;s_project_count=s_session_count=0;s_target=-1;s_target_chosen=false;
        s_project_session[0]=0;
        copy_text(s_catalog_error,sizeof(s_catalog_error),note&&note[0]?note:"授权目录获取失败，正在重试。");
        button_text(s_target_btn,"选择接收方");
        if(s_phase_id==A_READY)set_phase(A_READY,NULL);
        if(s_picker_open){s_picker_open=false;show_picker();}
        bsp_display_unlock();return;
    }
    s_catalog_error[0]=0;
    /* Refreshes can arrive after a touch selection. Preserve the exact identity
     * and revision, rather than clearing a choice or carrying its old index. */
    const bool chosen = s_target_chosen;
    const bool general = chosen && s_target < 0;
    octo_agent_project_t selected_project = {0};
    char selected_session[40] = {0};
    if (chosen && s_target >= 0) {
        if ((unsigned)s_target < s_project_count) selected_project = s_projects[s_target];
        else if ((unsigned)(s_target-(int)s_project_count) < s_session_count)
            copy_text(selected_session,sizeof(selected_session),s_sessions[s_target-(int)s_project_count].id);
    }
    if (projects != NULL) {
        s_project_count = project_count > OCTO_AGENT_PROJECT_MAX ? OCTO_AGENT_PROJECT_MAX : project_count;
        memcpy(s_projects, projects, s_project_count * sizeof(octo_agent_project_t));
        s_catalog_loaded = true;
    }
    if (sessions != NULL) {
        s_session_count = session_count > OCTO_AGENT_SESSION_MAX ? OCTO_AGENT_SESSION_MAX : session_count;
        memcpy(s_sessions, sessions, s_session_count * sizeof(octo_agent_session_t));
    }
    s_target = -1; s_target_chosen = general;
    if (selected_project.id[0]) {
        for (unsigned i=0;i<s_project_count;++i) {
            if (!strcmp(selected_project.id,s_projects[i].id) && !strcmp(selected_project.revision,s_projects[i].revision)) {
                s_target=(int)i;s_target_chosen=true;break;
            }
        }
    } else if (selected_session[0]) {
        for (unsigned i=0;i<s_session_count;++i) if (!strcmp(selected_session,s_sessions[i].id)) {
            s_target=(int)(s_project_count+i);s_target_chosen=true;break;
        }
    }
    if (chosen && !s_target_chosen) {
        s_project_session[0]=0;
        if (s_phase_id==A_READY) lv_label_set_text(s_support,"原接收方或项目版本已变化，请重新选择。");
    }
    button_text(s_target_btn, target_label());
    if(s_phase_id==A_READY)set_phase(A_READY,NULL);
    if (note != NULL && note[0] != '\0' && s_phase_id == A_READY) lv_label_set_text(s_support, note);
    if (s_picker_open) { s_picker_open = false; show_picker(); }
    bsp_display_unlock();
}

void octo_assistant_ui_project_done(const char *session_id)
{
    if (!s_open || !bsp_display_lock(1000)) return;
    s_pending_live = false;
    if (session_id != NULL && session_id[0] != '\0') {
        copy_text(s_project_session, sizeof(s_project_session), session_id);
        start_queue_poll();
        octo_network_agent_queue();
    }
    set_phase(A_PROJECT_DONE, NULL);
    bsp_display_unlock();
}

void octo_assistant_ui_project_failed(const char *detail)
{
    if (!s_open || !bsp_display_lock(1000)) return;
    s_pending_live = octo_network_agent_pending();
    set_phase(A_FAILED, detail != NULL && detail[0] ? detail : "项目请求发送失败。");
    bsp_display_unlock();
}

void octo_assistant_ui_invalidate(void)
{
    if (!s_panel || !bsp_display_lock(1000)) return;
    const bool interrupted = s_open && s_phase_id != A_READY;
    s_appending=false;
    memset(&s_status,0,sizeof(s_status));
    copy_text(s_status_error,sizeof(s_status_error),"网关连接或设备授权已中断，正在重新检查。");
    s_catalog_error[0]=0;
    stop_queue_poll(); s_round_cancelled = interrupted;
    s_target = -1; s_target_chosen = false; s_catalog_loaded = false;
    s_project_count = s_session_count = 0;
    memset(s_projects, 0, sizeof(s_projects)); memset(s_sessions, 0, sizeof(s_sessions));
    memset(&s_record_project, 0, sizeof(s_record_project));
    s_record_session[0] = s_project_session[0] = 0;
    lv_label_set_text(s_reply, ""); lv_label_set_text(s_transcript, ""); lv_textarea_set_text(s_draft, "");
    button_text(s_target_btn, "选择接收方");
    s_pending_live = octo_network_agent_pending();
    set_phase(interrupted || s_pending_live ? A_FAILED : A_READY,
              interrupted || s_pending_live ? "设备授权已中断。重新连接后核对原请求。" : NULL);
    if(s_picker_open){s_picker_open=false;show_picker();}
    bsp_display_unlock();
}

void octo_assistant_ui_status_unavailable(const char *detail)
{
    if(!s_panel||!bsp_display_lock(1000))return;
    memset(&s_status,0,sizeof(s_status));
    copy_text(s_status_error,sizeof(s_status_error),detail);
    if(s_open){
        if(s_phase_id==A_READY)set_phase(A_READY,NULL);
        else apply_layout();
        if(s_picker_open){s_picker_open=false;show_picker();}
    }
    bsp_display_unlock();
}

void octo_assistant_ui_queue_state(const char *state, const char *reason, const char *result)
{
    if (!s_open || s_phase_id != A_PROJECT_DONE || !bsp_display_lock(1000)) return;
    s_result_completed = state && !strcmp(state, "completed") && result && result[0];
    lv_label_set_text(s_support, queue_label(state, reason));
    lv_label_set_text(s_phase_label, queue_label(state, NULL));
    if (result != NULL && result[0]) {
        s_project_has_result = true;
        lv_label_set_text(s_reply, result);
        apply_layout();
    }
    /* 终态或送达未知停轮询；送达未知不自动重发，保持如实显示。 */
    if (state != NULL &&
        (strcmp(state, "completed") == 0 || strcmp(state, "cancelled") == 0 ||
         strcmp(state, "expired") == 0 || strcmp(state, "failed") == 0 ||
         strcmp(state, "delivery_unknown") == 0)) {
        stop_queue_poll();
    }
    bsp_display_unlock();
}

static void tick(lv_timer_t *timer)
{
    (void)timer;
    if (!s_open) return;
    const uint32_t now = lv_tick_get();
    if(now-s_check_tick>=10000){
        s_check_tick=now;
        octo_network_assistant_request_status();
        if(!can_cancel_round()&&s_phase_id!=A_SUBMITTING&&(!s_picker_open||!s_catalog_loaded))octo_network_agent_catalog();
        if(s_phase_id==A_READY)set_phase(A_READY,NULL);
        else apply_layout();
    }
    if (s_phase_id == A_RECORDING) {
        uint32_t elapsed = now - s_record_tick;
        if (elapsed > OCTO_AUDIO_MAX_DURATION_MS) elapsed = OCTO_AUDIO_MAX_DURATION_MS;
        lv_bar_set_value(s_progress, (int32_t)elapsed, LV_ANIM_OFF);
        lv_label_set_text_fmt(s_elapsed, "%lu.%lu 秒", (unsigned long)(elapsed / 1000), (unsigned long)(elapsed % 1000 / 100));
        const int measured=octo_audio_level();
        s_meter_level=(s_meter_level*2+measured*3)/5;
        for (int i=0; i<13; ++i) {
            const int envelope=7-abs(i-6), height=4+s_meter_level*envelope*68/700;
            lv_obj_set_height(s_meter[i], height);
            lv_obj_set_y(s_meter[i], 500-height/2);
        }
        /* 音频任务到达 180 秒上限后自动停止。 */
        if (elapsed > 300 && !octo_audio_is_recording()) set_phase(A_UPLOADING, NULL);
    } else if (awaiting_gateway() && now - s_phase_tick > 90000) {
        if (s_phase_id != A_EXECUTING) octo_network_assistant_cancel();
        set_phase(A_FAILED, "等待网关结果超时，请重试。");
    } else if (s_phase_id == A_REPLY) {
        update_scroll_cue();
    }
}

void octo_assistant_ui_event(const oac_event_t *event, const oac_status_t *status)
{
    if (event == NULL || status == NULL || s_panel == NULL || !bsp_display_lock(1000)) return;
    const bool targets_were_available=target_total()>0;
    s_status = *status;
    if(event->kind==OAC_EVENT_STATUS&&s_status.received){s_status_tick=lv_tick_get();s_status_error[0]=0;}
    if (s_open) {
        switch (event->kind) {
        case OAC_EVENT_STATUS:
            if (s_phase_id == A_READY) set_phase(A_READY, NULL);
            else apply_layout();
            if(s_picker_open&&!targets_were_available){s_picker_open=false;show_picker();}
            break;
        case OAC_EVENT_ACCEPTED:
            if (s_phase_id == A_UPLOADING || s_phase_id == A_RECORDING) set_phase(A_RECOGNIZING, NULL);
            break;
        case OAC_EVENT_RECOGNIZED:
            lv_label_set_text(s_transcript, event->text);
            set_phase(A_PROCESSING, NULL);
            break;
        case OAC_EVENT_TRANSCRIBED: {
            /* A late or duplicate transcription must never restart or dispatch a round. */
            if (s_round_cancelled || (s_phase_id != A_RECOGNIZING && s_phase_id != A_UPLOADING)) break;
            lv_label_set_text(s_transcript, event->text);
            if (event->text[0] == '\0') {
                if(s_appending){s_appending=false;set_phase(A_DRAFT,"没有听到有效内容，原草稿已保留。");}
                else set_phase(A_FAILED, "没有听到有效内容，请再说一次。");
                break;
            }
            if (!s_record_project.id[0] && !s_record_session[0]) {
                set_phase(A_FAILED, "暂不可提问，尚无授权目标。");
                break;
            }
            if(s_appending){
                const char *before=lv_textarea_get_text(s_draft);size_t length=strlen(before);
                s_appending=false;
                if(length+strlen(event->text)+(length?1:0)>=OAC_TEXT_MAX){set_phase(A_DRAFT,"文字过长，原草稿已保留，请分次发送。");break;}
                lv_textarea_set_cursor_pos(s_draft,LV_TEXTAREA_CURSOR_LAST);
                if(length)lv_textarea_add_text(s_draft,"\n");
                lv_textarea_add_text(s_draft,event->text);
            }else lv_textarea_set_text(s_draft, event->text);
            set_phase(A_DRAFT, NULL);
            break;
        }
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
            if(s_appending){s_appending=false;s_round_cancelled=true;set_phase(A_DRAFT,"语音服务暂不可用，原草稿已保留。");}
            else set_phase(A_READY, NULL);
            break;
        case OAC_EVENT_FAILED:
            if(s_appending){s_appending=false;s_round_cancelled=true;set_phase(A_DRAFT,event->text[0]?event->text:"继续录音没有完成，原草稿已保留。");}
            else set_phase(A_FAILED, event->text[0] ? event->text : "没有完成，请重试。");
            break;
        case OAC_EVENT_CANCELLED:
            if (can_cancel_round()) {
                s_round_cancelled = true;
                if(s_appending){s_appending=false;set_phase(A_DRAFT,"继续录音已中止，原草稿已保留。");}
                else set_phase(A_READY, NULL);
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
    hidden(s_entry, true);
}

bool octo_assistant_ui_can_idle(void) { return s_phase_id == A_READY && !s_picker_open && !octo_network_agent_pending(); }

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
    if(!lv_obj_has_flag(s_discard,LV_OBJ_FLAG_HIDDEN)){
        if(event->id==OCTO_KEY_ESC||event->id==OCTO_KEY_ENTER)hidden(s_discard,true);
        return true;
    }
    if(s_phase_id==A_READY && event->id==OCTO_KEY_TAB){octo_ui_cycle_page(event->shift);return true;}
    if(s_phase_id==A_DRAFT){
        if(event->id==OCTO_KEY_ESC){cancel_event(NULL);return true;}
        if(event->id==OCTO_KEY_ENTER)lv_textarea_add_text(s_draft,"\n");
        else if(event->id==OCTO_KEY_BACKSPACE)lv_textarea_delete_char(s_draft);
        else if(event->id==OCTO_KEY_LEFT)lv_textarea_cursor_left(s_draft);
        else if(event->id==OCTO_KEY_RIGHT)lv_textarea_cursor_right(s_draft);
        else if(event->id==OCTO_KEY_SPACE)lv_textarea_add_text(s_draft," ");
        else if(event->id==OCTO_KEY_CHAR&&event->ch){char input[]={event->ch,0};lv_textarea_add_text(s_draft,input);}
        return true;
    }
    if (s_picker_open) {
        const int total = (int)target_total();
        if (event->id == OCTO_KEY_UP && total > 0) {
            s_picker_sel = (s_picker_sel + total - 1) % total;
        } else if (event->id == OCTO_KEY_DOWN && total > 0) {
            s_picker_sel = (s_picker_sel + 1) % total;
        } else if (event->id == OCTO_KEY_ENTER || event->id == OCTO_KEY_SPACE) {
            picker_select(s_picker_sel);
            s_picker_open = false;
            hidden(s_picker, true);
            hidden(s_target_btn, false);
            apply_layout();
        } else if (event->id == OCTO_KEY_ESC) {
            s_picker_open = false;
            hidden(s_picker, true);
            hidden(s_target_btn, false);
            apply_layout();
        }
        return true;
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
        if (s_phase_id == A_READY || s_phase_id == A_RECORDING || s_phase_id == A_REPLY ||
            s_phase_id == A_FAILED || s_phase_id == A_PROJECT_DONE || s_phase_id == A_DRAFT) {
            if (s_phase_id != A_READY || refusal() == NULL) mic_event(NULL);
        }
        return true;
    }
    if (event->id == OCTO_KEY_LEFT || event->id == OCTO_KEY_RIGHT) {
        /* 空闲态左右键直接循环目标；打开选择器用触摸点按。 */
        if (s_phase_id == A_READY || s_phase_id == A_REPLY || s_phase_id == A_FAILED ||
            s_phase_id == A_PROJECT_DONE) {
            const int total = (int)target_total();
            if (total > 1) {
                const int delta = event->id == OCTO_KEY_RIGHT ? 1 : -1;
                picker_select(((s_target + 1 + delta) % total + total) % total);
            }
        }
        return true;
    }
    return true;
}


static void discard_event(lv_event_t *event)
{
    const bool discard=lv_event_get_user_data(event)!=NULL;
    hidden(s_discard,true);
    if(!discard)return;
    lv_textarea_set_text(s_draft,"");
    if(s_discard_action==1){close_panel(true);return;}
    cancel_event(NULL);
    if(s_discard_action==2)mic_event(NULL);
}
static void discard_show(int action){s_discard_action=action;hidden(s_discard,false);lv_obj_move_foreground(s_discard);}
static void draft_again_event(lv_event_t *event){(void)event;if(lv_textarea_get_text(s_draft)[0])discard_show(2);else{set_phase(A_READY,NULL);mic_event(NULL);}}
static void draft_continue_event(lv_event_t *event){
    (void)event;
    if(s_phase_id!=A_DRAFT||refusal()!=NULL||(!s_record_project.id[0]&&!s_record_session[0]))return;
    octo_speech_cancel();
    if(octo_audio_start_assistant()!=ESP_OK){lv_label_set_text(s_draft_note,"麦克风暂时不可用，原草稿已保留。");return;}
    s_appending=true;s_round_cancelled=false;s_record_tick=lv_tick_get();
    lv_bar_set_value(s_progress,0,LV_ANIM_OFF);lv_label_set_text(s_elapsed,"0.0 秒");
    set_phase(A_RECORDING,NULL);
}
static void draft_keys_event(lv_event_t *event){(void)event;s_keyboard_visible=!s_keyboard_visible;button_text(s_draft_keys,s_keyboard_visible?"收起键盘":"显示键盘");apply_layout();}
static void ambient_event(lv_event_t *event){(void)event;octo_ui_open_ambient();}
static void personal_event(lv_event_t *event){(void)event;close_panel(false);octo_ui_open_personal();}
static void attention_event(lv_event_t *event){(void)event;close_panel(false);octo_ui_open_attention();}
void octo_assistant_ui_create(lv_obj_t *screen)
{
    s_entry=button(screen,"语音",1040,616,192,64,entry_event,NULL);hidden(s_entry,true);
    s_panel=box(screen,0,0,1280,720);octo_console_attach(s_panel);lv_obj_set_style_bg_opa(s_panel,LV_OPA_COVER,0);
    s_brand_mark=octo_brand_create(s_panel);lv_obj_set_pos(s_brand_mark,40,34);
    s_title=text(s_panel,"Anyvia");lv_obj_set_pos(s_title,100,36);lv_obj_set_style_text_font(s_title,&lv_font_octo_ui_32,0);
    s_back=button(s_panel,"返回",248,24,120,64,back_event,NULL);
    s_phase=box(s_panel,756,28,400,56);lv_obj_set_flex_flow(s_phase,LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(s_phase,LV_FLEX_ALIGN_END,LV_FLEX_ALIGN_CENTER,LV_FLEX_ALIGN_CENTER);lv_obj_set_style_pad_column(s_phase,12,0);
    s_phase_dot=box(s_phase,0,0,8,8);s_phase_label=text(s_phase,"待命");
    lv_obj_set_style_max_width(s_phase_label,380,0);lv_label_set_long_mode(s_phase_label,LV_LABEL_LONG_DOT);
    lv_obj_set_style_text_align(s_phase_label,LV_TEXT_ALIGN_RIGHT,0);
    s_page_heading=text(s_panel,"语音");lv_obj_add_flag(s_page_heading,LV_OBJ_FLAG_USER_4);lv_obj_set_pos(s_page_heading,40,128);lv_obj_set_style_text_font(s_page_heading,&lv_font_octo_ui_32,0);
    s_task_surface=box(s_panel,40,216,1200,368);octo_design_surface(s_task_surface);
    s_target_btn=button(s_panel,"选择接收方",72,232,1136,128,target_event,NULL);
    s_target_meta=text(s_target_btn,"");lv_obj_clear_flag(s_target_meta,LV_OBJ_FLAG_CLICKABLE);
    s_focus=box(s_panel,72,408,752,144);lv_obj_set_flex_flow(s_focus,LV_FLEX_FLOW_COLUMN);lv_obj_set_style_pad_row(s_focus,16,0);
    s_headline=text(s_focus,"");lv_obj_set_width(s_headline,720);lv_obj_set_style_text_font(s_headline,&lv_font_octo_ui_32,0);lv_label_set_long_mode(s_headline,LV_LABEL_LONG_WRAP);
    s_support=text(s_focus,"");lv_obj_set_width(s_support,720);lv_label_set_long_mode(s_support,LV_LABEL_LONG_WRAP);
    s_note=text(s_focus,"");lv_obj_set_width(s_note,720);lv_label_set_long_mode(s_note,LV_LABEL_LONG_WRAP);
    s_progress=lv_bar_create(s_panel);lv_obj_set_pos(s_progress,72,560);lv_obj_set_size(s_progress,1136,8);lv_bar_set_range(s_progress,0,OCTO_AUDIO_MAX_DURATION_MS);
    s_elapsed=text(s_panel,"0.0 秒");lv_obj_set_pos(s_elapsed,864,464);lv_obj_set_style_text_font(s_elapsed,&lv_font_octo_ui_32,0);
    s_record_cap=text(s_panel,"最长 180 秒");lv_obj_set_pos(s_record_cap,864,516);
    for(int i=0;i<13;i++){s_meter[i]=box(s_panel,80+i*44,498,16,4);lv_obj_set_style_radius(s_meter[i],8,0);lv_obj_set_style_bg_opa(s_meter[i],LV_OPA_COVER,0);}
    s_context=box(s_panel,40,272,352,312);lv_obj_set_flex_flow(s_context,LV_FLEX_FLOW_COLUMN);lv_obj_set_style_pad_row(s_context,16,0);
    s_context_label=text(s_context,"识别原话");
    s_transcript_box=box(s_context,0,0,352,260);lv_obj_add_flag(s_transcript_box,LV_OBJ_FLAG_SCROLLABLE);lv_obj_set_scroll_dir(s_transcript_box,LV_DIR_VER);
    s_transcript=text(s_transcript_box,"");lv_obj_set_width(s_transcript,328);lv_label_set_long_mode(s_transcript,LV_LABEL_LONG_WRAP);
    s_processing=text(s_panel,"正在等待回复……");lv_obj_set_pos(s_processing,448,340);
    s_reply_area=box(s_panel,416,272,824,312);
    s_reply_box=box(s_reply_area,0,0,824,312);lv_obj_add_flag(s_reply_box,LV_OBJ_FLAG_SCROLLABLE);lv_obj_set_scroll_dir(s_reply_box,LV_DIR_VER);
    lv_obj_set_style_pad_all(s_reply_box,24,0);lv_obj_add_event_cb(s_reply_box,scroll_event,LV_EVENT_SCROLL,NULL);
    s_reply=text(s_reply_box,"");lv_obj_set_width(s_reply,760);lv_label_set_long_mode(s_reply,LV_LABEL_LONG_WRAP);lv_obj_set_style_text_line_space(s_reply,10,0);
    s_scroll_cue=text(s_panel,"向上滑动，查看完整回复");lv_obj_set_pos(s_scroll_cue,448,584);
    s_decision=box(s_panel,120,288,1040,288);lv_obj_set_flex_flow(s_decision,LV_FLEX_FLOW_COLUMN);lv_obj_set_style_pad_row(s_decision,20,0);
    s_confirm_question=text(s_decision,"");lv_obj_set_width(s_confirm_question,1000);lv_label_set_long_mode(s_confirm_question,LV_LABEL_LONG_WRAP);
    s_confirm_target=text(s_decision,"");lv_obj_set_width(s_confirm_target,1000);lv_label_set_long_mode(s_confirm_target,LV_LABEL_LONG_WRAP);lv_obj_set_style_pad_all(s_confirm_target,24,0);
    s_confirm_note=text(s_decision,"");lv_obj_set_width(s_confirm_note,1000);lv_label_set_long_mode(s_confirm_note,LV_LABEL_LONG_WRAP);
    s_confirm_no=button(s_panel,"取消",552,616,280,72,confirm_event,NULL);
    s_confirm_yes=button(s_panel,"确认",856,616,384,72,confirm_event,(void*)1);
    s_mic=button(s_panel,"开始说话",864,424,344,72,mic_event,NULL);
    s_cancel=button(s_panel,"取消",40,616,184,72,cancel_event,NULL);
    s_withdraw=button(s_panel,"撤回请求",40,616,224,72,withdraw_event,NULL);
    s_listen=button(s_panel,"请求收听",40,616,224,72,listen_event,NULL);
    s_stop_listen=button(s_panel,"停止收听",280,616,224,72,stop_listen_event,NULL);
    s_draft=lv_textarea_create(s_panel);lv_obj_set_pos(s_draft,40,264);lv_obj_set_size(s_draft,1200,112);
    lv_textarea_set_max_length(s_draft,OAC_TEXT_MAX-1);lv_textarea_set_placeholder_text(s_draft,"核对或编辑文字，再确认发送");
    lv_obj_add_event_cb(s_draft,draft_changed,LV_EVENT_VALUE_CHANGED,NULL);
    s_draft_keyboard=lv_keyboard_create(s_panel);lv_obj_set_align(s_draft_keyboard,LV_ALIGN_TOP_LEFT);lv_obj_set_pos(s_draft_keyboard,40,388);lv_obj_set_size(s_draft_keyboard,1200,208);lv_keyboard_set_textarea(s_draft_keyboard,s_draft);
    s_draft_keys=button(s_panel,"显示键盘",1080,116,160,56,draft_keys_event,NULL);
    s_draft_continue=button(s_panel,"继续录音",240,616,216,72,draft_continue_event,NULL);
    s_draft_again=button(s_panel,"重新录音",472,616,216,72,draft_again_event,NULL);
    s_draft_note=text(s_panel,"");lv_obj_set_pos(s_draft_note,40,576);lv_obj_set_width(s_draft_note,1200);lv_obj_set_style_text_font(s_draft_note,&lv_font_octo_ui_22,0);
    s_picker=box(s_panel,0,0,1280,720);lv_obj_set_style_bg_opa(s_picker,LV_OPA_COVER,0);
    s_picker_brand=octo_brand_create(s_picker);lv_obj_set_pos(s_picker_brand,40,34);
    s_picker_brand_title=text(s_picker,"Anyvia");lv_obj_set_pos(s_picker_brand_title,100,38);lv_obj_set_style_text_font(s_picker_brand_title,&lv_font_octo_ui_32,0);
    button(s_picker,"返回",248,24,120,64,target_event,NULL);
    lv_obj_t *title=text(s_picker,"选择接收方");lv_obj_set_pos(title,40,124);lv_obj_set_style_text_font(title,&lv_font_octo_ui_32,0);
    button(s_picker,"通用助手",40,184,360,64,picker_group_event,(void*)0);
    button(s_picker,"授权项目",420,184,360,64,picker_group_event,(void*)1);
    button(s_picker,"已绑定会话",800,184,440,64,picker_group_event,(void*)2);
    s_picker_list=box(s_picker,40,272,1200,416);lv_obj_add_flag(s_picker_list,LV_OBJ_FLAG_SCROLLABLE);lv_obj_set_scroll_dir(s_picker_list,LV_DIR_VER);
    hidden(s_picker,true);
    s_discard=box(s_panel,240,208,800,312);octo_design_surface(s_discard);lv_obj_set_style_border_width(s_discard,1,0);lv_obj_set_style_border_color(s_discard,lv_color_hex(octo_theme()->line),0);
    title=text(s_discard,"放弃这份草稿？");lv_obj_set_pos(title,32,32);lv_obj_set_style_text_font(title,&lv_font_octo_ui_32,0);
    title=text(s_discard,"文字尚未发送。继续核对会保留当前内容。");lv_obj_set_pos(title,32,100);lv_obj_set_width(title,736);lv_label_set_long_mode(title,LV_LABEL_LONG_WRAP);
    lv_obj_t *keep=button(s_discard,"继续核对",32,208,352,72,discard_event,NULL);style_primary(keep,octo_theme()->accent,octo_theme()->on_accent);
    button(s_discard,"放弃草稿",408,208,352,72,discard_event,(void*)1);hidden(s_discard,true);
    lv_timer_create(tick,100,NULL);hidden(s_panel,true);set_phase(A_READY,NULL);
}
