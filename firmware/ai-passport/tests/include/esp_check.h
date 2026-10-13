#pragma once
#define ESP_RETURN_ON_ERROR(expr,tag,msg) do { int err = (expr); if (err) return err; } while(0)
