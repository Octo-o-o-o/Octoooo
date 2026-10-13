"""Convert the generated badge artwork into a flash-resident LVGL RGB565 asset."""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
image = Image.open(root / 'assets/kurapika-night-sea.png').convert('RGB').resize((240, 320), Image.Resampling.LANCZOS)
data = bytearray()
for red, green, blue in image.getdata():
    pixel = (red >> 3) << 11 | (green >> 2) << 5 | blue >> 3
    data.extend((pixel & 255, pixel >> 8))
lines = [', '.join(f'0x{b:02x}' for b in data[i:i+24]) for i in range(0, len(data), 24)]
source = '#include "lvgl.h"\n\nstatic const uint8_t badge_pixels[] = {\n' + ',\n'.join(lines) + '\n};\n'
source += '''\nconst lv_image_dsc_t passport_badge_image = {
    .header = { .magic = LV_IMAGE_HEADER_MAGIC, .cf = LV_COLOR_FORMAT_RGB565,
                .w = 240, .h = 320, .stride = 480 },
    .data_size = sizeof(badge_pixels), .data = badge_pixels,
};
'''
(root / 'main/passport_badge_image.c').write_text(source)
print(f'Badge asset: {len(data)} bytes, 240x320 RGB565')
