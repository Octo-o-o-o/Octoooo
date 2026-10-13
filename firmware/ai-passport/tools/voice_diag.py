#!/usr/bin/env python3
"""Observe an explicit SELFTEST Passport build while it runs real microphone voice turns.

When the firmware logs `voice turn=N listen start expect=speech`, this script speaks the question
through the Mac's default audio output (macOS `say`) so the device microphone captures real acoustic
audio. Synthesized speech proves the capture/upload/STT/assistant chain; it is not a human-voice test.

usage: voice_diag.py <port> <seconds> <log-path> [phrase]
"""
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import serial

port, seconds, out_log = sys.argv[1], float(sys.argv[2]), Path(sys.argv[3])
phrase = sys.argv[4] if len(sys.argv) > 4 else "请你帮我查看当前正在进行中的任务有哪些。"
summary_path = out_log.with_suffix(".json")

ser = serial.Serial(port, 115200, timeout=0.2)
ser.setDTR(False)
ser.setRTS(False)
time.sleep(0.05)
ser.setRTS(True)
time.sleep(0.2)
ser.setRTS(False)
time.sleep(0.05)
ser.reset_input_buffer()

chunks, spoken, pending = [], [], ""
started = time.monotonic()
while time.monotonic() - started < seconds:
    data = ser.read(4096)
    if not data:
        continue
    text = data.decode("utf-8", "replace")
    chunks.append(text)
    pending += text
    while "\n" in pending:
        line, pending = pending.split("\n", 1)
        match = re.search(r"voice turn=(\d+) listen start expect=speech", line)
        if match:
            time.sleep(0.8)
            subprocess.Popen(["say", "-v", "Tingting", phrase])
            spoken.append({"turn": int(match.group(1)), "at_s": round(time.monotonic() - started, 2)})
ser.close()
log = "".join(chunks)
out_log.write_text(log)

def ints(pattern):
    return [int(value) for value in re.findall(pattern, log)]

summary = {
    "duration_seconds": round(time.monotonic() - started, 2),
    "boot_markers": len(re.findall(r"rst:0x|ESP-ROM:esp32c3", log)),
    "errors": sorted(set(e.lower() for e in re.findall(
        r"(panic|abort\(\)|stack overflow|task_wdt|Guru Meditation|assert failed|malloc failed)", log, re.IGNORECASE))),
    "authenticated": "已安全连接" in log,
    "spoken": spoken,
    "voice_events": re.findall(r"voice event=\d+ phase=\w+ code=[\w]* bytes=\d+", log),
    # 只记录长度：转写属于用户内容，不进入证据文件。
    "voice_text_lengths": [len(line.split("voice text=", 1)[1]) for line in log.splitlines() if "voice text=" in line],
    "terminal_phases": re.findall(r"voice turn=\d+ terminal phase=\d+", log),
    "upload_ends": re.findall(r"voice upload end chunks=\d+ bytes=\d+ captured=\d+", log),
    "overflow": "overflow=1" in log,
    "stream_heap_free": ints(r"voice (?:stream start|upload end) free=(\d+)"),
    "stream_heap_largest": ints(r"voice (?:stream start|upload end) free=\d+ largest=(\d+)"),
    "min_free_ever": ints(r"(?:voice upload end|terminal phase=\d+) free=\d+ largest=\d+ min=(\d+)"),
    "ui_heap_free": ints(r"refreshes=\d+ free=(\d+)"),
    "ui_heap_largest": ints(r"refreshes=\d+ free=\d+ largest=(\d+)"),
    "selftest_complete": "complete: three layouts" in log,
}
summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2))
print(json.dumps(summary, ensure_ascii=False, indent=2))
