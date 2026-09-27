import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentAttention } from "../src/agent-attention.js";
import { agentHookObservation } from "../src/adapters/agent-hooks.js";
import { claudeHookObservation } from "../src/adapters/claude-observer.js";
import { SourceObservations } from "../src/source-observations.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";
const fixtures: Awaited<ReturnType<typeof r6Gateway>>[] = [];
afterEach(async () => { for (const f of fixtures.splice(0)) await f.close(); });
const identity = { source_id: "codex", instance_id: "test", host_id: "host" };
const hook = (phase: string, id: string, session = "s") => agentHookObservation("codex", identity,
  { session_id: session, tool_name: "request_user_input", hook_event_name: phase, tool_use_id: id, tool_input: { secret: "private" } }, new Date().toISOString(), crypto.randomUUID());

describe("native-first attention", () => {
  it.each(["permission_prompt", "elicitation_dialog", "elicitation_url_dialog", "agent_needs_input", "idle_prompt"])("maps Claude %s without private payloads", (type) => {
    const o = claudeHookObservation({ ...identity, source_id: "claude-code" }, { session_id: "s", hook_event_name: "Notification", notification_type: type, message: "private" }, new Date().toISOString(), "e");
    expect(o.status).toBe(type === "idle_prompt" ? "idle" : "needs_attention");
    expect(JSON.stringify(o)).not.toContain("private");
  });
  it("preserves parallel requests, post-before-pre tombstones and instance/session isolation", async () => {
    const f = await r6Gateway(); fixtures.push(f);
    const deliver = vi.fn(async () => {});
    const attention = new AgentAttention(f.gateway.store, f.gateway.activities, deliver);
    const observations = new SourceObservations(f.gateway.store, f.gateway.authorization);
    observations.setAcceptHook((event) => attention.accept(event));
    observations.ingest(hook("PreToolUse", "a"));
    observations.ingest(hook("PreToolUse", "b"));
    observations.ingest(hook("PostToolUse", "a"));
    observations.ingest(hook("PostToolUse", "c"));
    observations.ingest(hook("PreToolUse", "c"));
    observations.ingest(hook("PreToolUse", "c", "different-session"));
    await attention.pump();
    expect(deliver).toHaveBeenCalledTimes(2);
    const rows = f.gateway.store.database.prepare("SELECT state,COUNT(*) AS count FROM agent_attention_requests GROUP BY state").all();
    expect(rows).toEqual(expect.arrayContaining([{ state: "ended", count: 2 }, { state: "observed", count: 2 }]));
    expect(JSON.stringify(deliver.mock.calls)).not.toContain("private");
  });
  it("recovers legacy pending intents once and never replays uncertain deliveries", async () => {
    const f = await r6Gateway(); fixtures.push(f);
    const db = f.gateway.store.database;
    const pending = hook("PreToolUse", "legacy-pending");
    const uncertain = hook("PreToolUse", "legacy-uncertain");
    for (const [o, state] of [[pending, "pending"], [uncertain, "sending"]] as const) {
      db.prepare("INSERT INTO attention_intents(transition_key,observation_json,delivery_state) VALUES (?,?,?)")
        .run(o.observation_id, JSON.stringify(o), state);
    }
    const deliver = vi.fn(async () => {});
    const attention = new AgentAttention(f.gateway.store, f.gateway.activities, deliver);
    attention.recoverLegacy(); await attention.pump();
    attention.recoverLegacy(); await attention.pump();
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(attention.activityFor(pending.observation_id)).not.toBeNull();
    expect(attention.activityFor(uncertain.observation_id)).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM attention_intents").get()).toEqual({ n: 2 });
  });
  it("legacy recovery respects ended requests and does not duplicate a later native hook", async () => {
    const f = await r6Gateway(); fixtures.push(f);
    const deliver = vi.fn(async () => {});
    const attention = new AgentAttention(f.gateway.store, f.gateway.activities, deliver);
    const observations = new SourceObservations(f.gateway.store, f.gateway.authorization);
    observations.setAcceptHook(event => attention.accept(event));
    observations.ingest(hook("PostToolUse", "legacy-ended"));
    for (const id of ["legacy-ended", "legacy-open"]) {
      const o = hook("PreToolUse", id);
      f.gateway.store.database.prepare("INSERT INTO attention_intents(transition_key,observation_json,delivery_state) VALUES (?,?,'pending')")
        .run(o.observation_id, JSON.stringify(o));
    }
    attention.recoverLegacy();
    observations.ingest(hook("PreToolUse", "legacy-open"));
    await attention.pump();
    expect(deliver).toHaveBeenCalledTimes(1);
  });
  it("storage failure in the timer worker is contained and remains retryable", async () => {
    const f = await r6Gateway(); fixtures.push(f);
    const failure = vi.fn();
    const attention = new AgentAttention(f.gateway.store, f.gateway.activities, async () => {}, failure);
    const prepare = vi.spyOn(f.gateway.store.database, "prepare").mockImplementationOnce(() => { throw new Error("database busy"); });
    await expect(attention.pump()).resolves.toBeUndefined();
    expect(failure).toHaveBeenCalledOnce();
    prepare.mockRestore();
    await expect(attention.pump()).resolves.toBeUndefined();
  });
  it("rolls back observation and intent together; recovers after commit and retries one Activity", async () => {
    const f = await r6Gateway(); fixtures.push(f);
    const deliver = vi.fn(async (): Promise<void> => { throw new Error("offline"); });
    let attention = new AgentAttention(f.gateway.store, f.gateway.activities, deliver);
    const observations = new SourceObservations(f.gateway.store, f.gateway.authorization);
    observations.setAcceptHook((event) => { attention.accept(event); throw new Error("crash before commit"); });
    const o = hook("PreToolUse", "a");
    expect(() => observations.ingest(o)).toThrow("crash before commit");
    expect(f.gateway.store.database.prepare("SELECT COUNT(*) AS n FROM source_observations").get()).toEqual({ n: 0 });
    expect(f.gateway.store.database.prepare("SELECT COUNT(*) AS n FROM agent_attention_outbox").get()).toEqual({ n: 0 });
    observations.setAcceptHook((event) => attention.accept(event));
    observations.ingest(o); // Simulate process loss after commit, before worker publication.
    attention = new AgentAttention(f.gateway.store, f.gateway.activities, deliver);
    await attention.pump();
    expect(deliver).toHaveBeenCalledTimes(1);
    const first = attention.activityFor(o.observation_id);
    expect(first).not.toBeNull();
    deliver.mockImplementation(async () => {});
    await attention.pump();
    observations.ingest(o);
    await attention.pump();
    expect(deliver).toHaveBeenCalledTimes(2);
    expect(attention.activityFor(o.observation_id)).toEqual(first);
    const items = await (await f.request("/v1/owner/activities?status=all", owner)).json() as { activities: unknown[] };
    expect(items.activities).toHaveLength(1);
  });
});
