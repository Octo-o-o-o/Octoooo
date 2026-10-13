"""回复状态机。M1 不接受手表提交。"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from .protocol import ProtocolError, utc_now

OPEN = "OPEN"
SELECTING = "SELECTING"
REVIEW = "REVIEW"
SENDING = "SENDING"
HOST_ACCEPTED = "HOST_ACCEPTED"
SOURCE_RECEIVED = "SOURCE_RECEIVED"
EXPIRED = "EXPIRED"
CANCELLED = "CANCELLED"
REJECTED = "REJECTED"
UNKNOWN = "UNKNOWN"

TERMINAL = frozenset({SOURCE_RECEIVED, EXPIRED, CANCELLED, REJECTED, UNKNOWN})
TRANSITIONS = {
    OPEN: frozenset({SELECTING, EXPIRED, CANCELLED, REJECTED}),
    SELECTING: frozenset({SELECTING, REVIEW, OPEN, EXPIRED, CANCELLED, REJECTED}),
    REVIEW: frozenset({SELECTING, SENDING, EXPIRED, CANCELLED, REJECTED}),
    SENDING: frozenset({HOST_ACCEPTED, EXPIRED, CANCELLED, REJECTED, UNKNOWN}),
    HOST_ACCEPTED: frozenset({SOURCE_RECEIVED, UNKNOWN, REJECTED}),
    SOURCE_RECEIVED: frozenset(),
    EXPIRED: frozenset(),
    CANCELLED: frozenset(),
    REJECTED: frozenset(),
    UNKNOWN: frozenset(),
}


@dataclass
class ActionRecord:
    action_id: str
    question_id: str
    revision: int
    device_session: str
    answers: tuple[str, ...]
    created_at: datetime
    state: str = SENDING
    accepted_at: datetime | None = None
    source_received_at: datetime | None = None
    reason_code: str = ""


@dataclass
class QuestionRuntime:
    question_id: str
    revision: int
    state: str = OPEN
    selected: tuple[str, ...] = ()
    expires_at: datetime | None = None
    text: str = ""


@dataclass
class ActionStore:
    readonly: bool = True
    questions: dict[str, QuestionRuntime] = field(default_factory=dict)
    actions: dict[str, ActionRecord] = field(default_factory=dict)

    def register(self, question: QuestionRuntime) -> None:
        self.questions[question.question_id] = question

    def _question(self, question_id: str) -> QuestionRuntime:
        item = self.questions.get(question_id)
        if item is None:
            raise ProtocolError("unknown_question", "question not found")
        return item

    def expire_if_needed(self, question_id: str, now: datetime | None = None) -> QuestionRuntime:
        item = self._question(question_id)
        clock = utc_now(now)
        if item.expires_at is not None and clock > item.expires_at and item.state not in TERMINAL:
            item.state = EXPIRED
        return item

    def select(self, question_id: str, answers: tuple[str, ...], *, now: datetime | None = None) -> QuestionRuntime:
        item = self.expire_if_needed(question_id, now)
        if item.state in TERMINAL:
            raise ProtocolError("already_handled", f"question is {item.state}")
        if item.state not in {OPEN, SELECTING, REVIEW}:
            raise ProtocolError("invalid_state", item.state)
        item.selected = answers
        item.state = SELECTING if answers else OPEN
        return item

    def review(self, question_id: str, *, now: datetime | None = None) -> QuestionRuntime:
        item = self.expire_if_needed(question_id, now)
        if item.state != SELECTING:
            raise ProtocolError("invalid_state", item.state)
        if not item.selected:
            raise ProtocolError("invalid_state", "no selection")
        item.state = REVIEW
        return item

    def submit(
        self,
        *,
        action_id: str,
        question_id: str,
        revision: int,
        device_session: str,
        answers: tuple[str, ...],
        now: datetime | None = None,
    ) -> ActionRecord:
        if self.readonly:
            raise ProtocolError("unknown_op", "M1 is read-only; replies are not accepted")
        item = self.expire_if_needed(question_id, now)
        if item.revision != revision:
            raise ProtocolError("revision_mismatch", "old revision rejected")
        if item.state in TERMINAL:
            raise ProtocolError("already_handled", f"question is {item.state}")
        existing = self.actions.get(action_id)
        if existing is not None:
            if (
                existing.question_id != question_id
                or existing.revision != revision
                or existing.answers != answers
                or existing.device_session != device_session
            ):
                raise ProtocolError("idempotency_conflict", "same action_id with different content")
            return existing
        if item.state != REVIEW:
            raise ProtocolError("invalid_state", item.state)
        clock = utc_now(now)
        record = ActionRecord(
            action_id=action_id,
            question_id=question_id,
            revision=revision,
            device_session=device_session,
            answers=answers,
            created_at=clock,
            state=SENDING,
        )
        item.state = SENDING
        self.actions[action_id] = record
        return record

    def recover_after_crash(self, action_id: str, *, upstream_queryable: bool, source_received: bool) -> ActionRecord:
        record = self.actions.get(action_id)
        if record is None:
            raise ProtocolError("unknown_action", "action not found")
        if record.state in {SOURCE_RECEIVED, REJECTED, CANCELLED, EXPIRED}:
            return record
        if source_received:
            record.state = SOURCE_RECEIVED
            record.source_received_at = record.source_received_at or record.created_at
            q = self.questions.get(record.question_id)
            if q:
                q.state = SOURCE_RECEIVED
            return record
        if upstream_queryable:
            record.state = HOST_ACCEPTED
            q = self.questions.get(record.question_id)
            if q and q.state == SENDING:
                q.state = HOST_ACCEPTED
            return record
        record.state = UNKNOWN
        record.reason_code = "unqueryable_after_crash"
        q = self.questions.get(record.question_id)
        if q:
            q.state = UNKNOWN
        return record

    def snapshot(self) -> dict[str, Any]:
        return {
            "readonly": self.readonly,
            "questions": {k: v.state for k, v in self.questions.items()},
            "actions": {k: v.state for k, v in self.actions.items()},
        }
