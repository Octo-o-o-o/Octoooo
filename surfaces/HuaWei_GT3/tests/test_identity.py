import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.identity import folder_label, project_identity, task_identity  # noqa: E402
from aimonitor.pages import tasks_page  # noqa: E402
from aimonitor.synthetic import NOW, build  # noqa: E402


class IdentityTests(unittest.TestCase):
    def test_folder_and_title_are_not_keys(self):
        world = build("identity_collision", now=NOW)
        ids = [t.task_id for t in world.tasks]
        self.assertEqual(ids[0], "claude:studio:task-a")
        self.assertEqual(ids[1], "claude:old-mbp:task-b")
        self.assertIsNone(ids[2])
        self.assertEqual(world.tasks[0].title, world.tasks[1].title)
        self.assertEqual(world.tasks[0].project_label, world.tasks[1].project_label)
        self.assertEqual(folder_label("/Users/demo/src/app"), "app")
        self.assertNotEqual(world.tasks[0].task_id, world.tasks[1].task_id)
        self.assertEqual(world.tasks[2].identity_kind, "observation")
        self.assertNotEqual(world.tasks[0].project_id, world.tasks[1].project_id)

    def test_missing_remote_id_is_observation(self):
        task_id, kind = task_identity("claude", "studio", "")
        self.assertIsNone(task_id)
        self.assertEqual(kind, "observation")
        self.assertIsNone(project_identity("claude", "studio", None))

    def test_page_keeps_distinct_same_title(self):
        page = tasks_page(build("identity_collision", now=NOW), None, NOW)
        titles = [i["title"] for i in page["items"]]
        self.assertEqual(titles, ["fix tests", "fix tests", "fix tests"])
        self.assertEqual(len({i["id"] for i in page["items"]}), 3)
        self.assertFalse(page["items"][2]["can_target"])

    def test_identity_components_cannot_collide(self):
        self.assertNotEqual(task_identity("a:b", "c", "d"), task_identity("a", "b:c", "d"))
        self.assertNotEqual(task_identity("a", "b", "x" * 128 + "1"), task_identity("a", "b", "x" * 128 + "2"))
        self.assertNotEqual(task_identity("a%3Ab", "c", "d"), task_identity("a:b", "c", "d"))
