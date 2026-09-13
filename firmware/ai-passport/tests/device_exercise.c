/* Explicit diagnostic build only. No microphone capture or business submissions. */
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "bsp_button.h"
#include "esp_log.h"
void octo_ui_selftest_wake(void);
void octo_ui_selftest_key(unsigned button,unsigned event);
static void key(unsigned b,unsigned e) { octo_ui_selftest_key(b,e);vTaskDelay(pdMS_TO_TICKS(100)); }
static void exercise(void *ctx)
{
    (void)ctx;
    vTaskDelay(pdMS_TO_TICKS(7000));octo_ui_selftest_wake();
    vTaskDelay(pdMS_TO_TICKS(1200));
    key(BSP_BTN_OK,BSP_BTN_PRESS);key(BSP_BTN_OK,BSP_BTN_LONG);
    vTaskDelay(pdMS_TO_TICKS(1300));key(BSP_BTN_OK,BSP_BTN_RELEASE);
    vTaskDelay(pdMS_TO_TICKS(14000));
    key(BSP_BTN_UP,BSP_BTN_CLICK);
    vTaskDelay(pdMS_TO_TICKS(9000));
    key(BSP_BTN_DOWN,BSP_BTN_CLICK);key(BSP_BTN_DOWN,BSP_BTN_CLICK);
    key(BSP_BTN_OK,BSP_BTN_PRESS);vTaskDelay(pdMS_TO_TICKS(1200));key(BSP_BTN_OK,BSP_BTN_RELEASE);
    vTaskDelay(pdMS_TO_TICKS(9000));
    key(BSP_BTN_UP,BSP_BTN_LONG);
    ESP_LOGI("passport_selftest","complete: voice demo hold, release, auto/manual pages, followup and exit");
    vTaskDelete(NULL);
}
void octo_selftest_start(void)
{
    if(xTaskCreate(exercise,"passport_test",4096,NULL,1,NULL)!=pdPASS) ESP_LOGE("passport_selftest","task allocation failed");
}
