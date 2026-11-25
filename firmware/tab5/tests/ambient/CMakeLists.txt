cmake_minimum_required(VERSION 3.20)
project(ambient_test C)
get_filename_component(ROOT "../../../.." ABSOLUTE BASE_DIR "${CMAKE_CURRENT_LIST_DIR}")
set(LV_BUILD_CONF_PATH "${CMAKE_CURRENT_LIST_DIR}/lv_conf.h" CACHE PATH "" FORCE)
set(CONFIG_LV_BUILD_DEMOS OFF CACHE BOOL "" FORCE)
set(CONFIG_LV_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(CONFIG_LV_USE_THORVG_INTERNAL OFF CACHE BOOL "" FORCE)
if(NOT DEFINED LVGL_SOURCE)
 set(LVGL_SOURCE "${ROOT}/firmware/tab5/managed_components/lvgl__lvgl")
endif()
add_subdirectory("${LVGL_SOURCE}" lvgl)
add_executable(ambient-test test.c
 "${ROOT}/firmware/tab5/main/octo_theme.c"
 "${ROOT}/firmware/tab5/main/lv_font_octo_ui_19.c"
 "${ROOT}/firmware/tab5/main/lv_font_octo_ui_22.c"
 "${ROOT}/firmware/tab5/main/lv_font_octo_ui_25.c"
 "${ROOT}/firmware/tab5/main/lv_font_octo_ui_29.c"
 "${ROOT}/firmware/tab5/main/lv_font_octo_ui_32.c"
 "${ROOT}/firmware/tab5/main/lv_font_octo_pair_56.c"
 "${ROOT}/firmware/tab5/main/lv_font_octo_pair_140.c")
target_include_directories(ambient-test PRIVATE "${CMAKE_CURRENT_LIST_DIR}" "${ROOT}/firmware/tab5/main" "${ROOT}/firmware/shared")
target_compile_definitions(ambient-test PRIVATE CONFIG_OCTO_TZ_OFFSET_MINUTES=480)
target_link_libraries(ambient-test PRIVATE lvgl)
