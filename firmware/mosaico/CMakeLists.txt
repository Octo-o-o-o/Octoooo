cmake_minimum_required(VERSION 3.16)

set(board_defaults "${CMAKE_CURRENT_LIST_DIR}/components/gen_bmgr_codes/board_manager.defaults")
if(NOT EXISTS "${board_defaults}")
    message(FATAL_ERROR "Generate board configuration first: idf.py bmgr -b esp_mosaico")
endif()
if(NOT SDKCONFIG_DEFAULTS)
    set(SDKCONFIG_DEFAULTS "${CMAKE_CURRENT_LIST_DIR}/sdkconfig.defaults")
endif()
list(APPEND SDKCONFIG_DEFAULTS "${board_defaults}")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(anyvia_mosaico)
