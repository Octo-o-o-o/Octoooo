"""Anyvia 1.75C companion: explicit device grants -> volatile round-screen pages.

Only GET catalog/summary is available. No Owner token, text dispatch, cloud STT or TTS.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import ssl
import struct
import time
from urllib.parse import urlsplit, urlencode
from urllib.request import Request, HTTPRedirectHandler, HTTPSHandler, build_opener
import uuid
import zlib

from datetime import datetime
from PIL import Image, ImageColor, ImageDraw, ImageFont

SIZE = 466
CENTER = SIZE // 2
INK, PAPER, COPPER = "#202320", "#FAF9F6", "#A65336"
MUTED, FAINT, INSET = "#5E625D", "#686C66", "#F4F2ED"
TONAL_BG, TONAL_INK, AMBER = "#F4E8E1", "#92482F", "#8F5E14"
ON_ACTION = "#FFFFFF"
OCTODESK_THEMES = {
    "light": {
        "canvas": "#FAF9F6",
        "surface": "#FFFFFF",
        "inset": "#F4F2ED",
        "ink": "#202320",
        "muted": "#5E625D",
        "faint": "#686C66",
        "action": "#A65336",
        "on_action": "#FFFFFF",
        "selection": "#F4E8E1",
        "on_selection": "#92482F",
        "amber": "#8F5E14",
        "stale_ring": "#7F837C",
        "dot_inactive": "#D3D2CA",
    },
    "dark": {
        "canvas": "#262321",
        "surface": "#2F2C2A",
        "inset": "#373330",
        "ink": "#F0EDE8",
        "muted": "#ADA7A0",
        "faint": "#88817B",
        "action": "#D99A7C",
        "on_action": "#202320",
        "selection": "#3A2C26",
        "on_selection": "#E5AD91",
        "amber": "#F4B96B",
        "stale_ring": "#88817B",
        "dot_inactive": "#5E5854",
    },
}
STATES = {"open": "待处理", "active": "进行中", "waiting": "等待回应", "paused": "已暂停", "closed": "已关闭", "abandoned": "已放弃"}


def resolve_theme(theme: str = "light", now_dt: datetime | None = None) -> dict:
    if theme == "dark":
        return OCTODESK_THEMES["dark"]
    if theme == "auto":
        dt = now_dt or datetime.now()
        is_night = dt.hour >= 19 or dt.hour < 7
        return OCTODESK_THEMES["dark" if is_night else "light"]
    return OCTODESK_THEMES["light"]


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        raise ValueError("Gateway redirect refused")


class Gateway:
    def __init__(self, config: dict, ca: str | None):
        parsed = urlsplit(config["gateway"])
        if parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("", "/"):
            raise ValueError("Gateway must be an origin")
        if parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1", "::1")):
            raise ValueError("HTTPS or loopback is required")
        if not all(isinstance(config.get(k), str) and config[k] for k in ("deviceId", "token")):
            raise ValueError("An independently paired device identity is required")
        self.origin = config["gateway"].rstrip("/")
        self.headers = {"Authorization": "Bearer " + config["token"], "X-Octo-Device-Id": config["deviceId"], "Octoooo-Protocol-Version": "1.1.0"}
        self.transport = build_opener(NoRedirect(), HTTPSHandler(context=ssl.create_default_context(cafile=ca)))

    def read(self, path: str):
        if path != "/v3/device/personal/catalog" and not path.startswith("/v3/device/personal/summary?grantId="):
            raise ValueError("Not a read-only summary path")
        with self.transport.open(Request(self.origin + path, headers=self.headers), timeout=4) as response:
            raw = response.read(131073)
        if len(raw) > 131072:
            raise ValueError("Summary exceeds bound")
        return json.loads(raw)

    def pages(self):
        catalog = self.read("/v3/device/personal/catalog")
        if set(catalog) != {"version", "grants"} or catalog["version"] != 1 or not isinstance(catalog["grants"], list) or len(catalog["grants"]) > 32:
            raise ValueError("Invalid summary catalog")
        result, seen, node = [], set(), None
        deadline = time.monotonic() + 8
        for grant in catalog["grants"]:
            if time.monotonic() >= deadline: raise TimeoutError("Summary read deadline")
            grant_id = str(uuid.UUID(grant["grantId"]))
            if grant_id != grant["grantId"] or grant_id in seen or set(grant) != {"grantId", "expiresAt"}:
                raise ValueError("Invalid or duplicate grant")
            seen.add(grant_id)
            value = self.read("/v3/device/personal/summary?" + urlencode({"grantId": grant_id}))
            if value.get("version") != 1 or value.get("grantId") != grant_id or value.get("actions") != [] or value.get("disclosure") != "owner_shared_summary" or value.get("handoff") != {"kind": "trusted_device_required", "credentialsIncluded": False}:
                raise ValueError("Summary authority mismatch")
            if not isinstance(value.get("nodeId"), str) or not value["nodeId"] or (node is not None and value["nodeId"] != node):
                raise ValueError("Node identity changed")
            node = value["nodeId"]
            expires = value.get("expiresAt")
            if type(expires) is not int or expires <= time.time() * 1000 or expires != grant["expiresAt"]:
                raise ValueError("Summary permission expired")
            cases = value.get("cases")
            if not isinstance(cases, list) or len(cases) > 32:
                raise ValueError("Invalid cases")
            for item in cases:
                if set(item) != {"caseId", "label", "state", "revision"} or str(uuid.UUID(item["caseId"])) != item["caseId"] or item["state"] not in STATES or type(item["revision"]) is not int or item["revision"] < 1:
                    raise ValueError("Invalid case projection")
                if not isinstance(item["label"], str) or not 1 <= len(item["label"]) <= 256:
                    raise ValueError("Invalid display label")
                result.append({**item, "expiresAt": expires})
        return result


def wrapped(text, font, width=340):
    lines, current = [], ""
    for char in text:
        if char == "\n" or (current and font.getlength(current + char) > width):
            lines.append(current); current = "" if char == "\n" else char
        else:
            current += char
    if current:
        lines.append(current)
    return lines or [""]


def _rgba(color, alpha=255):
    rgb = color if isinstance(color, tuple) else ImageColor.getrgb(color)
    return (rgb[0], rgb[1], rgb[2], alpha)


def load_bold_font(font_path, size):
    p = Path(font_path)
    for candidate in (
        p.with_name("msyhbd.ttc") if p.name.lower() == "msyh.ttc" else None,
        p.with_name(p.stem + "bd" + p.suffix),
        p.with_name(p.stem + "-Bold" + p.suffix),
    ):
        if candidate is not None and candidate.exists():
            return ImageFont.truetype(str(candidate), size), True
    return ImageFont.truetype(str(p), size), False


def truncate_line(text, font, max_width):
    clean = " ".join(str(text or "").split())
    if not clean or font.getlength(clean) <= max_width:
        return clean
    ellipsis = "…"
    while clean and font.getlength(clean + ellipsis) > max_width:
        clean = clean[:-1].rstrip()
    return (clean + ellipsis) if clean else ellipsis


def wrap_clamped(text, font, width=340, max_lines=3):
    lines = wrapped(text, font, width)
    if len(lines) <= max_lines:
        return lines
    head = lines[:max_lines - 1]
    tail = truncate_line("".join(lines[max_lines - 1:]), font, width)
    return head + [tail]


def draw_polar_dots(image, active=0, count=3, active_color=COPPER, inactive_color="#D3D2CA"):
    if count <= 0:
        return
    dots = min(count, 5)
    slot = round((active % count) * (dots - 1) / max(1, count - 1)) if count > 1 else 0
    step = 16.0 if dots <= 3 else 12.0
    scale = 4
    layer = Image.new("RGBA", (96 * scale, 220 * scale), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ox, oy = 396, 123
    for i in range(dots):
        deg = (i - (dots - 1) / 2.0) * step
        rad = math.radians(deg)
        cx = (CENTER + 210.0 * math.cos(rad) - ox) * scale
        cy = (CENTER + 210.0 * math.sin(rad) - oy) * scale
        r = (5.0 if i == slot else 3.5) * scale
        color = _rgba(active_color if i == slot else inactive_color)
        ld.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color)
    patch = layer.resize((96, 220), Image.Resampling.LANCZOS)
    image.paste(patch, (ox, oy), patch)


def draw_pill(image, box, fill, label="", font=None, text_color="#FFFFFF", bold=False):
    x1, y1, x2, y2 = box
    pw, ph = x2 - x1, y2 - y1
    if pw <= 0 or ph <= 0:
        return
    scale = 4
    layer = Image.new("RGBA", (pw * scale, ph * scale), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ld.rounded_rectangle((0, 0, pw * scale - 1, ph * scale - 1), radius=(min(pw, ph) * scale) // 2, fill=_rgba(fill))
    patch = layer.resize((pw, ph), Image.Resampling.LANCZOS)
    image.paste(patch, (x1, y1), patch)
    if label and font is not None:
        ImageDraw.Draw(image).text(((x1 + x2) / 2, (y1 + y2) / 2), label, font=font, fill=text_color, anchor="mm", stroke_width=1 if bold else 0)


def draw_mic_icon(image, cx, cy, color="#FFFFFF", scale_factor=1.0):
    pad = round(22 * scale_factor)
    pw = ph = pad * 2
    s = 4
    layer = Image.new("RGBA", (pw * s, ph * s), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    mc = pad * s
    u = scale_factor * s
    fg = _rgba(color)
    ld.rounded_rectangle((mc - 5 * u, mc - 14 * u, mc + 5 * u, mc + 2 * u), radius=round(5 * u), fill=fg)
    stroke = max(2, round(2.6 * u))
    ld.arc((mc - 10.5 * u, mc - 13.5 * u, mc + 10.5 * u, mc + 7.5 * u), start=0, end=180, fill=fg, width=stroke)
    ld.line((mc, mc + 7.5 * u, mc, mc + 13.5 * u), fill=fg, width=stroke)
    ld.line((mc - 6 * u, mc + 13.5 * u, mc + 6 * u, mc + 13.5 * u), fill=fg, width=stroke)
    patch = layer.resize((pw, ph), Image.Resampling.LANCZOS)
    image.paste(patch, (cx - pad, cy - pad), patch)


def draw_ring_gauge(image, cx, cy, r=46, width=9, percent=None, track_color=INSET, fill_color=COPPER):
    pad = r + 2
    pw = ph = pad * 2
    s = 4
    layer = Image.new("RGBA", (pw * s, ph * s), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    lc = pad * s
    ld.ellipse((lc - r * s, lc - r * s, lc + r * s, lc + r * s), fill=_rgba(track_color))
    inner = (r - width) * s
    ld.ellipse((lc - inner, lc - inner, lc + inner, lc + inner), fill=(0, 0, 0, 0))
    if isinstance(percent, (int, float)) and not isinstance(percent, bool) and percent > 0:
        pct = max(0.0, min(100.0, float(percent)))
        fg = _rgba(fill_color)
        if pct >= 99.9:
            ld.ellipse((lc - r * s, lc - r * s, lc + r * s, lc + r * s), fill=fg)
            ld.ellipse((lc - inner, lc - inner, lc + inner, lc + inner), fill=(0, 0, 0, 0))
        else:
            sweep = pct * 3.6
            ld.arc((lc - r * s, lc - r * s, lc + r * s, lc + r * s), start=-90, end=-90 + sweep, fill=fg, width=width * s)
            r_mid = (r - width / 2.0) * s
            cap_r = (width / 2.0) * s
            for deg in (-90.0, -90.0 + sweep):
                ex = lc + r_mid * math.cos(math.radians(deg))
                ey = lc + r_mid * math.sin(math.radians(deg))
                ld.ellipse((ex - cap_r, ey - cap_r, ex + cap_r, ey + cap_r), fill=fg)
    patch = layer.resize((pw, ph), Image.Resampling.LANCZOS)
    image.paste(patch, (cx - pad, cy - pad), patch)


def pages_for(items, font):
    pages = []
    for item in items:
        lines = wrapped(item["label"], font, 340)
        total = math.ceil(len(lines) / 3)
        for offset in range(0, len(lines), 3):
            pages.append({**item, "lines": lines[offset:offset + 3], "part": offset // 3 + 1, "parts": total})
    return pages


def render(font_path, page=None, position=0, count=0, status="等待授权", detail="请在本人端共享事项摘要", theme="light"):
    pal = resolve_theme(theme)
    image = Image.new("RGB", (SIZE, SIZE), pal["canvas"]); draw = ImageDraw.Draw(image)
    eyebrow = ImageFont.truetype(str(font_path), 22)
    large, has_bold = load_bold_font(font_path, 34)
    sw = 0 if has_bold else 1
    if page:
        lines = page["lines"][:3]
        head = f'{STATES[page["state"]]} · v{page["revision"]}'
        draw.text((CENTER, 80), truncate_line(head, eyebrow, 224), font=eyebrow, fill=pal["muted"], anchor="mm")
        base_y = 196 - (len(lines) - 1) * 22
        for i, line in enumerate(lines):
            draw.text((CENTER, base_y + i * 44), line, font=large, fill=pal["ink"], anchor="mm", stroke_width=sw)
        if count > 1:
            draw.text((CENTER, 306), f"{position + 1} / {count}", font=eyebrow, fill=pal["faint"], anchor="mm")
        draw_polar_dots(image, position, max(1, count), active_color=pal["action"], inactive_color=pal["dot_inactive"])
    else:
        draw.text((CENTER, 80), "Anyvia", font=eyebrow, fill=pal["muted"], anchor="mm")
        draw.text((CENTER, 198), truncate_line(status, large, 340), font=large, fill=pal["ink"], anchor="mm", stroke_width=sw)
        for i, line in enumerate(wrap_clamped(detail, eyebrow, 300, 2)):
            draw.text((CENTER, 254 + i * 32), line, font=eyebrow, fill=pal["muted"], anchor="mm")
    return image


def frame(image, sequence, privacy_epoch=1, deadline_ms=0):
    pixels = bytearray(SIZE * SIZE * 2)
    for offset, (red, green, blue) in enumerate(image.convert("RGB").get_flattened_data()):
        struct.pack_into("<H", pixels, offset * 2, ((red >> 3) << 11) | ((green >> 2) << 5) | (blue >> 3))
    header = struct.pack("<4sBBHIHHIIQ", b"OX2F", 2, 0, 0, sequence & 0xffffffff, SIZE, SIZE, len(pixels), privacy_epoch, deadline_ms)
    body = header + pixels
    return body + struct.pack("<I", zlib.crc32(body) & 0xffffffff)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--identity", type=Path, required=True)
    parser.add_argument("--port", required=True)
    parser.add_argument("--font", type=Path, required=True)
    parser.add_argument("--ca")
    parser.add_argument("--theme", choices=("light", "dark", "auto"), default="light")
    args = parser.parse_args()
    import serial
    # Identity is read once per process; changing it requires a new process and a cleared screen.
    gateway = Gateway(json.loads(args.identity.read_text(encoding="utf-8-sig")), args.ca)
    font = ImageFont.truetype(str(args.font), 34)
    # Set modem lines before opening. Opening with pyserial's asserted defaults
    # can return the S3 USB/JTAG device to its ROM download mode on Windows.
    connection = serial.Serial(port=None, baudrate=115200, timeout=.1, write_timeout=3, exclusive=True)
    connection.dtr = False
    connection.rts = False
    connection.port = args.port
    with connection as port:
        pages, index, sequence, next_poll, last_frame = [], 0, int(time.time()) & 0xffffffff, 0., 0.
        hidden, dirty, line, ready = False, True, bytearray(), False
        gateway_ok = False
        device_epoch, device_uptime = 0, 0
        reported_ready, reported_acceptance = False, None
        while True:
            incoming = port.read(2048)
            for byte in incoming:
                if byte == 10:
                    try:
                        raw = bytes(line).decode("utf-8")
                        event = json.loads(raw[7:]) if raw.startswith("ANYVIA ") else {}
                        kind = event.get("type")
                        if kind == "ready" and event.get("firmware") == "anyvia-round-175c-v2" and isinstance(event.get("epoch"), int) and isinstance(event.get("uptime_ms"), int):
                            device_epoch, device_uptime = event["epoch"], event["uptime_ms"]
                            ready = device_epoch > 0 and device_uptime >= 0
                            if ready and not reported_ready:
                                print(json.dumps({"state": "connected", "firmware": event["firmware"]}), flush=True)
                                reported_ready = True
                        elif kind == "frame" and isinstance(event.get("accepted"), bool):
                            if event["accepted"] != reported_acceptance:
                                reported_acceptance = event["accepted"]
                                print(json.dumps({"state": "frame", "accepted": reported_acceptance}), flush=True)
                        elif kind == "privacy": hidden = True; pages = []; dirty = False; ready = False
                        elif kind == "resume": hidden = False; next_poll = 0; dirty = True; ready = False
                        elif kind in ("next", "previous") and pages and not hidden:
                            index = (index + (1 if kind == "next" else -1)) % len(pages); dirty = True
                    except (ValueError, UnicodeError): pass
                    line.clear()
                elif len(line) < 2048: line.append(byte)
                else: line.clear()
            now = time.monotonic()
            if hidden or not ready: continue
            if now >= next_poll:
                try:
                    updated = pages_for(gateway.pages(), font)
                    gateway_ok = True
                    # Preserve a fixed case/page if it still exists; never carry text across identity changes.
                    current = pages[index] if pages else None
                    index = next((i for i, p in enumerate(updated) if current and p["caseId"] == current["caseId"] and p["part"] == current["part"]), 0)
                    pages = updated; status, detail = "等待授权", "请在本人端共享事项摘要"
                except Exception:
                    gateway_ok = False
                    pages = []; index = 0; status, detail = "连接或许可不可用", "旧内容已清除，请回可信设备核对"
                dirty = True; next_poll = time.monotonic() + 3
            if pages and pages[index]["expiresAt"] <= time.time() * 1000:
                pages = []; dirty = True; status, detail = "读取许可已到期", "请回可信设备继续"
            if dirty or time.monotonic() - last_frame > 5:
                extra = {"theme": args.theme} if getattr(args, "theme", "light") != "light" else {}
                image = render(args.font, pages[index] if pages else None, index, len(pages), status, detail, **extra)
                sequence = (sequence + 1) & 0xffffffff
                # Deadline is based on a device timestamp issued BEFORE this host check.
                # Transport/render delay therefore consumes authorization, never extends it.
                remaining = min(15000, int(pages[index]["expiresAt"] - time.time() * 1000)) if pages else 15000
                if remaining <= 0:
                    pages = []; dirty = True; status, detail = "读取许可已到期", "请回可信设备继续"; continue
                packet = bytearray(frame(image, sequence, device_epoch, device_uptime + remaining))
                struct.pack_into('<H',packet,6,0x20 | (0x40 if gateway_ok else 0))
                struct.pack_into('<I',packet,len(packet)-4,zlib.crc32(packet[:-4])&0xffffffff)
                if pages and pages[index]["expiresAt"] <= time.time() * 1000:
                    pages = []; dirty = True; status, detail = "读取许可已到期", "请回可信设备继续"; continue
                port.write(packet); dirty = False; last_frame = time.monotonic()


if __name__ == "__main__":
    main()
