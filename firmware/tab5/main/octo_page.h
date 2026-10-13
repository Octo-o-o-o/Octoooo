#pragma once
#include <stdbool.h>
#include "cJSON.h"
#define OCTO_PAGE_LIMIT 16
#define OCTO_PAGE_TOKEN_CAPACITY 129
typedef struct {
    char snapshot[OCTO_PAGE_TOKEN_CAPACITY];
    char authorization[OCTO_PAGE_TOKEN_CAPACITY];
    char next[OCTO_PAGE_TOKEN_CAPACITY];
    int watermark;
    int offset;
    int total;
    int count;
    bool complete;
} octo_page_t;
bool octo_page_parse(const cJSON *json, const octo_page_t *previous, octo_page_t *out);
