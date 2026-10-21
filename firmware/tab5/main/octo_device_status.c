#include "octo_device_status.h"

#include <string.h>
#include "bsp/esp-bsp.h"
#include "driver/i2c_master.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#define SAMPLE_MS 5000
#define STALE_MS 15000
#define INA226_ADDRESS 0x41

static i2c_master_dev_handle_t s_monitor;
static portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;
static octo_device_status_t s_sample;
static TickType_t s_sample_at;
static bool s_sampled, s_started;
static bool s_wifi_link_known, s_wifi_link_connected;

static bool read_register(uint8_t reg, uint16_t *value)
{
    uint8_t bytes[2];
    if (i2c_master_transmit_receive(s_monitor, &reg, 1, bytes, 2, 50) != ESP_OK) return false;
    *value = ((uint16_t)bytes[0] << 8) | bytes[1];
    return true;
}

static void read_battery(octo_device_status_t *sample)
{
    if (!s_monitor) {
        i2c_master_bus_handle_t bus = bsp_i2c_get_handle();
        if (!bus) return;
        const i2c_device_config_t config = {
            .dev_addr_length = I2C_ADDR_BIT_LEN_7,
            .device_address = INA226_ADDRESS,
            .scl_speed_hz = 100000,
        };
        if (i2c_master_bus_add_device(bus, &config, &s_monitor) != ESP_OK) return;
    }
    uint16_t manufacturer, die, config, bus_voltage, shunt;
    if (!read_register(0xfe, &manufacturer) || manufacturer != 0x5449 ||
        !read_register(0xff, &die) || (die & 0xfff0) != 0x2260 ||
        !read_register(0x00, &config) || (config & 7) != 7 ||
        !read_register(0x02, &bus_voltage) || !read_register(0x01, &shunt)) return;

    /* INA226: bus = 1.25mV/LSB, shunt = signed 2.5uV/LSB, 5mOhm.
     * Read the existing continuous conversions without changing charger/power pins.
     * Reject absent/out-of-range packs instead of presenting them as empty/full.
     * Estimate follows M5Unified Power_Class::getBatteryLevel for the 2S pack. */
    const int mv = bus_voltage * 5 / 4;
    if (mv < 6000 || mv > 8800) return;
    int percent = (mv - 6600) * 100 / 1600;
    if (percent < 0) percent = 0;
    if (percent > 100) percent = 100;
    sample->battery_known = true;
    sample->battery_mv = (uint16_t)mv;
    sample->battery_current_ma = -(int16_t)shunt / 2;
    sample->battery_percent = (uint8_t)percent;
    /* M5Unified documents negative shunt current as charging on Tab5.
     * Require >50mA into the pack; USB presence alone is not charging. */
    sample->charging = (int16_t)shunt < -100;
}

static void sample_status(void)
{
    octo_device_status_t sample = {0};
    read_battery(&sample);
    wifi_ap_record_t ap = {0};
    const esp_err_t result = esp_wifi_sta_get_ap_info(&ap);
    sample.wifi_known = result == ESP_OK || result == ESP_ERR_WIFI_NOT_CONNECT ||
                        result == ESP_ERR_WIFI_NOT_STARTED || result == ESP_ERR_WIFI_NOT_INIT;
    sample.wifi_connected = result == ESP_OK;
    if (sample.wifi_connected) {
        /* The required ESP-Hosted patch preserves RSSI from the AP response.
         * Missing/invalid RSSI means unknown strength, never full signal. */
        const int rssi = ap.rssi;
        if (rssi < 0 && rssi >= -127) sample.wifi_rssi = (int8_t)rssi;
    }
    portENTER_CRITICAL(&s_lock);
    s_sample = sample;
    s_sample_at = xTaskGetTickCount();
    s_sampled = true;
    portEXIT_CRITICAL(&s_lock);
}

static void status_task(void *arg)
{
    (void)arg;
    for (;;) {
        sample_status();
        vTaskDelay(pdMS_TO_TICKS(SAMPLE_MS));
    }
}

esp_err_t octo_device_status_start(void)
{
    if (s_started) return ESP_OK;
    if (xTaskCreate(status_task, "device_status", 3072, NULL, 2, NULL) != pdPASS)
        return ESP_ERR_NO_MEM;
    s_started = true;
    return ESP_OK;
}

void octo_device_status_copy(octo_device_status_t *out)
{
    if (!out) return;
    portENTER_CRITICAL(&s_lock);
    *out = s_sample;
    const bool fresh = s_sampled && xTaskGetTickCount() - s_sample_at < pdMS_TO_TICKS(STALE_MS);
    const bool link_known = s_wifi_link_known, link_connected = s_wifi_link_connected;
    portEXIT_CRITICAL(&s_lock);
    if (!fresh) memset(out, 0, sizeof(*out));
    if (link_known) {
        out->wifi_known = true;
        out->wifi_connected = link_connected;
        if (!link_connected) out->wifi_rssi = 0;
    }
}

void octo_device_status_wifi_link(bool connected)
{
    portENTER_CRITICAL(&s_lock);
    s_wifi_link_known = true;
    s_wifi_link_connected = connected;
    /* Do not carry pre-disconnect signal into a newly connected link. */
    s_sample.wifi_rssi = 0;
    portEXIT_CRITICAL(&s_lock);
}
