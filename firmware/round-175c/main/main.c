/* Volatile USB display and microphone; explicit dispatch remains in the paired companion. */
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include "bsp/esp-bsp.h"
#include "driver/usb_serial_jtag.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "lvgl.h"
#include "src/misc/cache/instance/lv_image_cache.h"
#include "mini_display.h"
#include "mini_protocol.h"
#include "mini_voice.h"
#include "mini_status.h"
#include "mbedtls/base64.h"
#include "src/draw/snapshot/lv_snapshot.h"

#define FRAME_LEASE_US (15LL * 1000000LL)
static uint8_t *pixels;
static atomic_bool private_mode = false;
static atomic_bool host_picture_live = false;
static atomic_uint host_frame_deadline_ms = 0;
static atomic_uint host_frame_flags = 0;
static lv_obj_t *picture, *notice;
static lv_obj_t *volume_bars[13];
static int volume_level;
static void volume_tick(lv_timer_t *timer) {
    (void)timer;
    const bool recording=mini_voice_active()&&!atomic_load(&private_mode);
    volume_level=recording?(volume_level*2+mini_voice_level()*3)/5:0;
    for(int i=0;i<13;++i) {
        if(recording) lv_obj_remove_flag(volume_bars[i],LV_OBJ_FLAG_HIDDEN);
        else lv_obj_add_flag(volume_bars[i],LV_OBJ_FLAG_HIDDEN);
        int envelope=7-(i>6?i-6:6-i),height=6+volume_level*envelope*40/700;
        lv_obj_set_height(volume_bars[i],height);
        lv_obj_set_y(volume_bars[i],269-height/2);
    }
}
static void status_tick(lv_timer_t *timer) {
    (void)timer;
    const lv_area_t area={112,4,354,50};
    lv_obj_invalidate_area(lv_screen_active(),&area);
}
static lv_image_dsc_t descriptor;
static SemaphoreHandle_t tx;
static bool long_press, voice_gesture;
static lv_point_t press_point;
static atomic_uint privacy_epoch = 1;

static bool emit(const char *line) {
    bool ok = false;
    if (xSemaphoreTake(tx, pdMS_TO_TICKS(1000)) == pdTRUE) {
        const size_t length = strlen(line);
        ok = usb_serial_jtag_write_bytes(line, length, pdMS_TO_TICKS(1000)) == length;
        xSemaphoreGive(tx);
    }
    return ok;
}
/* Explicit USB diagnostic flag 0080h captures the accepted frame and native
 * overlay. No storage and no action permission; bounded by its original lease. */
static __attribute__((noinline)) void snapshot(uint32_t seq, uint32_t epoch, uint64_t deadline_ms) {
    bsp_display_lock(-1);
    lv_draw_buf_t *buf=NULL;
    if (!atomic_load(&private_mode) && atomic_load(&privacy_epoch)==epoch)
        buf=lv_snapshot_take(lv_screen_active(),LV_COLOR_FORMAT_RGB565);
    bsp_display_unlock();
    if (!buf || !buf->data) { if(buf)lv_draw_buf_destroy(buf);return; }
    char line[680],encoded[513];uint8_t chunk[384];size_t used=0,total=0,index=0;uint32_t crc=mini_crc32_init();
    snprintf(line,sizeof(line),"ANYVIA {\"type\":\"snapshot_begin\",\"seq\":%lu,\"width\":%u,\"height\":%u,\"format\":\"rle565\"}\n",(unsigned long)seq,(unsigned)buf->header.w,(unsigned)buf->header.h);
    bool ok=emit(line);
    const size_t count=(size_t)buf->header.w*buf->header.h;
    while(ok && index<count) {
        const size_t y=index/buf->header.w,x=index%buf->header.w;
        const uint8_t *p=buf->data+y*buf->header.stride+x*2;
        const uint16_t color=p[0]|((uint16_t)p[1]<<8);unsigned run=1;
        while(run<255 && index+run<count) {
            size_t yy=(index+run)/buf->header.w,xx=(index+run)%buf->header.w;
            const uint8_t *q=buf->data+yy*buf->header.stride+xx*2;
            if((q[0]|((uint16_t)q[1]<<8))!=color)break;
            ++run;
        }
        chunk[used++]=run;chunk[used++]=(uint8_t)color;chunk[used++]=(uint8_t)(color>>8);index+=run;
        if(used==sizeof(chunk) || index==count) {
            if((uint64_t)(esp_timer_get_time()/1000)>=deadline_ms || atomic_load(&private_mode) || atomic_load(&privacy_epoch)!=epoch){ok=false;break;}
            size_t n=0;mbedtls_base64_encode((unsigned char *)encoded,sizeof(encoded),&n,chunk,used);encoded[n]=0;
            snprintf(line,sizeof(line),"ANYVIA {\"type\":\"snapshot_chunk\",\"seq\":%lu,\"offset\":%u,\"data\":\"%s\"}\n",(unsigned long)seq,(unsigned)total,encoded);
            crc=mini_crc32_update(crc,chunk,used);total+=used;used=0;ok=emit(line);
        }
    }
    lv_draw_buf_destroy(buf);
    snprintf(line,sizeof(line),"ANYVIA {\"type\":\"snapshot_end\",\"seq\":%lu,\"complete\":%s,\"bytes\":%u,\"crc32\":%lu}\n",(unsigned long)seq,ok?"true":"false",(unsigned)total,(unsigned long)mini_crc32_final(crc));emit(line);
}
/* Caller holds LVGL lock. Also clears pixel RAM so a later redraw cannot restore private text. */
static void clear_screen(const char *text) {
    atomic_store(&host_picture_live, false);
    atomic_store(&host_frame_deadline_ms, 0);
    atomic_store(&host_frame_flags, 0);
    memset(pixels, 0, MINI_PAYLOAD_BYTES);
    lv_image_cache_drop(&descriptor);
    lv_obj_add_flag(picture, LV_OBJ_FLAG_HIDDEN);
    lv_label_set_text(notice, text);
    lv_obj_remove_flag(notice, LV_OBJ_FLAG_HIDDEN);
}
static void touch(lv_event_t *event) {
    lv_event_code_t code = lv_event_get_code(event);
    if (code == LV_EVENT_PRESSED) {
        long_press = false; voice_gesture = false;
        lv_indev_get_point(lv_indev_active(), &press_point);
        const uint16_t f = (uint16_t)atomic_load(&host_frame_flags);
        const bool dual_action = (f & (MINI_VOICE_RECORD_FLAG | MINI_VOICE_SEND_FLAG)) == (MINI_VOICE_RECORD_FLAG | MINI_VOICE_SEND_FLAG);
        if (!atomic_load(&private_mode) && press_point.x >= 100 && press_point.x <= 366 && press_point.y >= 304 && press_point.y <= 386) {
            if (!dual_action || press_point.x < 188)
                voice_gesture = mini_voice_press();
        }
        if (voice_gesture) {
            const bool valid_host_frame = atomic_load(&host_picture_live) &&
                !lv_obj_has_flag(picture, LV_OBJ_FLAG_HIDDEN) &&
                (int32_t)(atomic_load(&host_frame_deadline_ms) - (uint32_t)(esp_timer_get_time() / 1000)) > 0;
            if (!valid_host_frame)
                clear_screen("ANYVIA\n\nListening...\nRelease to transcribe");
        }
    }
    if (code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST) mini_voice_release();
    if (code == LV_EVENT_LONG_PRESSED && !voice_gesture) {
        long_press = true;
        lv_point_t point; lv_indev_get_point(lv_indev_active(), &point);
        if (press_point.y < 96 && point.y < 96) {
            atomic_store(&private_mode, true); atomic_fetch_add(&privacy_epoch, 1);
            mini_voice_invalidate();
            clear_screen("ANYVIA\n\nPrivate\nTap to continue");
            emit("ANYVIA {\"type\":\"privacy\"}\n");
        }
    }
    if (code != LV_EVENT_CLICKED || long_press || voice_gesture) return;
    if (atomic_exchange(&private_mode, false)) {
        atomic_fetch_add(&privacy_epoch, 1);
        clear_screen("ANYVIA\n\nConnecting...");
        emit("ANYVIA {\"type\":\"resume\"}\n"); return;
    }
    lv_point_t point; lv_indev_get_point(lv_indev_active(), &point);
    const uint16_t f = (uint16_t)atomic_load(&host_frame_flags);
    const bool dual_action = (f & (MINI_VOICE_RECORD_FLAG | MINI_VOICE_SEND_FLAG)) == (MINI_VOICE_RECORD_FLAG | MINI_VOICE_SEND_FLAG);
    if (point.x >= 100 && point.x <= 366 && point.y >= 304 && point.y <= 386) {
        if (!dual_action || point.x >= 188) {
            if (mini_voice_send()) return;
        }
    }
    mini_voice_navigate(point.x>=233);
}
void app_main(void) {
    tx = xSemaphoreCreateMutex();
    pixels = heap_caps_calloc(1, MINI_PAYLOAD_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    uint8_t *incoming = heap_caps_malloc(MINI_PAYLOAD_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!tx || !pixels || !incoming) return;
    usb_serial_jtag_driver_config_t usb = { .tx_buffer_size = 4096, .rx_buffer_size = 8192 };
    ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&usb));
    const bool microphone = mini_voice_init(emit);
    if (!mini_display_start()) { emit("ANYVIA {\"type\":\"error\",\"code\":\"display_init\"}\n"); return; }
    if (!mini_status_start()) { emit("ANYVIA {\"type\":\"error\",\"code\":\"status_init\"}\n"); return; }
    bsp_display_lock(-1);
    lv_obj_t *screen = lv_screen_active();
    lv_obj_set_style_bg_color(screen, lv_color_hex(0x262321), 0);
    lv_obj_remove_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
    descriptor = (lv_image_dsc_t){ .header = { .magic = LV_IMAGE_HEADER_MAGIC, .cf = LV_COLOR_FORMAT_RGB565,
        .w = MINI_WIDTH, .h = MINI_HEIGHT, .stride = MINI_WIDTH * 2 }, .data_size = MINI_PAYLOAD_BYTES, .data = pixels };
    picture = lv_image_create(screen); lv_image_set_src(picture, &descriptor); lv_obj_center(picture);
    lv_obj_remove_flag(picture, LV_OBJ_FLAG_CLICKABLE);
    notice = lv_label_create(screen); lv_obj_set_width(notice, 300); lv_obj_center(notice);
    lv_obj_set_style_text_align(notice, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_text_color(notice, lv_color_hex(0xF0EDE8), 0);
    lv_obj_set_style_text_font(notice, &lv_font_montserrat_24, 0);
    lv_obj_remove_flag(notice, LV_OBJ_FLAG_CLICKABLE);
    for(int i=0;i<13;++i) {
        volume_bars[i]=lv_obj_create(screen);lv_obj_remove_style_all(volume_bars[i]);
        lv_obj_set_size(volume_bars[i],6,6);lv_obj_set_pos(volume_bars[i],134+i*16,266);
        lv_obj_set_style_bg_color(volume_bars[i],lv_color_hex(0xD99A7C),0);
        lv_obj_set_style_bg_opa(volume_bars[i],LV_OPA_COVER,0);lv_obj_set_style_radius(volume_bars[i],3,0);
        lv_obj_remove_flag(volume_bars[i],LV_OBJ_FLAG_CLICKABLE|LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(volume_bars[i],LV_OBJ_FLAG_HIDDEN);
    }
    lv_timer_create(volume_tick,50,NULL);
    lv_timer_create(status_tick,1000,NULL);
    lv_obj_add_event_cb(screen,mini_status_draw,LV_EVENT_DRAW_POST,NULL);
    lv_obj_add_flag(screen, LV_OBJ_FLAG_CLICKABLE); lv_obj_add_event_cb(screen, touch, LV_EVENT_ALL, NULL);
    clear_screen("ANYVIA\n\nConnect your companion\nHold top to hide");
    mini_display_brightness_set(25); bsp_display_unlock();
    mini_parser_t parser; mini_parser_init(&parser, incoming, MINI_PAYLOAD_BYTES);
    /* Keep the USB receive buffer out of the long-lived main stack, including
     * the display initialization and diagnostic snapshot call depth. */
    static uint8_t buffer[4096]; int64_t frame_deadline = 0, last_ready = 0; uint32_t last_sequence = 0; bool have_frame = false;
    while (true) {
        int64_t now = esp_timer_get_time();
        if (now - last_ready > 1000000) {
            mini_status_t status;mini_status_copy(&status);
            char ready[640]; snprintf(ready, sizeof(ready), "ANYVIA {\"type\":\"ready\",\"firmware\":\"anyvia-round-175c-v2\",\"microphone\":%s,\"private\":%s,\"width\":466,\"height\":466,\"epoch\":%u,\"uptime_ms\":%lld,\"status\":{\"pmic_known\":%s,\"battery_present\":%s,\"battery_known\":%s,\"battery_percent\":%u,\"charging\":%s,\"usb_connected\":%s,\"gateway_known\":%s,\"gateway_ok\":%s,\"drawn\":%lu}}\n", microphone ? "true" : "false", atomic_load(&private_mode) ? "true" : "false", atomic_load(&privacy_epoch), (long long)(now / 1000),status.pmic_known?"true":"false",status.battery_present?"true":"false",status.battery_known?"true":"false",status.battery_percent,status.charging?"true":"false",status.usb_connected?"true":"false",status.gateway_known?"true":"false",status.gateway_ok?"true":"false",(unsigned long)status.drawn);
            emit(ready); last_ready = now;
        }
        if (have_frame && now >= frame_deadline) {
            mini_voice_invalidate();
            bsp_display_lock(-1); clear_screen("ANYVIA\n\nConnection lost\nContent cleared"); bsp_display_unlock();
            have_frame = false; last_sequence = 0; memset(incoming, 0, MINI_PAYLOAD_BYTES);
        }
        int count = usb_serial_jtag_read_bytes(buffer, sizeof(buffer), pdMS_TO_TICKS(100));
        size_t offset = 0;
        while (count > 0 && offset < (size_t)count) {
            size_t consumed = 0;
            mini_feed_result_t result = mini_parser_feed(&parser, buffer + offset, count - offset, &consumed, esp_timer_get_time());
            offset += consumed; if (!consumed) break;
            if (result != MINI_FEED_FRAME) continue;
            uint32_t seq = parser.header.seq;
            bool accepted = mini_frame_authorized(&parser.header, atomic_load(&private_mode), atomic_load(&privacy_epoch), esp_timer_get_time() / 1000) && (!have_frame || (int32_t)(seq - last_sequence) > 0);
            if (accepted) {
                bsp_display_lock(-1);
                // Recheck under the UI lock: a long press may have arrived while waiting.
                accepted = mini_frame_authorized(&parser.header, atomic_load(&private_mode), atomic_load(&privacy_epoch), esp_timer_get_time() / 1000);
                if (accepted) {
                    memcpy(pixels, incoming, MINI_PAYLOAD_BYTES); lv_image_cache_drop(&descriptor);
                    lv_image_set_src(picture, &descriptor); lv_obj_remove_flag(picture, LV_OBJ_FLAG_HIDDEN);
                    lv_obj_add_flag(notice, LV_OBJ_FLAG_HIDDEN); lv_obj_invalidate(picture);
                    last_sequence = seq;
                    const int64_t limit = esp_timer_get_time() + FRAME_LEASE_US;
                    frame_deadline = parser.header.deadline_ms < (uint64_t)(limit / 1000) ? (int64_t)parser.header.deadline_ms * 1000 : limit;
                    have_frame = true;
                    atomic_store(&host_frame_deadline_ms, (uint32_t)(frame_deadline / 1000));
                    atomic_store(&host_frame_flags, parser.header.flags);
                    atomic_store(&host_picture_live, true);
                    mini_status_frame(parser.header.flags,(uint64_t)(frame_deadline/1000));
                    mini_voice_frame(parser.header.flags, atomic_load(&privacy_epoch), (uint32_t)(frame_deadline/1000), seq);
                }
                bsp_display_unlock();
            }
            memset(incoming, 0, MINI_PAYLOAD_BYTES);
            char ack[128]; snprintf(ack, sizeof(ack), "ANYVIA {\"type\":\"frame\",\"seq\":%lu,\"accepted\":%s}\n", (unsigned long)seq, accepted ? "true" : "false"); emit(ack);
            if(accepted && (parser.header.flags & 0x80)) snapshot(seq,parser.header.privacy_epoch,parser.header.deadline_ms);
        }
    }
}
