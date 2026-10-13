"""当前合成世界与只读状态机。"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from . import PROTOCOL_NAME, PROTOCOL_VERSION
from .machine import ActionStore, QuestionRuntime
from .normalize import from_aindle
from .pages import (
    freshness_block,
    history_detail,
    history_page,
    home,
    inbox_page,
    question_detail,
    quota_detail,
    quotas_page,
    task_detail,
    tasks_page,
)
from .protocol import ProtocolError, envelope, error_payload, isoformat, utc_now
from .synthetic import SCENARIOS, build

SESSION_ID = "m1-local"


class MonitorService:
    def __init__(self, scenario: str = "pending_home", *, clock: datetime | None = None):
        self.clock = clock
        self.actions = ActionStore(readonly=True)
        self.world = build(scenario, now=self._now())
        self._sync_questions()

    def _now(self) -> datetime:
        return utc_now(self.clock)

    def _sync_questions(self) -> None:
        self.actions = ActionStore(readonly=True)
        for question in self.world.questions:
            if question.question_id:
                self.actions.register(
                    QuestionRuntime(
                        question_id=question.question_id,
                        revision=question.revision,
                        state=question.state,
                        text=question.text,
                    )
                )

    def set_scenario(self, name: str) -> None:
        self.world = build(name, now=self._now())
        self._sync_questions()

    def load_aindle(self, snapshot: dict[str, Any]) -> None:
        self.world = from_aindle(snapshot, now=self._now(), scenario="aindle")
        self._sync_questions()

    def wrap(self, type_name: str, payload: dict[str, Any]) -> dict[str, Any]:
        return envelope(type_name, payload, session_id=SESSION_ID, sent_at=self._now())

    def health(self) -> dict[str, Any]:
        return self.wrap(
            "health.status",
            {
                "protocol": PROTOCOL_NAME,
                "protocol_version": PROTOCOL_VERSION,
                "scenario": self.world.scenario,
                "readonly": True,
                "phone_path": False,
                "g0_claimed": False,
                "freshness": freshness_block(self.world, self._now()),
                "scenarios": list(SCENARIOS),
            },
        )

    def home(self) -> dict[str, Any]:
        return self.wrap("home.summary", home(self.world, self._now()))

    def inbox(self, cursor: str | None) -> dict[str, Any]:
        return self.wrap("inbox.page", inbox_page(self.world, cursor, self._now()))

    def inbox_item(self, item_id: str, page: int = 0) -> dict[str, Any]:
        return self.wrap("inbox.item", question_detail(self.world, item_id, page, self._now()))

    def tasks(self, cursor: str | None) -> dict[str, Any]:
        return self.wrap("tasks.page", tasks_page(self.world, cursor, self._now()))

    def task_item(self, item_id: str) -> dict[str, Any]:
        return self.wrap("tasks.item", task_detail(self.world, item_id, self._now()))

    def quotas(self, cursor: str | None) -> dict[str, Any]:
        return self.wrap("quotas.page", quotas_page(self.world, cursor, self._now()))

    def quota_item(self, account_id: str, window_id: str) -> dict[str, Any]:
        return self.wrap("quotas.item", quota_detail(self.world, account_id, window_id, self._now()))

    def history(self, cursor: str | None) -> dict[str, Any]:
        return self.wrap("history.page", history_page(self.world, cursor, self._now()))

    def history_item(self, event_id: str) -> dict[str, Any]:
        return self.wrap("history.item", history_detail(self.world, event_id))

    def reject_write(self) -> dict[str, Any]:
        return self.wrap("error", error_payload("unknown_op", "M1 is read-only"))

    def error(self, exc: ProtocolError) -> dict[str, Any]:
        return self.wrap("error", error_payload(exc.code, exc.message, retryable=exc.code in {"payload_too_large"}))

    def dump_home_fixture(self) -> dict[str, Any]:
        return {
            "home": self.home(),
            "inbox": self.inbox(None),
            "tasks": self.tasks(None),
            "quotas": self.quotas(None),
            "history": self.history(None),
            "exported_at": isoformat(self._now()),
        }
