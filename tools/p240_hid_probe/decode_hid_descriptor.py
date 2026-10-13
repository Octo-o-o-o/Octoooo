#!/usr/bin/env python3
"""Read-only HID report descriptor decoder for P240 inventory."""

from __future__ import annotations

import json
from pathlib import Path

USAGE_PAGES = {
    0x01: "Generic Desktop",
    0x07: "Keyboard/Keypad",
    0x08: "LEDs",
    0x09: "Button",
    0x0B: "Telephony Device",
    0x0C: "Consumer",
    0x0D: "Digitizer",
}

USAGES = {
    (0x0B, 0x04): "Headset",
    (0x0B, 0x07): "Programmable Button",
    (0x0B, 0x20): "Hook Switch",
    (0x0B, 0x21): "Flash",
    (0x0B, 0x23): "Hold",
    (0x0B, 0x24): "Redial",
    (0x0B, 0x26): "Drop",
    (0x0B, 0x2B): "Speaker Phone",
    (0x0B, 0x2F): "Phone Mute",
    (0x0B, 0xB0): "Phone Key 0",
    (0x0B, 0xB1): "Phone Key 1",
    (0x0B, 0xB2): "Phone Key 2",
    (0x0B, 0xB3): "Phone Key 3",
    (0x0B, 0xB4): "Phone Key 4",
    (0x0B, 0xB5): "Phone Key 5",
    (0x0B, 0xB6): "Phone Key 6",
    (0x0B, 0xB7): "Phone Key 7",
    (0x0B, 0xB8): "Phone Key 8",
    (0x0B, 0xB9): "Phone Key 9",
    (0x0B, 0xBA): "Phone Key Star",
    (0x0B, 0xBB): "Phone Key Pound",
    (0x0C, 0x01): "Consumer Control",
    (0x0C, 0xE9): "Volume Increment",
    (0x0C, 0xEA): "Volume Decrement",
    (0x08, 0x09): "Mute",
    (0x08, 0x17): "Off-Hook",
    (0x08, 0x18): "Ring",
    (0x08, 0x1E): "Speaker",
    (0x08, 0x2A): "Hold",
    (0x09, 0x01): "Button 1",
}


def usage_name(page: int, usage: int) -> str:
    if page >= 0xFF00:
        return f"Vendor(0x{page:04X})/0x{usage:04X}"
    known = USAGES.get((page, usage))
    if known:
        return known
    page_name = USAGE_PAGES.get(page, f"Page 0x{page:04X}")
    return f"{page_name} 0x{usage:04X}"


def parse(data: bytes) -> list[dict]:
    i = 0
    page = 0
    report_id = 0
    report_size = 0
    report_count = 0
    usages: list[int] = []
    usage_min: int | None = None
    usage_max: int | None = None
    items: list[dict] = []
    collection_stack: list[str] = []

    collection_names = {0: "Physical", 1: "Application", 2: "Logical"}

    def read_unsigned(size: int, payload: int) -> int:
        return payload & ((1 << (8 * max(size, 1))) - 1) if size else 0

    while i < len(data):
        prefix = data[i]
        i += 1
        if prefix == 0xFE:
            size = data[i]
            tag = data[i + 1]
            payload = int.from_bytes(data[i + 2 : i + 2 + size], "little") if size else 0
            i += 2 + size
            items.append({"kind": "long", "tag": tag, "size": size, "payload": payload})
            continue

        size_code = prefix & 0x03
        size = [0, 1, 2, 4][size_code]
        typ = (prefix >> 2) & 0x03
        tag = (prefix >> 4) & 0x0F
        payload = int.from_bytes(data[i : i + size], "little") if size else 0
        i += size

        if typ == 1 and tag == 0:
            page = payload
        elif typ == 2 and tag == 0:
            usages.append(payload)
        elif typ == 2 and tag == 1:
            usage_min = payload
        elif typ == 2 and tag == 2:
            usage_max = payload
        elif typ == 1 and tag == 8:
            report_id = payload
        elif typ == 1 and tag == 7:
            report_size = payload
        elif typ == 1 and tag == 9:
            report_count = payload
        elif typ == 0 and tag == 0x0A:
            cname = collection_names.get(payload, str(payload))
            u = usages[0] if usages else 0
            collection_stack.append(usage_name(page, u))
            items.append(
                {
                    "kind": "collection",
                    "collection": cname,
                    "usage": usage_name(page, u),
                    "usage_page": page,
                    "usage_id": u,
                    "depth": len(collection_stack),
                }
            )
            usages.clear()
        elif typ == 0 and tag == 0x0C:
            closed = collection_stack.pop() if collection_stack else "?"
            items.append({"kind": "end_collection", "usage": closed})
        elif typ == 0 and tag in (0x08, 0x09, 0x0B):
            kind = {0x08: "input", 0x09: "output", 0x0B: "feature"}[tag]
            names: list[str] = []
            if usages:
                names = [usage_name(page, u) for u in usages]
            elif usage_min is not None and usage_max is not None:
                names = [usage_name(page, u) for u in range(usage_min, usage_max + 1)]
            items.append(
                {
                    "kind": kind,
                    "report_id": report_id,
                    "usage_page": page,
                    "usages": names,
                    "report_size": report_size,
                    "report_count": report_count,
                    "flags": payload,
                    "bits": report_size * report_count,
                }
            )
            usages.clear()
            usage_min = None
            usage_max = None
        else:
            items.append(
                {
                    "kind": "item",
                    "type": typ,
                    "tag": tag,
                    "payload": payload,
                    "size": size,
                }
            )
    return items


def main() -> None:
    hex_path = Path("/Users/wangyixiao/WorkSpace/Octoooo/artifacts/p240/hid-report-descriptor.hex")
    data = bytes.fromhex(hex_path.read_text().strip())
    items = parse(data)
    out = Path("/Users/wangyixiao/WorkSpace/Octoooo/artifacts/p240/hid-report-descriptor.decoded.json")
    out.write_text(json.dumps(items, indent=2) + "\n")

    print(f"bytes={len(data)}")
    for item in items:
        if item["kind"] in {"collection", "end_collection", "input", "output", "feature"}:
            if item["kind"] == "collection":
                print(f"{'  ' * (item['depth'] - 1)}COLLECTION {item['collection']}: {item['usage']}")
            elif item["kind"] == "end_collection":
                print(f"END {item['usage']}")
            else:
                usages = ", ".join(item["usages"]) or "(padding/const)"
                print(
                    f"  {item['kind'].upper():7} id={item['report_id']:>3} "
                    f"page=0x{item['usage_page']:04X} size={item['report_size']} "
                    f"count={item['report_count']} bits={item['bits']} flags=0x{item['flags']:02X} "
                    f"{usages}"
                )


if __name__ == "__main__":
    main()
