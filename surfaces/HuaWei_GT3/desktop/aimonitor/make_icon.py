"""从 Anyvia 手表单色规范图缩小生成 GT3 应用图标。"""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SOURCE = ROOT / "docs/brand/export/anyvia-watch-mono-1024.png"
OUT = Path(__file__).resolve().parents[2] / "watch" / "entry" / "src" / "main" / "resources" / "base" / "media" / "icon.png"


def _chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def _read_rgba(path: Path) -> tuple[int, int, list[bytearray]]:
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"not a png: {path}")
    pos = 8
    width = height = color = 0
    idat = b""
    while pos + 8 <= len(data):
        size = struct.unpack(">I", data[pos : pos + 4])[0]
        tag = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + size]
        pos += 12 + size
        if tag == b"IHDR":
            width, height, bit, color, comp, filt, inter = struct.unpack(">IIBBBBB", chunk)
            if bit != 8 or comp != 0 or filt != 0 or inter != 0 or color not in (2, 6):
                raise ValueError("unsupported png")
        elif tag == b"IDAT":
            idat += chunk
        elif tag == b"IEND":
            break
    channels = 4 if color == 6 else 3
    stride = width * channels
    raw = zlib.decompress(idat)
    rows: list[bytearray] = []
    cursor = 0
    prev = bytearray(stride)
    for _ in range(height):
        filt = raw[cursor]
        cursor += 1
        row = bytearray(raw[cursor : cursor + stride])
        cursor += stride
        if filt == 1:
            for x in range(stride):
                left = row[x - channels] if x >= channels else 0
                row[x] = (row[x] + left) & 255
        elif filt == 2:
            for x in range(stride):
                row[x] = (row[x] + prev[x]) & 255
        elif filt == 3:
            for x in range(stride):
                left = row[x - channels] if x >= channels else 0
                row[x] = (row[x] + ((left + prev[x]) // 2)) & 255
        elif filt == 4:
            for x in range(stride):
                left = row[x - channels] if x >= channels else 0
                up = prev[x]
                up_left = prev[x - channels] if x >= channels else 0
                row[x] = (row[x] + _paeth(left, up, up_left)) & 255
        elif filt != 0:
            raise ValueError(f"unsupported png filter {filt}")
        if channels == 3:
            rgba = bytearray()
            for x in range(0, stride, 3):
                rgba.extend(row[x : x + 3])
                rgba.append(255)
            row = rgba
        prev = row
        rows.append(row)
    return width, height, rows


def _resize(rows: list[bytearray], width: int, height: int, size: int) -> bytes:
    raw = bytearray()
    for y in range(size):
        y0 = y * height // size
        y1 = max(y0 + 1, (y + 1) * height // size)
        raw.append(0)
        for x in range(size):
            x0 = x * width // size
            x1 = max(x0 + 1, (x + 1) * width // size)
            acc = [0, 0, 0, 0]
            count = 0
            for sy in range(y0, y1):
                row = rows[sy]
                for sx in range(x0, x1):
                    i = sx * 4
                    acc[0] += row[i]
                    acc[1] += row[i + 1]
                    acc[2] += row[i + 2]
                    acc[3] += row[i + 3]
                    count += 1
            raw.extend(channel // count for channel in acc)
    return bytes(raw)


def write_icon(path: Path = OUT, size: int = 96) -> Path:
    width, height, rows = _read_rgba(SOURCE)
    png = b"".join(
        [
            b"\x89PNG\r\n\x1a\n",
            _chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)),
            _chunk(b"IDAT", zlib.compress(_resize(rows, width, height, size), 9)),
            _chunk(b"IEND", b""),
        ]
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)
    return path


if __name__ == "__main__":
    print(write_icon())
