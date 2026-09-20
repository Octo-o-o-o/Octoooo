import { describe, it, expect } from "vitest";
import { r6Gateway, source, owner } from "./helpers/r6-gateway.js";
describe("Aindle trusted input", () => {
  it("requires source auth, preserves value/time, cannot spoof observer priority", async () => {
    const env = await r6Gateway();
    const fact = { provider: "codex", account: "fixture", window: "5h", metric: "used_percent", observed_at: new Date().toISOString(), value: 132, resets_at: null, window_minutes: 300 };
    try {
      expect((await env.request("/v2/aindle/usage", owner, "POST", fact)).status).toBe(401);
      expect((await env.request("/v2/aindle/usage", source, "POST", { ...fact, observer: "provider-api" })).status).toBe(400);
      expect((await env.request("/v2/aindle/usage", source, "POST", fact)).status).toBe(200);
      const response = await env.request("/v2/owner/usage", owner);
      const body = await response.json() as { facts: Array<{ value: number; observed_at: string; observer: string }> };
      expect(body.facts).toHaveLength(1); expect(body.facts[0]).toMatchObject({ value: 132, observed_at: fact.observed_at, observer: "aindle-snapshot" });
      expect((await env.request("/v2/aindle/usage", source, "POST", { ...fact, value: -1 })).status).toBe(400);
    } finally { await env.close(); }
  });
  it("accepts token and amount metrics with currency rules, percent must not carry currency", async () => {
    const env = await r6Gateway();
    const base = { provider: "codex", account: "fixture", window: "5h", observed_at: new Date().toISOString(), resets_at: null, window_minutes: 300 };
    try {
      expect((await env.request("/v2/aindle/usage", source, "POST", { ...base, metric: "used_tokens", value: 15300 })).status).toBe(200);
      expect((await env.request("/v2/aindle/usage", source, "POST", { ...base, metric: "spent_amount", value: 3.5, currency: "USD" })).status).toBe(200);
      expect((await env.request("/v2/aindle/usage", source, "POST", { ...base, metric: "balance_amount", value: 9.9, currency: "CNY" })).status).toBe(200);
      expect((await env.request("/v2/aindle/usage", source, "POST", { ...base, metric: "spent_amount", value: 3.5 })).status).toBe(400);
      expect((await env.request("/v2/aindle/usage", source, "POST", { ...base, metric: "used_percent", value: 42, currency: "USD" })).status).toBe(400);
      expect((await env.request("/v2/aindle/usage", source, "POST", { ...base, metric: "used_tokens", value: 1.5 })).status).toBe(400);
      const body = await (await env.request("/v2/owner/usage", owner)).json() as { facts: Array<{ metric: string; currency: string | null }> };
      expect(new Set(body.facts.map((item) => item.metric))).toEqual(new Set(["used_tokens", "spent_amount", "balance_amount"]));
      expect(body.facts.find((item) => item.metric === "balance_amount")?.currency).toBe("CNY");
    } finally { await env.close(); }
  });
});
