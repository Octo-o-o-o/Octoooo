#include "octo_shot.h"

#include <stdio.h>
#include <stdlib.h>
#include <stdatomic.h>
#include <string.h>
#include <sys/stat.h>

#include "bsp/esp-bsp.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_wifi.h"
#include "esp_hosted.h"
#include "octo_audio.h"
#include "octo_ui.h"
#include "octo_ambient.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "hal/usb_serial_jtag_ll.h"
#include "mbedtls/base64.h"
#include "octo_assistant_ui.h"
#include "octo_assistant_types.h"
#include "octo_sd.h"
#include "octo_device_status.h"

static const char *TAG = "octo_shot";
static atomic_bool s_wifi_test_running;

/* USB diagnostic: interrupt only this device, then restore normal STA startup.
 * No credentials, router settings, NVS, or Wi-Fi configuration are changed. */
static void wifi_test_task(void *arg)
{
    (void)arg;
    const esp_err_t stopped = esp_wifi_stop();
    printf("OCTO_WIFI_TEST stopped_rc=%d restore_in_ms=20000\n", (int)stopped);
    fflush(stdout);
    if (stopped == ESP_OK) {
        vTaskDelay(pdMS_TO_TICKS(20000));
        const esp_err_t started = esp_wifi_start();
        printf("OCTO_WIFI_TEST restored_rc=%d\n", (int)started);
        fflush(stdout);
    }
    atomic_store(&s_wifi_test_running, false);
    vTaskDelete(NULL);
}

#define SHOT_WIDTH 1280
#define SHOT_HEIGHT 720
#define SHOT_LINE 72

static bool valid_name(const char *name)
{
    if (name == NULL || name[0] == 0) return false;
    size_t length = strlen(name);
    if (length > 32) return false;
    for (size_t i = 0; i < length; ++i) {
        const unsigned char ch = (unsigned char)name[i];
        if (!(ch == '-' || ch == '_' || (ch >= '0' && ch <= '9') ||
              (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z'))) {
            return false;
        }
    }
    return true;
}

static size_t rle_encode(const uint8_t *data, uint32_t width, uint32_t height, uint32_t stride,
                         uint8_t *out, size_t out_size)
{
    size_t used = 0;
    uint16_t prev = 0;
    unsigned count = 0;
    for (uint32_t y = 0; y < height; ++y) {
        const uint16_t *row = (const uint16_t *)(data + (size_t)y * stride);
        for (uint32_t x = 0; x < width; ++x) {
            const uint16_t pixel = row[x];
            if (count == 0) {
                prev = pixel;
                count = 1;
            } else if (pixel == prev && count < 255) {
                count += 1;
            } else {
                if (used + 3 > out_size) return 0;
                out[used++] = (uint8_t)count;
                out[used++] = (uint8_t)(prev & 0xFF);
                out[used++] = (uint8_t)(prev >> 8);
                prev = pixel;
                count = 1;
            }
        }
    }
    if (count > 0) {
        if (used + 3 > out_size) return 0;
        out[used++] = (uint8_t)count;
        out[used++] = (uint8_t)(prev & 0xFF);
        out[used++] = (uint8_t)(prev >> 8);
    }
    return used;
}

static void emit_line(const char *line)
{
    printf("%s\n", line);
}

static void emit_payload(const uint8_t *data, size_t size)
{
    uint8_t encoded[SHOT_LINE + 8];
    size_t offset = 0;
    while (offset < size) {
        const size_t chunk = size - offset > 48 ? 48 : size - offset;
        size_t written = 0;
        if (mbedtls_base64_encode(encoded, sizeof(encoded), &written, data + offset, chunk) != 0) {
            ESP_LOGE(TAG, "base64 failed");
            return;
        }
        encoded[written] = 0;
        printf("__SHOT__%s\n", encoded);
        offset += chunk;
        /* USB-JTAG 无流控：其他任务的日志穿插会挤掉整行，每行都让出并 flush。 */
        fflush(stdout);
        vTaskDelay(1);
    }
    fflush(stdout);
}

static void save_sd(const char *name, const uint8_t *data, size_t size)
{
    if (octo_sd_mount() != ESP_OK) return;
    mkdir(OCTO_SD_MOUNT_POINT "/octoooo", 0775);
    mkdir(OCTO_SD_MOUNT_POINT "/octoooo/screenshots", 0775);
    char path[96];
    snprintf(path, sizeof(path), OCTO_SD_MOUNT_POINT "/octoooo/screenshots/%s.rle565", name);
    FILE *file = fopen(path, "wb");
    if (file == NULL) {
        ESP_LOGW(TAG, "SD write skipped");
        return;
    }
    fwrite(data, 1, size, file);
    fclose(file);
    ESP_LOGI(TAG, "saved %s (%u bytes)", path, (unsigned)size);
}

/* 快照部分要求在持锁状态下调用；编码后的 rle 由调用方负责释放。 */
static esp_err_t grab_rle(const char *name, uint8_t **rle_out, size_t *used_out,
                          uint32_t *w_out, uint32_t *h_out)
{
    lv_obj_update_layout(lv_screen_active());
    lv_refr_now(NULL);
    lv_draw_buf_t *buf = lv_snapshot_take(strcmp(name, "overlay") == 0 ? lv_layer_top() : lv_screen_active(), LV_COLOR_FORMAT_RGB565);
    if (buf == NULL || buf->data == NULL) {
        ESP_LOGE(TAG, "snapshot failed name=%s", name);
        return ESP_ERR_NO_MEM;
    }
    const uint32_t width = buf->header.w;
    const uint32_t height = buf->header.h;
    const uint32_t stride = buf->header.stride;
    const size_t cap = (size_t)width * height * 3 + 8;
    uint8_t *rle = heap_caps_malloc(cap, MALLOC_CAP_SPIRAM);
    if (rle == NULL) rle = malloc(cap);
    if (rle == NULL) {
        lv_draw_buf_destroy(buf);
        ESP_LOGE(TAG, "rle buffer failed");
        return ESP_ERR_NO_MEM;
    }
    const size_t used = rle_encode(buf->data, width, height, stride, rle, cap);
    lv_draw_buf_destroy(buf);
    if (used == 0) {
        free(rle);
        ESP_LOGE(TAG, "rle overflow name=%s", name);
        return ESP_ERR_NO_MEM;
    }
    *rle_out = rle;
    *used_out = used;
    *w_out = width;
    *h_out = height;
    return ESP_OK;
}

static esp_err_t ship_rle(const char *name, uint8_t *rle, size_t used, uint32_t width, uint32_t height)
{
    char header[160];
    snprintf(header, sizeof(header),
             "---OCTO_SHOT_BEGIN name=%s w=%lu h=%lu fmt=rle565 bytes=%lu---",
             name, (unsigned long)width, (unsigned long)height, (unsigned long)used);
    emit_line(header);
    emit_payload(rle, used);
    snprintf(header, sizeof(header), "---OCTO_SHOT_END name=%s---", name);
    emit_line(header);
    save_sd(name, rle, used);
    free(rle);
    ESP_LOGI(TAG, "captured %s rle=%lu", name, (unsigned long)used);
    return ESP_OK;
}

static esp_err_t capture(const char *name)
{
    if (!valid_name(name)) return ESP_ERR_INVALID_ARG;
    if (!bsp_display_lock(2000)) return ESP_ERR_TIMEOUT;
    uint8_t *rle = NULL;
    size_t used = 0;
    uint32_t width = 0, height = 0;
    const esp_err_t err = grab_rle(name, &rle, &used, &width, &height);
    bsp_display_unlock();
    if (err != ESP_OK) return err;
    /* A current framebuffer uses the same paced USB transport as other shots.
     * Keep unrelated logs from overrunning the USB/JTAG FIFO during transfer. */
    const esp_log_level_t previous=esp_log_level_get("*");
    esp_log_level_set("*",ESP_LOG_NONE);
    const esp_err_t result=ship_rle(name,rle,used,width,height);
    esp_log_level_set("*",previous);
    return result;
}

static void apply_event(oac_event_kind_t kind, const oac_status_t *status, const char *text,
                        const char *yes, const char *no)
{
    oac_event_t event;
    memset(&event, 0, sizeof(event));
    event.kind = kind;
    if (text != NULL) snprintf(event.text, sizeof(event.text), "%s", text);
    if (yes != NULL) snprintf(event.options[0], sizeof(event.options[0]), "%s", yes);
    if (no != NULL) snprintf(event.options[1], sizeof(event.options[1]), "%s", no);
    octo_assistant_ui_event(&event, status);
}

static void capture_assistant(void)
{
    /* USB-JTAG 无流控：其他任务的 ESP_LOG 穿插会挤掉 __SHOT__ 行，走查期间全局静音。 */
    const esp_log_level_t previous = esp_log_level_get("*");
    esp_log_level_set("*", ESP_LOG_NONE);
    oac_status_t ready = {
        .received = true,
        .supported = true,
        .stt_configured = true,
        .voice_input = true,
        .assistant_query = true,
        .activity_actions = true,
        .audio_compatible = true,
    };
    if (!bsp_display_lock(2000)) return;
    octo_assistant_ui_open();
    bsp_display_unlock();
    vTaskDelay(pdMS_TO_TICKS(80));
    (void)capture("assistant-ready");
    apply_event(OAC_EVENT_STATUS, &ready, NULL, NULL, NULL);
    vTaskDelay(pdMS_TO_TICKS(40));
    (void)capture("assistant-ready-ok");
    apply_event(OAC_EVENT_RECOGNIZED, &ready, "请你帮我查看当前正在进行中的任务有哪些。", NULL, NULL);
    vTaskDelay(pdMS_TO_TICKS(40));
    (void)capture("assistant-processing");
    apply_event(OAC_EVENT_REPLY, &ready,
                "当前有 2 项任务正在进行：\n1. 来源任务 · Claude Code · 3 分钟前\n2. 来源任务 · Codex · 刚刚\n还有 1 项在等你处理，可以说“需要我处理的任务”。\n查询范围：本设备已授权的来源任务观测，共 5 个任务。\n另有 12 条未读事项（事项不是任务，可以说“查看未读事项”）。",
                NULL, NULL);
    vTaskDelay(pdMS_TO_TICKS(40));
    (void)capture("assistant-reply");
    apply_event(OAC_EVENT_CONFIRM, &ready,
                "要把这条事项标为已读吗？\n「合成事项等待查看」\n确认后会同步到所有设备。",
                "确认标为已读", "取消");
    vTaskDelay(pdMS_TO_TICKS(40));
    (void)capture("assistant-confirm");
    apply_event(OAC_EVENT_FAILED, &ready, "没有听到声音，请靠近麦克风再说一次", NULL, NULL);
    vTaskDelay(pdMS_TO_TICKS(40));
    (void)capture("assistant-failed");
    ready.stt_configured = false;
    apply_event(OAC_EVENT_UNCONFIGURED, &ready, NULL, NULL, NULL);
    vTaskDelay(pdMS_TO_TICKS(40));
    (void)capture("assistant-unconfigured");
    ready.stt_configured = true;

    /* 项目模式合成走查：先 ESC 关掉失败态再重开面板回 A_READY；
     * 注入演示目录只改 UI 侧目标列表。TRANSCRIBED 触发真实提交，
     * 演示 project_id 会被网关拒绝 → 顺带覆盖失败态；project_done/queue_state 直接驱动 UI。 */
    const octo_key_event_t esc = { .id = OCTO_KEY_ESC };
    if (bsp_display_lock(2000)) {
        octo_assistant_ui_key(&esc);
        octo_assistant_ui_open();
        bsp_display_unlock();
    }
    /* open() 会补拉一次真实目录，响应到达会覆盖注入的演示目录；先等它落地再注入。 */
    vTaskDelay(pdMS_TO_TICKS(2500));
    apply_event(OAC_EVENT_STATUS, &ready, NULL, NULL, NULL);
    static const octo_agent_project_t demo_project = { "demo-project", "演示项目", "Codex", "rev-demo" };
    static const octo_agent_session_t demo_session = { "demo-session", "演示会话" };
    octo_assistant_ui_catalog(&demo_project, 1, &demo_session, 1, NULL);
    vTaskDelay(pdMS_TO_TICKS(60));
    (void)capture("assistant-targets");
    const octo_key_event_t right = { .id = OCTO_KEY_RIGHT };
    if (bsp_display_lock(2000)) {
        octo_assistant_ui_key(&right);
        bsp_display_unlock();
    }
    vTaskDelay(pdMS_TO_TICKS(60));
    (void)capture("assistant-target-project");
    /* 兜底：若迟到的真实目录恰好覆盖演示目录并把目标校正回通用助手，重新注入并重选项目。 */
    octo_assistant_ui_catalog(&demo_project, 1, &demo_session, 1, NULL);
    if (!octo_assistant_ui_project_round() && bsp_display_lock(2000)) {
        octo_assistant_ui_key(&right);
        bsp_display_unlock();
    }
    /* SUBMITTING 是亚秒瞬态：持递归锁注入事件并立即快照（失败回调同锁竞争被挡住），
     * 锁只覆盖到快照完成，payload 输出在锁外，失败回调能及时落地。 */
    if (bsp_display_lock(2000)) {
        apply_event(OAC_EVENT_TRANSCRIBED, &ready, "语音输入走查测试，请忽略。", NULL, NULL);
        uint8_t *rle = NULL;
        size_t used = 0;
        uint32_t width = 0, height = 0;
        const esp_err_t err = grab_rle("assistant-submitting", &rle, &used, &width, &height);
        bsp_display_unlock();
        if (err == ESP_OK) (void)ship_rle("assistant-submitting", rle, used, width, height);
    }
    /* 提交排在动作队列里（前面可能还有真实目录拉取），等失败回调把相位推到 A_FAILED。 */
    vTaskDelay(pdMS_TO_TICKS(12000));
    (void)capture("assistant-submit-failed");
    octo_assistant_ui_project_done("demo-session");
    vTaskDelay(pdMS_TO_TICKS(60));
    (void)capture("assistant-project-done");
    octo_assistant_ui_queue_state("delivery_unknown", "网关未确认送达", NULL);
    vTaskDelay(pdMS_TO_TICKS(60));
    (void)capture("assistant-delivery-unknown");
    if (bsp_display_lock(2000)) {
        octo_assistant_ui_set_root(false);
        octo_assistant_ui_set_root(true);
        bsp_display_unlock();
    }
    esp_log_level_set("*", previous);
}

static void handle_line(char *line)
{
    while (line[0] == ' ' || line[0] == '\t') ++line;
    size_t length = strlen(line);
    while (length > 0 && (line[length - 1] == ' ' || line[length - 1] == '\t')) {
        line[--length] = 0;
    }
    if (strcmp(line, "octo status") == 0) {
        octo_device_status_t status;
        octo_device_status_copy(&status);
        printf("OCTO_STATUS battery_known=%u battery_percent=%u battery_mv=%u battery_current_ma=%d charging=%u wifi_known=%u wifi_connected=%u wifi_rssi=%d wifi_bars=%u\n",
               status.battery_known, status.battery_percent, status.battery_mv,
               status.battery_current_ma, status.charging, status.wifi_known,
               status.wifi_connected, status.wifi_rssi, octo_device_status_wifi_bars(&status));
        fflush(stdout);
        return;
    }
    if (strcmp(line, "octo wifi test") == 0) {
        if (atomic_exchange(&s_wifi_test_running, true)) {
            printf("OCTO_WIFI_TEST busy\n");
        } else if (xTaskCreate(wifi_test_task, "wifi_test", 4096, NULL, 3, NULL) != pdPASS) {
            atomic_store(&s_wifi_test_running, false);
            printf("OCTO_WIFI_TEST start_failed\n");
        } else {
            printf("OCTO_WIFI_TEST started\n");
        }
        fflush(stdout);
        return;
    }
    if (strcmp(line, "octo memory") == 0) {
        printf("OCTO_MEMORY internal_free=%u internal_largest=%u dma_free=%u dma_largest=%u psram_free=%u\n",
               (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
               (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
               (unsigned)heap_caps_get_free_size(MALLOC_CAP_DMA),
               (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_DMA),
               (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
        fflush(stdout);
        return;
    }
    if (strcmp(line, "octo c6") == 0) {
        esp_hosted_coprocessor_fwver_t version = {0};
        const int rc = esp_hosted_get_coprocessor_fwversion(&version);
        if (rc == ESP_OK) {
            printf("OCTO_C6 rpc_rc=0 version=%u.%u.%u\n",
                   (unsigned)version.major1, (unsigned)version.minor1, (unsigned)version.patch1);
        } else {
            printf("OCTO_C6 rpc_rc=%d version=unknown\n", rc);
        }
        fflush(stdout);
        return;
    }
    if (strcmp(line, "octo wifi reconnect") == 0) {
        printf("OCTO_WIFI disconnect_rc=%d\n", (int)esp_wifi_disconnect());
        fflush(stdout);
        return;
    }
    if (strcmp(line, "octo audio probe") == 0) {
        printf("OCTO_AUDIO probe_rc=%d upload=disabled\n", (int)octo_audio_probe());
        fflush(stdout);
        return;
    }
    if (strcmp(line, "octo audio cancel") == 0) {
        octo_audio_cancel();
        printf("OCTO_AUDIO cancel_requested\n");
        fflush(stdout);
        return;
    }
    if (strcmp(line, "octo ps") == 0 || strncmp(line, "octo ps ", 8) == 0) {
        const char *arg = line + 7;
        while (*arg == ' ') ++arg;
        if (*arg) {
            wifi_ps_type_t mode;
            if (strcmp(arg, "none") == 0) mode = WIFI_PS_NONE;
            else if (strcmp(arg, "min") == 0) mode = WIFI_PS_MIN_MODEM;
            else if (strcmp(arg, "max") == 0) mode = WIFI_PS_MAX_MODEM;
            else {
                printf("OCTO_WIFI ps=bad-arg use none|min|max\n");
                fflush(stdout);
                return;
            }
            printf("OCTO_WIFI set_ps(%d) rc=%d\n", (int)mode, (int)esp_wifi_set_ps(mode));
        }
        wifi_ps_type_t ps = WIFI_PS_NONE;
        const esp_err_t rc = esp_wifi_get_ps(&ps);
        wifi_ap_record_t ap;
        memset(&ap, 0, sizeof(ap));
        const esp_err_t ap_rc = esp_wifi_sta_get_ap_info(&ap);
        printf("OCTO_WIFI ps=%d(get_rc=%d) rssi=%d(ap_rc=%d)\n",
               (int)ps, (int)rc, (int)ap.rssi, (int)ap_rc);
        fflush(stdout);
        return;
    }
    if (strcmp(line, "octo tasks") == 0) {
#if CONFIG_FREERTOS_USE_TRACE_FACILITY
        const UBaseType_t n = uxTaskGetNumberOfTasks();
        TaskStatus_t *st = malloc(n * sizeof(*st));
        if (st == NULL) {
            printf("OCTO_TASKS alloc failed\n");
        } else {
            static const char state_chr[] = "XRBSDI";
            const UBaseType_t got = uxTaskGetSystemState(st, n, NULL);
            printf("OCTO_TASKS count=%u\n", (unsigned)got);
            for (UBaseType_t i = 0; i < got; ++i) {
                const UBaseType_t s = (UBaseType_t)st[i].eCurrentState;
                printf("task %-20s st=%c prio=%2u hwm=%u\n",
                       st[i].pcTaskName, s < 6 ? state_chr[s] : '?',
                       (unsigned)st[i].uxCurrentPriority,
                       (unsigned)st[i].usStackHighWaterMark);
            }
            free(st);
        }
#else
        printf("OCTO_TASKS trace facility disabled\n");
#endif
        fflush(stdout);
        return;
    }
    /* Local navigation only. These routes cannot inject content, authorize,
     * record, send a reply, or mark a reminder read. */
    if(!strcmp(line,"octo style console")||!strcmp(line,"octo style simple")){
        if(bsp_display_lock(1000)){octo_ui_set_console(!strcmp(line+11,"console"));bsp_display_unlock();printf("OCTO_STYLE %s\n",line+11);fflush(stdout);}return;
    }
    if (strncmp(line,"octo view ",10)==0) {
        if(octo_audio_is_recording())return;
        if(!bsp_display_lock(1000))return;
        if(!strcmp(line+10,"personal"))octo_ui_open_personal();
        else if(!strcmp(line+10,"attention"))octo_ui_open_attention();
        else if(!strcmp(line+10,"usage"))octo_ui_open_usage();
        else if(!strcmp(line+10,"ambient"))octo_ui_open_ambient();
        else if(!strcmp(line+10,"voice"))octo_ui_open_voice();
        else if(!strcmp(line+10,"settings"))octo_ui_open_settings();
        else if(!strcmp(line+10,"consumption"))octo_ui_open_consumption();
        else if(!strcmp(line+10,"ambient-editor"))octo_ui_open_ambient_editor();
        else if(!strcmp(line+10,"ambient-navigation")){octo_ui_open_ambient();octo_ambient_reveal_navigation();}
        bsp_display_unlock();
        printf("OCTO_VIEW opened=%s\n",line+10);fflush(stdout);return;
    }
    if (strcmp(line, "octo shot") == 0 || strcmp(line, "octo shot current") == 0) {
        (void)capture("current");
        return;
    }
    if (strcmp(line, "octo shot assistant") == 0) {
        capture_assistant();
        return;
    }
    if (strncmp(line, "octo shot ", 10) == 0) {
        const char *name = line + 10;
        if (valid_name(name)) (void)capture(name);
        else ESP_LOGW(TAG, "bad shot name");
    }
}

static void shot_task(void *arg)
{
    (void)arg;
    char line[96];
    size_t used = 0;
    ESP_LOGI(TAG, "ready; send 'octo shot' or 'octo shot assistant' on USB-C JTAG");
    for (;;) {
        uint8_t byte = 0;
        if (usb_serial_jtag_ll_rxfifo_data_available() &&
            usb_serial_jtag_ll_read_rxfifo(&byte, 1) == 1) {
            if (byte == '\n' || byte == '\r') {
                if (used > 0) {
                    line[used] = 0;
                    handle_line(line);
                    used = 0;
                }
            } else if (used + 1 < sizeof(line)) {
                line[used++] = (char)byte;
            } else {
                used = 0;
            }
        } else {
            vTaskDelay(pdMS_TO_TICKS(20));
        }
    }
}

void octo_shot_start(void)
{
    if (xTaskCreate(shot_task, "octo_shot", 8192, NULL, 3, NULL) != pdPASS) {
        ESP_LOGW(TAG, "shot task not started");
    }
}
