import json
import sys
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.server import serve  # noqa: E402


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = serve("127.0.0.1", 0, "pending_home")
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = f"http://127.0.0.1:{cls.port}"

    def setUp(self):
        req = Request(self.base + "/admin/scenario?name=pending_home", method="POST")
        urlopen(req, timeout=2).read()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def get(self, path):
        with urlopen(self.base + path, timeout=2) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    def test_home_health_and_write_reject(self):
        status, health = self.get("/v1/health")
        self.assertEqual(status, 200)
        self.assertEqual(health["payload"]["readonly"], True)
        self.assertFalse(health["payload"]["g0_claimed"])
        _, home = self.get("/v1/home")
        self.assertEqual(home["type"], "home.summary")
        self.assertEqual(home["payload"]["pending_count"], 2)
        self.assertFalse(home["payload"]["can_reply"])
        req = Request(self.base + "/v1/inbox", data=b"{}", method="POST")
        req.add_header("Content-Type", "application/json")
        with self.assertRaises(HTTPError) as ctx:
            urlopen(req, timeout=2)
        self.assertEqual(ctx.exception.code, 405)
        body = json.loads(ctx.exception.read().decode("utf-8"))
        self.assertEqual(body["payload"]["code"], "unknown_op")

    def test_scenario_switch_and_preview(self):
        req = Request(self.base + "/admin/scenario?name=tasks_0", method="POST")
        with urlopen(req, timeout=2) as resp:
            self.assertEqual(resp.status, 200)
        _, home = self.get("/v1/home")
        self.assertEqual(home["payload"]["scenario"], "tasks_0")
        self.assertEqual(home["payload"]["task_count"], 0)
        with urlopen(self.base + "/preview", timeout=2) as resp:
            html = resp.read().decode("utf-8")
            self.assertEqual(resp.status, 200)
            self.assertIn("AI Monitor", html)
            self.assertIn("/v1/home", html)

    def test_missing_item(self):
        try:
            self.get("/v1/tasks/no-such")
            self.fail("expected 404")
        except HTTPError as exc:
            self.assertEqual(exc.code, 404)
            body = json.loads(exc.read().decode("utf-8"))
            self.assertEqual(body["type"], "error")
