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
});
