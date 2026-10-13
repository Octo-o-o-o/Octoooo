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
