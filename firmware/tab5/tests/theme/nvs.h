#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>
typedef int nvs_handle_t;
#define ESP_OK 0
#define NVS_READONLY 0
#define NVS_READWRITE 1
static uint8_t fixture_order[7];
static size_t fixture_size;
static unsigned commits;
static uint8_t fixture_style=255;
static int fixture_hidden=8;
static int nvs_open(const char *name,int mode,nvs_handle_t *handle){(void)name;(void)mode;*handle=1;return 0;}
static int nvs_get_blob(int handle,const char *key,void *data,size_t *size){(void)handle;(void)key;if(!fixture_size||*size<fixture_size)return -1;memcpy(data,fixture_order,fixture_size);*size=fixture_size;return 0;}
static int nvs_get_u8(int handle,const char *key,uint8_t *value){(void)handle;if(!strcmp(key,"ui_skin"))*value=1;else if(!strcmp(key,"ui_style")&&fixture_style<=1)*value=fixture_style;else if(!strcmp(key,"pg_hidden")&&fixture_hidden>=0)*value=(uint8_t)fixture_hidden;else return -1;return 0;}
static int nvs_set_u8(int handle,const char *key,uint8_t value){(void)handle;if(!strcmp(key,"ui_style"))fixture_style=value;else if(!strcmp(key,"pg_hidden"))fixture_hidden=value;return 0;}
static int nvs_set_blob(int handle,const char *key,const void *data,size_t size){(void)handle;(void)key;memcpy(fixture_order,data,size);fixture_size=size;return 0;}
static int nvs_commit(int handle){(void)handle;commits++;return 0;}
static void nvs_close(int handle){(void)handle;}
