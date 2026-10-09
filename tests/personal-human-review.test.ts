import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import type { PersonalWriteBoundary } from "@anyvia/contracts/types";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalHumanRequests } from "../apps/gateway/src/adapters/sqlite/personal-human-requests.js";
import { PersonalHumanDecisions } from "../apps/gateway/src/adapters/sqlite/personal-human-decisions.js";
import { PersonalDecisionSessions } from "../apps/gateway/src/adapters/sqlite/personal-decision-sessions.js";
import { PersonalDispatch } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { CodexHumanRequests } from "../apps/gateway/src/adapters/codex-human-requests.js";
import { migratePersonalSchema } from "../apps/gateway/src/adapters/sqlite/personal-schema.js";

// Real SQLite, AEAD, browser-session verifier and decline path. Native source frames are explicitly
// synthetic and write callback must never execute. This does not prove provider-account operation.
async function fixture() {
  const db = new Database(":memory:"), now = 1_900_000_000_000, vault = new PersonalVault(db, () => now);
  await vault.initialize("public-human-review-recovery"); const status = vault.status();
  const expected: PersonalWriteBoundary = { nodeId: status.nodeId!, authorityEpoch: status.authorityEpoch, vaultGeneration: status.vaultGeneration, restrictionSequence: status.restrictionSequence };
  const cases = new PersonalCases(db, vault), c = cases.create({ clientId: randomUUID(), spaceId: "unified", rawStatement: "Public protocol review", expectations: [], hardConstraints: [] }, "owner", expected);
  const requests = new PersonalHumanRequests(db, vault), sessions = new PersonalDecisionSessions(db, vault, () => "public-owner-credential-digest");
  const cookie = `anyvia_decision=${sessions.mint(expected).secret}`;
  const channel = new CodexHumanRequests(() => { throw new Error("No source send allowed in these tests"); }, () => now);
  channel.receive({ id: 1, method: "item/commandExecution/requestApproval", params: { threadId: "thread", turnId: "turn", itemId: "item", startedAtMs: now, command: "public synthetic source", cwd: "/isolated" } });
  const request = requests.observe({ registrationId: "public-registration", spaceId: "unified", caseId: c.id, ownerId: status.ownerId!, instanceEpoch: channel.instanceEpoch, threadId: "thread" }, channel.snapshot().requests[0]!);
  const registry = { channel: () => channel, executionIdentity: () => ({ hostId: "public-host", connectionId: channel.instanceEpoch, sessionId: "thread", nativeRequestId: "public-request" }) };
  const decisions = new PersonalHumanDecisions(db, vault, requests, sessions, registry), dispatch = new PersonalDispatch(db, vault, () => now, undefined, decisions);
  const prepare = () => sessions.run(cookie, () => decisions.prepare("unified", request.id, requests.get("unified", request.id).revision, expected));
  const submit = (id: string) => sessions.run(cookie, () => decisions.submit(dispatch, "unified", id, { decision: "decline" }, "", expected));
  const close = () => { channel.close(); vault.dispose(); db.close(); };
  return { db, vault, cases, c, requests, request, sessions, cookie, channel, decisions, dispatch, prepare, submit, expected, close };
}

it("UPGRADE.T03.530 failed Human submit leaves no separately committed active Grant or budget", async () => {
  const f = await fixture(); try {
    const p = f.prepare(), before = f.db.prepare("SELECT id,revision,envelope FROM personal_objects WHERE kind IN ('dispatch_grant','dispatch_budget') ORDER BY id").all();
    f.db.exec("CREATE TRIGGER review_submit_failure BEFORE INSERT ON personal_audit WHEN NEW.operation='human.owner_decided' BEGIN SELECT RAISE(ABORT,'review intentional enqueue failure'); END");
    expect(() => f.submit(p.challenge.id)).toThrow("review intentional enqueue failure");
    expect(f.db.prepare("SELECT id,revision,envelope FROM personal_objects WHERE kind IN ('dispatch_grant','dispatch_budget') ORDER BY id").all()).toEqual(before);
    expect(f.db.prepare("SELECT count(*) AS n FROM personal_dispatches").get()).toEqual({ n: 0 });
    expect(f.db.prepare("SELECT consumed FROM personal_human_challenges WHERE id=?").get(p.challenge.id)).toEqual({ consumed: 0 });
  } finally { f.close(); }
});

it("UPGRADE.T03.531 deleting a legacy missing-ref request still erases authenticated orphan history", async () => {
  const f = await fixture(); try {
    f.requests.attention("unified", f.request.id, 1, "read", f.expected);
    const orphan = `case-revision:human:${f.request.id}:1`;
    // Simulate an old schema/writer before no-remove trigger installation; retain authentic AEAD.
    f.db.exec("DROP TRIGGER personal_human_history_no_remove");
    f.db.prepare("DELETE FROM personal_human_versions WHERE id=? AND revision=1").run(f.request.id);
    migratePersonalSchema(f.db);
    f.cases.delete("unified", f.c.id, f.c.revision, "owner", f.expected);
    expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(orphan)).toEqual({ envelope: "" });
  } finally { f.close(); }
});

it("UPGRADE.T03.532 history enumeration rejects a missing immutable version instead of presenting complete-looking history", async () => {
  const f = await fixture(); try {
    f.requests.attention("unified", f.request.id, 1, "read", f.expected);
    f.requests.attention("unified", f.request.id, 2, "later", f.expected);
    f.db.exec("DROP TRIGGER personal_human_history_no_remove"); f.db.prepare("DELETE FROM personal_human_versions WHERE id=? AND revision=2").run(f.request.id);
    expect(() => f.requests.history("unified", f.request.id)).toThrow();
  } finally { f.close(); }
});

it("UPGRADE.T03.533 history object deletion invalidates an already issued cursor", async () => {
  const f = await fixture(); try {
    f.requests.attention("unified", f.request.id, 1, "read", f.expected);
    f.requests.attention("unified", f.request.id, 2, "later", f.expected);
    const page = f.requests.history("unified", f.request.id, 1); expect(page.nextCursor).not.toBeNull();
    f.db.prepare("DELETE FROM personal_objects WHERE id=?").run(`case-revision:human:${f.request.id}:1`);
    expect(() => f.requests.history("unified", f.request.id, 1, page.nextCursor!)).toThrow();
  } finally { f.close(); }
});

it("UPGRADE.T03.534 pre-erased legacy projection cannot hide retained private Human bodies from Case deletion", async () => {
  const f = await fixture(); try {
    const p = f.prepare();
    f.db.exec("DROP TRIGGER personal_human_erasure_guard"); f.db.prepare("UPDATE personal_human_requests SET erased=1 WHERE id=?").run(f.request.id);
    migratePersonalSchema(f.db);
    f.cases.delete("unified", f.c.id, f.c.revision, "owner", f.expected);
    for (const id of [`human:${f.request.id}`, `case-revision:human:${f.request.id}:1`, `human-challenge:${p.challenge.id}`, `case-revision:human-presentation:${p.presentation.id}`])
      expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(id)).toEqual({ envelope: "" });
  } finally { f.close(); }
});

it("UPGRADE.T03.535 a second real session cannot reuse another session's challenge and revocation blocks admission", async () => {
  const f = await fixture(); try {
    const p = f.prepare(), second = f.sessions.mint(f.expected);
    expect(() => f.sessions.run(`anyvia_decision=${second.secret}`, () => f.decisions.submit(f.dispatch, "unified", p.challenge.id, { decision: "decline" }, "", f.expected))).toThrow();
    const intent = f.submit(p.challenge.id);
    expect(f.submit(p.challenge.id)).toEqual(intent);
    expect(f.db.prepare("SELECT count(*) AS n FROM personal_human_attempts").get()).toEqual({ n: 1 });
    f.sessions.run(f.cookie, () => f.sessions.revokeCurrent(f.expected));
    expect(() => f.dispatch.admit(intent.id, { hostId: "public-host", connectionId: f.channel.instanceEpoch })).toThrow();
  } finally { f.close(); }
});

it("UPGRADE.T03.536 Case cleanup authenticates orphan presentation ownership and preserves another Case", async () => {
  const f = await fixture(); try {
    const p = f.prepare(), other = f.cases.create({ clientId: randomUUID(), spaceId: "unified", rawStatement: "Unrelated public Case", expectations: [], hardConstraints: [] }, "owner", f.expected);
    f.channel.receive({ id: 2, method: "item/commandExecution/requestApproval", params: { threadId: "thread", turnId: "turn", itemId: "other", startedAtMs: 1_900_000_000_000, command: "other public request" } });
    const second = f.requests.observe({ registrationId: "other-registration", spaceId: "unified", caseId: other.id, ownerId: f.vault.status().ownerId!, instanceEpoch: f.channel.instanceEpoch, threadId: "thread" }, f.channel.snapshot().requests.find(r => r.ref.requestId === 2)!);
    f.db.exec("DROP TRIGGER personal_human_presentation_no_remove"); f.db.prepare("DELETE FROM personal_human_presentations WHERE id=?").run(p.presentation.id);
    f.cases.delete("unified", f.c.id, f.c.revision, "owner", f.expected);
    expect(f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(`case-revision:human-presentation:${p.presentation.id}`)).toEqual({ envelope: "" });
    expect(f.requests.get("unified", second.id).caseId).toBe(other.id);
    expect(f.requests.version("unified", second.id, 1).request.native.params.command).toBe("other public request");
  } finally { f.close(); }
});

it("UPGRADE.T03.537 corrupted orphan history cannot be silently ignored during successful deletion", async () => {
  const f = await fixture(); try {
    const objectId = `case-revision:human:${f.request.id}:1`;
    f.db.exec("DROP TRIGGER personal_human_history_no_remove"); f.db.prepare("DELETE FROM personal_human_versions WHERE id=?").run(f.request.id);
    f.db.prepare("UPDATE personal_objects SET envelope='corrupted-review-envelope' WHERE id=?").run(objectId);
    expect(() => f.cases.delete("unified", f.c.id, f.c.revision, "owner", f.expected)).toThrow();
    expect(f.db.prepare("SELECT state FROM personal_cases WHERE id=?").get(f.c.id)).not.toEqual({ state: "deleted" });
    expect(f.requests.get("unified", f.request.id).native.params.command).toBe("public synthetic source");
  } finally { f.close(); }
});

it("UPGRADE.T03.538 a newer explicit decision cancels only its prior pending intent atomically", async () => {
  const f = await fixture(); try {
    const first = f.submit(f.prepare().challenge.id), next = f.submit(f.prepare().challenge.id);
    expect(f.dispatch.inspect(first.id).state).toBe("cancelled");
    expect(f.dispatch.inspect(next.id).state).toBe("pending");
    expect(f.db.prepare("SELECT count(*) AS n FROM personal_human_attempts WHERE request_id=?").get(f.request.id)).toEqual({ n: 2 });
    expect(f.requests.get("unified",f.request.id).remoteState.state).toBe("pending");
    expect(f.requests.version("unified",f.request.id,2).request.attempts[0]?.dispatchId).toBe(first.id);
    expect(f.db.prepare("SELECT count(*) AS n FROM personal_audit WHERE operation='human.pending_superseded'").get()).toEqual({ n: 1 });
    const before = f.dispatch.inspect(next.id), third = f.prepare();
    f.db.exec("CREATE TRIGGER supersede_fail BEFORE INSERT ON personal_audit WHEN NEW.operation='human.owner_decided' BEGIN SELECT RAISE(ABORT,'supersede rollback'); END");
    expect(() => f.submit(third.challenge.id)).toThrow("supersede rollback");
    expect(f.dispatch.inspect(next.id)).toEqual(before);
    expect(f.db.prepare("SELECT count(*) AS n FROM personal_audit WHERE operation='human.pending_superseded'").get()).toEqual({ n: 1 });
  } finally { f.close(); }
});
