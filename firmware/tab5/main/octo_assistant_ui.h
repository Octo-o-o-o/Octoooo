#pragma once

/*
 * Tab5 语音助手全屏视图。UI 只负责录音起停、状态展示与确认选择；
 * 识别、查询、授权与执行都由网关完成，结果以网关返回为准。
 */

#include <stdbool.h>

#include "lvgl.h"
#include "octo_assistant_types.h"
#include "octo_keys.h"

void octo_assistant_ui_create(lv_obj_t *screen);
void octo_assistant_ui_open(void);
/* 视图切换时由 octo_ui.c 调用：只有一级页面显示入口；进入非一级页面时关闭助手。 */
void octo_assistant_ui_set_root(bool root_view);
bool octo_assistant_ui_is_open(void);
bool octo_assistant_ui_can_idle(void);
void octo_assistant_ui_attention(unsigned count);
/* 打开时消费按键；未打开返回 false。 */
bool octo_assistant_ui_key(const octo_key_event_t *event);
/* 网络任务回调：在显示锁内更新控件。 */
void octo_assistant_ui_event(const oac_event_t *event, const oac_status_t *status);

/* 项目提问目标（来自网关 /v2/agent-input/catalog，数量有界）。 */
#define OCTO_AGENT_PROJECT_MAX 8
#define OCTO_AGENT_SESSION_MAX 8
typedef struct {
    char id[40];
    char name[56];
    char provider[24];
    char revision[80]; /* Full workspace fingerprint (currently 64 hex characters). */
} octo_agent_project_t;
typedef struct {
    char id[40];
    char title[80];
} octo_agent_session_t;

/* 网络任务回调：目录与提交/队列结果，均在显示锁内更新控件。 */
void octo_assistant_ui_catalog(const octo_agent_project_t *projects, unsigned project_count,
                               const octo_agent_session_t *sessions, unsigned session_count, const char *note);
void octo_assistant_ui_project_done(const char *session_id);
void octo_assistant_ui_project_failed(const char *detail);
void octo_assistant_ui_invalidate(void);
void octo_assistant_ui_status_unavailable(const char *detail);
void octo_assistant_ui_queue_state(const char *state, const char *reason, const char *result);
/* 录音完成回调里读取：本轮走 agent-input 转写还是助手音频。 */
bool octo_assistant_ui_project_round(void);

/* 网络层提供（octo_network.c），均为非阻塞入队。 */
void octo_network_assistant_request_status(void);
void octo_network_assistant_new_conversation(void);
void octo_network_assistant_cancel(void);
void octo_network_assistant_confirm(bool accept);
void octo_network_agent_catalog(void);
void octo_network_agent_submit(const char *project_id, const char *revision, const char *session_id,
                               const char *request_id, const char *text);
/* 重发最近一次缓存的同一请求体（同 request_id，不会双发）。 */
void octo_network_agent_retry(void);
/* 存在未送达确认的项目/会话提交（含重启后从 NVS 恢复的）。 */
bool octo_network_agent_pending(void);
/* 轮询最近一次提交的请求状态。 */
void octo_network_agent_queue(void);
bool octo_network_agent_listen(void);
/* 撤回排队中的提问（网关按消息 revision 校验，已派发会拒绝并如实显示）。 */
void octo_network_agent_withdraw(void);

/* octo_ui.c 提供：关闭助手后恢复宿主视图状态（背景音乐前后台、闲置计时）。 */
void octo_ui_assistant_closed(void);
