import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.pages import history_detail, home, inbox_page, tasks_page, text_pages  # noqa: E402
from aimonitor.protocol import dumps, envelope  # noqa: E402
from aimonitor.synthetic import NOW, build  # noqa: E402


class PaginationTests(unittest.TestCase):
    def test_task_counts_0_1_3_10(self):
        cases = {"tasks_0": 0, "tasks_1": 1, "tasks_3": 3, "tasks_10": 10}
        for name, total in cases.items():
            world = build(name, now=NOW)
            self.assertEqual(len(world.tasks), total, name)
            page = tasks_page(world, None, NOW)
            self.assertEqual(page["total"], total)
            self.assertEqual(page["empty"], total == 0)
            if total <= 3:
                self.assertIsNone(page["next_cursor"])
                self.assertEqual(len(page["items"]), total)
            else:
                self.assertEqual(len(page["items"]), 3)
                self.assertEqual(page["next_cursor"], "o:3")
                page2 = tasks_page(world, "o:3", NOW)
                self.assertEqual(len(page2["items"]), 3)
                ids = [i["id"] for i in page["items"] + page2["items"]]
                self.assertEqual(len(ids), len(set(ids)))

    def test_home_and_pages_fit_envelope(self):
        world = build("pending_home", now=NOW)
        for payload, typ in (
            (home(world, NOW), "home.summary"),
            (inbox_page(world, None, NOW), "inbox.page"),
            (tasks_page(world, None, NOW), "tasks.page"),
        ):
            body = envelope(typ, payload, session_id="s", message_id="m")
            self.assertLessEqual(len(dumps(body).encode("utf-8")), 2048)

    def test_long_text_is_paged(self):
        pages = text_pages("汉" * 400)
        self.assertGreater(len(pages), 1)
        self.assertEqual("".join(pages), "汉" * 400)

    def test_history_has_no_action(self):
        world = build("history_mixed", now=NOW)
        item = history_detail(world, "evt-1")
        self.assertFalse(item["can_act"])
        self.assertFalse(item["replay"])
        self.assertEqual(item["state"], "source_received")
        unknown = history_detail(world, "evt-2")
        self.assertEqual(unknown["state"], "unknown")
        expired = history_detail(world, "evt-3")
        self.assertEqual(expired["state"], "expired")
