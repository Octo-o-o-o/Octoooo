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
    /* Entire 48px mark is inside the circular glass, 17px from its rim.
     * Host headers reserve x=329..381, y=58..110 on every business view. */
    const int cx=355,cy=84;
    const lv_color_t ink=lv_color_hex(0xf7f5f0),muted=lv_color_hex(0x7f8a80);
    const lv_color_t battery=!s.battery_known?muted:lv_color_hex(s.charging?0x7cad8c:
        s.battery_percent<=10?0xd77666:s.battery_percent<=20?0xd5b873:0xf7f5f0);
    lv_draw_rect_dsc_t rect;lv_draw_rect_dsc_init(&rect);
    rect.radius=LV_RADIUS_CIRCLE;rect.bg_color=lv_color_hex(0x202320);
    lv_area_t area={cx-24,cy-24,cx+23,cy+23};lv_draw_rect(layer,&rect,&area);
    lv_draw_arc_dsc_t arc;lv_draw_arc_dsc_init(&arc);
    arc.center=(lv_point_t){cx,cy};arc.radius=21;arc.width=3;arc.rounded=true;
    arc.start_angle=135;arc.end_angle=405;arc.color=ink;arc.opa=LV_OPA_20;lv_draw_arc(layer,&arc);
    arc.color=battery;arc.opa=LV_OPA_COVER;
    if(s.battery_known) {arc.end_angle=135+LV_MAX(3,s.battery_percent*270/100);lv_draw_arc(layer,&arc);}
    else for(int i=0;i<5;++i){arc.start_angle=135+i*56;arc.end_angle=arc.start_angle+24;lv_draw_arc(layer,&arc);}
    /* USB plug, not fictitious radio bars. Bright means a fresh authenticated
     * gateway projection; muted/dash means unconfirmed; slash means unavailable. */
    rect.radius=2;rect.bg_color=s.usb_connected && s.gateway_ok?ink:muted;
    area=(lv_area_t){cx-7,cy-6,cx+7,cy+4};lv_draw_rect(layer,&rect,&area);
    lv_draw_line_dsc_t line;lv_draw_line_dsc_init(&line);
    line.color=rect.bg_color;line.width=2;line.round_start=line.round_end=true;
    for(int i=-1;i<=1;i+=2){line.p1=(lv_point_precise_t){cx+i*4,cy-10};line.p2=(lv_point_precise_t){cx+i*4,cy-6};lv_draw_line(layer,&line);}
    line.p1=(lv_point_precise_t){cx,cy+4};line.p2=(lv_point_precise_t){cx,cy+10};lv_draw_line(layer,&line);
    if(!s.usb_connected || (s.gateway_known && !s.gateway_ok)) {
        line.color=ink;line.p1=(lv_point_precise_t){cx-10,cy-10};line.p2=(lv_point_precise_t){cx+10,cy+10};lv_draw_line(layer,&line);
    } else if(!s.gateway_known) {
        line.p1=(lv_point_precise_t){cx-3,cy+13};line.p2=(lv_point_precise_t){cx+3,cy+13};lv_draw_line(layer,&line);
    }
    line.color=battery;
    if(s.charging) {
        const lv_point_precise_t bolt[]={{cx+2,cy+13},{cx-2,cy+18},{cx+2,cy+18},{cx-2,cy+23}};
        for(int i=0;i<3;++i){line.p1=bolt[i];line.p2=bolt[i+1];lv_draw_line(layer,&line);}
    } else if(!s.battery_known) {
        line.p1=(lv_point_precise_t){cx-3,cy+20};line.p2=(lv_point_precise_t){cx+3,cy+20};lv_draw_line(layer,&line);
    }
    portENTER_CRITICAL(&lock);++drawn;portEXIT_CRITICAL(&lock);
}
