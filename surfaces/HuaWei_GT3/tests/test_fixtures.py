import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.export_fixtures import FIXTURE_DIR, export  # noqa: E402
from aimonitor.make_icon import write_icon  # noqa: E402
from aimonitor.synthetic import SCENARIOS  # noqa: E402


class FixtureExportTests(unittest.TestCase):
    def test_export_all_scenarios_and_icon(self):
        export()
        icon = write_icon()
        index = json.loads((FIXTURE_DIR / "index.json").read_text(encoding="utf-8"))
        names = [row["scenario"] for row in index]
        self.assertEqual(names, list(SCENARIOS))
        for name in SCENARIOS:
            data = json.loads((FIXTURE_DIR / f"{name}.json").read_text(encoding="utf-8"))
            self.assertEqual(data["home"]["payload"]["scenario"], name)
            self.assertIn("type", data["home"])
        fallback = ROOT / "watch/entry/src/main/js/MainAbility/common/fallback.js"
        self.assertTrue(fallback.exists())
        self.assertGreater(icon.stat().st_size, 80)
        self.assertEqual(icon.read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
