import sys
import unittest
from datetime import timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "desktop"))

from aimonitor.machine import (  # noqa: E402
    HOST_ACCEPTED,
    OPEN,
    REVIEW,
    SELECTING,
    SOURCE_RECEIVED,
    UNKNOWN,
    ActionStore,
    QuestionRuntime,
)
from aimonitor.protocol import ProtocolError  # noqa: E402
from aimonitor.synthetic import NOW  # noqa: E402


class StateMachineTests(unittest.TestCase):
    def _store(self, readonly=False, expires=None):
        store = ActionStore(readonly=readonly)
        store.register(QuestionRuntime("q1", 2, state=OPEN, expires_at=expires, text="选一个"))
        return store

    def test_m1_rejects_submit(self):
        store = self._store(readonly=True)
        store.select("q1", ("A",))
        store.review("q1")
        with self.assertRaises(ProtocolError) as ctx:
            store.submit(action_id="a1", question_id="q1", revision=2, device_session="watch", answers=("A",))
        self.assertEqual(ctx.exception.code, "unknown_op")

    def test_revision_and_idempotency(self):
        store = self._store()
        store.select("q1", ("A",))
        store.review("q1")
        with self.assertRaises(ProtocolError) as ctx:
            store.submit(action_id="a1", question_id="q1", revision=1, device_session="watch", answers=("A",))
        self.assertEqual(ctx.exception.code, "revision_mismatch")
        first = store.submit(action_id="a1", question_id="q1", revision=2, device_session="watch", answers=("A",))
        again = store.submit(action_id="a1", question_id="q1", revision=2, device_session="watch", answers=("A",))
        self.assertIs(first, again)
        with self.assertRaises(ProtocolError) as ctx:
            store.submit(action_id="a1", question_id="q1", revision=2, device_session="watch", answers=("B",))
        self.assertEqual(ctx.exception.code, "idempotency_conflict")

    def test_change_selection_leaves_review(self):
        store = self._store()
        store.select("q1", ("A",))
        store.review("q1")
        item = store.select("q1", ("B",))
        self.assertEqual(item.state, SELECTING)
        self.assertEqual(item.selected, ("B",))

    def test_expired_cannot_submit(self):
        store = self._store(expires=NOW - timedelta(seconds=1))
        with self.assertRaises(ProtocolError) as ctx:
            store.select("q1", ("A",), now=NOW)
        self.assertEqual(ctx.exception.code, "already_handled")
        self.assertEqual(store.questions["q1"].state, "EXPIRED")

    def test_crash_recovery(self):
        store = self._store()
        store.select("q1", ("A",))
        store.review("q1")
        store.submit(action_id="a1", question_id="q1", revision=2, device_session="watch", answers=("A",))
        unknown = store.recover_after_crash("a1", upstream_queryable=False, source_received=False)
        self.assertEqual(unknown.state, UNKNOWN)
        store.questions["q1"].state = REVIEW
        store.actions["a1"].state = REVIEW
        store.submit(action_id="a2", question_id="q1", revision=2, device_session="watch", answers=("A",))
        accepted = store.recover_after_crash("a2", upstream_queryable=True, source_received=False)
        self.assertEqual(accepted.state, HOST_ACCEPTED)
        received = store.recover_after_crash("a2", upstream_queryable=True, source_received=True)
        self.assertEqual(received.state, SOURCE_RECEIVED)
        self.assertEqual(store.questions["q1"].state, SOURCE_RECEIVED)
