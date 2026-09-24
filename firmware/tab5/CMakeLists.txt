cmake_minimum_required(VERSION 3.16)

include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(octoooo_tab5)

# Managed components are downloaded during project configuration.
execute_process(
    COMMAND ${PYTHON} "${CMAKE_CURRENT_LIST_DIR}/apply-hosted-patches.py"
    RESULT_VARIABLE hosted_patch_result
)
if(NOT hosted_patch_result EQUAL 0)
    message(FATAL_ERROR "Required ESP-Hosted patches could not be applied")
endif()
