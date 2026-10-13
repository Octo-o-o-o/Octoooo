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
/* 打开时消费按键；未打开返回 false。 */
bool octo_assistant_ui_key(const octo_key_event_t *event);
/* 网络任务回调：在显示锁内更新控件。 */
void octo_assistant_ui_event(const oac_event_t *event, const oac_status_t *status);

/* 网络层提供（octo_network.c），均为非阻塞入队。 */
void octo_network_assistant_request_status(void);
void octo_network_assistant_new_conversation(void);
void octo_network_assistant_cancel(void);
void octo_network_assistant_confirm(bool accept);

/* octo_ui.c 提供：关闭助手后恢复宿主视图状态（背景音乐前后台、闲置计时）。 */
void octo_ui_assistant_closed(void);
