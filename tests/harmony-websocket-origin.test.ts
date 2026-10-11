import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { originAllowed, webSocketOriginAllowed } from "../apps/gateway/src/gateway/origin.js";

function request(headers: Record<string, string | string[]> = {}, encrypted = false): IncomingMessage {
  return { method: "GET", url: "/ws?consumption=1", socket: { encrypted }, headers: {
    host: "127.0.0.1:19341", origin: "http://127.0.0.1", upgrade: "websocket",
    "x-anyvia-harmony-origin": "http://127.0.0.1:19341", ...headers,
  } } as IncomingMessage;
}

describe("Harmony native WebSocket origin compatibility", () => {
  it("accepts only the native port omission while preserving HTTP origin policy", () => {
    const native = request();
    expect(webSocketOriginAllowed(native, [])).toBe(true);
    expect(originAllowed(native, [])).toBe(false);
    expect(webSocketOriginAllowed(request({ host: "home.example:9443", origin: "https://home.example", "x-anyvia-harmony-origin": "https://home.example:9443" }, true), [])).toBe(true);
  });
  it("accepts an explicitly configured TLS proxy origin, never an untrusted forwarded origin", () => {
    const proxied = request({host:"127.0.0.1:8788",origin:"https://home.example","x-anyvia-harmony-origin":"https://home.example:10000"});
    expect(webSocketOriginAllowed(proxied, [])).toBe(false);
    expect(webSocketOriginAllowed(proxied, ["https://home.example:10000"])).toBe(true);
    expect(originAllowed(proxied, ["https://home.example:10000"])).toBe(false);
    expect(webSocketOriginAllowed(proxied, ["https://home.example:10001"])).toBe(false);
    expect(webSocketOriginAllowed(request({...proxied.headers,"sec-fetch-site":"same-origin"} as Record<string,string>), ["https://home.example:10000"])).toBe(false);
  });
  it.each([
    { "x-anyvia-harmony-origin": "" },
    { "x-anyvia-harmony-origin": "http://127.0.0.1:1234" },
    { "x-anyvia-harmony-origin": ["http://127.0.0.1:19341", "http://127.0.0.1:19341"] },
    { origin: "http://evil.example" },
    { origin: "http://127.0.0.1:1234" },
    { origin: "http://127.0.0.1, http://127.0.0.1:19341" },
    { origin: "https://127.0.0.1" },
    { "sec-fetch-mode": "websocket" },
    { "sec-fetch-site": "cross-site" },
    { upgrade: "h2c" },
  ])("rejects malformed or browser handshakes: %j", headers => {
    expect(webSocketOriginAllowed(request(headers), [])).toBe(false);
  });
  it("does not extend compatibility to HTTP or other paths", () => {
    for (const change of [{ method: "POST" }, { url: "/owner" }]) {
      expect(webSocketOriginAllowed(Object.assign(request(), change), [])).toBe(false);
    }
  });
});
