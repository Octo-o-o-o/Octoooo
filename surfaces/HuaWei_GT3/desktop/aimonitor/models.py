"""电脑侧世界模型。不是手表报文。"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

TASK_STATES = frozenset({"idle", "running", "waiting_user", "completed", "failed", "unknown", "queued"})
QUOTA_STATUS = frozenset({"fresh", "cached", "stale", "unknown", "unavailable", "empty"})
HISTORY_STATES = frozenset({"sent", "source_received", "expired", "cancelled", "failed", "unknown"})
QUESTION_STATES = frozenset(
    {
        "OPEN",
        "SELECTING",
        "REVIEW",
        "SENDING",
        "HOST_ACCEPTED",
        "SOURCE_RECEIVED",
        "EXPIRED",
        "CANCELLED",
        "REJECTED",
        "UNKNOWN",
    }
)


@dataclass(frozen=True)
class Host:
    host_id: str
    label: str
    status: str
    seen_at: datetime | None
    known: bool = True


@dataclass(frozen=True)
class Source:
    source_id: str
    host_id: str
    account_label: str
    capabilities: tuple[str, ...]
    observed_at: datetime | None
    status: str
    host_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class QuotaWindow:
    account_id: str
    window_id: str
    metric: str
    used: float | None
    limit: float | None
    used_pct: int | None
    reset_at: str | None
    observed_at: datetime | None
    account_label: str
    source_id: str
    host_ids: tuple[str, ...]
    kind: str
    status: str
    note: str = ""
    sla_ms: int | None = None


@dataclass(frozen=True)
class Task:
    task_id: str | None
    display_id: str
    source_id: str
    host_id: str
    project_id: str | None
    title: str
    state: str
    observed_at: datetime | None
    identity_kind: str
    project_label: str
    host_label: str
    source_label: str
    note: str = ""
    queued_evidenced: bool = False


@dataclass(frozen=True)
class Question:
    question_id: str | None
    display_id: str
    revision: int
    task_id: str | None
    project_id: str | None
    text: str
    options: tuple[str, ...]
    expires_at: str | None
    allowed_actions: tuple[str, ...]
    identity_kind: str
    state: str
    source_id: str
    host_id: str
    project_label: str
    source_label: str
    computer_only: bool = True
    reason: str = ""
    observed_at: datetime | None = None


@dataclass(frozen=True)
class HistoryEvent:
    event_id: str
    question_id: str | None
    project_id: str | None
    summary: str
    state: str
    occurred_at: datetime
    source_label: str
    project_label: str
    answers: tuple[str, ...] = ()


@dataclass
class Connection:
    desktop: str = "online"
    phone: str = "not_in_path"
    source: str = "online"


@dataclass
class World:
    observed_at: datetime
    connection: Connection
    hosts: list[Host] = field(default_factory=list)
    sources: list[Source] = field(default_factory=list)
    quotas: list[QuotaWindow] = field(default_factory=list)
    tasks: list[Task] = field(default_factory=list)
    questions: list[Question] = field(default_factory=list)
    history: list[HistoryEvent] = field(default_factory=list)
    generated_at: datetime | None = None
    scenario: str = "pending_home"
    note: str = ""

    def host_map(self) -> dict[str, Host]:
        return {h.host_id: h for h in self.hosts if h.host_id}

    def extras(self) -> dict[str, Any]:
        return {"scenario": self.scenario, "note": self.note}
