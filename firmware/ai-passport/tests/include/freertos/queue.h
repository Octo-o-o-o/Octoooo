#pragma once
#include <stddef.h>
typedef void *QueueHandle_t;
QueueHandle_t xQueueCreate(size_t count, size_t size);
int xQueueSend(QueueHandle_t queue, const void *item, int timeout);
int xQueueReceive(QueueHandle_t queue, void *item, int timeout);
