#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "esp_err.h"

typedef enum {
    OCTO_UI_ACTION_OPEN,
    OCTO_UI_ACTION_PAGE_FIRST,
    OCTO_UI_ACTION_PAGE_NEXT,
    OCTO_UI_ACTION_HISTORY,
    OCTO_UI_ACTION_BACK,
    OCTO_UI_ACTION_READ,
    OCTO_UI_ACTION_DISMISS,
    OCTO_UI_ACTION_REPLY,
    OCTO_UI_ACTION_REPLY_2,
    OCTO_UI_ACTION_REPLY_TEXT,
    OCTO_UI_ACTION_AUDIO_UPLOAD,
} octo_ui_action_t;

/* 设备端自由文本回发的长度上限（字符数，不含结尾 NUL）。网关上限是 4000，
 * 屏幕键盘场景收紧到 240。 */
#define OCTO_UI_FREE_REPLY_MAX 240

/* 网关用量投影的固定容量快照：网络层解析 cJSON 填充，UI 加锁拷贝后整表重建卡片。 */
/* 小内存设备可在编译时下调账号容量（AI Passport 为 8），默认 16。 */
#ifndef OCTO_QUOTA_MAX_ACCOUNTS
#define OCTO_QUOTA_MAX_ACCOUNTS 16
#endif
#define OCTO_QUOTA_MAX_WINDOWS 6

typedef struct {
    char key[24];
    char title[32];
    int window_minutes;
    float used_percent;
    bool has_value;
    bool stale;
    char resets_at[32];
    char reset_description[48];
    char sampled_at[25];
} octo_quota_window_t;

typedef struct {
    char provider[24];
    char account[64];
    char label[64];
    octo_quota_window_t windows[OCTO_QUOTA_MAX_WINDOWS];
    size_t window_count;
} octo_quota_account_t;

typedef struct {
    bool sampler_configured;
    uint32_t sampler_interval_ms;
    char sampler_last_success_at[32];
    char sampler_last_error[96];
    char generated_at[25];
    octo_quota_account_t accounts[OCTO_QUOTA_MAX_ACCOUNTS];
    size_t account_count;
} octo_quota_snapshot_t;

/* 语音视图状态事件：录音起停由 UI 本地驱动，其余来自网络/音频回调。 */
typedef enum {
    OCTO_UI_VOICE_UPLOADING,
    OCTO_UI_VOICE_RECOGNIZING,
    OCTO_UI_VOICE_RECOGNIZED,
    OCTO_UI_VOICE_UNCONFIGURED,
    OCTO_UI_VOICE_FAILED,
} octo_ui_voice_event_t;

typedef struct {
    const char *id;
    const char *title;
    const char *created_at;
} octo_ui_activity_summary_t;

/* text 仅在 OCTO_UI_ACTION_REPLY_TEXT 时非空。 */
typedef void (*octo_ui_action_handler_t)(octo_ui_action_t action, const char *activity_id,
                                         const char *text);

esp_err_t octo_ui_start(octo_ui_action_handler_t action_handler);
void octo_ui_set_status(const char *status, bool online);
void octo_ui_show_pairing(const char *code, const char *expires_at);
void octo_ui_show_list(const octo_ui_activity_summary_t *items, size_t count);
void octo_ui_return_to_list(const octo_ui_activity_summary_t *items, size_t count);
void octo_ui_show_detail(const char *id, const char *title, const char *body, const char *created_at);
void octo_ui_show_empty(void);
void octo_ui_show_feedback(const char *message);
void octo_ui_restore_action(octo_ui_action_t action, const char *status);
void octo_ui_quota_update(const octo_quota_snapshot_t *snap);
void octo_ui_quota_forbidden(void);
void octo_ui_voice_event(octo_ui_voice_event_t event, const char *text);

void octo_ui_show_history_page(const octo_ui_activity_summary_t *items, size_t count);

typedef struct { char text[192]; } octo_ui_observation_t;
void octo_ui_observations_update(const octo_ui_observation_t *items, size_t count);

void octo_ui_presentation_poster(const uint8_t *pixels, unsigned width, unsigned height);

/* ---------- Mosaico 硬件感知扩展（板级传感器 -> UI 状态/诊断页） ---------- */

typedef struct {
    bool imu_ok;
    float ax, ay, az;             /* BMI270 加速度 g */
    float gx, gy, gz;             /* BMI270 角速度 dps */
    bool mag_ok[2];               /* BMM150 #2/#3 是否在线 */
    float mag_x[2], mag_y[2], mag_z[2];
    bool gauge_ok;                /* BQ27220 电量计在线 */
    int battery_percent;          /* 0-100，未知为 -1 */
    int battery_mv;
    int battery_ma;
    bool battery_charging;
    bool nand_mounted;
    unsigned heap_free;
    unsigned heap_min_free;
    unsigned uptime_s;
    char ip[16];
} octo_ui_diag_t;

void octo_ui_battery_update(int percent, bool charging);
void octo_ui_diag_update(const octo_ui_diag_t *diag);
