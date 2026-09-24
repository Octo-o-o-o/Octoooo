import { describe, expect, it } from "vitest";
import { sourceInstanceKey } from "../src/source-observations.js";
import { composeSurfaceReadGrant } from "../src/surface-read-grant.js";
import { usageKey } from "../src/usage-facts.js";

describe("composeSurfaceReadGrant", () => {
  it("uses identity and usage keys plus activity sources, not leftover activity ids", () => {
    const identity = { source_id: "cursor", instance_id: "default", host_id: "mac" };
    const fact = { provider: "claude", account: "alice", window: "secondary", metric: "used_percent" as const };
    const grant = composeSurfaceReadGrant({
      identities: [identity],
      observations: [identity],
      usageFacts: [fact],
      sourceIds: ["webhook", "webhook", "native-fixture"],
    });
    expect(grant).toEqual({
      source_ids: ["native-fixture", "webhook"],
      activity_ids: [],
      source_keys: [sourceInstanceKey(identity), usageKey(fact)].sort(),
      include_history: true,
      all_capabilities: false,
    });
  });

  it("prefers identity keys when the combined list would exceed 128", () => {
    const identityKeys = Array.from({ length: 80 }, (_, index) => index.toString(16).padStart(64, "0"));
    const usageKeys = Array.from({ length: 80 }, (_, index) => (index + 80).toString(16).padStart(64, "0"));
    const grant = composeSurfaceReadGrant({ identityKeys, usageKeys });
    expect(grant.source_keys).toHaveLength(128);
    expect(identityKeys.every((key) => grant.source_keys.includes(key))).toBe(true);
    expect(grant.source_keys.filter((key) => usageKeys.includes(key))).toHaveLength(48);
  });
});
