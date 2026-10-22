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

from PIL import Image, ImageDraw, ImageFont

SIZE = 466
INK, PAPER, COPPER = "#202320", "#F7F5F0", "#D99576"
STATES = {"open": "待处理", "active": "进行中", "waiting": "等待回应", "paused": "已暂停", "closed": "已关闭", "abandoned": "已放弃"}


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


def wrapped(text, font, width=294):
    lines, current = [], ""
    for char in text:
        if char == "\n" or (current and font.getlength(current + char) > width):
            lines.append(current); current = "" if char == "\n" else char
        else:
            current += char
    if current:
        lines.append(current)
    return lines or [""]


def pages_for(items, font):
    pages = []
    for item in items:
        lines = wrapped(item["label"], font)
        total = math.ceil(len(lines) / 4)
        for offset in range(0, len(lines), 4):
            pages.append({**item, "lines": lines[offset:offset + 4], "part": offset // 4 + 1, "parts": total})
    return pages


def render(font_path, page=None, position=0, count=0, status="等待授权", detail="请在本人端共享事项摘要"):
    image = Image.new("RGB", (SIZE, SIZE), INK); draw = ImageDraw.Draw(image)
    small = ImageFont.truetype(str(font_path), 20); large = ImageFont.truetype(str(font_path), 34)
    draw.text((205, 66), "ANYVIA / 现在", font=small, fill=COPPER, anchor="mm")
    if page:
        lines = page["lines"]
        draw.text((233, 112), STATES[page["state"]], font=small, fill=COPPER, anchor="mm")
        for i, line in enumerate(lines):
            draw.text((233, 165 + i * 43), line, font=large, fill=PAPER, anchor="mm")
        caption = f'{position + 1}/{count} · 原版本 {page["revision"]} · {page["part"]}/{page["parts"]}'
        draw.text((233, 355), caption, font=small, fill=PAPER, anchor="mm")
        draw.text((233, 392), "轻点翻页 · 长按隐藏", font=small, fill=COPPER, anchor="mm")
    else:
        draw.text((233, 195), status, font=large, fill=PAPER, anchor="mm")
        for i, line in enumerate(wrapped(detail, small, 290)[:3]):
            draw.text((233, 250 + i * 28), line, font=small, fill=PAPER, anchor="mm")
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
                image = render(args.font, pages[index] if pages else None, index, len(pages), status, detail)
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
