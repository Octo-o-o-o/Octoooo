#include "octo_keys.h"

#include <string.h>

#include "bsp/esp-bsp.h"
#include "driver/i2c_master.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "usb/hid_host.h"
#include "usb/hid_usage_keyboard.h"

#define OCTO_KB_I2C_PORT I2C_NUM_0
#define OCTO_KB_SDA GPIO_NUM_0
#define OCTO_KB_SCL GPIO_NUM_1
#define OCTO_KB_ADDR 0x6D
#define OCTO_KB_REG_INT_CFG 0x00
#define OCTO_KB_REG_INT_STAT 0x01
#define OCTO_KB_REG_EVENT_NUM 0x02
#define OCTO_KB_REG_MODE 0x10
#define OCTO_KB_REG_HID 0x30
#define OCTO_KB_REG_VERSION 0xFE
#define OCTO_KB_MODE_HID 1
#define OCTO_KB_EMPTY 0xFF
#define OCTO_KB_HZ 100000
#define OCTO_KB_TIMEOUT_MS 50

static const char *TAG = "octo_keys";

#define OCTO_KEYS_HID_MAX 6

typedef struct {
    hid_host_device_handle_t handle;
    hid_host_driver_event_t event;
} hid_dev_event_t;

static QueueHandle_t s_dev_queue;
static QueueHandle_t s_key_queue;
static i2c_master_dev_handle_t s_kb_dev;
static bool s_caps;

static const uint8_t s_ascii[57][2] = {
    {0, 0},   {0, 0},   {0, 0},   {0, 0},
    {'a', 'A'}, {'b', 'B'}, {'c', 'C'}, {'d', 'D'}, {'e', 'E'}, {'f', 'F'},
    {'g', 'G'}, {'h', 'H'}, {'i', 'I'}, {'j', 'J'}, {'k', 'K'}, {'l', 'L'},
    {'m', 'M'}, {'n', 'N'}, {'o', 'O'}, {'p', 'P'}, {'q', 'Q'}, {'r', 'R'},
    {'s', 'S'}, {'t', 'T'}, {'u', 'U'}, {'v', 'V'}, {'w', 'W'}, {'x', 'X'},
    {'y', 'Y'}, {'z', 'Z'},
    {'1', '!'}, {'2', '@'}, {'3', '#'}, {'4', '$'}, {'5', '%'},
    {'6', '^'}, {'7', '&'}, {'8', '*'}, {'9', '('}, {'0', ')'},
    {0, 0}, {0, 0}, {'\b', '\b'}, {0, 0}, {' ', ' '},
    {'-', '_'}, {'=', '+'}, {'[', '{'}, {']', '}'}, {'\\', '|'},
    {'\\', '|'}, {';', ':'}, {'\'', '"'}, {'`', '~'}, {',', '<'},
    {'.', '>'}, {'/', '?'},
};

static bool key_in(const uint8_t *keys, uint8_t code)
{
    for (int i = 0; i < OCTO_KEYS_HID_MAX; ++i) {
        if (keys[i] == code) {
            return true;
        }
    }
    return false;
}

static void post_key(octo_key_id_t id, char ch, bool shift)
{
    if (s_key_queue == NULL || id == OCTO_KEY_NONE) {
        return;
    }
    const octo_key_event_t event = { .id = id, .ch = ch, .shift = shift };
    (void)xQueueSend(s_key_queue, &event, 0);
}

static octo_key_id_t map_special(uint8_t code)
{
    switch (code) {
    case HID_KEY_ENTER:
    case HID_KEY_KEYPAD_ENTER:
        return OCTO_KEY_ENTER;
    case HID_KEY_ESC:
        return OCTO_KEY_ESC;
    case HID_KEY_DEL:
        return OCTO_KEY_BACKSPACE;
    case HID_KEY_TAB:
        return OCTO_KEY_TAB;
    case HID_KEY_SPACE:
        return OCTO_KEY_SPACE;
    case HID_KEY_UP:
        return OCTO_KEY_UP;
    case HID_KEY_DOWN:
        return OCTO_KEY_DOWN;
    case HID_KEY_LEFT:
        return OCTO_KEY_LEFT;
    case HID_KEY_RIGHT:
        return OCTO_KEY_RIGHT;
    case HID_KEY_PAGEUP:
        return OCTO_KEY_PAGE_UP;
    case HID_KEY_PAGEDOWN:
        return OCTO_KEY_PAGE_DOWN;
    case HID_KEY_HOME:
        return OCTO_KEY_HOME;
    case HID_KEY_END:
        return OCTO_KEY_END;
    case HID_KEY_VOLUME_DOWN:
        return OCTO_KEY_VOL_DOWN;
    case HID_KEY_VOLUME_UP:
        return OCTO_KEY_VOL_UP;
    case HID_KEY_PAUSE:
        return OCTO_KEY_PLAY;
    case HID_KEY_F5:
        return OCTO_KEY_PAGE_UP;
    default:
        return OCTO_KEY_NONE;
    }
}

static void emit_code(uint8_t code, uint8_t modifier)
{
    if (code == HID_KEY_CAPS_LOCK) {
        s_caps = !s_caps;
        return;
    }
    const bool shift = (modifier & (HID_LEFT_SHIFT | HID_RIGHT_SHIFT)) != 0;
    const octo_key_id_t special = map_special(code);
    if (special != OCTO_KEY_NONE) {
        post_key(special, 0, shift);
        return;
    }
    if (code == HID_KEY_DELETE || code == HID_KEY_KEYPAD_DELETE) {
        post_key(OCTO_KEY_BACKSPACE, 0, shift);
        return;
    }
    if (code >= HID_KEY_KEYPAD_1 && code <= HID_KEY_KEYPAD_9) {
        post_key(OCTO_KEY_CHAR, (char)('1' + (code - HID_KEY_KEYPAD_1)), shift);
        return;
    }
    if (code == HID_KEY_KEYPAD_0) {
        post_key(OCTO_KEY_CHAR, '0', shift);
        return;
    }
    if (code < HID_KEY_A || code > HID_KEY_SLASH) {
        return;
    }
    char ch = (char)s_ascii[code][shift ? 1 : 0];
    if (ch >= 'a' && ch <= 'z' && s_caps) {
        ch = (char)(ch - 'a' + 'A');
    } else if (ch >= 'A' && ch <= 'Z' && s_caps && !shift) {
        ch = (char)(ch - 'A' + 'a');
    }
    if (ch != 0) {
        post_key(OCTO_KEY_CHAR, ch, shift);
    }
}

static void parse_boot_report(const uint8_t *data, int length)
{
    if (data == NULL || length < 8) {
        return;
    }
    static uint8_t prev[OCTO_KEYS_HID_MAX];
    const uint8_t modifier = data[0];
    const uint8_t *keys = data + 2;
    for (int i = 0; i < OCTO_KEYS_HID_MAX; ++i) {
        if (prev[i] > HID_KEY_ERROR_UNDEFINED && !key_in(keys, prev[i])) {
            /* release ignored */
        }
        if (keys[i] > HID_KEY_ERROR_UNDEFINED && !key_in(prev, keys[i])) {
            emit_code(keys[i], modifier);
        }
    }
    memcpy(prev, keys, OCTO_KEYS_HID_MAX);
}

static void interface_callback(hid_host_device_handle_t handle, const hid_host_interface_event_t event,
                               void *arg)
{
    (void)arg;
    hid_host_dev_params_t params = { 0 };
    if (hid_host_device_get_params(handle, &params) != ESP_OK) {
        return;
    }
    if (event == HID_HOST_INTERFACE_EVENT_DISCONNECTED) {
        ESP_LOGI(TAG, "HID disconnected proto=%d", (int)params.proto);
        (void)hid_host_device_close(handle);
        return;
    }
    if (event != HID_HOST_INTERFACE_EVENT_INPUT_REPORT) {
        return;
    }
    uint8_t data[64] = { 0 };
    size_t length = 0;
    if (hid_host_device_get_raw_input_report_data(handle, data, sizeof(data), &length) != ESP_OK) {
        return;
    }
    if (params.proto == HID_PROTOCOL_MOUSE) {
        return;
    }
    if (params.proto == HID_PROTOCOL_KEYBOARD ||
        (params.proto == HID_PROTOCOL_NONE && length >= 8)) {
        parse_boot_report(data, (int)length);
    }
}

static void open_hid_device(hid_host_device_handle_t handle)
{
    hid_host_dev_params_t params = { 0 };
    if (hid_host_device_get_params(handle, &params) != ESP_OK) {
        return;
    }
    ESP_LOGI(TAG, "HID connected proto=%d subclass=%d", (int)params.proto, (int)params.sub_class);
    const hid_host_device_config_t config = {
        .callback = interface_callback,
        .callback_arg = NULL,
    };
    if (hid_host_device_open(handle, &config) != ESP_OK) {
        ESP_LOGW(TAG, "HID open failed");
        return;
    }
    if (params.sub_class == HID_SUBCLASS_BOOT_INTERFACE) {
        (void)hid_class_request_set_protocol(handle, HID_REPORT_PROTOCOL_BOOT);
        if (params.proto == HID_PROTOCOL_KEYBOARD) {
            (void)hid_class_request_set_idle(handle, 0, 0);
        }
    }
    if (hid_host_device_start(handle) != ESP_OK) {
        ESP_LOGW(TAG, "HID start failed");
        (void)hid_host_device_close(handle);
    }
}

static void hid_device_callback(hid_host_device_handle_t handle, const hid_host_driver_event_t event,
                                void *arg)
{
    (void)arg;
    if (s_dev_queue == NULL) {
        return;
    }
    const hid_dev_event_t message = { .handle = handle, .event = event };
    (void)xQueueSend(s_dev_queue, &message, 0);
}

static void keys_task(void *arg)
{
    (void)arg;
    hid_dev_event_t message;
    while (xQueueReceive(s_dev_queue, &message, portMAX_DELAY) == pdTRUE) {
        if (message.event == HID_HOST_DRIVER_EVENT_CONNECTED) {
            open_hid_device(message.handle);
        }
    }
    vTaskDelete(NULL);
}

static esp_err_t kb_write(uint8_t reg, uint8_t value)
{
    const uint8_t data[2] = { reg, value };
    return i2c_master_transmit(s_kb_dev, data, sizeof(data), OCTO_KB_TIMEOUT_MS);
}

static esp_err_t kb_read(uint8_t reg, uint8_t *out, size_t length)
{
    return i2c_master_transmit_receive(s_kb_dev, &reg, 1, out, length, OCTO_KB_TIMEOUT_MS);
}

static void official_kb_task(void *arg)
{
    (void)arg;
    while (s_kb_dev != NULL) {
        uint8_t count = 0;
        if (kb_read(OCTO_KB_REG_EVENT_NUM, &count, 1) == ESP_OK) {
            for (uint8_t i = 0; i < count && i < 32; ++i) {
                uint8_t hid[2] = { OCTO_KB_EMPTY, OCTO_KB_EMPTY };
                if (kb_read(OCTO_KB_REG_HID, hid, sizeof(hid)) != ESP_OK) {
                    break;
                }
                if (hid[0] == OCTO_KB_EMPTY && hid[1] == OCTO_KB_EMPTY) {
                    break;
                }
                if (hid[1] != 0 && hid[1] != OCTO_KB_EMPTY) {
                    emit_code(hid[1], hid[0]);
                }
            }
            (void)kb_write(OCTO_KB_REG_INT_STAT, 0);
        }
        vTaskDelay(pdMS_TO_TICKS(15));
    }
    vTaskDelete(NULL);
}

static void start_official_keyboard(void)
{
    i2c_master_bus_handle_t bus = NULL;
    const i2c_master_bus_config_t bus_cfg = {
        .i2c_port = OCTO_KB_I2C_PORT,
        .sda_io_num = OCTO_KB_SDA,
        .scl_io_num = OCTO_KB_SCL,
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .glitch_ignore_cnt = 7,
        .flags.enable_internal_pullup = true,
    };
    if (i2c_new_master_bus(&bus_cfg, &bus) != ESP_OK) {
        ESP_LOGW(TAG, "Official keyboard I2C bus failed");
        return;
    }
    if (i2c_master_probe(bus, OCTO_KB_ADDR, OCTO_KB_TIMEOUT_MS) != ESP_OK) {
        ESP_LOGW(TAG, "Official keyboard not found on Ext.Port1");
        (void)i2c_del_master_bus(bus);
        return;
    }
    const i2c_device_config_t dev_cfg = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = OCTO_KB_ADDR,
        .scl_speed_hz = OCTO_KB_HZ,
    };
    if (i2c_master_bus_add_device(bus, &dev_cfg, &s_kb_dev) != ESP_OK) {
        ESP_LOGW(TAG, "Official keyboard add failed");
        (void)i2c_del_master_bus(bus);
        return;
    }
    uint8_t version = 0;
    (void)kb_read(OCTO_KB_REG_VERSION, &version, 1);
    if (kb_write(OCTO_KB_REG_MODE, OCTO_KB_MODE_HID) != ESP_OK ||
        kb_write(OCTO_KB_REG_INT_CFG, 0x02) != ESP_OK ||
        kb_write(OCTO_KB_REG_EVENT_NUM, 0) != ESP_OK ||
        kb_write(OCTO_KB_REG_INT_STAT, 0) != ESP_OK) {
        ESP_LOGW(TAG, "Official keyboard setup failed");
        return;
    }
    if (xTaskCreate(official_kb_task, "octo_kb", 4096, NULL, 5, NULL) != pdPASS) {
        ESP_LOGW(TAG, "Official keyboard task failed");
        return;
    }
    ESP_LOGI(TAG, "Official keyboard ready fw=0x%02x", version);
}

static void start_usb_keyboard(void)
{
    const esp_err_t usb = bsp_usb_host_start(BSP_USB_HOST_POWER_MODE_USB_DEV, true);
    if (usb != ESP_OK) {
        ESP_LOGW(TAG, "USB host start failed: %s", esp_err_to_name(usb));
        return;
    }
    const hid_host_driver_config_t hid = {
        .create_background_task = true,
        .task_priority = 5,
        .stack_size = 4096,
        .core_id = 0,
        .callback = hid_device_callback,
        .callback_arg = NULL,
    };
    const esp_err_t installed = hid_host_install(&hid);
    if (installed != ESP_OK) {
        ESP_LOGW(TAG, "HID host install failed: %s", esp_err_to_name(installed));
        return;
    }
    if (xTaskCreate(keys_task, "octo_keys", 4096, NULL, 5, NULL) != pdPASS) {
        ESP_LOGW(TAG, "HID task create failed");
        return;
    }
    ESP_LOGI(TAG, "USB-A keyboard ready");
}

esp_err_t octo_keys_start(void)
{
    if (s_key_queue != NULL) {
        return ESP_OK;
    }
    s_dev_queue = xQueueCreate(8, sizeof(hid_dev_event_t));
    s_key_queue = xQueueCreate(16, sizeof(octo_key_event_t));
    if (s_dev_queue == NULL || s_key_queue == NULL) {
        return ESP_ERR_NO_MEM;
    }
    start_official_keyboard();
    start_usb_keyboard();
    return ESP_OK;
}

bool octo_keys_take(octo_key_event_t *out)
{
    return s_key_queue != NULL && out != NULL && xQueueReceive(s_key_queue, out, 0) == pdTRUE;
}
