#pragma once
#include <stdio.h>
#define ESP_LOGE(tag,...) fprintf(stderr,__VA_ARGS__)
#define ESP_LOGI(tag,...) ((void)tag)
