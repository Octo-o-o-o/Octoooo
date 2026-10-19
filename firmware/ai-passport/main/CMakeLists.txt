idf_component_register(
 SRCS "app_main.c" "octo_power.c" "octo_sound.c" "passport_pcm.c" "octo_ui.c" "lv_font_passport_16.c" "lv_font_passport_small.c" "passport_badge_image.c" "passport_qr_images.c"
      "octo_network.c" "passport_speech.c" "../../shared/consumption_glance.c" "../../shared/personal_summary.c" "../../shared/presentation_pull.c" "../../shared/presentation_http_esp.c" "../../shared/presentation_avatar_esp.c" "../../shared/octo_assistant/octo_assistant_client.c"
 INCLUDE_DIRS "." "../../shared" "../../tab5/main" "../../shared/octo_assistant"
 PRIV_REQUIRES esp_http_client bsp esp_event esp_netif esp_wifi esp_websocket_client json nvs_flash mbedtls esp_timer
)
# C3 无 PSRAM：用量快照（网络层与 UI 各一份）按 8 个账号分配，给 Wi-Fi/TCP 与语音上传留出堆。
target_compile_definitions(${COMPONENT_LIB} PRIVATE OCTO_NATIVE_WIFI=1 OCTO_QUOTA_MAX_ACCOUNTS=8 OCTO_SUMMARY_CAPACITY=1)

target_add_binary_data(${COMPONENT_LIB} "${CMAKE_CURRENT_LIST_DIR}/../assets/wake_musicbox.adpcm" BINARY)

if(OCTO_PASSPORT_HTTP_PROBE)
    target_sources(${COMPONENT_LIB} PRIVATE "passport_http_probe.c")
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OCTO_PASSPORT_HTTP_PROBE=1)
    target_link_libraries(${COMPONENT_LIB} PRIVATE idf::esp_http_client)
endif()

if(OCTO_PASSPORT_SELFTEST)
    target_sources(${COMPONENT_LIB} PRIVATE "../tests/device_exercise.c")
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OCTO_PASSPORT_SELFTEST=1)
endif()
