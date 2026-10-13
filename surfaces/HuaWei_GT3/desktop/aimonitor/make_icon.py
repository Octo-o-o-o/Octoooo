"""生成暂定应用图标：黑底青环。"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "watch" / "entry" / "src" / "main" / "resources" / "base" / "media" / "icon.png"


def _chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)


def write_icon(path: Path = OUT, size: int = 96) -> Path:
    raw = bytearray()
    cx = cy = (size - 1) / 2
    outer, inner = size * 0.38, size * 0.28
    for y in range(size):
        raw.append(0)
        for x in range(size):
            dx, dy = x - cx, y - cy
            dist = math.hypot(dx, dy)
            on = inner <= dist <= outer
            ang = (math.atan2(dy, dx) + math.pi) / (2 * math.pi)
            arc = on and ang <= 0.64
            if arc:
                raw.extend((62, 224, 197, 255))
            elif on:
                raw.extend((34, 40, 36, 255))
            else:
                raw.extend((7, 8, 7, 255))
    path.parent.mkdir(parents=True, exist_ok=True)
    png = b"".join(
        [
            b"\x89PNG\r\n\x1a\n",
            _chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)),
            _chunk(b"IDAT", zlib.compress(bytes(raw), 9)),
            _chunk(b"IEND", b""),
        ]
    )
    path.write_bytes(png)
    return path


if __name__ == "__main__":
    print(write_icon())
