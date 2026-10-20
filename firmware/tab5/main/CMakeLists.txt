set(octoooo_sources
    "app_main.c"
    "octo_ui.c"
)

if(CONFIG_OCTO_UI_STAGE_MINIMAL)
    list(APPEND octoooo_sources "lv_font_octo_stage1_40.c")
endif()

if(CONFIG_OCTO_UI_STAGE_FULL)
    list(APPEND octoooo_sources
        "octo_network.c"
        "octo_device_status.c"
        "octo_page.c"
        "octo_audio.c"
        "octo_sd.c"
        "octo_bgm.c"
        "octo_chime.c"
        "octo_speech.c"
        "../../shared/lv_font_consumption_64.c" "../../shared/consumption_glance.c" "../../shared/personal_summary.c" "../../shared/presentation_pull.c"
        "../../shared/presentation_http_esp.c" "../../shared/presentation_avatar_esp.c"
        "octo_photos.c"
        "octo_theme.c"
        "octo_ambient.c"
        "octo_weather.c"
        "octo_assistant_ui.c"
        "octo_shot.c"
        "octo_keys.c"
        "../../shared/octo_assistant/octo_assistant_client.c"
        "lv_font_octo_ui_19.c"
        "lv_font_octo_ui_22.c"
        "lv_font_octo_ui_25.c"
        "lv_font_octo_ui_29.c"
        "lv_font_octo_ui_32.c"
        "lv_font_octo_pair_56.c"
        "lv_font_octo_pair_140.c"
    )
endif()

idf_component_register(
    SRCS ${octoooo_sources}
    INCLUDE_DIRS "." "../../shared" "../../shared/octo_assistant"
    PRIV_REQUIRES
        esp_event
        esp_netif
        esp_wifi
        esp_hosted
        esp_websocket_client
        esp_http_client
        json
        m5stack_tab5
        mbedtls
        nvs_flash
        fatfs
        sdmmc
        esp_driver_jpeg
        esp_driver_i2c
        usb
        usb_host_hid
)
