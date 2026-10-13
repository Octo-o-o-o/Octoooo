#pragma once

/*
 * Passport 语音助手的 UI 与网络边界。
 * UI（LVGL 任务，持有显示锁）只发出非阻塞请求；网络任务完成采集上传与协议处理后，
 * 通过 octo_ui_assistant_event 回投事件。回调在网络锁内调用，只允许拷贝状态、置刷新标志。
 */

#include <stdbool.h>

#include "octo_assistant_types.h"

void octo_voice_request_status(void);
/* 开始一轮语音；new_conversation 为 true 时丢弃之前的追问上下文。 */
bool octo_voice_start(bool new_conversation);
/* 松开：结束采集并上传剩余音频。 */
void octo_voice_release(void);
/* 取消当前轮（短按、退出页面）：丢弃音频并让迟到结果失效。 */
void octo_voice_cancel(void);
void octo_voice_confirm(bool accept);

void octo_ui_assistant_event(const oac_event_t *event, const oac_status_t *status);

/* 项目提问（agent-input）：目标目录来自网关授权面，设备只做采集、提交与状态展示。 */
#define OCTO_AGENT_PROJECT_MAX 4
#define OCTO_AGENT_SESSION_MAX 4
typedef struct {
    char id[40];
    char name[48];
    char revision[80]; /* workspace_revision */
} octo_agent_project_t;
typedef struct {
    char id[40];
    char title[64];
} octo_agent_session_t;

/* UI → 网络（均为非阻塞入队；submit 参数在入队时拷入网络侧缓存）。 */
void octo_voice_agent_catalog(void);
void octo_voice_agent_submit(const char *project_id, const char *revision, const char *session_id,
                             const char *text);
/* 重发最近一次缓存的请求（同 request_id，网关幂等去重）。 */
void octo_voice_agent_retry(void);
bool octo_voice_agent_pending(void);
/* 轮询最近一次提交的请求状态。 */
void octo_voice_agent_queue(void);
/* 网络 → UI（回调上下文为网络任务，只允许拷贝状态、置刷新标志）。 */
void octo_ui_agent_catalog(const octo_agent_project_t *projects, unsigned project_count,
                           const octo_agent_session_t *sessions, unsigned session_count, const char *note);
void octo_ui_agent_done(const char *session_id);
void octo_ui_agent_failed(const char *detail);
void octo_ui_agent_state(const char *state, const char *reason, const char *result);
/* UI 提供：本轮录音走 agent-input 转写（选中项目/会话目标）还是助手音频。 */
bool octo_voice_project_round(void);

bool octo_voice_agent_listen(void);
