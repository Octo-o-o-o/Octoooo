#pragma once

#include <stdatomic.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define MINI_MAGIC0 0x4Fu
#define MINI_MAGIC1 0x58u
#define MINI_MAGIC2 0x32u
#define MINI_MAGIC3 0x46u
#define MINI_VERSION 2u
#define MINI_WIDTH 466u
#define MINI_HEIGHT 466u
#define MINI_BPP 2u
#define MINI_PAYLOAD_BYTES (MINI_WIDTH * MINI_HEIGHT * MINI_BPP)
#define MINI_HEADER_BYTES 32u
#define MINI_CRC_BYTES 4u
#define MINI_PAGE_QUOTA 0u
#define MINI_PAGE_TASKS 1u
#define MINI_PAGE_ATTENTION 2u
#define MINI_PAGE_COUNT 3u
#define MINI_FLAG_DEMO 0x0001u
#define MINI_FLAG_FOCUS 0x0002u
#define MINI_FLAG_VOICE 0x0004u
#define MINI_FLAG_SCOPE 0x0008u
#define MINI_CMD_MAGIC3 0x43u
#define MINI_CMD_MAX 768u
#define MINI_CMD_HEADER_BYTES 8u
#define MINI_FRAME_TIMEOUT_MS 2000u
#define MINI_STALL_MS 30000u
#define MINI_OVERLAY_WAIT 0
#define MINI_OVERLAY_LOST 1
#define MINI_OVERLAY_OFF 2
#define MINI_BACKLIGHT_PERCENT 25
#define MINI_POWER_DIM_PERCENT 8
#define MINI_POWER_DIM_MS 20000
#define MINI_POWER_OFF_MS 45000
#define MINI_POWER_ACTIVE 0
#define MINI_POWER_DIM 1
#define MINI_POWER_OFF 2
#define MINI_WORLD_HOME 0
#define MINI_WORLD_AI 1
#define MINI_FW_READY "round-ui-1"
#define MINI_GESTURE_THRESHOLD_PX 35
#define MINI_GESTURE_RATIO_NUM 13
#define MINI_GESTURE_RATIO_DEN 10

typedef enum {
    MINI_DIR_NONE = 0,
    MINI_DIR_LEFT = 1,
    MINI_DIR_RIGHT = 2,
    MINI_DIR_UP = 3,
    MINI_DIR_DOWN = 4,
} mini_dir_t;

typedef struct __attribute__((packed)) {
    uint8_t magic[4];
    uint8_t version;
    uint8_t page;
    uint16_t flags;
    uint32_t seq;
    uint16_t width;
    uint16_t height;
    uint32_t payload_len;
    uint32_t privacy_epoch;
    uint64_t deadline_ms;
} mini_frame_header_t;

_Static_assert(sizeof(mini_frame_header_t) == MINI_HEADER_BYTES, "mini header must be 32 bytes");

typedef enum {
    MINI_PARSE_MAGIC = 0,
    MINI_PARSE_HEADER,
    MINI_PARSE_PAYLOAD,
    MINI_PARSE_CRC,
} mini_parse_state_t;

typedef enum {
    MINI_FEED_NONE = 0,
    MINI_FEED_FRAME,
    MINI_FEED_BAD_CRC,
    MINI_FEED_BAD_HEADER,
    MINI_FEED_RESET,
} mini_feed_result_t;

typedef struct {
    mini_parse_state_t state;
    uint8_t magic_hist[4];
    uint8_t magic_n;
    uint8_t header_buf[MINI_HEADER_BYTES];
    size_t header_got;
    mini_frame_header_t header;
    uint8_t *payload;
    size_t payload_cap;
    size_t payload_got;
    uint8_t crc_buf[MINI_CRC_BYTES];
    size_t crc_got;
    uint32_t crc_run;
    int64_t last_byte_us;
    uint32_t last_error;
} mini_parser_t;

uint32_t mini_crc32(const uint8_t *data, size_t len);
uint32_t mini_crc32_init(void);
uint32_t mini_crc32_update(uint32_t crc, const uint8_t *data, size_t len);
uint32_t mini_crc32_final(uint32_t crc);

void mini_parser_init(mini_parser_t *p, uint8_t *payload, size_t payload_cap);
void mini_parser_reset(mini_parser_t *p, bool timeout);
bool mini_header_valid(const mini_frame_header_t *hdr);
static inline bool mini_frame_authorized(const mini_frame_header_t *hdr, bool hidden, uint32_t epoch, uint64_t now_ms) {
    return !hidden && hdr->privacy_epoch == epoch && hdr->deadline_ms > now_ms && hdr->deadline_ms - now_ms <= 15000;
}
mini_feed_result_t mini_parser_feed(mini_parser_t *p, const uint8_t *data, size_t len, size_t *consumed, int64_t now_us);
int mini_overlay_mode(bool have_valid, int64_t boot_us, int64_t last_valid_us, int64_t now_us);

/* UI 完整就绪门闩：发布必须在 ui_create 全部完成之后。USB 不得用对象指针快照。 */
typedef struct mini_ui_gate {
    atomic_bool published;
} mini_ui_gate_t;

void mini_ui_gate_init(mini_ui_gate_t *gate);
void mini_ui_gate_publish(mini_ui_gate_t *gate);
bool mini_ui_gate_is_published(const mini_ui_gate_t *gate);

typedef struct mini_commit_ops {
    void *ctx;
    void (*lock_frame)(void *ctx);
    void (*unlock_frame)(void *ctx);
    void (*accept)(void *ctx, uint8_t page, uint32_t seq, uint16_t flags);
    void (*lock_lvgl)(void *ctx);
    void (*unlock_lvgl)(void *ctx);
    void (*present)(void *ctx, uint8_t page, uint16_t flags);
} mini_commit_ops_t;

/* 在持有 frame mutex 时采样门闩并冻结本帧决策。
 * 未就绪：只 accept/缓存，全过程不调用 present / LVGL。
 * 就绪：释放 frame mutex 后再 lock_lvgl → lock_frame → accept+present。
 * flags 随 accept 传入，须在同一把 frame 锁下记录 FOCUS 意图。 */
void mini_commit_validated_frame(mini_ui_gate_t *gate, const mini_commit_ops_t *ops,
                                 uint8_t page, uint32_t seq, uint16_t flags);

/* 合法帧的启动 FOCUS 意图：后续无 FOCUS 的缓存帧不得覆盖；用户导航后作废。 */
typedef struct mini_focus_intent {
    bool pending;
    uint8_t page;
} mini_focus_intent_t;

void mini_focus_intent_init(mini_focus_intent_t *intent);
void mini_focus_intent_note(mini_focus_intent_t *intent, uint8_t page, uint16_t flags, bool user_nav);
void mini_focus_intent_on_user_nav(mini_focus_intent_t *intent);

/* 生产启动/发布选页：未导航且 FOCUS 页已缓存则用该页，否则可见页，再否则第一张 ready。 */
uint8_t mini_select_startup_page(const bool ready[MINI_PAGE_COUNT], uint8_t visible_page,
                                 bool user_nav, const mini_focus_intent_t *intent);

/* 发布后是否把本帧呈到屏幕：FOCUS 仅在用户未导航时抢焦点。 */
bool mini_should_present_page(uint8_t page, uint16_t flags, bool user_nav,
                              uint8_t visible_page, bool visible_ready);

/* 方向/导航：固件与 host 回归共用，阈值 35px、主/副 >= 1.3。 */
mini_dir_t mini_gesture_dir(int dx, int dy);
bool mini_gesture_is_tap(int dx, int dy);
uint8_t mini_page_step(uint8_t page, mini_dir_t dir);
int mini_index_step(int index, int count, mini_dir_t dir);
bool mini_world_step(uint8_t *world, uint8_t *page, mini_dir_t dir);
int mini_power_mode(int64_t idle_us, bool hold);
int mini_power_percent(int mode);

bool mini_is_voice_overlay(uint16_t flags);
bool mini_ipv4_is_private(uint32_t addr_be);

typedef struct __attribute__((packed)) {
    uint8_t magic[4];
    uint8_t version;
    uint8_t reserved;
    uint16_t payload_len;
} mini_cmd_header_t;

_Static_assert(sizeof(mini_cmd_header_t) == MINI_CMD_HEADER_BYTES, "mini cmd header must be 8 bytes");

typedef enum {
    MINI_CMD_PARSE_MAGIC = 0,
    MINI_CMD_PARSE_HEADER,
    MINI_CMD_PARSE_PAYLOAD,
    MINI_CMD_PARSE_CRC,
} mini_cmd_parse_state_t;

typedef enum {
    MINI_CMD_FEED_NONE = 0,
    MINI_CMD_FEED_OK,
    MINI_CMD_FEED_BAD,
} mini_cmd_feed_t;

typedef struct {
    mini_cmd_parse_state_t state;
    uint8_t magic_hist[4];
    uint8_t magic_n;
    uint8_t header_buf[MINI_CMD_HEADER_BYTES];
    size_t header_got;
    mini_cmd_header_t header;
    uint8_t payload[MINI_CMD_MAX];
    size_t payload_got;
    uint8_t crc_buf[MINI_CRC_BYTES];
    size_t crc_got;
    uint32_t crc_run;
} mini_cmd_parser_t;

void mini_cmd_parser_init(mini_cmd_parser_t *p);
size_t mini_cmd_encode(const uint8_t *json, size_t json_len, uint8_t *out, size_t cap);
mini_cmd_feed_t mini_cmd_parser_feed(mini_cmd_parser_t *p, const uint8_t *data, size_t len, size_t *consumed);

#ifdef __cplusplus
}
#endif
