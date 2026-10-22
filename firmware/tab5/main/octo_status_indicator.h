#pragma once

#include "lvgl.h"
#include "octo_device_status.h"
#include "octo_theme.h"

/* Screen DRAW_POST keeps this single status glyph above every page and modal,
 * including standby, without intercepting taps or changing navigation order. */
static inline void octo_status_indicator_draw(lv_event_t *event, const octo_device_status_t *status)
{
    lv_layer_t *layer = lv_event_get_layer(event);
    lv_area_t screen;
    lv_obj_get_coords(lv_event_get_target(event), &screen);
    const int cx = screen.x2 - 71, cy = screen.y1 + 56;
    const octo_theme_t *theme = octo_theme();
    lv_color_t ink = lv_color_hex(theme->ink);
    lv_color_t battery = lv_color_hex(!status->battery_known ? theme->muted :
        status->charging ? theme->green : status->battery_percent <= 10 ? theme->red :
        status->battery_percent <= 20 ? theme->amber : theme->ink);

    /* A quiet backing preserves contrast over the changing ambient sky/photos. */
    lv_draw_rect_dsc_t rect;
    lv_draw_rect_dsc_init(&rect);
    rect.bg_color = lv_color_hex(theme->bg);
    rect.radius = LV_RADIUS_CIRCLE;
    lv_area_t backing = {cx - 32, cy - 32, cx + 31, cy + 31};
    lv_draw_rect(layer, &rect, &backing);

    lv_draw_arc_dsc_t arc;
    lv_draw_arc_dsc_init(&arc);
    arc.center = (lv_point_t){cx, cy};
    arc.radius = 26;
    arc.width = 4;
    arc.rounded = true;
    arc.start_angle = 135;
    arc.end_angle = 405;
    arc.color = ink;
    arc.opa = LV_OPA_20;
    lv_draw_arc(layer, &arc);
    arc.opa = LV_OPA_COVER;
    arc.color = battery;
    if (status->battery_known) {
        /* An empty pack retains a red endpoint instead of a neutral-only track. */
        arc.end_angle = 135 + LV_MAX(3, status->battery_percent * 270 / 100);
        lv_draw_arc(layer, &arc);
    } else {
        for (unsigned i = 0; i < 5; ++i) {
            arc.start_angle = 135 + i * 56;
            arc.end_angle = arc.start_angle + 24;
            lv_draw_arc(layer, &arc);
        }
    }

    const unsigned bars = octo_device_status_wifi_bars(status);
    arc.center.y = cy + 5;
    arc.width = 3;
    arc.start_angle = 225;
    arc.end_angle = 315;
    arc.color = ink;
    for (unsigned i = 0; i < 3; ++i) {
        arc.radius = 7 + i * 6;
        arc.opa = bars > i ? LV_OPA_COVER : LV_OPA_20;
        lv_draw_arc(layer, &arc);
    }
    rect.bg_color = ink;
    rect.bg_opa = status->wifi_known && status->wifi_connected ? LV_OPA_COVER : LV_OPA_20;
    lv_area_t dot = {cx - 2, cy + 3, cx + 2, cy + 7};
    lv_draw_rect(layer, &rect, &dot);

    lv_draw_line_dsc_t line;
    lv_draw_line_dsc_init(&line);
    line.color = ink;
    line.width = 3;
    line.round_start = line.round_end = true;
    if (status->wifi_known && !status->wifi_connected) {
        line.p1 = (lv_point_precise_t){cx - 12, cy - 13};
        line.p2 = (lv_point_precise_t){cx + 12, cy + 10};
        lv_draw_line(layer, &line);
    } else if (!status->wifi_known || (status->wifi_connected && bars == 0)) {
        line.p1 = (lv_point_precise_t){cx - 5, cy + 13};
        line.p2 = (lv_point_precise_t){cx + 5, cy + 13};
        lv_draw_line(layer, &line);
    }
    if (status->battery_known && status->charging) {
        const lv_point_precise_t bolt[] = {{cx + 3, cy + 15}, {cx - 3, cy + 22},
                                         {cx + 3, cy + 22}, {cx - 3, cy + 29}};
        line.color = battery;
        for (unsigned i = 0; i < 3; ++i) {
            line.p1 = bolt[i]; line.p2 = bolt[i + 1];
            lv_draw_line(layer, &line);
        }
    } else if (!status->battery_known) {
        /* A dash in the battery-ring opening explicitly means unavailable. */
        line.color = battery;
        line.p1 = (lv_point_precise_t){cx - 4, cy + 24};
        line.p2 = (lv_point_precise_t){cx + 4, cy + 24};
        lv_draw_line(layer, &line);
    }
}
