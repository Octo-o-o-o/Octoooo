import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.protocol import (  # noqa: E402
    MAX_ENVELOPE_BYTES,
    ProtocolError,
    dumps,
    envelope,
    parse_envelope,
)


class ProtocolTests(unittest.TestCase):
    def test_envelope_roundtrip_and_unknown_fields(self):
        body = envelope("home.summary", {"pending_count": 1}, session_id="s1", message_id="m1")
        body["extra_future"] = True
        parsed = parse_envelope(body)
        self.assertEqual(parsed["type"], "home.summary")
        self.assertTrue(parsed["extra_future"])

    def test_unknown_type_rejected(self):
        body = envelope("home.summary", {}, session_id="s1", message_id="m1")
        body["type"] = "voice.start"
        with self.assertRaises(ProtocolError) as ctx:
            parse_envelope(body)
        self.assertEqual(ctx.exception.code, "unknown_type")

    def test_write_ops_rejected(self):
        body = envelope("home.summary", {}, session_id="s1", message_id="m1")
        body["type"] = "action.submit"
        with self.assertRaises(ProtocolError) as ctx:
            parse_envelope(body)
        self.assertEqual(ctx.exception.code, "unknown_op")

    def test_size_limit(self):
        with self.assertRaises(ProtocolError) as ctx:
            envelope("home.summary", {"pad": "中" * 2000}, session_id="s1")
        self.assertEqual(ctx.exception.code, "payload_too_large")

    def test_schema_required_keys(self):
        schema = json.loads((ROOT / "protocol/schema/envelope.schema.json").read_text(encoding="utf-8"))
        body = envelope("health.status", {"ok": True}, session_id="s1", message_id="m1")
        for key in schema["required"]:
            self.assertIn(key, body)
        self.assertLessEqual(len(dumps(body).encode("utf-8")), MAX_ENVELOPE_BYTES)
