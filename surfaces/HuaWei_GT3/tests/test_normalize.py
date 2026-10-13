import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.normalize import from_aindle, waiting_user  # noqa: E402
from aimonitor.pages import quotas_page  # noqa: E402
from aimonitor.synthetic import NOW, build  # noqa: E402

NOW_A = datetime(2026, 9, 9, 12, 0, tzinfo=timezone.utc)


def _snap():
    return {
        "schema": "aindle.snapshot.v2",
        "generatedAt": "2026-09-09T11:59:50Z",
        "freshness": {"staleHosts": ["old-host"]},
        "hosts": [
            {"id": "desk", "label": "Desk", "os": "darwin", "seenAt": "2026-09-09T11:59:52Z", "status": "ok"},
            {"id": "old-host", "label": "Old", "os": "darwin", "seenAt": "2026-09-08T20:00:00Z", "status": "stale"},
        ],
        "subscriptions": [
            {
                "id": "claude-demo",
                "tool": "Claude",
                "label": "Claude · Demo",
                "kind": "quota",
                "confidence": "live",
                "hostIds": ["desk"],
                "windows": [
                    {"key": "5h", "pct": 12, "resetsAt": "2026-09-09T16:00:00Z"},
                    {"key": "7d", "pct": 64, "resetsAt": "2026-09-11T13:00:00Z"},
                ],
            },
            {
                "id": "claude-demo",
                "tool": "Claude",
                "label": "Claude · Demo",
                "kind": "quota",
                "confidence": "live",
                "hostIds": ["desk"],
                "windows": [{"key": "5h", "pct": 12, "resetsAt": "2026-09-09T16:00:00Z"}],
            },
            {
                "id": "spend-demo",
                "tool": "DeepSeek",
                "label": "余额",
                "kind": "spend",
                "confidence": "cached",
                "hostIds": ["desk"],
                "windows": [{"key": "bal", "pct": 3}],
            },
            {
                "id": "gemini-demo",
                "tool": "Gemini",
                "label": "Gemini",
                "kind": "quota",
                "confidence": "error",
                "hostIds": ["desk"],
                "windows": [{"key": "5h", "pct": 0}],
            },
            {
                "id": "kimi-demo",
                "tool": "Kimi",
                "label": "Kimi",
                "kind": "quota",
                "confidence": "live",
                "hostIds": ["desk"],
                "windows": [{"key": "5h", "pct": 0, "resetsAt": "2026-09-09T18:00:00Z"}],
            },
        ],
        "runs": [
            {
                "id": "wait-live",
                "hostId": "desk",
                "tool": "Claude",
                "sourceId": "claude",
                "title": "需要你确认下一步",
                "project": "/tmp/HuaWei_GT3",
                "projectId": "proj-gt3",
                "state": "wait",
                "stateConfidence": "direct",
                "waitReason": "needs_input",
            },
            {
                "id": "derived-wait",
                "hostId": "desk",
                "tool": "Claude",
                "sourceId": "claude",
                "title": "derived wait",
                "project": "/tmp/HuaWei_GT3",
                "projectId": "proj-gt3",
                "state": "wait",
                "stateConfidence": "derived",
                "waitReason": "needs_input",
            },
            {
                "id": "stale-wait",
                "hostId": "old-host",
                "tool": "Claude",
                "sourceId": "claude",
                "title": "过期主机等待",
                "project": "/tmp/old",
                "projectId": "proj-old",
                "state": "wait",
                "stateConfidence": "direct",
                "waitReason": "needs_input",
            },
            {
                "id": "gone-run",
                "hostId": "desk",
                "tool": "Claude",
                "sourceId": "claude",
                "title": "来源没了",
                "project": "/tmp/x",
                "projectId": "proj-x",
                "state": "active",
                "sourceGone": True,
            },
        ],
    }


class NormalizeTests(unittest.TestCase):
    def test_wait_requires_direct_needs_input(self):
        run = {"state": "wait", "stateConfidence": "direct", "waitReason": "needs_input"}
        self.assertTrue(waiting_user(run))
        self.assertFalse(waiting_user({**run, "stateConfidence": "derived"}))
        world = from_aindle(_snap(), now=NOW_A)
        waiting = [t for t in world.tasks if t.state == "waiting_user"]
        self.assertEqual([t.task_id for t in waiting], ["claude:desk:wait-live"])
        derived = next(t for t in world.tasks if t.task_id == "claude:desk:derived-wait")
        self.assertEqual(derived.state, "unknown")
        stale = next(t for t in world.tasks if t.task_id == "claude:old-host:stale-wait")
        self.assertEqual(stale.state, "unknown")
        self.assertIn("不是正在运行", stale.note)

    def test_spend_not_in_quota_and_windows_not_summed(self):
        world = from_aindle(_snap(), now=NOW_A)
        self.assertFalse(any(q.kind == "spend" for q in world.quotas))
        claude = [q for q in world.quotas if q.account_id == "claude-demo"]
        self.assertEqual({q.window_id for q in claude}, {"5h", "7d"})
        self.assertEqual(sum(q.used_pct or 0 for q in claude), 76)
        page = quotas_page(world, None, NOW_A)
        self.assertFalse(page["summed"])
        self.assertFalse(page["can_total"])
        self.assertEqual(page["selected"]["used_pct"], 12)
        self.assertEqual(page["selected"]["window_id"], "5h")

    def test_error_and_zero_are_distinct(self):
        world = from_aindle(_snap(), now=NOW_A)
        gemini = next(q for q in world.quotas if q.account_id == "gemini-demo")
        kimi = next(q for q in world.quotas if q.account_id == "kimi-demo")
        self.assertEqual(gemini.status, "unavailable")
        self.assertIsNone(gemini.used_pct)
        self.assertEqual(kimi.used_pct, 0)
        self.assertEqual(kimi.status, "unknown")
        self.assertIsNone(kimi.observed_at)

    def test_source_gone_is_not_completed(self):
        world = from_aindle(_snap(), now=NOW_A)
        gone = next(t for t in world.tasks if t.task_id == "claude:desk:gone-run")
        self.assertEqual(gone.state, "unknown")
        self.assertIn("不是完成", gone.note)

    def test_bad_schema_unavailable(self):
        world = from_aindle({"schema": "nope"}, now=NOW_A)
        self.assertEqual(world.connection.source, "unavailable")
        self.assertEqual(world.tasks, [])

    def test_shared_subscription_not_duplicated(self):
        page = quotas_page(build("shared_quota", now=NOW), None, NOW)
        keys = [i["id"] for i in page["items"]]
        self.assertEqual(keys.count("acct-claude-work|5h"), 1)

    def test_idle_and_question_identity_are_not_invented(self):
        snap = _snap()
        snap["runs"][1]["state"] = "idle"
        world = from_aindle(snap, now=NOW_A)
        self.assertEqual(world.tasks[1].state, "idle")
        self.assertIsNone(world.tasks[0].observed_at)
        self.assertIsNone(world.questions[0].question_id)
        self.assertEqual(world.questions[0].identity_kind, "observation")
        snap["runs"][0].update(questionId="q-1", questionRevision=2)
        self.assertEqual(from_aindle(snap, now=NOW_A).questions[0].question_id, "claude:desk:q-1:r2")

    def test_quota_uses_its_own_collection_time(self):
        snap = _snap()
        source = snap["subscriptions"][-1]
        source["collectedAt"] = "2026-09-09T11:59:52Z"
        self.assertEqual(from_aindle(snap, now=NOW_A).quotas[-1].status, "fresh")
        source["collectedAt"] = "2026-09-09T10:00:00Z"
        self.assertEqual(from_aindle(snap, now=NOW_A).quotas[-1].status, "stale")
        source["collectedAt"] = "2026-09-10T10:00:00Z"
        self.assertEqual(from_aindle(snap, now=NOW_A).quotas[-1].status, "unknown")
