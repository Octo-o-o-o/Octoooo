#pragma once

/*
 * Octoooo 语音助手设备端协议适配器（与板级驱动、UI、网络栈无关）。
 *
 * 负责：audio/turn/conversation/confirmation 标识关联、上行帧构造（不经 cJSON 分配）、
 * 下行消息解析为有界事件、迟到或他人响应丢弃。设备只做采集、发送与展示，
 * 不实现任务业务逻辑。契约见 docs/contracts/voice-assistant.md。
 *
 * 线程模型：非线程安全；调用方用自己的互斥量保护 oac_client_t 与 oac_event_t。
 */

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "cJSON.h"
#include "octo_assistant_types.h"

typedef struct {
    oac_phase_t phase;
    char conversation_id[OAC_ID_LEN];
    char turn_id[OAC_ID_LEN];
    char audio_id[OAC_ID_LEN];
    char confirmation_id[OAC_ID_LEN];
    char status_request_id[OAC_ID_LEN];
    bool status_pending;
    /* 转写-only 轮次：audio.begin 以 agent-input.audio.begin 发出，识别文本交设备提交。 */
    bool transcribe_only;
    uint32_t next_seq;
    uint32_t sent_bytes;
    uint32_t stale_dropped;
    oac_status_t status;
} oac_client_t;

void oac_init(oac_client_t *client);
/* random16 由平台提供（esp_fill_random 等）。 */
void oac_uuid4(char out[OAC_ID_LEN], const uint8_t random16[16]);
size_t oac_base64_encode(const uint8_t *data, size_t length, char *out, size_t capacity);
const char *oac_phase_name(oac_phase_t phase);
bool oac_phase_waiting(oac_phase_t phase);

void oac_new_conversation(oac_client_t *client, const char *conversation_id);
void oac_begin_voice_turn(oac_client_t *client, const char *turn_id, const char *audio_id);
/* 项目提问转写轮次：audio.result 到达即 TRANSCRIBED 事件 + DONE，不等待 assistant.reply。 */
void oac_begin_transcribe_turn(oac_client_t *client, const char *turn_id, const char *audio_id);
void oac_begin_text_turn(oac_client_t *client, const char *turn_id);
/* 退出界面或放弃本轮：清除标识，之后到达的响应全部丢弃。 */
void oac_abandon_turn(oac_client_t *client);
void oac_end_conversation(oac_client_t *client);

/* 帧构造：成功返回写入长度（不含 NUL），空间不足或状态不符返回 -1。 */
size_t oac_chunk_frame_capacity(size_t pcm_bytes);
int oac_build_status(oac_client_t *client, char *out, size_t capacity, const char *request_id,
                     uint32_t max_duration_ms, bool streaming);
int oac_build_audio_begin(const oac_client_t *client, char *out, size_t capacity,
                          uint32_t sample_rate, uint8_t channels, uint32_t duration_ms);
int oac_build_audio_chunk(oac_client_t *client, char *out, size_t capacity,
                          const uint8_t *pcm, size_t length);
int oac_build_audio_end(oac_client_t *client, char *out, size_t capacity);
int oac_build_audio_cancel(const oac_client_t *client, char *out, size_t capacity);
int oac_build_turn(oac_client_t *client, char *out, size_t capacity, const char *text);
int oac_build_confirm(oac_client_t *client, char *out, size_t capacity, bool accept);
int oac_build_cancel(oac_client_t *client, char *out, size_t capacity);

/* 下行：返回 true 表示产生了属于当前轮的事件；不相关/迟到消息返回 false。 */
bool oac_handle_message(oac_client_t *client, const cJSON *message, oac_event_t *event);
/* 网关 error 帧没有关联标识，只在有等待中的请求时归到当前轮。 */
bool oac_handle_error(oac_client_t *client, const char *error, oac_event_t *event);
/* 连接断开或授权失效：状态失效，进行中的轮次以 disconnected 失败。 */
bool oac_handle_disconnect(oac_client_t *client, oac_event_t *event);
