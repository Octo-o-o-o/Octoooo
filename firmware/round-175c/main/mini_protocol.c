#include "mini_protocol.h"

#include <string.h>

static const uint8_t k_magic[4] = {MINI_MAGIC0, MINI_MAGIC1, MINI_MAGIC2, MINI_MAGIC3};

uint32_t mini_crc32_init(void)
{
    return 0xFFFFFFFFu;
}

uint32_t mini_crc32_update(uint32_t crc, const uint8_t *data, size_t len)
{
    for (size_t i = 0; i < len; i++) {
        crc ^= data[i];
        for (int b = 0; b < 8; b++) {
            uint32_t bit = crc & 1u;
            crc >>= 1;
            if (bit) {
                crc ^= 0xEDB88320u;
            }
        }
    }
    return crc;
}

uint32_t mini_crc32_final(uint32_t crc)
{
    return crc ^ 0xFFFFFFFFu;
}

uint32_t mini_crc32(const uint8_t *data, size_t len)
{
    return mini_crc32_final(mini_crc32_update(mini_crc32_init(), data, len));
}

void mini_parser_reset(mini_parser_t *p, bool timeout)
{
    (void)timeout;
    p->state = MINI_PARSE_MAGIC;
    p->magic_n = 0;
    p->header_got = 0;
    p->payload_got = 0;
    p->crc_got = 0;
    p->crc_run = mini_crc32_init();
    memset(&p->header, 0, sizeof(p->header));
}

void mini_parser_init(mini_parser_t *p, uint8_t *payload, size_t payload_cap)
{
    memset(p, 0, sizeof(*p));
    p->payload = payload;
    p->payload_cap = payload_cap;
    mini_parser_reset(p, false);
}

bool mini_header_valid(const mini_frame_header_t *hdr)
{
    if (hdr->magic[0] != MINI_MAGIC0 || hdr->magic[1] != MINI_MAGIC1 ||
        hdr->magic[2] != MINI_MAGIC2 || hdr->magic[3] != MINI_MAGIC3) {
        return false;
    }
    if (hdr->version != MINI_VERSION) {
        return false;
    }
    if (hdr->page >= MINI_PAGE_COUNT) {
        return false;
    }
    if (hdr->width != MINI_WIDTH || hdr->height != MINI_HEIGHT) {
        return false;
    }
    if (hdr->payload_len != MINI_PAYLOAD_BYTES) {
        return false;
    }
    return true;
}

static void magic_push(mini_parser_t *p, uint8_t b)
{
    if (p->magic_n < 4) {
        p->magic_hist[p->magic_n++] = b;
        return;
    }
    p->magic_hist[0] = p->magic_hist[1];
    p->magic_hist[1] = p->magic_hist[2];
    p->magic_hist[2] = p->magic_hist[3];
    p->magic_hist[3] = b;
}

static bool magic_hit(const mini_parser_t *p)
{
    return p->magic_n == 4 && memcmp(p->magic_hist, k_magic, 4) == 0;
}

mini_feed_result_t mini_parser_feed(mini_parser_t *p, const uint8_t *data, size_t len, size_t *consumed, int64_t now_us)
{
    if (consumed) {
        *consumed = 0;
    }
    if (p->state != MINI_PARSE_MAGIC && p->last_byte_us != 0 &&
        now_us - p->last_byte_us > (int64_t)MINI_FRAME_TIMEOUT_MS * 1000) {
        mini_parser_reset(p, true);
        p->last_error = MINI_FEED_RESET;
    }

    for (size_t i = 0; i < len; i++) {
        uint8_t b = data[i];
        p->last_byte_us = now_us;
        if (consumed) {
            *consumed = i + 1;
        }

        if (p->state == MINI_PARSE_MAGIC) {
            magic_push(p, b);
            if (magic_hit(p)) {
                memcpy(p->header_buf, k_magic, 4);
                p->header_got = 4;
                p->magic_n = 0;
                p->crc_run = mini_crc32_update(mini_crc32_init(), k_magic, 4);
                p->state = MINI_PARSE_HEADER;
            }
            continue;
        }

        if (p->state == MINI_PARSE_HEADER) {
            p->header_buf[p->header_got++] = b;
            p->crc_run = mini_crc32_update(p->crc_run, &b, 1);
            if (p->header_got < MINI_HEADER_BYTES) {
                continue;
            }
            memcpy(&p->header, p->header_buf, MINI_HEADER_BYTES);
            if (!mini_header_valid(&p->header) || p->payload == NULL ||
                p->payload_cap < MINI_PAYLOAD_BYTES) {
                mini_parser_reset(p, false);
                p->last_error = MINI_FEED_BAD_HEADER;
                return MINI_FEED_BAD_HEADER;
            }
            p->payload_got = 0;
            p->state = MINI_PARSE_PAYLOAD;
            continue;
        }

        if (p->state == MINI_PARSE_PAYLOAD) {
            if (p->payload_got >= MINI_PAYLOAD_BYTES) {
                mini_parser_reset(p, false);
                p->last_error = MINI_FEED_BAD_HEADER;
                return MINI_FEED_BAD_HEADER;
            }
            p->payload[p->payload_got++] = b;
            p->crc_run = mini_crc32_update(p->crc_run, &b, 1);
            if (p->payload_got < MINI_PAYLOAD_BYTES) {
                continue;
            }
            p->crc_got = 0;
            p->state = MINI_PARSE_CRC;
            continue;
        }

        if (p->state == MINI_PARSE_CRC) {
            p->crc_buf[p->crc_got++] = b;
            if (p->crc_got < MINI_CRC_BYTES) {
                continue;
            }
            uint32_t got = (uint32_t)p->crc_buf[0] |
                           ((uint32_t)p->crc_buf[1] << 8) |
                           ((uint32_t)p->crc_buf[2] << 16) |
                           ((uint32_t)p->crc_buf[3] << 24);
            uint32_t expect = mini_crc32_final(p->crc_run);
            if (got != expect) {
                mini_parser_reset(p, false);
                p->last_error = MINI_FEED_BAD_CRC;
                return MINI_FEED_BAD_CRC;
            }
            /* Keep header/payload for the caller; they re-init afterwards. */
            p->state = MINI_PARSE_MAGIC;
            p->magic_n = 0;
            p->header_got = 0;
            p->payload_got = 0;
            p->crc_got = 0;
            return MINI_FEED_FRAME;
        }
    }
    return MINI_FEED_NONE;
}

int mini_overlay_mode(bool have_valid, int64_t boot_us, int64_t last_valid_us, int64_t now_us)
{
    const int64_t stall_us = (int64_t)MINI_STALL_MS * 1000;
    if (have_valid) {
        return (now_us - last_valid_us > stall_us) ? MINI_OVERLAY_LOST : MINI_OVERLAY_OFF;
    }
    return (now_us - boot_us > stall_us) ? MINI_OVERLAY_LOST : MINI_OVERLAY_WAIT;
}

void mini_ui_gate_init(mini_ui_gate_t *gate)
{
    atomic_store_explicit(&gate->published, false, memory_order_relaxed);
}

void mini_ui_gate_publish(mini_ui_gate_t *gate)
{
    atomic_store_explicit(&gate->published, true, memory_order_release);
}

bool mini_ui_gate_is_published(const mini_ui_gate_t *gate)
{
    return atomic_load_explicit(&gate->published, memory_order_acquire);
}

void mini_commit_validated_frame(mini_ui_gate_t *gate, const mini_commit_ops_t *ops,
                                 uint8_t page, uint32_t seq, uint16_t flags)
{
    /* 与 publish 共用 frame mutex：采样与缓存页/have_valid/FOCUS 对 UI 发布可见。 */
    ops->lock_frame(ops->ctx);
    if (!mini_ui_gate_is_published(gate)) {
        ops->accept(ops->ctx, page, seq, flags);
        ops->unlock_frame(ops->ctx);
        return;
    }
    ops->unlock_frame(ops->ctx);

    ops->lock_lvgl(ops->ctx);
    ops->lock_frame(ops->ctx);
    ops->accept(ops->ctx, page, seq, flags);
    ops->present(ops->ctx, page, flags);
    ops->unlock_frame(ops->ctx);
    ops->unlock_lvgl(ops->ctx);
}

void mini_focus_intent_init(mini_focus_intent_t *intent)
{
    intent->pending = false;
    intent->page = 0;
}

void mini_focus_intent_note(mini_focus_intent_t *intent, uint8_t page, uint16_t flags, bool user_nav)
{
    if (page >= MINI_PAGE_COUNT) {
        return;
    }
    if (user_nav) {
        return;
    }
    if ((flags & MINI_FLAG_FOCUS) == 0) {
        return;
    }
    intent->pending = true;
    intent->page = page;
}

void mini_focus_intent_on_user_nav(mini_focus_intent_t *intent)
{
    intent->pending = false;
}

uint8_t mini_select_startup_page(const bool ready[MINI_PAGE_COUNT], uint8_t visible_page,
                                 bool user_nav, const mini_focus_intent_t *intent)
{
    if (!user_nav && intent && intent->pending && intent->page < MINI_PAGE_COUNT &&
        ready[intent->page]) {
        return intent->page;
    }
    if (visible_page < MINI_PAGE_COUNT && ready[visible_page]) {
        return visible_page;
    }
    for (uint8_t i = 0; i < MINI_PAGE_COUNT; i++) {
        if (ready[i]) {
            return i;
        }
    }
    return 0;
}

bool mini_should_present_page(uint8_t page, uint16_t flags, bool user_nav,
                              uint8_t visible_page, bool visible_ready)
{
    if (page >= MINI_PAGE_COUNT) {
        return false;
    }
    bool focus = ((flags & MINI_FLAG_FOCUS) != 0) && !user_nav;
    return focus || visible_page == page || !visible_ready;
}

static int iabs_int(int v)
{
    return v < 0 ? -v : v;
}

mini_dir_t mini_gesture_dir(int dx, int dy)
{
    int ax = iabs_int(dx);
    int ay = iabs_int(dy);
    int primary = ax > ay ? ax : ay;
    int secondary = ax > ay ? ay : ax;
    if (primary < MINI_GESTURE_THRESHOLD_PX) {
        return MINI_DIR_NONE;
    }
    /* 主/副 >= 1.3 → primary * 10 >= secondary * 13；否则不分方向、也不当 tap。 */
    if ((long)secondary * (long)MINI_GESTURE_RATIO_NUM >
        (long)primary * (long)MINI_GESTURE_RATIO_DEN) {
        return MINI_DIR_NONE;
    }
    if (ax >= ay) {
        return dx < 0 ? MINI_DIR_LEFT : MINI_DIR_RIGHT;
    }
    return dy < 0 ? MINI_DIR_UP : MINI_DIR_DOWN;
}

bool mini_gesture_is_tap(int dx, int dy)
{
    int ax = iabs_int(dx);
    int ay = iabs_int(dy);
    int primary = ax > ay ? ax : ay;
    return primary < MINI_GESTURE_THRESHOLD_PX;
}

uint8_t mini_page_step(uint8_t page, mini_dir_t dir)
{
    if (page >= MINI_PAGE_COUNT) {
        page = 0;
    }
    if (dir == MINI_DIR_LEFT) {
        return (uint8_t)((page + 1u) % MINI_PAGE_COUNT);
    }
    if (dir == MINI_DIR_RIGHT) {
        return (uint8_t)((page + MINI_PAGE_COUNT - 1u) % MINI_PAGE_COUNT);
    }
    return page;
}

bool mini_is_voice_overlay(uint16_t flags)
{
    return (flags & MINI_FLAG_VOICE) != 0;
}

bool mini_ipv4_is_private(uint32_t addr)
{
    uint8_t b0 = (uint8_t)(addr >> 24);
    uint8_t b1 = (uint8_t)(addr >> 16);
    if (b0 == 127 || b0 == 10) {
        return true;
    }
    if (b0 == 192 && b1 == 168) {
        return true;
    }
    if (b0 == 172 && b1 >= 16 && b1 <= 31) {
        return true;
    }
    return false;
}

static const uint8_t k_cmd_magic[4] = {MINI_MAGIC0, MINI_MAGIC1, MINI_MAGIC2, MINI_CMD_MAGIC3};

void mini_cmd_parser_init(mini_cmd_parser_t *p)
{
    memset(p, 0, sizeof(*p));
}

size_t mini_cmd_encode(const uint8_t *json, size_t json_len, uint8_t *out, size_t cap)
{
    if (json == NULL || out == NULL || json_len == 0 || json_len > MINI_CMD_MAX) {
        return 0;
    }
    size_t need = MINI_CMD_HEADER_BYTES + json_len + MINI_CRC_BYTES;
    if (cap < need) {
        return 0;
    }
    out[0] = MINI_MAGIC0;
    out[1] = MINI_MAGIC1;
    out[2] = MINI_MAGIC2;
    out[3] = MINI_CMD_MAGIC3;
    out[4] = MINI_VERSION;
    out[5] = 0;
    out[6] = (uint8_t)(json_len & 0xFF);
    out[7] = (uint8_t)((json_len >> 8) & 0xFF);
    memcpy(out + MINI_CMD_HEADER_BYTES, json, json_len);
    uint32_t crc = mini_crc32(out, MINI_CMD_HEADER_BYTES + json_len);
    size_t off = MINI_CMD_HEADER_BYTES + json_len;
    out[off] = (uint8_t)crc;
    out[off + 1] = (uint8_t)(crc >> 8);
    out[off + 2] = (uint8_t)(crc >> 16);
    out[off + 3] = (uint8_t)(crc >> 24);
    return need;
}

mini_cmd_feed_t mini_cmd_parser_feed(mini_cmd_parser_t *p, const uint8_t *data, size_t len, size_t *consumed)
{
    if (consumed) {
        *consumed = 0;
    }
    for (size_t i = 0; i < len; i++) {
        uint8_t b = data[i];
        if (consumed) {
            *consumed = i + 1;
        }
        if (p->state == MINI_CMD_PARSE_MAGIC) {
            if (p->magic_n < 4) {
                p->magic_hist[p->magic_n++] = b;
            } else {
                p->magic_hist[0] = p->magic_hist[1];
                p->magic_hist[1] = p->magic_hist[2];
                p->magic_hist[2] = p->magic_hist[3];
                p->magic_hist[3] = b;
            }
            if (p->magic_n == 4 && memcmp(p->magic_hist, k_cmd_magic, 4) == 0) {
                memcpy(p->header_buf, k_cmd_magic, 4);
                p->header_got = 4;
                p->magic_n = 0;
                p->crc_run = mini_crc32_update(mini_crc32_init(), k_cmd_magic, 4);
                p->state = MINI_CMD_PARSE_HEADER;
            }
            continue;
        }
        if (p->state == MINI_CMD_PARSE_HEADER) {
            p->header_buf[p->header_got++] = b;
            p->crc_run = mini_crc32_update(p->crc_run, &b, 1);
            if (p->header_got < MINI_CMD_HEADER_BYTES) {
                continue;
            }
            memcpy(&p->header, p->header_buf, MINI_CMD_HEADER_BYTES);
            if (p->header.version != MINI_VERSION || p->header.payload_len == 0 ||
                p->header.payload_len > MINI_CMD_MAX) {
                mini_cmd_parser_init(p);
                return MINI_CMD_FEED_BAD;
            }
            p->payload_got = 0;
            p->state = MINI_CMD_PARSE_PAYLOAD;
            continue;
        }
        if (p->state == MINI_CMD_PARSE_PAYLOAD) {
            p->payload[p->payload_got++] = b;
            p->crc_run = mini_crc32_update(p->crc_run, &b, 1);
            if (p->payload_got < p->header.payload_len) {
                continue;
            }
            p->crc_got = 0;
            p->state = MINI_CMD_PARSE_CRC;
            continue;
        }
        if (p->state == MINI_CMD_PARSE_CRC) {
            p->crc_buf[p->crc_got++] = b;
            if (p->crc_got < MINI_CRC_BYTES) {
                continue;
            }
            uint32_t got = (uint32_t)p->crc_buf[0] | ((uint32_t)p->crc_buf[1] << 8) |
                           ((uint32_t)p->crc_buf[2] << 16) | ((uint32_t)p->crc_buf[3] << 24);
            uint32_t expect = mini_crc32_final(p->crc_run);
            if (got != expect) {
                mini_cmd_parser_init(p);
                return MINI_CMD_FEED_BAD;
            }
            p->state = MINI_CMD_PARSE_MAGIC;
            p->magic_n = 0;
            return MINI_CMD_FEED_OK;
        }
    }
    return MINI_CMD_FEED_NONE;
}

int mini_index_step(int index, int count, mini_dir_t dir)
{
    if (count <= 0) {
        return 0;
    }
    if (index < 0) {
        index = 0;
    } else if (index >= count) {
        index = count - 1;
    }
    if (dir == MINI_DIR_UP) {
        return (index + 1) % count;
    }
    if (dir == MINI_DIR_DOWN) {
        return (index + count - 1) % count;
    }
    return index;
}

bool mini_world_step(uint8_t *world, uint8_t *page, mini_dir_t dir)
{
    if (world == NULL || page == NULL) {
        return false;
    }
    if (dir != MINI_DIR_LEFT && dir != MINI_DIR_RIGHT) {
        return false;
    }
    if (*world != MINI_WORLD_AI) {
        *world = MINI_WORLD_AI;
        *page = (dir == MINI_DIR_LEFT) ? MINI_PAGE_QUOTA : MINI_PAGE_ATTENTION;
        return true;
    }
    if (*page >= MINI_PAGE_COUNT) {
        *page = MINI_PAGE_QUOTA;
    }
    if (dir == MINI_DIR_LEFT) {
        if (*page >= MINI_PAGE_ATTENTION) {
            *world = MINI_WORLD_HOME;
            return true;
        }
        *page = (uint8_t)(*page + 1u);
        return true;
    }
    if (*page == MINI_PAGE_QUOTA) {
        *world = MINI_WORLD_HOME;
        return true;
    }
    *page = (uint8_t)(*page - 1u);
    return true;
}

int mini_power_mode(int64_t idle_us, bool hold)
{
    if (hold || idle_us < 0) {
        return MINI_POWER_ACTIVE;
    }
    if (idle_us >= (int64_t)MINI_POWER_OFF_MS * 1000) {
        return MINI_POWER_OFF;
    }
    if (idle_us >= (int64_t)MINI_POWER_DIM_MS * 1000) {
        return MINI_POWER_DIM;
    }
    return MINI_POWER_ACTIVE;
}

int mini_power_percent(int mode)
{
    if (mode == MINI_POWER_DIM) {
        return MINI_POWER_DIM_PERCENT;
    }
    if (mode == MINI_POWER_OFF) {
        return 0;
    }
    return MINI_BACKLIGHT_PERCENT;
}
