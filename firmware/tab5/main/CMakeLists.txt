set(octoooo_sources
    "app_main.c"
    "octo_ui.c"
)

if(CONFIG_OCTO_UI_STAGE_FULL)
    list(APPEND octoooo_sources "octo_network.c")
endif()

idf_component_register(
    SRCS ${octoooo_sources}
    INCLUDE_DIRS "."
    PRIV_REQUIRES
        esp_event
        esp_netif
        esp_wifi
        esp_hosted
        esp_websocket_client
        json
        m5stack_tab5
        mbedtls
        nvs_flash
)
