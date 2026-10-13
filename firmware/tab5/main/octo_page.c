#include "octo_page.h"
#include <ctype.h>
#include <limits.h>
#include <math.h>
#include <string.h>
static bool token(const cJSON *json, const char *key, char *out)
{
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(json, key);
    if (!cJSON_IsString(value) || !value->valuestring) return false;
    const char *text = value->valuestring;
    const size_t length = strlen(text);
    if (length == 0 || length >= OCTO_PAGE_TOKEN_CAPACITY) return false;
    for (size_t i = 0; i < length; i++) {
        const unsigned char c = text[i];
        if (!isalnum(c) && c != '-' && c != '_') return false;
    }
    memcpy(out, text, length + 1);
    return true;
}
static bool integer(const cJSON *json, const char *key, int *out)
{
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(json, key);
    if (!cJSON_IsNumber(value) || !isfinite(value->valuedouble) || value->valuedouble < 0 ||
        value->valuedouble > INT_MAX || floor(value->valuedouble) != value->valuedouble) return false;
    *out = (int)value->valuedouble;
    return true;
}
bool octo_page_parse(const cJSON *json, const octo_page_t *previous, octo_page_t *out)
{
    memset(out, 0, sizeof(*out));
    const cJSON *schema = cJSON_GetObjectItemCaseSensitive(json, "schema_version");
    const cJSON *items = cJSON_GetObjectItemCaseSensitive(json, "items");
    const cJSON *complete = cJSON_GetObjectItemCaseSensitive(json, "complete");
    if (!cJSON_IsString(schema) || strcmp(schema->valuestring, "1.2.0") != 0 || !cJSON_IsArray(items) || !cJSON_IsBool(complete) ||
        !token(json, "snapshot_id", out->snapshot) || !token(json, "authorization", out->authorization) ||
        !integer(json, "watermark", &out->watermark) || !integer(json, "offset", &out->offset) || !integer(json, "total", &out->total)) return false;
    out->count = cJSON_GetArraySize(items);
    out->complete = cJSON_IsTrue(complete);
    if (out->count > OCTO_PAGE_LIMIT || out->offset > out->total || out->count > out->total - out->offset) return false;
    if (previous) {
        if (previous->complete || strcmp(previous->snapshot, out->snapshot) || strcmp(previous->authorization, out->authorization) ||
            previous->watermark != out->watermark || previous->total != out->total || out->offset != previous->offset + previous->count) return false;
    } else if (out->offset != 0) return false;
    const cJSON *next = cJSON_GetObjectItemCaseSensitive(json, "next_page");
    const cJSON *cursor = cJSON_GetObjectItemCaseSensitive(json, "cursor");
    if (out->complete) {
        char terminal[OCTO_PAGE_TOKEN_CAPACITY];
        return out->offset + out->count == out->total && cJSON_IsNull(next) && token(json, "cursor", terminal);
    }
    return out->count > 0 && out->offset + out->count < out->total && cJSON_IsNull(cursor) && token(json, "next_page", out->next);
}
