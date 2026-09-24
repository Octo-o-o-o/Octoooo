#pragma once

/* 语音助手设备端公共类型：UI 只依赖本头文件，不依赖 cJSON 或网络栈。 */

#include <stdbool.h>
#include <stdint.h>

#define OAC_ID_LEN 37
#define OAC_TEXT_MAX 1600
#define OAC_CODE_MAX 40
#define OAC_OPTION_LABEL_MAX 48

typedef enum {
    OAC_PHASE_IDLE,
    OAC_PHASE_CAPTURING,   /* 已发 audio.begin，正在采集/上传 */
    OAC_PHASE_UPLOADED,    /* 已发 audio.end，等待“已收到” */
    OAC_PHASE_RECOGNIZING, /* audio.accepted：已收到，正在识别 */
    OAC_PHASE_PROCESSING,  /* 已识别或已发文本，正在处理 */
    OAC_PHASE_CONFIRMING,  /* 需要用户确认 */
    OAC_PHASE_EXECUTING,   /* 已发确认，等待服务端执行结果 */
    OAC_PHASE_DONE,
    OAC_PHASE_FAILED,
    OAC_PHASE_CANCELLED,
} oac_phase_t;

typedef enum {
    OAC_EVENT_NONE,
    OAC_EVENT_STATUS,
    OAC_EVENT_ACCEPTED,
    OAC_EVENT_RECOGNIZED,
    /* 转写模式（agent-input.audio.begin）：识别完成，不产生助手轮次；设备自行提交文本。 */
    OAC_EVENT_TRANSCRIBED,
    OAC_EVENT_REPLY,
    OAC_EVENT_CONFIRM,
    OAC_EVENT_ACTION_RESULT,
    OAC_EVENT_UNCONFIGURED,
    OAC_EVENT_FAILED,
    OAC_EVENT_CANCELLED,
} oac_event_kind_t;

typedef struct {
    bool received;             /* 收到 assistant.status 或明确的不支持 */
    bool supported;            /* 旧网关回“未知 WS 消息类型”时为 false */
    bool stt_configured;       /* 服务端已配置 STT；不等于识别一定成功 */
    bool voice_input;          /* 设备权限：reply:create */
    bool assistant_query;      /* 设备权限：activity:view */
    bool activity_actions;     /* 设备权限：activity:read */
    bool task_sources_granted; /* 对象授权：来源任务 */
    bool audio_compatible;
    uint32_t max_duration_ms;
} oac_status_t;

typedef struct {
    oac_event_kind_t kind;
    oac_phase_t phase;
    char code[OAC_CODE_MAX];
    char text[OAC_TEXT_MAX];
    char options[2][OAC_OPTION_LABEL_MAX]; /* [0] 确认，[1] 取消 */
    unsigned option_count;
} oac_event_t;
