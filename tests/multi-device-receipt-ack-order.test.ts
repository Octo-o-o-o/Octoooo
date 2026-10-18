import { expect, test, vi } from "vitest";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureScope, submission } from "./multi-device-fixture.js";

// Controlled counterexample for the former immediate journal-drain assumption.
// Both task persistence and journal acknowledgement use the real local TLS path.
test("task completion can precede the host consuming its terminal receipt ACK", async () => {
  const f = await loopFixture();
  let releaseAck!: () => void;
  const ackGate = new Promise<void>(resolve => { releaseAck = resolve; });
  let heldSequence: string | null = null;
  const apply = f.transactions.applyNativeEvidence.bind(f.transactions);
  const delayed = vi.spyOn(f.transactions, "applyNativeEvidence").mockImplementation(async (...args) => {
    const result = await apply(...args);
    const receipts = Array.isArray(args[1]) ? args[1] : [args[1]];
    const terminal = receipts.find(receipt => receipt.phase === "terminal" && receipt.outcome === "completed" && receipt.native_turn_id !== null);
    if (terminal) { heldSequence = terminal.journal_seq; await ackGate; }
    return result;
  });
  try {
    const task = await f.transactions.submitTask(fixtureScope(), submission("receipt-ack-order"));
    await expect.poll(() => heldSequence, { timeout: 10000, interval: 25 }).not.toBeNull();
    expect((await f.transactions.taskDetail(fixtureScope(), task.id)).task.state).toBe("completed");
    expect(f.journal.pendingReceipts()).toEqual(expect.arrayContaining([
      expect.objectContaining({ journal_seq: heldSequence, phase: "terminal", outcome: "completed" }),
    ]));
    expect(f.journal.db.prepare("SELECT acknowledged FROM journal WHERE seq=?").get(heldSequence)).toEqual({ acknowledged: 0 });
    releaseAck();
    await expect.poll(() => f.journal.pendingReceipts(), { timeout: 5000, interval: 25 }).toEqual([]);
    expect(f.journal.db.prepare("SELECT acknowledged FROM journal WHERE seq=?").get(heldSequence)).toEqual({ acknowledged: 1 });
    expect(f.raw.prepare("SELECT operation FROM collaboration_effects ORDER BY operation").all())
      .toEqual([{ operation: "append" }, { operation: "create" }]);
  } finally { releaseAck(); delayed.mockRestore(); await f.close(); }
}, 20000);
