
cmake_minimum_required(VERSION 3.20)
project(tab5_design_capture C CXX)
get_filename_component(ROOT "../../../.." ABSOLUTE BASE_DIR "${CMAKE_CURRENT_LIST_DIR}")
set(LV_BUILD_CONF_PATH "${CMAKE_CURRENT_LIST_DIR}/lv_conf.h" CACHE PATH "" FORCE)
set(CONFIG_LV_BUILD_DEMOS OFF CACHE BOOL "" FORCE)
set(CONFIG_LV_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(CONFIG_LV_USE_THORVG_INTERNAL OFF CACHE BOOL "" FORCE)
add_subdirectory("${LVGL_SOURCE}" lvgl)
file(GLOB FONTS "${ROOT}/firmware/tab5/main/lv_font_octo_ui_*.c")
add_executable(tab5-capture render.c assistant-capture.c ${FONTS}
  "${ROOT}/firmware/tab5/main/octo_theme.c" "${ROOT}/firmware/tab5/main/octo_ambient.c"
  "${ROOT}/firmware/shared/consumption_glance.c" "${ROOT}/firmware/shared/lv_font_consumption_64.c"
  "${ROOT}/firmware/tab5/main/lv_font_octo_pair_56.c" "${ROOT}/firmware/tab5/main/lv_font_octo_pair_140.c")
target_include_directories(tab5-capture PRIVATE "${CMAKE_CURRENT_LIST_DIR}" "${ROOT}/firmware/tab5/main" "${ROOT}/firmware/shared" "${ROOT}/firmware/shared/octo_assistant" "${ROOT}/firmware/tab5/tests/ambient")
target_compile_definitions(tab5-capture PRIVATE CONFIG_OCTO_UI_STAGE_FULL=1 CONFIG_OCTO_UI_STAGE_MINIMAL=0 CONFIG_OCTO_TZ_OFFSET_MINUTES=480 CONFIG_OCTO_REPLY_TEXT_2="")
target_link_libraries(tab5-capture PRIVATE lvgl)
target_compile_options(tab5-capture PRIVATE -include "${CMAKE_CURRENT_LIST_DIR}/esp_err.h")

