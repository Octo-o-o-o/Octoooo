import { describe, expect, it } from "vitest";
import { openCodeConnector } from "../examples/connector-host/opencode.mjs";
const options = { endpoint: "http://127.0.0.1:4096", password: "test-only", directory: "/work", instance: "owned", revision: "1", version: "1.18.33", target: { host: "local", instance: "owned", target: "/work" }, model: { providerID: "test", modelID: "free" } };
function fixture(extra: (url: URL, init?: RequestInit) => Response | undefined = () => undefined) {
  const calls: string[] = [];
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input)); calls.push(`${init?.method} ${url.pathname}`);
    const custom = extra(url, init); if (custom) return custom;
    if (url.pathname === "/global/health") return Response.json({ healthy: true, version: "1.18.33" });
    if (url.pathname === "/path") return Response.json({ directory: "/work" });
    if (url.pathname === "/session/ses_owned") return Response.json({ id: "ses_owned", directory: "/work", metadata: { anyviaConnector: "owned:1" } });
    if (url.pathname === "/session/status") return Response.json({});
    if (url.pathname.endsWith("/message")) return Response.json([{ info: { id: "msg_user", sessionID: "ses_owned", role: "user" }, parts: [] }]);
    if (url.pathname.endsWith("/prompt_async")) return new Response(null, { status: 204 });
    throw new Error("Unexpected call");
  };
  return { calls, connector: openCodeConnector({ ...options, fetch: fetcher as typeof fetch }) };
}
describe("OpenCode owned control", () => {
  it("preserves unknown until native terminal evidence and does not invent sandbox", async () => {
    const { connector } = fixture(); const session = await connector.handlers.inspect!("ses_owned");
    expect(session.turns[0]?.status).toBe("unknown"); expect(session.policy?.filesystem).toBe("unknown");
    expect(connector.capabilities).not.toContain("steer"); connector.close();
  });
  it("rejects an upgraded server before any session mutation", async () => {
    const { connector, calls } = fixture(url => url.pathname === "/global/health" ? Response.json({ healthy: true, version: "changed" }) : undefined);
    await expect(connector.handlers.create!()).rejects.toThrow();
    expect(calls.some(call => call.startsWith("POST"))).toBe(false); connector.close();
  });
  it("rejects a foreign session before sending input", async () => {
    const { connector, calls } = fixture(url => url.pathname === "/session/ses_owned" ? Response.json({ id: "ses_owned", directory: "/other" }) : undefined);
    await expect(connector.handlers.append!("ses_owned", "hello")).rejects.toThrow();
    expect(calls.some(x => x.includes("prompt_async"))).toBe(false); connector.close();
  });
  it("does not resend ambiguous append and does not claim missing bounded history absent", async () => {
    const { connector, calls } = fixture(url => url.pathname.endsWith("prompt_async") ? new Response(null, { status: 504 }) : undefined);
    await expect(connector.handlers.append!("ses_owned", "hello")).rejects.toThrow("unconfirmed");
    expect(calls.filter(x => x.includes("prompt_async"))).toHaveLength(1);
    await expect(connector.handlers.lookupTurn!("ses_owned", "msg_old")).rejects.toThrow("remains unknown"); connector.close();
  });
  it("distinguishes native acceptance from completion and fences close", async () => {
    const { connector } = fixture(); const receipt = await connector.handlers.append!("ses_owned", "hello");
    expect(receipt.kind).toBe("accepted"); expect(receipt.turn.session.id).toBe("ses_owned");
    connector.close(); await expect(connector.handlers.inspect!("ses_owned")).rejects.toThrow();
  });
});
