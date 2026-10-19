#pragma once
#include <stddef.h>
#include <string.h>
typedef int esp_err_t;
typedef int nvs_handle_t;
#define ESP_OK 0
#define NVS_READONLY 0
#define NVS_READWRITE 1
static unsigned char test_blob[256];
static size_t test_size;
static int test_write_failure;
static inline int nvs_open(const char *name,int mode,nvs_handle_t *n){(void)name;(void)mode;*n=1;return 0;}
static inline int nvs_get_blob(int n,const char *key,void *v,size_t *size){(void)n;(void)key;if(!test_size||*size<test_size)return -1;memcpy(v,test_blob,test_size);*size=test_size;return 0;}
static inline int nvs_set_blob(int n,const char *key,const void *v,size_t size){(void)n;(void)key;if(test_write_failure||size>sizeof(test_blob))return -1;memcpy(test_blob,v,size);test_size=size;return 0;}
static inline int nvs_commit(int n){(void)n;return 0;}
static inline void nvs_close(int n){(void)n;}
