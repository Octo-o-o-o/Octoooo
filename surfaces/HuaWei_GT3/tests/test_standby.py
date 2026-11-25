import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.pages import home  # noqa: E402
from aimonitor.preview import HTML  # noqa: E402
from aimonitor.synthetic import NOW, build  # noqa: E402


class WatchStandbyContractTests(unittest.TestCase):
    def test_brand01_watch_tokens_and_no_legacy_cyan_or_boxy_cells(self):
        watch_root = ROOT / "watch/entry/src/main/js/MainAbility"
        base_css = (watch_root / "common/base.css").read_text(encoding="utf-8")
        settings_css = (watch_root / "pages/settings/index.css").read_text(encoding="utf-8")
        bridge_css = (watch_root / "pages/bridge/index.css").read_text(encoding="utf-8")
        index_hml = (watch_root / "pages/index/index.hml").read_text(encoding="utf-8")

        for token in ("#262321", "#000000", "#F0EDE8", "#ADA7A0", "#E5AD91", "#D99A7C", "#3A2C26", "#F4B96B"):
            self.assertIn(token, base_css)
            self.assertIn(token, HTML)

        for token in ("#FAF9F6", "#FFFFFF", "#F4F2ED", "#202320", "#5E625D", "#92482F"):
            self.assertIn(token, HTML)

        for css in (base_css, settings_css, bridge_css, HTML):
            self.assertNotIn("#3ee0c5", css.lower())
            self.assertNotIn("#141814", css.lower())

        self.assertIn("isAod", index_hml)
        self.assertIn("isStandbyGlance", index_hml)
        self.assertIn("isOverview", index_hml)
        self.assertIn("tapPresence", index_hml)
        self.assertIn("{{pendingCount}}", index_hml)
        self.assertIn("{{headline}}", index_hml)
        self.assertIn("in navPages}}", index_hml)

    def test_preview_supports_standby_aod_and_direct_inbox_routing(self):
        self.assertIn('data-go="standby"', HTML)
        self.assertIn('data-go="aod"', HTML)
        self.assertIn('data-go="inbox"', HTML)
        self.assertIn("等待校时", HTML)
        self.assertIn("--:--", HTML)
        self.assertIn("待确认", HTML)

    def test_home_payload_supports_all_standby_message_grades(self):
        pending = home(build("pending_home"), now=NOW)
        self.assertEqual(pending["pending_count"], 2)
        self.assertFalse(pending["freshness"]["stale"])
        self.assertEqual(pending["quota_hint"]["used_pct"], 64)

        calm = home(build("tasks_0"), now=NOW)
        self.assertEqual(calm["pending_count"], 0)

        stale = home(build("stale"), now=NOW)
        self.assertTrue(stale["freshness"]["stale"])

        offline = home(build("offline_desktop"), now=NOW)
        self.assertEqual(offline["connection"]["desktop"], "offline")

        collision = home(build("identity_collision"), now=NOW)
        self.assertEqual(collision["scenario"], "identity_collision")
        self.assertEqual(collision["pending_count"], 0)
