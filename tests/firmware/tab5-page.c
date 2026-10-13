#include "octo_page.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
static cJSON *page(int offset, int count, int total)
{
    cJSON *out = cJSON_CreateObject();
    cJSON_AddStringToObject(out, "schema_version", "1.2.0");
    cJSON_AddStringToObject(out, "snapshot_id", "snapshot-one");
    cJSON_AddStringToObject(out, "authorization", "grant-one");
    cJSON_AddNumberToObject(out, "watermark", 19);
    cJSON_AddNumberToObject(out, "offset", offset);
    cJSON_AddNumberToObject(out, "total", total);
    cJSON_AddBoolToObject(out, "complete", offset + count == total);
    cJSON *items = cJSON_AddArrayToObject(out, "items");
    for (int i = 0; i < count; i++) cJSON_AddItemToArray(items, cJSON_CreateObject());
    if (offset + count == total) { cJSON_AddNullToObject(out, "next_page"); cJSON_AddStringToObject(out, "cursor", "complete-cursor"); }
    else { cJSON_AddStringToObject(out, "next_page", "next-token"); cJSON_AddNullToObject(out, "cursor"); }
    return out;
}
int main(void)
{
    octo_page_t parsed, previous;
    cJSON *json = page(0, 16, 51);
    assert(octo_page_parse(json, NULL, &parsed)); assert(!parsed.complete); previous = parsed; cJSON_Delete(json);
    json = page(16, 16, 51); assert(octo_page_parse(json, &previous, &parsed)); previous = parsed; cJSON_Delete(json);
    json = page(32, 16, 51); assert(octo_page_parse(json, &previous, &parsed)); previous = parsed; cJSON_Delete(json);
    json = page(48, 3, 51); assert(octo_page_parse(json, &previous, &parsed)); assert(parsed.complete && parsed.next[0] == 0); cJSON_Delete(json);
    json = page(48, 3, 51); cJSON_SetValuestring(cJSON_GetObjectItem(json, "authorization"), "new-grant"); assert(!octo_page_parse(json, &previous, &parsed)); cJSON_Delete(json);
    json = page(0, 17, 51); assert(!octo_page_parse(json, NULL, &parsed)); cJSON_Delete(json);
    json = page(0, 0, 0); assert(octo_page_parse(json, NULL, &parsed)); assert(parsed.complete); cJSON_Delete(json);
    json = page(17, 16, 51); assert(!octo_page_parse(json, &previous, &parsed)); cJSON_Delete(json);
    json = page(0, 0, 51); assert(!octo_page_parse(json, NULL, &parsed)); cJSON_Delete(json);
    puts("PASS Tab5: 51 items / four pages, empty, gap, capacity and grant invalidation");
    return 0;
}
