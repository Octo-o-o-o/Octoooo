#include "consumption_glance.h"
#include <stdio.h>
#include <string.h>
#include <inttypes.h>
void octo_glance_number(char *out, size_t size, uint64_t value, bool money) {
 if (money) {
  if (value > 0 && value < 10000) snprintf(out,size,"<$0.01");
  else if(value>=10000000000ULL) {
   uint64_t unit=value>=1000000000000000ULL?1000000000000000ULL:value>=1000000000000ULL?1000000000000ULL:1000000000ULL;
   snprintf(out,size,"$%" PRIu64 ".%02" PRIu64 "%s",value/unit,(value%unit)*100/unit,unit==1000000000000000ULL?"B":unit==1000000000000ULL?"M":"K");
  } else snprintf(out,size,"$%" PRIu64 ".%02" PRIu64,value/1000000,(value%1000000)/10000);
 } else {
  uint64_t unit = value >= 1000000000 ? 1000000000 : value >= 1000000 ? 1000000 : value >= 1000 ? 1000 : 1;
  const char *suffix = unit == 1000000000 ? "B" : unit == 1000000 ? "M" : unit == 1000 ? "K" : "";
  if(unit==1)snprintf(out,size,"%" PRIu64,value);
  else snprintf(out,size,"%" PRIu64 ".%02" PRIu64 "%s",value/unit,(value%unit)*100/unit,suffix);
 }
}
#ifdef ESP_PLATFORM
#include <stdlib.h>
#include <math.h>
#include "cJSON.h"
#include "esp_http_client.h"
#include "esp_crt_bundle.h"
#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
static SemaphoreHandle_t guard;
static TaskHandle_t worker;
static unsigned generation;
static char endpoint[512], device[64], credential[192];
static bool active;
static const octo_glance_t empty_snapshot;
static bool micro_value(const cJSON *value, uint64_t *out) {
 if(!cJSON_IsString(value)||!value->valuestring||!value->valuestring[0])return false;
 uint64_t n=0;
 for(const char *p=value->valuestring;*p;++p){if(*p<'0'||*p>'9'||n>900719925474099ULL)return false;n=n*10+(unsigned)(*p-'0');}
 if(n>9007199254740991ULL)return false;
 *out=n;
 return true;
}
static bool parse(const char *body, octo_glance_t *out) {
 cJSON *json=cJSON_Parse(body);if(!json)return false;
 const cJSON *schema=cJSON_GetObjectItemCaseSensitive(json,"schema_version"), *sources=cJSON_GetObjectItemCaseSensitive(json,"sources");
 bool ok=cJSON_IsString(schema)&&!strcmp(schema->valuestring,"consumption-glance/1")&&cJSON_IsArray(sources)&&cJSON_GetArraySize(sources)<=OCTO_GLANCE_SOURCES;
 out->authorized=ok;out->configured=cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(json,"configured"));
 const cJSON *source;
 if(ok)cJSON_ArrayForEach(source,sources){
  octo_glance_source_t *s=&out->sources[out->count];const cJSON *tool=cJSON_GetObjectItemCaseSensitive(source,"tool"),*days=cJSON_GetObjectItemCaseSensitive(source,"days"),*zone=cJSON_GetObjectItemCaseSensitive(source,"time_zone");
  if(!cJSON_IsString(tool)||strlen(tool->valuestring)<1||strlen(tool->valuestring)>32||!cJSON_IsArray(days)||cJSON_GetArraySize(days)!=OCTO_GLANCE_DAYS){ok=false;break;}
  for(const char *p=tool->valuestring;*p;++p)if(!((*p>='a'&&*p<='z')||(*p>='0'&&*p<='9')||*p=='-')||(p==tool->valuestring&&*p=='-')){ok=false;break;}
  if(!ok)break;
  snprintf(s->tool,sizeof(s->tool),"%s",tool->valuestring);if(cJSON_IsString(zone))snprintf(s->time_zone,sizeof(s->time_zone),"%s",zone->valuestring);
  s->stale=cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(source,"stale"));s->partial=cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(source,"partial"));s->failed=cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(source,"failed"));
  for(int i=0;i<OCTO_GLANCE_DAYS;++i){const cJSON *d=cJSON_GetArrayItem(days,i),*t=cJSON_GetObjectItemCaseSensitive(d,"tokens"),*date=cJSON_GetObjectItemCaseSensitive(d,"date");
   if(!cJSON_IsString(date)||strlen(date->valuestring)!=10){ok=false;break;}
   snprintf(s->days[i].date,11,"%s",date->valuestring);
   s->days[i].tokens_known=cJSON_IsNumber(t)&&t->valuedouble>=0&&t->valuedouble<=9007199254740991.0&&floor(t->valuedouble)==t->valuedouble;
   if(s->days[i].tokens_known)s->days[i].tokens=(uint64_t)t->valuedouble;
   s->days[i].cost_known=micro_value(cJSON_GetObjectItemCaseSensitive(d,"usd_micro"),&s->days[i].usd_micro);
  }if(!ok)break;++out->count;
 }
 cJSON_Delete(json);return ok;
}
static void poll_task(void *arg) {
 (void)arg;
 for(;;){
  char url[512],id[64],bearer[200];unsigned epoch;bool enabled;
  xSemaphoreTake(guard,portMAX_DELAY);epoch=generation;enabled=active;snprintf(url,sizeof(url),"%s",endpoint);snprintf(id,sizeof(id),"%s",device);snprintf(bearer,sizeof(bearer),"Bearer %s",credential);xSemaphoreGive(guard);
  if(enabled&&esp_get_free_heap_size()>=48*1024){
   octo_glance_t *snapshot=NULL;char *body=NULL;bool ok=false;int used=0;
   esp_http_client_config_t config={.url=url,.timeout_ms=8000,.disable_auto_redirect=true,.crt_bundle_attach=esp_crt_bundle_attach};
   esp_http_client_handle_t client=esp_http_client_init(&config);
   if(client){
    esp_http_client_set_header(client,"Authorization",bearer);esp_http_client_set_header(client,"X-Octo-Device-Id",id);
    esp_http_client_set_header(client,"Octoooo-Protocol-Version","1.1.0");esp_http_client_set_header(client,"Octoooo-Consumption-Version","1");
    if(esp_http_client_open(client,0)==ESP_OK){int64_t length=esp_http_client_fetch_headers(client);int status=esp_http_client_get_status_code(client);
     if(status==200&&length<=16384){
      const size_t capacity=length>=0?(size_t)length:16384;
      /* Keep transport headroom on C3; allocate the bounded response after the TLS handshake. */
      if(esp_get_free_heap_size()>=capacity+1+16384)body=calloc(1,capacity+1);
      if(body){int n=0;while((size_t)used<capacity&&(n=esp_http_client_read(client,body+used,capacity-used))>0)used+=n;
       ok=n>=0&&esp_http_client_is_complete_data_received(client);}
     }}
    esp_http_client_close(client);esp_http_client_cleanup(client);
   }
   /* Parse only after releasing the HTTP/TLS client, so JSON and TLS do not peak together. */
   if(ok&&esp_get_free_heap_size()>=sizeof(*snapshot)+(size_t)used*3+16384){
    snapshot=calloc(1,sizeof(*snapshot));ok=snapshot&&parse(body,snapshot);
   }else ok=false;
   free(body);memset(bearer,0,sizeof(bearer));
   if(!ok&&snapshot)memset(snapshot,0,sizeof(*snapshot));
   xSemaphoreTake(guard,portMAX_DELAY);if(epoch==generation&&active)octo_ui_consumption_update(snapshot?snapshot:&empty_snapshot);xSemaphoreGive(guard);
   free(snapshot);
  }
  ulTaskNotifyTake(pdTRUE,pdMS_TO_TICKS(60000));
 }
}
void octo_glance_bind(const char *ws_url,const char *id,const char *token) {
 if(!guard){guard=xSemaphoreCreateMutex();if(!guard)return;}
 xSemaphoreTake(guard,portMAX_DELAY);++generation;active=false;memset(credential,0,sizeof(credential));
 octo_ui_consumption_update(&empty_snapshot);
 if(ws_url&&id&&token&&token[0]&&strlen(token)<sizeof(credential)&&strlen(id)<sizeof(device)){
  const char *host=strstr(ws_url,"://");if(host){host+=3;size_t len=strcspn(host,"/");if(len>0&&len<256){
   snprintf(endpoint,sizeof(endpoint),"%s%.*s/v2/consumption/glance",!strncmp(ws_url,"wss:",4)?"https://":"http://",(int)len,host);
   snprintf(device,sizeof(device),"%s",id);snprintf(credential,sizeof(credential),"%s",token);active=true;
  }}
 }
 xSemaphoreGive(guard);
 if(!worker&&active)xTaskCreate(poll_task,"consumption",6144,NULL,4,&worker);
 if(worker)xTaskNotifyGive(worker);
}
#endif
