#ifndef OCTO_BOUNDED_TEXT_H
#define OCTO_BOUNDED_TEXT_H
#include <stdbool.h>
#include <stddef.h>

static inline bool octo_bounded_text(const char *value, size_t maximum_bytes)
{
    if (value == NULL || maximum_bytes == 0) return false;
    size_t length = 0;
    while (length < maximum_bytes && value[length] != '\0') ++length;
    return length > 0 && value[length] == '\0';
}
#endif
