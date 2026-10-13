#!/usr/bin/env python3
"""Convert the developer QR tiles into flash-resident LVGL RGB565 assets.

Sources are the 480px composed cards in assets/qr/*-styled.png; the white QR
tile occupies the same 384px square at offset 48 in every skin variant, so one
skin-neutral 128x128 tile per channel keeps the flash budget small (~96 KiB).
The outer card/frame is drawn with LVGL styles per skin at runtime.
"""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
TILE = 384
OFFSET = 48
SIZE = 128

CHANNELS = ["wechat", "github", "site"]

def rgb565(img):
    data = bytearray()
    for red, green, blue in img.getdata():
        pixel = (red >> 3) << 11 | (green >> 2) << 5 | blue >> 3
        data.extend((pixel & 255, pixel >> 8))
    return data

def emit(name, data):
    lines = [", ".join(f"0x{b:02x}" for b in data[i:i + 24]) for i in range(0, len(data), 24)]
    return (f"static const uint8_t qr_{name}_pixels[] = {{\n" + ",\n".join(lines) + "\n};\n\n"
            f"const lv_image_dsc_t passport_qr_{name} = {{\n"
            f"    .header = {{ .magic = LV_IMAGE_HEADER_MAGIC, .cf = LV_COLOR_FORMAT_RGB565,\n"
            f"                .w = {SIZE}, .h = {SIZE}, .stride = {SIZE * 2} }},\n"
            f"    .data_size = sizeof(qr_{name}_pixels), .data = qr_{name}_pixels,\n"
            f"}};\n\n")

parts = ['#include "lvgl.h"\n\n']
for name in CHANNELS:
    src = Image.open(root / f"assets/qr/{name}-a-styled.png").convert("RGB")
    tile = src.crop((OFFSET, OFFSET, OFFSET + TILE, OFFSET + TILE)).resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    data = rgb565(tile)
    # Scannability guard: the tile must stay a white card with dark modules.
    white = sum(1 for r, g, b in tile.getdata() if r > 200 and g > 200 and b > 200)
    assert white > SIZE * SIZE // 4, f"{name}: white background lost ({white})"
    parts.append(emit(name, data))
    print(f"{name}: {len(data)} bytes RGB565, white px {white}/{SIZE * SIZE}")

out = root / "main/passport_qr_images.c"
out.write_text("".join(parts))
print(f"wrote {out} ({out.stat().st_size} bytes source)")
