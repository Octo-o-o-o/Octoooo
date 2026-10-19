#include "personal_summary.h"
#include "cJSON.h"
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <time.h>
#include <stdlib.h>

static const char *string(const cJSON *o, const char *key) {
    const cJSON *v=cJSON_GetObjectItemCaseSensitive(o,key);
    return cJSON_IsString(v)&&v->valuestring?v->valuestring:"";
}
static bool uuid(const char *p) {
    if(strlen(p)!=36)return false;
    for(unsigned i=0;i<36;i++)if(i==8||i==13||i==18||i==23){if(p[i]!='-')return false;}
    else if(!((p[i]>='0'&&p[i]<='9')||(p[i]>='a'&&p[i]<='f')))return false;
    return true;
}
bool octo_summary_fetch_page(octo_summary_read_t read, octo_summary_t *out,unsigned offset) {
    memset(out,0,sizeof(*out));
    out->offset=offset;
    if(time(NULL)<1700000000)return false;
    int status=0;unsigned n=0;
    typedef struct {char id[37];double expiry;} grant_t;
    grant_t *grants=NULL;
    cJSON *catalog=read(false,"/v3/device/personal/catalog",NULL,&status);
    const cJSON *list=cJSON_GetObjectItemCaseSensitive(catalog,"grants");
    const cJSON *version=cJSON_GetObjectItemCaseSensitive(catalog,"version");
    bool ok=status==200&&cJSON_IsNumber(version)&&version->valuedouble==1&&cJSON_IsArray(list)&&cJSON_GetArraySize(list)<=32;
    if(ok&&cJSON_GetArraySize(list)>0){grants=calloc((size_t)cJSON_GetArraySize(list),sizeof(*grants));if(!grants)ok=false;}
    const cJSON *g;
    if(ok)cJSON_ArrayForEach(g,list){
        const char *id=string(g,"grantId");const cJSON *expiry=cJSON_GetObjectItemCaseSensitive(g,"expiresAt");
        if(!uuid(id)||!cJSON_IsNumber(expiry)||!isfinite(expiry->valuedouble)||expiry->valuedouble<=time(NULL)*1000.0){ok=false;break;}
        for(unsigned i=0;i<n;i++)if(!strcmp(id,grants[i].id))ok=false;
        if(!ok)break;
        strcpy(grants[n].id,id);grants[n++].expiry=expiry->valuedouble;
    }
    cJSON_Delete(catalog);
    char node[37]="";
    for(unsigned i=0;ok&&i<n;i++){
        char path[100];snprintf(path,sizeof(path),"/v3/device/personal/summary?grantId=%.36s",grants[i].id);
        cJSON *value=read(false,path,NULL,&status);
        const cJSON *cases=cJSON_GetObjectItemCaseSensitive(value,"cases"),*actions=cJSON_GetObjectItemCaseSensitive(value,"actions"),*expiry=cJSON_GetObjectItemCaseSensitive(value,"expiresAt"),*handoff=cJSON_GetObjectItemCaseSensitive(value,"handoff"),*v=cJSON_GetObjectItemCaseSensitive(value,"version");
        const char *identity=string(value,"nodeId");
        ok=status==200&&cJSON_IsNumber(v)&&v->valuedouble==1&&!strcmp(string(value,"grantId"),grants[i].id)&&uuid(identity)&&(!node[0]||!strcmp(node,identity))&&cJSON_IsNumber(expiry)&&expiry->valuedouble==grants[i].expiry&&expiry->valuedouble>time(NULL)*1000.0&&cJSON_IsArray(cases)&&cJSON_GetArraySize(cases)<=32&&cJSON_IsArray(actions)&&cJSON_GetArraySize(actions)==0&&!strcmp(string(value,"disclosure"),"owner_shared_summary")&&!strcmp(string(handoff,"kind"),"trusted_device_required")&&cJSON_IsFalse(cJSON_GetObjectItemCaseSensitive(handoff,"credentialsIncluded"));
        if(ok)strcpy(node,identity);
        const cJSON *item;
        if(ok)cJSON_ArrayForEach(item,cases){
            const char *id=string(item,"caseId"),*label=string(item,"label"),*state=string(item,"state");
            const cJSON *revision=cJSON_GetObjectItemCaseSensitive(item,"revision");
            if(!uuid(id)||!label[0]||strlen(label)>768||!octo_summary_state(state)||!cJSON_IsNumber(revision)||revision->valuedouble<1||revision->valuedouble>UINT32_MAX||floor(revision->valuedouble)!=revision->valuedouble){ok=false;break;}
            if(out->total++<offset)continue;
            if(out->count==OCTO_SUMMARY_CAPACITY){out->truncated=true;continue;}
            octo_summary_case_t *entry=&out->cases[out->count++];
            strcpy(entry->id,id);strcpy(entry->label,label);strcpy(entry->state,state);entry->revision=(uint32_t)revision->valuedouble;entry->expires_at=grants[i].expiry;
        }
        cJSON_Delete(value);
    }
    free(grants);
    if(!ok){memset(out,0,sizeof(*out));out->offset=offset;}else out->authorized=true;
    return ok;
}
bool octo_summary_fetch(octo_summary_read_t read,octo_summary_t *out){return octo_summary_fetch_page(read,out,0);}
