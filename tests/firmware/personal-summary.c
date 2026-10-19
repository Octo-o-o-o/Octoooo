#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <time.h>
#include "personal_summary.h"
#include "cJSON.h"
static unsigned mode,calls;
static double test_expiry;
static cJSON *read_projection(bool post,const char *path,const char *body,int *status){
    assert(!post&&body==NULL);++calls;*status=200;
    const double expiry=test_expiry-(mode==1?120000:0);
    cJSON *value=cJSON_CreateObject();cJSON_AddNumberToObject(value,"version",1);
    if(!strcmp(path,"/v3/device/personal/catalog")){
        cJSON *grants=cJSON_AddArrayToObject(value,"grants");
        for(unsigned i=0;i<(mode==2?2u:1u);i++){
            cJSON *grant=cJSON_CreateObject();cJSON_AddStringToObject(grant,"grantId","00000000-0000-4000-8000-000000000001");cJSON_AddNumberToObject(grant,"expiresAt",expiry);cJSON_AddItemToArray(grants,grant);
        }
        return value;
    }
    assert(!strcmp(path,"/v3/device/personal/summary?grantId=00000000-0000-4000-8000-000000000001"));
    cJSON_AddStringToObject(value,"grantId",mode==3?"00000000-0000-4000-8000-000000000002":"00000000-0000-4000-8000-000000000001");
    cJSON_AddStringToObject(value,"nodeId","00000000-0000-4000-8000-000000000003");cJSON_AddNumberToObject(value,"expiresAt",expiry);
    cJSON_AddStringToObject(value,"disclosure","owner_shared_summary");cJSON *handoff=cJSON_AddObjectToObject(value,"handoff");cJSON_AddStringToObject(handoff,"kind","trusted_device_required");cJSON_AddBoolToObject(handoff,"credentialsIncluded",mode==4);
    cJSON_AddArrayToObject(value,"actions");cJSON *cases=cJSON_AddArrayToObject(value,"cases");
    for(unsigned i=0;i<(mode==5?5u:1u);i++){
        cJSON *item=cJSON_CreateObject();cJSON_AddStringToObject(item,"caseId","00000000-0000-4000-8000-000000000004");cJSON_AddStringToObject(item,"label","共享摘要测试");cJSON_AddStringToObject(item,"state","open");cJSON_AddNumberToObject(item,"revision",3);cJSON_AddItemToArray(cases,item);
    }
    if(mode==6)*status=403;
    return value;
}
int main(void){
    octo_summary_t snapshot;
    test_expiry=(time(NULL)+60)*1000.0;
    assert(octo_summary_fetch(read_projection,&snapshot)&&snapshot.authorized&&snapshot.count==1&&snapshot.cases[0].revision==3);
    for(mode=1;mode<=6;mode++){
        calls=0;
        if(mode==5){assert(octo_summary_fetch(read_projection,&snapshot));assert(snapshot.count==OCTO_SUMMARY_CAPACITY&&snapshot.truncated);}
        else{assert(!octo_summary_fetch(read_projection,&snapshot));assert(!snapshot.authorized&&snapshot.count==0);}
        if(mode==1||mode==2)assert(calls==1);
    }
    mode=5;assert(octo_summary_fetch_page(read_projection,&snapshot,4));assert(snapshot.offset==4&&snapshot.total==5&&snapshot.count==1);
    mode=6;assert(!octo_summary_fetch_page(read_projection,&snapshot,4));assert(snapshot.offset==4&&snapshot.count==0&&!snapshot.authorized);
    puts("PASS: explicit grant binding, expiry, duplicate grants, disclosure, bounds and fail-closed clearing");
}
