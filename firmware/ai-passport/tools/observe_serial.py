#!/usr/bin/env python3
"""Capture AI Passport serial output for a fixed window and summarize health."""
import json
import re
import sys
import time
from pathlib import Path

import serial

port, seconds, out_log = sys.argv[1], float(sys.argv[2]), Path(sys.argv[3])
summary_path = out_log.with_suffix(".json")

ser = serial.Serial(port, 115200, timeout=0.2)
# Match esptool's idle levels before pulsing reset, or the app stays in download mode.
ser.setDTR(False)
ser.setRTS(False)
time.sleep(0.05)
ser.setRTS(True)
time.sleep(0.2)
ser.setRTS(False)
time.sleep(0.05)
ser.reset_input_buffer()
lines = []
started = time.monotonic()
while time.monotonic() - started < seconds:
    chunk = ser.read(4096)
    if chunk:
        lines.append(chunk.decode("utf-8", "replace"))
ser.close()
text = "".join(lines)
out_log.write_text(text)

boot_markers = len(re.findall(r"rst:0x|ESP-ROM:esp32c3", text))
errors = re.findall(r"(panic|abort|stack overflow|task_wdt|wdt|Guru Meditation|assert failed|malloc failed)",
                    text, re.IGNORECASE)
interesting = [ln for ln in text.splitlines() if re.search(
    r"passport|quota sync|activity sync|idle=|config loaded|skin=|sleep tier|wake music|battery=|selftest|free_heap", ln)]
summary = {
    "duration_seconds": round(time.monotonic() - started, 2),
    "bytes": len(text),
    "boot_markers": boot_markers,
    "errors": sorted(set(e.lower() for e in errors)),
    "authenticated": "已安全连接" in text,
    "quota_syncs": re.findall(r"quota sync accounts=\d+", text),
    "config_loaded": re.findall(r"config loaded[^\n]*", text),
    "skin_changes": re.findall(r"skin=[^\n]*", text),
    "idle_events": re.findall(r"idle=\d[^\n]*", text),
    "selftest": [ln.split("] ")[-1] for ln in text.splitlines() if "passport_selftest" in ln],
    "interesting_tail": interesting[-40:],
}
summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2))
print(json.dumps({k: v for k, v in summary.items() if k != "interesting_tail"}, ensure_ascii=False, indent=2))
