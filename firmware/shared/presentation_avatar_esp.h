#pragma once
#include <stdint.h>
/* Called on the worker; implementations copy pixels under their GUI lock. NULL clears. */
typedef void (*presentation_poster_fn)(const uint8_t *pixels, unsigned width, unsigned height);
void presentation_avatar_bind(const char *token, presentation_poster_fn show);
