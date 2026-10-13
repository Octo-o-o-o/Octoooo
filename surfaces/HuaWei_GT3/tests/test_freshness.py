import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.freshness import used_pct, classify, age_ms  # noqa: E402
from aimonitor.pages import freshness_block, home  # noqa: E402
from aimonitor.synthetic import NOW, build  # noqa: E402


class FreshnessTests(unittest.TestCase):
    def test_unknown_pct_is_not_zero(self):
        self.assertIsNone(used_pct(None))
        self.assertIsNone(used_pct("x"))
        self.assertEqual(used_pct(0), 0)
        self.assertEqual(used_pct(100), 100)

    def test_stale_is_visible_and_not_generated_at(self):
        world = build("stale", now=NOW)
        block = freshness_block(world, NOW)
        self.assertTrue(block["stale"])
        self.assertEqual(block["age_ms"], 90_000)
        self.assertNotEqual(block["observed_at"], block["generated_at"])
        payload = home(world, NOW)
        self.assertTrue(payload["freshness"]["stale"])
        self.assertIn("过期", world.note)

    def test_live_home_is_fresh(self):
        payload = home(build("pending_home", now=NOW), NOW)
        self.assertFalse(payload["freshness"]["stale"])
        self.assertEqual(payload["freshness"]["age_ms"], 8_000)
        self.assertEqual(payload["connection"]["phone"], "not_in_path")

    def test_offline_points_to_the_break(self):
        desk = home(build("offline_desktop", now=NOW), NOW)
        src = home(build("offline_source", now=NOW), NOW)
        self.assertEqual(desk["connection"]["desktop"], "offline")
        self.assertEqual(desk["headline"]["title"], "电脑未连接")
        self.assertEqual(src["connection"]["source"], "unavailable")
        self.assertEqual(src["headline"]["title"], "数据源不可用")
        self.assertNotEqual(desk["headline"]["title"], src["headline"]["title"])

    def test_gone_source_is_not_completed(self):
        world = build("gone_source", now=NOW)
        compile_task = next(t for t in world.tasks if t.display_id.endswith("task-compile"))
        self.assertEqual(compile_task.state, "unknown")
        self.assertIn("不是完成", compile_task.note)

    def test_offline_host_is_not_failed(self):
        world = build("host_offline", now=NOW)
        compile_task = next(t for t in world.tasks if t.display_id.endswith("task-compile"))
        self.assertEqual(compile_task.state, "unknown")
        self.assertIn("不是失败", compile_task.note)
        self.assertNotEqual(compile_task.state, "failed")
        self.assertEqual(world.hosts[0].status, "offline")

    def test_overflow_negative_and_future(self):
        from datetime import timedelta
        self.assertEqual(used_pct(132), 132)
        self.assertIsNone(used_pct(-1))
        self.assertIsNone(used_pct(True))
        self.assertIsNone(age_ms(NOW + timedelta(seconds=1), NOW))
        self.assertEqual(classify(NOW + timedelta(seconds=1), now=NOW), "unknown")
