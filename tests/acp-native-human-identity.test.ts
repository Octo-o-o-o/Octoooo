import { expect, test } from "vitest";
import { nativeHumanSourceIdentity, assertNativeHumanCanonical } from "../apps/gateway/src/modules/shared/native-human-identity.js";
test("UPGRADE.T06.903 legacy Codex canonical bytes stay identical and ACP cannot collide or invent a turn", () => {
  const ref = { instanceEpoch: "epoch", requestId: 1, threadId: "thread", turnId: "turn", itemId: "item", revision: 1 };
  const old = '["human-native-v1","registered","epoch","number",1,"thread","turn","item"]';
  expect(JSON.stringify(nativeHumanSourceIdentity("registered", ref))).toBe(old);
  expect(JSON.stringify(nativeHumanSourceIdentity("registered", { ...ref, protocol: "codex-app-server" }))).toBe(old);
  assertNativeHumanCanonical("registered", old);
  const acp = { protocol: "acp-v1", instanceEpoch: "epoch", requestId: 1, sessionId: "thread", toolCallId: "item", revision: 1, local: { invocationId: "durable-dispatch", requestOrdinal: 1 } };
  const canonical = JSON.stringify(nativeHumanSourceIdentity("registered", acp));
  expect(canonical).not.toBe(old);
  assertNativeHumanCanonical("registered", canonical);
  expect(() => nativeHumanSourceIdentity("registered", { ...acp, turnId: "fake" })).toThrow();
  expect(JSON.stringify(nativeHumanSourceIdentity("registered", { ...acp, requestId: "1" }))).not.toBe(canonical);
  expect(() => assertNativeHumanCanonical("other-registration", canonical)).toThrow();
});
