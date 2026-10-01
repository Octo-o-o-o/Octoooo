#ifdef _WIN32
#define _CRT_SECURE_NO_WARNINGS
#endif
#include "octo_page.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    unsigned epoch;
    bool active;
    octo_page_t page;
    char expires[25];
    char titles[OCTO_PAGE_LIMIT][256];
} view_t;
static const cJSON *field(const cJSON *value, const char *name) { return cJSON_GetObjectItemCaseSensitive(value, name); }
static const char *string(const cJSON *value) { return cJSON_IsString(value) ? value->valuestring : ""; }
static void invalidate(view_t *view) { unsigned epoch = view->epoch + 1; memset(view, 0, sizeof(*view)); view->epoch = epoch; }
/* This host example accepts only canonical UTC milliseconds emitted by the gateway. */
static bool canonical_time(const char *value) {
    if (strlen(value) != 24 || value[4]!='-' || value[7]!='-' || value[10]!='T' || value[13]!=':' ||
        value[16]!=':' || value[19]!='.' || value[23]!='Z') return false;
    for (int i=0; i<23; i++) if (i!=4 && i!=7 && i!=10 && i!=13 && i!=16 && i!=19 && (value[i]<'0'||value[i]>'9')) return false;
    return true;
}
static bool accept(view_t *view, const cJSON *page, unsigned epoch, const char *now) {
    if (epoch != view->epoch) return false;
    octo_page_t parsed;
    const char *expires = string(field(page,"expires_at"));
    if (!canonical_time(now) || !canonical_time(expires) || strcmp(expires,now)<=0 ||
        (view->active && strcmp(view->expires,now)<=0) ||
        !octo_page_parse(page, view->active ? &view->page : NULL, &parsed)) { invalidate(view); return false; }
    /* Replace the visible page; never retain a terminal delta cursor or append all pages. */
    memset(view->titles,0,sizeof(view->titles));
    const cJSON *items=field(page,"items");
    for(int i=0;i<parsed.count;i++) {
        const cJSON *item=cJSON_GetArrayItem(items,i);
        const char *title=string(field(field(item,"value"),"title"));
        snprintf(view->titles[i],sizeof(view->titles[i]),"%s",title);
    }
    view->page=parsed; view->active=true; memcpy(view->expires,expires,25); return true;
}
int main(int argc, char **argv) {
    assert(argc==2); FILE *file=fopen(argv[1],"rb"); assert(file);
    assert(fseek(file,0,SEEK_END)==0); long size=ftell(file); assert(size>0 && size<4*1024*1024); rewind(file);
    char *text=calloc((size_t)size+1,1); assert(text); assert(fread(text,1,(size_t)size,file)==(size_t)size); fclose(file);
    cJSON *cases=cJSON_Parse(text); free(text); assert(cJSON_IsArray(cases));
    int count=0; const cJSON *scenario;
    cJSON_ArrayForEach(scenario,cases) {
        view_t view={0}; const cJSON *step;
        cJSON_ArrayForEach(step,field(scenario,"steps")) {
            const char *op=string(field(step,"op")); bool accepted=false;
            if(!strcmp(op,"invalidate")) invalidate(&view);
            else if(!strcmp(op,"tick")) {
                const char *now=string(field(step,"now"));
                if(!canonical_time(now) || (view.active && strcmp(now,view.expires)>=0)) invalidate(&view);
            } else accepted=accept(&view,field(step,"page"),(unsigned)field(step,"epoch")->valueint,string(field(step,"now")));
            assert(accepted==cJSON_IsTrue(field(step,"accepted")));
            assert((view.active ? view.page.count : 0)==field(step,"count")->valueint);
            if(!view.active) { assert(view.titles[0][0]==0); assert(view.page.snapshot[0]==0); }
            if(view.active && view.page.complete) assert(view.page.next[0]==0);
            assert(view.page.count<=OCTO_PAGE_LIMIT);
        }
        printf("PASS %s\n",string(field(scenario,"id"))); count++;
    }
    printf("page-only: %d scenarios, state bytes=%zu, capacity=%d, no delta cursor field\n",count,sizeof(view_t),OCTO_PAGE_LIMIT);
    cJSON_Delete(cases); return 0;
}
