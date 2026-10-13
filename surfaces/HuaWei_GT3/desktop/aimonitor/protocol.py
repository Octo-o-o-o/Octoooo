"""信封、大小限制、未知操作拒绝。"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from . import PROTOCOL_VERSION

MAX_ENVELOPE_BYTES = 2048
MAX_PAYLOAD_BYTES = 1800
READ_TYPES = frozenset(
    {
        "home.summary",
        "inbox.page",
        "inbox.item",
        "tasks.page",
        "tasks.item",
        "quotas.page",
        "quotas.item",
        "history.page",
        "history.item",
        "health.status",
        "error",
    }
)
WRITE_TYPES = frozenset({"action.submit", "action.cancel"})


class ProtocolError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def utc_now(clock: datetime | None = None) -> datetime:
    if clock is None:
        return datetime.now(timezone.utc)
    if clock.tzinfo is None:
        return clock.replace(tzinfo=timezone.utc)
    return clock.astimezone(timezone.utc)


def isoformat(dt: datetime) -> str:
    stamp = utc_now(dt).isoformat(timespec="seconds")
    return stamp.replace("+00:00", "Z")


def parse_iso(value: Any) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def dumps(data: dict[str, Any]) -> str:
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def envelope(
    type_name: str,
    payload: dict[str, Any],
    *,
    session_id: str,
    sent_at: datetime | None = None,
    message_id: str | None = None,
    protocol_version: int = PROTOCOL_VERSION,
) -> dict[str, Any]:
    body = {
        "protocol_version": protocol_version,
        "message_id": message_id or f"msg_{uuid4().hex[:16]}",
        "session_id": session_id,
        "type": type_name,
        "sent_at": isoformat(utc_now(sent_at)),
        "payload": payload,
    }
    encoded = dumps(body).encode("utf-8")
    if len(encoded) > MAX_ENVELOPE_BYTES:
        raise ProtocolError("payload_too_large", f"envelope {len(encoded)} > {MAX_ENVELOPE_BYTES}")
    payload_bytes = dumps(payload).encode("utf-8")
    if len(payload_bytes) > MAX_PAYLOAD_BYTES:
        raise ProtocolError("payload_too_large", f"payload {len(payload_bytes)} > {MAX_PAYLOAD_BYTES}")
    return body


def parse_envelope(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ProtocolError("invalid_envelope", "envelope must be an object")
    required = ("protocol_version", "message_id", "session_id", "type", "sent_at", "payload")
    for key in required:
        if key not in raw:
            raise ProtocolError("invalid_envelope", f"missing {key}")
    version = raw["protocol_version"]
    if not isinstance(version, int) or version < 1:
        raise ProtocolError("invalid_envelope", "protocol_version must be a positive integer")
    type_name = str(raw["type"])
    if not type_name:
        raise ProtocolError("invalid_envelope", "type required")
    if not isinstance(raw["payload"], dict):
        raise ProtocolError("invalid_envelope", "payload must be an object")
    if type_name in WRITE_TYPES:
        raise ProtocolError("unknown_op", f"{type_name} is not allowed in M1")
    if type_name not in READ_TYPES:
        raise ProtocolError("unknown_type", f"unknown type {type_name}")
    encoded = dumps(
        {
            "protocol_version": raw["protocol_version"],
            "message_id": raw["message_id"],
            "session_id": raw["session_id"],
            "type": raw["type"],
            "sent_at": raw["sent_at"],
            "payload": raw["payload"],
        }
    ).encode("utf-8")
    if len(encoded) > MAX_ENVELOPE_BYTES:
        raise ProtocolError("payload_too_large", "envelope exceeds hard limit")
    return raw


def error_payload(code: str, message: str, *, retryable: bool = False) -> dict[str, Any]:
    return {"code": code, "message": message, "retryable": retryable}
