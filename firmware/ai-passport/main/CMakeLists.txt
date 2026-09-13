idf_component_register(
 SRCS "app_main.c" "octo_power.c" "octo_sound.c" "octo_ui.c" "octo_audio_unavailable.c" "lv_font_passport_16.c" "lv_font_passport_small.c" "passport_badge_image.c"
      "octo_network.c"
 INCLUDE_DIRS "." "../../tab5/main"
 PRIV_REQUIRES bsp esp_event esp_netif esp_wifi esp_websocket_client json nvs_flash mbedtls esp_timer
)
target_compile_definitions(${COMPONENT_LIB} PRIVATE OCTO_NATIVE_WIFI=1)

target_add_binary_data(${COMPONENT_LIB} "${CMAKE_CURRENT_LIST_DIR}/../assets/wake_musicbox.adpcm" BINARY)

if(OCTO_PASSPORT_SELFTEST)
    target_sources(${COMPONENT_LIB} PRIVATE "../tests/device_exercise.c")
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OCTO_PASSPORT_SELFTEST=1)
endif()
