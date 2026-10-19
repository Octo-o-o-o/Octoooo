#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "mbedtls/base64.h"
/* The capacity includes Mbed TLS's NUL; an error's required length is not an output index. */
static inline bool mini_voice_encode(const uint8_t *pcm,size_t bytes,char *encoded,size_t capacity,size_t *length) {
    *length=0;
    return mbedtls_base64_encode((unsigned char *)encoded,capacity,length,pcm,bytes)==0 && *length<capacity;
}
