#pragma once
#include "presentation_pull.h"
#include "cJSON.h"
#include "esp_random.h"
#include <stdlib.h>
#include <string.h>

/* Called only by a user-triggered, epoch-fenced speech worker. The server
 * revalidates the result, profile, quiet policy and reference expiry on POST. */
static int presentation_speak_result(const pull_ops_t *ops, void *ctx, const char *message, int revision, size_t chunk) {
    if (!message || strlen(message) != 36 || revision <= 0 || ops->stopped(ctx)) return 0;
    unsigned char *page = malloc(24576);
    if (!page) return 0;
    size_t used = 0; int status = 0;
    const int request = ops->http(ctx, "GET", "/v2/presentation/references", NULL, page, 24575, &used, &status);
    if (request || status != 200 || used > 24575 || ops->stopped(ctx)) { free(page); return 0; }
    page[used] = 0;
    cJSON *root = cJSON_Parse((const char *)page); free(page);
    const cJSON *refs = cJSON_GetObjectItemCaseSensitive(root, "references"), *item;
    char ref[33] = {0};
    cJSON_ArrayForEach(item, refs) {
        const cJSON *origin = cJSON_GetObjectItemCaseSensitive(item, "origin");
        const cJSON *kind = cJSON_GetObjectItemCaseSensitive(origin, "kind");
        const cJSON *id = cJSON_GetObjectItemCaseSensitive(origin, "message_id");
        const cJSON *rev = cJSON_GetObjectItemCaseSensitive(origin, "result_revision");
        const cJSON *opaque = cJSON_GetObjectItemCaseSensitive(item, "opaque_ref");
        if (cJSON_IsString(kind) && !strcmp(kind->valuestring, "agent_result") && cJSON_IsString(id) &&
            !strcmp(id->valuestring, message) && cJSON_IsNumber(rev) && rev->valuedouble == revision &&
            cJSON_IsString(opaque) && strlen(opaque->valuestring) == 32) { memcpy(ref, opaque->valuestring, 32); break; }
    }
    cJSON_Delete(root);
    if (!ref[0] || ops->stopped(ctx)) return 0;
    unsigned char random[16]; char nonce[33]; const char *hex = "0123456789abcdef";
    esp_fill_random(random, sizeof(random));
    for (unsigned i = 0; i < sizeof(random); ++i) { nonce[i*2] = hex[random[i] >> 4]; nonce[i*2+1] = hex[random[i] & 15]; }
    nonce[32] = 0;
    return pull_speak_reference(ops, ctx, ref, nonce, chunk);
}
