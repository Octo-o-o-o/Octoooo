#!/usr/bin/env python3
"""Pull a live Tab5 LVGL framebuffer over USB-C JTAG. Stdlib + pyserial only."""

from __future__ import annotations

import argparse
import base64
import os
import struct
import sys
import time
import tempfile
import zlib
from pathlib import Path


BEGIN = "---OCTO_SHOT_BEGIN "
END = "---OCTO_SHOT_END "
SHOT_PREFIX = "__SHOT__"


def rgb565_to_rgb888(pixel: int) -> bytes:
    red = ((pixel >> 11) & 31) * 255 // 31
    green = ((pixel >> 5) & 63) * 255 // 63
    blue = (pixel & 31) * 255 // 31
    return bytes((red, green, blue))


def encode_rle565(pixels: list[int]) -> bytes:
    out = bytearray()
    if not pixels:
        return bytes(out)
    prev = pixels[0]
    count = 1
    for pixel in pixels[1:]:
        if pixel == prev and count < 255:
            count += 1
            continue
        out.extend((count, prev & 0xFF, prev >> 8))
        prev = pixel
        count = 1
    out.extend((count, prev & 0xFF, prev >> 8))
    return bytes(out)


def decode_rle565(payload: bytes, width: int, height: int) -> bytes:
    rgb = bytearray()
    index = 0
    needed = width * height
    written = 0
    while index + 3 <= len(payload) and written < needed:
        count = payload[index]
        pixel = payload[index + 1] | (payload[index + 2] << 8)
        index += 3
        color = rgb565_to_rgb888(pixel)
        for _ in range(count):
            if written >= needed:
                break
            rgb.extend(color)
            written += 1
    if written != needed:
        raise ValueError(f"rle decoded {written} pixels, expected {needed}")
    return bytes(rgb)


def write_ppm(path: Path, width: int, height: int, rgb: bytes) -> None:
    path.write_bytes(f"P6\n{width} {height}\n255\n".encode("ascii") + rgb)


def write_png(path: Path, width: int, height: int, rgb: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw.extend(rgb[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 6))
        + chunk(b"IEND", b"")
    )


def parse_begin(line: str) -> dict[str, str] | None:
    if not line.startswith(BEGIN) or not line.endswith("---"):
        return None
    body = line[len(BEGIN) : -3]
    fields: dict[str, str] = {}
    for part in body.split():
        if "=" in part:
            key, value = part.split("=", 1)
            fields[key] = value
    if "name" in fields and "w" in fields and "h" in fields and "bytes" in fields:
        return fields
    return None


def save_shot(out_dir: Path, fields: dict[str, str], payload: bytes) -> Path:
    name = fields["name"]
    width = int(fields["w"])
    height = int(fields["h"])
    expect = int(fields["bytes"])
    if len(payload) != expect:
        raise ValueError(f"{name}: got {len(payload)} bytes, header said {expect}")
    rgb = decode_rle565(payload, width, height)
    out_dir.mkdir(parents=True, exist_ok=True)
    png = out_dir / f"{name}.png"
    write_ppm(out_dir / f"{name}.ppm", width, height, rgb)
    write_png(png, width, height, rgb)
    print(f"wrote {png} ({width}x{height}, rle {expect} bytes)")
    return png


def self_test() -> int:
    pixels = [0x0000, 0xF800, 0xF800, 0x07E0, 0x001F, 0xFFFF, 0x7BEF, 0x7BEF]
    payload = encode_rle565(pixels)
    rgb = decode_rle565(payload, 4, 2)
    if rgb[0:3] != b"\x00\x00\x00":
        raise SystemExit("self-test failed: black")
    if rgb[3:9] != rgb565_to_rgb888(0xF800) * 2:
        raise SystemExit("self-test failed: red run")
    tmp = Path(tempfile.gettempdir()) / "octo-tab5-shot-self-test"
    tmp.mkdir(exist_ok=True)
    write_png(tmp / "self.png", 4, 2, rgb)
    write_ppm(tmp / "self.ppm", 4, 2, rgb)
    print(f"self-test ok rle={len(payload)} {tmp / 'self.png'}")
    return 0


def open_serial(port: str):
    try:
        import serial
    except ImportError as exc:
        raise SystemExit(
            "需要 pyserial。IDF 环境里有：\n"
            "  /Users/wangyixiao/.espressif/python_env/idf5.5_py3.12_env/bin/python "
            "scripts/tab5-screenshot.py ..."
        ) from exc
    ser = serial.Serial()
    ser.port = port
    ser.baudrate = 115200
    ser.timeout = 0.2
    ser.dsrdtr = False
    ser.rtscts = False
    # Set both lines before open: the default asserted DTR can reset a live board.
    ser.dtr = False
    ser.rts = False
    ser.open()
    try:
        ser.dtr = False
        ser.rts = False
    except Exception:
        pass
    return ser


def pull(port: str, command: str, out_dir: Path, expect: int, timeout_s: float,
         attempts: int = 3) -> list[Path]:
    """抓 expect 张。USB-JTAG 无流控可能丢整行导致单张坏帧：跳过错图，重发命令补齐缺的。"""
    written: list[Path] = []
    seen: set[str] = set()
    deadline = time.monotonic() + timeout_s
    for attempt in range(attempts):
        attempt_deadline = time.monotonic() + max(0, deadline - time.monotonic()) / (attempts - attempt)
        ser = open_serial(port)
        current: dict[str, str] | None = None
        chunks: list[bytes] = []
        try:
            ser.reset_input_buffer()
            ser.write((command.strip() + "\n").encode("ascii"))
            ser.flush()
            pending = ""
            while time.monotonic() < attempt_deadline and len(seen) < expect:
                raw = ser.read(4096)
                if not raw:
                    continue
                pending += raw.decode("utf-8", "replace")
                while "\n" in pending:
                    line, pending = pending.split("\n", 1)
                    line = line.strip()
                    # Background logs can precede a frame marker on the same UART line.
                    # Payload size and image dimensions are still validated by save_shot.
                    markers = [offset for marker in (BEGIN, END, SHOT_PREFIX) if (offset := line.find(marker)) >= 0]
                    if markers:
                        line = line[min(markers):]
                    begin = parse_begin(line)
                    if begin:
                        current = begin
                        chunks = []
                        continue
                    if current is not None and line.startswith(SHOT_PREFIX):
                        try:
                            chunks.append(base64.b64decode(line[len(SHOT_PREFIX) :], validate=True))
                        except ValueError:
                            pass  # 行被日志冲散：等 END 后按字节数判废
                        continue
                    if current is not None and line.startswith(END):
                        if current["name"] in seen:
                            current = None
                            chunks = []
                            continue
                        payload = b"".join(chunks)
                        try:
                            path = save_shot(out_dir, current, payload)
                        except ValueError as exc:
                            print(f"skip {exc}")
                        else:
                            written.append(path)
                            seen.add(current["name"])
                        current = None
                        chunks = []
            if len(seen) >= expect:
                return written
        finally:
            ser.close()
        if attempt + 1 < attempts:
            print(f"缺 {expect - len(seen)} 张，重发命令补齐（第 {attempt + 2}/{attempts} 次）")
    if len(seen) < expect:
        raise SystemExit(f"只收到 {len(seen)}/{expect} 张")
    return written


def main() -> int:
    parser = argparse.ArgumentParser(description="Tab5 真机 LVGL 抓屏")
    parser.add_argument("--port", default="/dev/cu.usbmodem1101")
    parser.add_argument("--out", default="artifacts/tab5-screenshots")
    parser.add_argument("--name", default="", help="单张名称；空则抓 current")
    parser.add_argument("--assistant", action="store_true", help="走助手合成状态并抓 13 张")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--timeout", type=float, default=180)
    args = parser.parse_args()
    if args.self_test:
        return self_test()
    out_dir = Path(args.out)
    if args.assistant:
        paths = pull(args.port, "octo shot assistant", out_dir, 13, max(args.timeout, 240))
    else:
        name = args.name or "current"
        paths = pull(args.port, f"octo shot {name}", out_dir, 1, args.timeout)
    for path in paths:
        print(path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
