import json
import sys
import unittest
from tempfile import TemporaryDirectory
from unittest.mock import patch
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor import export_fixtures  # noqa: E402
from aimonitor.make_icon import write_icon  # noqa: E402
from aimonitor.synthetic import SCENARIOS  # noqa: E402


class FixtureExportTests(unittest.TestCase):
    def test_export_all_scenarios_and_icon(self):
        with TemporaryDirectory(prefix="anyvia-gt3-fixtures-") as directory:
            root = Path(directory)
            fixtures = root / "protocol" / "fixtures"
            with patch.object(export_fixtures, "ROOT", root), patch.object(export_fixtures, "FIXTURE_DIR", fixtures):
                self.assertEqual(export_fixtures.export(), fixtures)
            icon = write_icon(root / "icon.png")
            index = json.loads((fixtures / "index.json").read_text(encoding="utf-8"))
            names = [row["scenario"] for row in index]
            self.assertEqual(names, list(SCENARIOS))
            for name in SCENARIOS:
                data = json.loads((fixtures / f"{name}.json").read_text(encoding="utf-8"))
                self.assertEqual(data["home"]["payload"]["scenario"], name)
                self.assertIn("type", data["home"])
            fallback = root / "watch/entry/src/main/js/MainAbility/common/fallback.js"
            self.assertTrue(fallback.exists())
            self.assertGreater(icon.stat().st_size, 80)
            self.assertEqual(icon.read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
