"""写出合成 fixtures，供合同测试和手表离线预览。"""

from __future__ import annotations

import json
from pathlib import Path

from .service import MonitorService
from .synthetic import NOW, SCENARIOS, build

ROOT = Path(__file__).resolve().parents[2]
FIXTURE_DIR = ROOT / "protocol" / "fixtures"


def export(clock=NOW) -> Path:
    FIXTURE_DIR.mkdir(parents=True, exist_ok=True)
    index = []
    for name in SCENARIOS:
        service = MonitorService(name, clock=clock)
        data = service.dump_home_fixture()
        path = FIXTURE_DIR / f"{name}.json"
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        index.append({"scenario": name, "file": path.name, "pending": data["home"]["payload"]["pending_count"]})
    (FIXTURE_DIR / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    watch_fallback = ROOT / "watch" / "entry" / "src" / "main" / "js" / "MainAbility" / "common" / "fallback.js"
    watch_fallback.parent.mkdir(parents=True, exist_ok=True)
    pending = MonitorService("pending_home", clock=clock).dump_home_fixture()
    watch_fallback.write_text(
        "export default " + json.dumps(pending, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    return FIXTURE_DIR


if __name__ == "__main__":
    print(export())
