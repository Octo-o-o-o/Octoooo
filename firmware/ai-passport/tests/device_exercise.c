/* Explicit diagnostic build only: skins walkthrough plus real microphone voice turns.
 * Keys are injected; no confirmation is ever submitted and no NVS preference is written. */
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "bsp_button.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
void octo_ui_selftest_skin(unsigned skin);
void octo_ui_selftest_key(unsigned button,unsigned event);
void octo_ui_selftest_page(unsigned next);
unsigned octo_ui_selftest_voice_phase(void);
static const char *TAG="passport_selftest";
static void key(unsigned b,unsigned e){octo_ui_selftest_key(b,e);vTaskDelay(pdMS_TO_TICKS(150));}
/* 与 octo_ui.c 的 voice_phase_t 顺序一致：等待阶段为 UPLOAD/RECOGNIZE/THINK/ACTION。 */
static bool waiting(unsigned phase){return phase==2||phase==3||phase==4||phase==7;}
static void voice_turn(unsigned turn,uint32_t hold_ms,const char *expect)
{
    ESP_LOGI(TAG,"voice turn=%u listen start expect=%s",turn,expect);
    key(BSP_BTN_OK,BSP_BTN_LONG);
    vTaskDelay(pdMS_TO_TICKS(hold_ms));
    key(BSP_BTN_OK,BSP_BTN_RELEASE);
    ESP_LOGI(TAG,"voice turn=%u released free=%u largest=%u",turn,(unsigned)heap_caps_get_free_size(MALLOC_CAP_8BIT),
             (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT));
    unsigned phase=octo_ui_selftest_voice_phase();
    for(unsigned waited=0;waiting(phase)&&waited<300;++waited){vTaskDelay(pdMS_TO_TICKS(100));phase=octo_ui_selftest_voice_phase();}
    ESP_LOGI(TAG,"voice turn=%u terminal phase=%u free=%u largest=%u min=%u",turn,phase,
             (unsigned)heap_caps_get_free_size(MALLOC_CAP_8BIT),(unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_8BIT),
             (unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_8BIT));
    vTaskDelay(pdMS_TO_TICKS(4000));
    key(BSP_BTN_UP,BSP_BTN_LONG);
    vTaskDelay(pdMS_TO_TICKS(2500));
}
static void exercise(void *ctx)
{
    (void)ctx;vTaskDelay(pdMS_TO_TICKS(9000));
    for(unsigned skin=0;skin<3;++skin){
        octo_ui_selftest_skin(skin);vTaskDelay(pdMS_TO_TICKS(900));
        for(unsigned page=0;page<12;++page){octo_ui_selftest_page(page);vTaskDelay(pdMS_TO_TICKS(700));
            ESP_LOGI(TAG,"skin=%u scene=%u rendered",skin,page);}
    }
    octo_ui_selftest_skin(3);octo_ui_selftest_page(0);vTaskDelay(pdMS_TO_TICKS(1500));
    /* 主机观察脚本在 expect=speech 的标记后播放问题；silence 轮保持安静。 */
    voice_turn(0,6500,"speech");
    voice_turn(1,6500,"speech");
    voice_turn(2,2500,"silence");
    ESP_LOGI(TAG,"voice turn=3 short press");
    key(BSP_BTN_OK,BSP_BTN_LONG);vTaskDelay(pdMS_TO_TICKS(100));key(BSP_BTN_OK,BSP_BTN_RELEASE);
    vTaskDelay(pdMS_TO_TICKS(1500));
    ESP_LOGI(TAG,"voice turn=3 terminal phase=%u",octo_ui_selftest_voice_phase());
    key(BSP_BTN_UP,BSP_BTN_LONG);
    ESP_LOGI(TAG,"complete: three layouts, 36 scenes, four real microphone voice turns; no confirmations submitted");
    vTaskDelete(NULL);
}
void octo_selftest_start(void)
{
    if(xTaskCreate(exercise,"passport_test",4096,NULL,1,NULL)!=pdPASS)ESP_LOGE(TAG,"task allocation failed");
}
