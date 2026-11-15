import { afterEach, expect, it, vi } from "vitest";
import { compatibleHookObservation } from "../src/adapters/compatible-hooks.js";
import { opencodeAttentionObservation } from "../src/adapters/opencode-attention.js";
import { AgentAttention } from "../src/agent-attention.js";
import { SourceObservations } from "../src/source-observations.js";
import { attentionCapabilities } from "../src/attention-capabilities.js";
import { r6Gateway } from "./helpers/r6-gateway.js";
const fixtures: Awaited<ReturnType<typeof r6Gateway>>[] = [];
afterEach(async () => { for (const f of fixtures.splice(0)) await f.close(); });
const identity = { source_id: "claude-code", instance_id: "test", host_id: "host" };
const hook = (event: string, id = "a", at = new Date().toISOString()) => compatibleHookObservation(identity,
  { session_id: "s", hook_event_name: event, tool_name: "AskUserQuestion", tool_use_id: id }, at, crypto.randomUUID());
it.each(["claude-code", "kimi", "glm", "codebuddy", "qoder", "qwen"])("captures %s questions and excludes payload", (source) => {
  const input = { session_id: "s", hook_event_name: "PreToolUse", tool_name: source === "qwen" ? "ask_user_question" : "AskUserQuestion", tool_use_id: "x", tool_input: { secret: "PRIVATE" } };
  const o = compatibleHookObservation({ ...identity, source_id: source }, input, new Date().toISOString(), "e");
  expect(o.attention).toEqual({ kind: "question", phase: "observed", tool_use_id: "x" });
  expect(JSON.stringify(o)).not.toContain("PRIVATE");
  expect(() => compatibleHookObservation({ ...identity, source_id: source }, { ...input, hook_event_name: "Notification", notification_type: "auth_success" }, new Date().toISOString(), "e")).toThrow();
});
it("tracks parallel OpenCode permission and question with the same vendor ID independently", async () => {
  const f = await r6Gateway(); fixtures.push(f);
  const deliver = vi.fn(async () => {});
  const a = new AgentAttention(f.gateway.store, f.gateway.activities, deliver);
  const obs = new SourceObservations(f.gateway.store, f.gateway.authorization);
  obs.setAcceptHook(e => a.accept(e));
  for (const type of ["permission.asked", "question.asked", "question.replied"]) obs.ingest(opencodeAttentionObservation({ ...identity, source_id: "opencode" }, { type, properties: { id: "x", requestID: "x", sessionID: "s", answers: ["PRIVATE"] } }, new Date().toISOString(), crypto.randomUUID()));
  await a.pump();
  expect(deliver).toHaveBeenCalledOnce();
  expect(JSON.stringify(deliver.mock.calls)).not.toContain("PRIVATE");
});
it("keeps another pending question visible and suppresses queued requests that end during delivery", async () => {
  const f = await r6Gateway(); fixtures.push(f);
  const obs = new SourceObservations(f.gateway.store, f.gateway.authorization);
  const deliver = vi.fn(async () => { obs.ingest(hook("PostToolUse", "b")); });
  const a = new AgentAttention(f.gateway.store, f.gateway.activities, deliver);
  obs.setAcceptHook(e => a.accept(e));
  obs.ingest(hook("PreToolUse", "a")); obs.ingest(hook("PreToolUse", "b"));
  obs.ingest(hook("PostToolUse", "c"));
  expect(obs.list()[0]?.status).toBe("needs_attention");
  await a.pump();
  expect(deliver).toHaveBeenCalledOnce();
  obs.ingest(hook("SessionEnd"));
  expect(f.gateway.store.database.prepare("SELECT COUNT(*) AS n FROM agent_attention_requests WHERE state='observed'").get()).toEqual({ n: 0 });
});
it("does not revive a delayed pre-event after session end or failed question", async () => {
  const f = await r6Gateway(); fixtures.push(f);
  const deliver = vi.fn(async () => {});
  const a = new AgentAttention(f.gateway.store, f.gateway.activities, deliver);
  const obs = new SourceObservations(f.gateway.store, f.gateway.authorization);
  obs.setAcceptHook(e => a.accept(e));
  obs.ingest(hook("PostToolUseFailure", "failed")); obs.ingest(hook("PreToolUse", "failed"));
  obs.ingest(hook("SessionEnd")); obs.ingest(hook("PreToolUse", "late", new Date(Date.now()-1000).toISOString()));
  await a.pump(); expect(deliver).not.toHaveBeenCalled();
  expect(obs.list().every(o => o.status !== "needs_attention")).toBe(true);
});
it("reports every scanner source without claiming deployment or remote control", () => {
  expect(new Set(attentionCapabilities.map(x => x.source)).size).toBe(14);
  expect(attentionCapabilities.some(x => x.source === "antigravity" && x.adapter === "antigravity-hook")).toBe(true);
  expect(attentionCapabilities.every(x => !x.native_verified && !x.remote_reply && x.installed === "unknown")).toBe(true);
});
