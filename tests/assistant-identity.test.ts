import { describe, expect, it } from "vitest";
import { assistantIdentityStillValid } from "../src/assistant-identity.js";

describe("assistantIdentityStillValid", () => {
  const current = { token_hash: "abc", revoked_at: null, scopes: ["activity:view"] };

  it("ready、token 一致、未撤销、授权有效且仍有 activity:view 才通过", () => {
    expect(assistantIdentityStillValid({
      ready: true, current, expectedTokenHash: "abc", authorizationActive: true,
    })).toBe(true);
  });

  it("网关未就绪、撤销、换绑、授权失效或收缩 scope 都拒绝", () => {
    expect(assistantIdentityStillValid({
      ready: false, current, expectedTokenHash: "abc", authorizationActive: true,
    })).toBe(false);
    expect(assistantIdentityStillValid({
      ready: true, current: null, expectedTokenHash: "abc", authorizationActive: true,
    })).toBe(false);
    expect(assistantIdentityStillValid({
      ready: true, current: { ...current, revoked_at: "2026-09-16T00:00:00Z" }, expectedTokenHash: "abc", authorizationActive: true,
    })).toBe(false);
    expect(assistantIdentityStillValid({
      ready: true, current, expectedTokenHash: "other", authorizationActive: true,
    })).toBe(false);
    expect(assistantIdentityStillValid({
      ready: true, current, expectedTokenHash: "abc", authorizationActive: false,
    })).toBe(false);
    expect(assistantIdentityStillValid({
      ready: true, current: { ...current, scopes: ["quota:view"] }, expectedTokenHash: "abc", authorizationActive: true,
    })).toBe(false);
  });

  it("turns 写回允许 activity:view 或 quota:view", () => {
    expect(assistantIdentityStillValid({
      ready: true,
      current: { token_hash: "abc", revoked_at: null, scopes: ["quota:view"] },
      expectedTokenHash: "abc",
      authorizationActive: true,
      requiredScopes: ["activity:view", "quota:view"],
    })).toBe(true);
    expect(assistantIdentityStillValid({
      ready: true, current, expectedTokenHash: "abc", authorizationActive: true,
      requiredScopes: ["activity:view", "quota:view"],
    })).toBe(true);
    expect(assistantIdentityStillValid({
      ready: true,
      current: { token_hash: "abc", revoked_at: null, scopes: ["reply:create"] },
      expectedTokenHash: "abc",
      authorizationActive: true,
      requiredScopes: ["activity:view", "quota:view"],
    })).toBe(false);
  });
});
