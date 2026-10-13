#!/usr/bin/env python3
"""Generate per-skin styled QR assets for the AI Passport demo and firmware.

Inputs:
  - WeChat QR source photo (avatar/caption are cropped away automatically)
  - assets/github-qr.png, assets/site-qr.png (already square QR images)

Outputs:
  - web/design-demos/passport/assets/wechat-qr{,-a,-b,-c}.png  (480px RGBA, styled)
  - firmware/ai-passport/assets/qr/{wechat,github,site}-{a,b,c}.png (176px RGB, flattened on skin bg)
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[3]
DEMO_ASSETS = ROOT / "web/design-demos/passport/assets"
FW_ASSETS = ROOT / "firmware/ai-passport/assets/qr"

CANVAS = 480
FW_SIZE = 176

SKINS = {
    "a": {"page_bg": (7, 11, 18), "card": (11, 18, 32), "card_radius": 36,
          "border": (82, 229, 234), "border_w": 2, "qr_radius": 24, "shadow": False,
          "sharp": False, "ticks": False},
    "b": {"page_bg": (244, 241, 234), "card": (255, 255, 255), "card_radius": 40,
          "border": (229, 224, 213), "border_w": 2, "qr_radius": 20, "shadow": True,
          "sharp": False, "ticks": False},
    "c": {"page_bg": (0, 0, 0), "card": (255, 255, 255), "card_radius": 0,
          "border": None, "border_w": 0, "qr_radius": 0, "shadow": False,
          "sharp": True, "ticks": True},
}
RED = (224, 51, 43)
GRAY_LINE = (58, 58, 58)


def rounded_mask(size, radius):
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return m


def crop_wechat_qr(src_path):
    img = Image.open(src_path).convert("RGB")
    w, h = img.size
    hsv = img.convert("HSV")
    px = hsv.load()
    minx, miny, maxx, maxy = w, h, 0, 0
    for y in range(250, h - 180):
        for x in range(w):
            _, s, v = px[x, y]
            if s > 40 and v < 250:
                minx, miny = min(minx, x), min(miny, y)
                maxx, maxy = max(maxx, x), max(maxy, y)
    side = max(maxx - minx, maxy - miny) + 48
    cx, cy = (minx + maxx) // 2, (miny + maxy) // 2
    return img.crop((cx - side // 2, cy - side // 2, cx + side // 2, cy + side // 2))


def prepare_qr(img, inner=384, radius=0):
    """QR resized onto a white (rounded) square of `inner` px."""
    qr = img.resize((inner - 48, inner - 48), Image.LANCZOS)
    tile = Image.new("RGB", (inner, inner), (255, 255, 255))
    tile.paste(qr, (24, 24))
    if radius:
        out = Image.new("RGBA", (inner, inner), (0, 0, 0, 0))
        out.paste(tile, (0, 0), rounded_mask(inner, radius))
        return out
    return tile.convert("RGBA")


def compose(qr_img, skin):
    s = SKINS[skin]
    canvas = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    card_inset = 24 if s["sharp"] else 0
    card_size = CANVAS - 2 * card_inset
    card = Image.new("RGBA", (card_size, card_size), (0, 0, 0, 0))
    d = ImageDraw.Draw(card)
    box = [0, 0, card_size - 1, card_size - 1]
    if s["card_radius"]:
        d.rounded_rectangle(box, radius=s["card_radius"], fill=s["card"] + (255,))
        if s["border"]:
            d.rounded_rectangle(box, radius=s["card_radius"],
                                outline=s["border"] + (160,), width=s["border_w"])
    else:
        d.rectangle(box, fill=s["card"] + (255,))
    qr = prepare_qr(qr_img, inner=384, radius=s["qr_radius"])
    off = (card_size - 384) // 2
    card.alpha_composite(qr, (off, off))
    if s["shadow"]:
        shadow = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
        sd = ImageDraw.Draw(shadow)
        sd.rounded_rectangle([6, 10, CANVAS - 6, CANVAS - 2], radius=s["card_radius"],
                             fill=(27, 30, 36, 40))
        shadow = shadow.filter(ImageFilter.GaussianBlur(8))
        canvas.alpha_composite(shadow)
    canvas.alpha_composite(card, (card_inset, card_inset))
    if s["ticks"]:
        d = ImageDraw.Draw(canvas)
        t, L, w = 8, 18, 3
        for x, y, dx, dy in [(t, t, 1, 1), (CANVAS - t, t, -1, 1),
                             (t, CANVAS - t, 1, -1), (CANVAS - t, CANVAS - t, -1, -1)]:
            d.line([(x, y), (x + dx * L, y)], fill=RED, width=w)
            d.line([(x, y), (x, y + dy * L)], fill=RED, width=w)
    return canvas


def flatten(styled, skin, size):
    bg = Image.new("RGB", (size, size), SKINS[skin]["page_bg"])
    img = styled.resize((size, size), Image.LANCZOS)
    bg.paste(img, (0, 0), img)
    return bg


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else None
    DEMO_ASSETS.mkdir(parents=True, exist_ok=True)
    FW_ASSETS.mkdir(parents=True, exist_ok=True)

    sources = {}
    if src:
        sources["wechat"] = crop_wechat_qr(src)
    for name in ("github", "site"):
        p = DEMO_ASSETS / f"{name}-qr.png"
        if p.exists():
            sources[name] = Image.open(p).convert("RGB")

    for name, qr in sources.items():
        for skin in SKINS:
            styled = compose(qr, skin)
            styled.save(FW_ASSETS / f"{name}-{skin}-styled.png")
            flatten(styled, skin, FW_SIZE).save(FW_ASSETS / f"{name}-{skin}.png")
        if name == "wechat":
            prepare_qr(qr, inner=432).save(DEMO_ASSETS / "wechat-qr.png")
            for skin in SKINS:
                compose(qr, skin).save(DEMO_ASSETS / f"wechat-qr-{skin}.png")
    print("generated:", sorted(p.name for p in FW_ASSETS.glob("*.png")))


if __name__ == "__main__":
    main()
