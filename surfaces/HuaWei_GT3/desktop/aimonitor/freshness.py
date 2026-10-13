"""采集新鲜度。sent_at / generated_at 不能代替 observed_at。"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .protocol import parse_iso, utc_now

SAMPLE_MS = 15_000
DEFAULT_STALE_MS = 60_000
STATUS_FRESH = "fresh"
STATUS_STALE = "stale"
STATUS_UNKNOWN = "unknown"
STATUS_UNAVAILABLE = "unavailable"
STATUS_OFFLINE = "offline"


def age_ms(observed_at: datetime | None, now: datetime | None = None) -> int | None:
    if observed_at is None:
        return None
    clock = utc_now(now)
    delta = clock - utc_now(observed_at)
    return None if delta.total_seconds() < 0 else int(delta.total_seconds() * 1000)


def is_stale(observed_at: datetime | None, now: datetime | None = None, sla_ms: int = DEFAULT_STALE_MS) -> bool:
    age = age_ms(observed_at, now)
    if age is None:
        return True
    return age > sla_ms


def classify(
    observed_at: datetime | None,
    *,
    now: datetime | None = None,
    sla_ms: int = DEFAULT_STALE_MS,
    connection: str = "online",
) -> str:
    if connection == "offline":
        return STATUS_OFFLINE
    if connection in {"unavailable", "gone"}:
        return STATUS_UNAVAILABLE
    if age_ms(observed_at, now) is None:
        return STATUS_UNKNOWN
    if is_stale(observed_at, now, sla_ms):
        return STATUS_STALE
    return STATUS_FRESH


def format_age(ms: int | None) -> str:
    if ms is None:
        return "时间未知"
    if ms < 0:
        ms = 0
    sec = ms // 1000
    if sec < 15:
        return "刚刚"
    if sec < 60:
        return f"{sec}秒前"
    minutes = sec // 60
    if minutes < 60:
        return f"{minutes}分钟前"
    hours = minutes // 60
    if hours < 48:
        return f"{hours}小时前"
    return f"{hours // 24}天前"


def format_reset(iso: str | None, now: datetime | None = None) -> str:
    dt = parse_iso(iso)
    if dt is None:
        return "—"
    clock = utc_now(now).astimezone()
    local = dt.astimezone()
    clock_text = local.strftime("%H:%M")
    if local.date() == clock.date():
        return clock_text
    weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
    return f"{weekdays[local.weekday()]} {clock_text}"


def used_pct(raw: Any) -> int | None:
    if raw is None or raw == "" or isinstance(raw, bool):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    if value != value or value in {float("inf"), float("-inf")}:
        return None
    return None if value < 0 else int(round(value))
