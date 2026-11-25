#include "mini_status.h"
#include <string.h>
#include "bsp/esp-bsp.h"
#include "driver/i2c_master.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

static i2c_master_dev_handle_t pmic;
static portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;
static mini_status_t sample;
static int64_t sampled_at;
static uint64_t link_deadline;
static uint16_t link_flags;
static uint32_t drawn;

static bool reg_read(uint8_t reg, uint8_t *value) {
    return i2c_master_transmit_receive(pmic, &reg, 1, value, 1, 50) == ESP_OK;
}

static void sample_task(void *arg) {
    (void)arg;
    for (;;) {
        mini_status_t next = {0};
        if (!pmic && bsp_i2c_get_handle()) {
            const i2c_device_config_t config = {.dev_addr_length=I2C_ADDR_BIT_LEN_7,
                .device_address=0x34, .scl_speed_hz=100000};
            i2c_master_bus_add_device(bsp_i2c_get_handle(), &config, &pmic);
        }
        uint8_t id, status1, status2, percent;
        /* AXP2101 / Waveshare XPowersLib: ID 03h=4Ah, battery present
         * 00h bit3, charging 01h bits7:5=001, fuel-gauge SOC A4h.
         * Read only: do not change rails, charger, ADC or gauge settings. */
        if (pmic && reg_read(0x03,&id) && id==0x4a &&
            reg_read(0x00,&status1) && reg_read(0x01,&status2)) {
            next.pmic_known=true;
            next.battery_present=(status1 & 8)!=0;
            if (next.battery_present && reg_read(0xa4,&percent) && percent<=100) {
                next.battery_known=true;
                next.battery_percent=percent;
                next.charging=(status2 >> 5)==1;
            }
        }
        portENTER_CRITICAL(&lock);
        sample=next; sampled_at=esp_timer_get_time();
        portEXIT_CRITICAL(&lock);
        vTaskDelay(pdMS_TO_TICKS(5000));
    }
}

bool mini_status_start(void) {
    return xTaskCreate(sample_task,"device_status",3072,NULL,2,NULL)==pdPASS;
}

void mini_status_frame(uint16_t flags, uint64_t deadline_ms) {
    portENTER_CRITICAL(&lock);
    link_flags=flags; link_deadline=deadline_ms;
    portEXIT_CRITICAL(&lock);
}

void mini_status_copy(mini_status_t *out) {
    const int64_t now=esp_timer_get_time();
    portENTER_CRITICAL(&lock);
    *out=sample;
    if (!sampled_at || now-sampled_at>=15000000) memset(out,0,sizeof(*out));
    out->usb_connected=link_deadline>(uint64_t)(now/1000);
    out->gateway_known=out->usb_connected && (link_flags & MINI_FLAG_GATEWAY_KNOWN);
    out->gateway_ok=out->gateway_known && (link_flags & MINI_FLAG_GATEWAY_OK);
    out->drawn=drawn;
    portEXIT_CRITICAL(&lock);
}

void mini_status_draw(lv_event_t *event) {
    mini_status_t s; mini_status_copy(&s);
    lv_layer_t *layer=lv_event_get_layer(event);
    /* Frameless RimArcGauge centered on the 466x466 round screen (233, 233):
     * 60-degree top-rim arc (240..300 deg in LVGL clockwise angles, 270 = 12 o'clock)
     * at r=223, width=5px, plus a 6px link status dot at (233, 22). */
    const int cx=233,cy=233,radius=223;
    const lv_color_t muted=lv_color_hex(0x88817b);
    const lv_color_t green=lv_color_hex(s.usb_connected?0x27714c:0x74cba0);
    const lv_color_t amber=lv_color_hex(s.usb_connected?0x8f5e14:0xf4b96b);
    const lv_color_t red=lv_color_hex(s.usb_connected?0xa93938:0xee9a99);
    const lv_color_t copper=lv_color_hex(s.usb_connected?0xa65336:0xd99a7c);
    const lv_color_t battery=!s.battery_known?muted:(s.charging?green:
        s.battery_percent<=10?red:s.battery_percent<=20?amber:copper);
    lv_draw_arc_dsc_t arc;lv_draw_arc_dsc_init(&arc);
    arc.center=(lv_point_t){cx,cy};arc.radius=radius;arc.width=5;arc.rounded=true;
    arc.start_angle=240;arc.end_angle=300;arc.color=muted;arc.opa=LV_OPA_30;lv_draw_arc(layer,&arc);
    arc.color=battery;arc.opa=LV_OPA_COVER;
    if(s.battery_known) {
        if(s.battery_percent>0) {
            const int sweep=(s.battery_percent*60+50)/100;
            arc.end_angle=240+LV_MIN(60,LV_MAX(2,sweep));
            lv_draw_arc(layer,&arc);
        }
    } else {
        for(int i=0;i<5;++i){arc.start_angle=240+i*13;arc.end_angle=arc.start_angle+8;lv_draw_arc(layer,&arc);}
    }
    lv_draw_rect_dsc_t dot;lv_draw_rect_dsc_init(&dot);
    dot.radius=LV_RADIUS_CIRCLE;
    if(s.gateway_ok) {
        dot.bg_color=green;dot.bg_opa=LV_OPA_COVER;
    } else if(s.usb_connected) {
        dot.bg_color=amber;dot.bg_opa=LV_OPA_COVER;
    } else {
        dot.bg_opa=LV_OPA_TRANSP;dot.border_width=2;dot.border_color=muted;dot.border_opa=LV_OPA_80;
    }
    lv_area_t dot_area={cx-3,22-3,cx+2,22+2};lv_draw_rect(layer,&dot,&dot_area);
    portENTER_CRITICAL(&lock);++drawn;portEXIT_CRITICAL(&lock);
}
