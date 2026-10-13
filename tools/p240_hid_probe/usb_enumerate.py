#!/usr/bin/env python3
"""Read-only USB descriptor dump for Plantronics Calisto P240. Does not claim interfaces."""

from __future__ import annotations

import json
from pathlib import Path

import usb.core
import usb.util

VID = 0x047F
PID = 0xAE04

CLASS_NAMES = {
    0: "Use class info in Interface Descriptors / reserved",
    1: "Audio",
    2: "CDC",
    3: "HID",
    8: "Mass Storage",
    9: "Hub",
    10: "CDC-Data",
    11: "Smart Card",
    13: "Content Security",
    14: "Video",
    224: "Wireless Controller",
    239: "Miscellaneous",
    254: "Application Specific",
    255: "Vendor Specific",
}

AUDIO_SUBCLASS = {1: "Audio Control", 2: "Audio Streaming", 3: "MIDI Streaming"}
HID_SUBCLASS = {0: "No subclass", 1: "Boot Interface"}
EP_TRANSFER = {0: "Control", 1: "Isochronous", 2: "Bulk", 3: "Interrupt"}


def hex_or_none(value: int | None) -> str | None:
    if value is None:
        return None
    return f"0x{value:02X}" if value < 256 else f"0x{value:04X}"


def classify_interface(bClass: int, bSubClass: int, bProtocol: int) -> str:
    if bClass == 1:
        return f"USB Audio Class / {AUDIO_SUBCLASS.get(bSubClass, f'subclass {bSubClass}')}"
    if bClass == 3:
        proto = {0: "None", 1: "Keyboard", 2: "Mouse"}.get(bProtocol, str(bProtocol))
        return f"HID / {HID_SUBCLASS.get(bSubClass, str(bSubClass))} / protocol={proto}"
    if bClass == 2:
        return "CDC"
    if bClass == 255:
        return "Vendor Specific"
    return CLASS_NAMES.get(bClass, f"class {bClass}")


def endpoint_dict(ep) -> dict:
    addr = ep.bEndpointAddress
    attrs = ep.bmAttributes
    return {
        "bEndpointAddress": addr,
        "direction": "IN" if addr & 0x80 else "OUT",
        "number": addr & 0x0F,
        "bmAttributes": attrs,
        "transfer": EP_TRANSFER.get(attrs & 0x03, str(attrs & 0x03)),
        "wMaxPacketSize": ep.wMaxPacketSize,
        "bInterval": ep.bInterval,
    }


def main() -> None:
    dev = usb.core.find(idVendor=VID, idProduct=PID)
    if dev is None:
        raise SystemExit("P240 not found via libusb (VID 0x047F PID 0xAE04)")

    out: dict = {
        "idVendor": hex(dev.idVendor),
        "idProduct": hex(dev.idProduct),
        "bcdUSB": hex(dev.bcdUSB),
        "bcdDevice": hex(dev.bcdDevice),
        "bDeviceClass": dev.bDeviceClass,
        "bDeviceSubClass": dev.bDeviceSubClass,
        "bDeviceProtocol": dev.bDeviceProtocol,
        "bMaxPacketSize0": dev.bMaxPacketSize0,
        "bNumConfigurations": dev.bNumConfigurations,
        "manufacturer": None,
        "product": None,
        "serial_number": None,
        "bus": getattr(dev, "bus", None),
        "address": getattr(dev, "address", None),
        "port_numbers": list(dev.port_numbers) if getattr(dev, "port_numbers", None) else None,
        "speed": getattr(dev, "speed", None),
        "configurations": [],
    }
    try:
        out["manufacturer"] = usb.util.get_string(dev, dev.iManufacturer)
        out["product"] = usb.util.get_string(dev, dev.iProduct)
        out["serial_number"] = usb.util.get_string(dev, dev.iSerialNumber)
    except Exception as exc:
        out["string_error"] = str(exc)

    for cfg in dev:
        cfg_info = {
            "bConfigurationValue": cfg.bConfigurationValue,
            "bNumInterfaces": cfg.bNumInterfaces,
            "bMaxPower_mA": cfg.bMaxPower * 2,
            "bmAttributes": cfg.bmAttributes,
            "interfaces": [],
        }
        # iterate all alternate settings
        seen = set()
        for intf in cfg:
            key = (intf.bInterfaceNumber, intf.bAlternateSetting)
            if key in seen:
                continue
            seen.add(key)
            cfg_info["interfaces"].append(
                {
                    "bInterfaceNumber": intf.bInterfaceNumber,
                    "bAlternateSetting": intf.bAlternateSetting,
                    "bInterfaceClass": intf.bInterfaceClass,
                    "bInterfaceSubClass": intf.bInterfaceSubClass,
                    "bInterfaceProtocol": intf.bInterfaceProtocol,
                    "bNumEndpoints": intf.bNumEndpoints,
                    "classification": classify_interface(
                        intf.bInterfaceClass, intf.bInterfaceSubClass, intf.bInterfaceProtocol
                    ),
                    "endpoints": [endpoint_dict(ep) for ep in intf],
                }
            )
        out["configurations"].append(cfg_info)

    try:
        raw = bytes(dev.ctrl_transfer(0x80, 6, 0x0200, 0, 9, timeout=1000))
        total = raw[2] | (raw[3] << 8)
        full = bytes(dev.ctrl_transfer(0x80, 6, 0x0200, 0, total, timeout=1000))
        Path("/Users/wangyixiao/WorkSpace/Octoooo/artifacts/p240/usb-config-descriptor.bin").write_bytes(full)
        out["config_descriptor_len"] = len(full)
        out["config_descriptor_hex"] = full.hex()
    except Exception as exc:
        out["config_descriptor_error"] = str(exc)

    dest = Path("/Users/wangyixiao/WorkSpace/Octoooo/artifacts/p240/usb-descriptors.json")
    dest.write_text(json.dumps(out, indent=2) + "\n")
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
