#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <string.h>
typedef struct cJSON cJSON;

/* Only the explicitly shared projection is retained, never a personal case body. */
#ifndef OCTO_SUMMARY_CAPACITY
#define OCTO_SUMMARY_CAPACITY 4
#endif
typedef struct {
    char id[37], label[769], state[12];
    uint32_t revision;
    double expires_at;
} octo_summary_case_t;
typedef struct {
    bool authorized, truncated;
    unsigned count,total,offset;
    octo_summary_case_t cases[OCTO_SUMMARY_CAPACITY];
} octo_summary_t;
typedef cJSON *(*octo_summary_read_t)(bool, const char *, const char *, int *);
bool octo_summary_fetch(octo_summary_read_t read, octo_summary_t *out);
bool octo_summary_fetch_page(octo_summary_read_t read, octo_summary_t *out,unsigned offset);
unsigned octo_ui_personal_offset(void);
static inline const char *octo_summary_state(const char *state) {
    if(!strcmp(state,"open"))return "待处理";
    if(!strcmp(state,"active"))return "进行中";
    if(!strcmp(state,"waiting"))return "等待回应";
    if(!strcmp(state,"paused"))return "已暂停";
    if(!strcmp(state,"closed"))return "已关闭";
    if(!strcmp(state,"abandoned"))return "已放弃";
    return NULL;
}
void octo_ui_personal_update(const octo_summary_t *snapshot);
