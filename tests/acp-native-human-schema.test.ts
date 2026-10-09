import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Ajv2020 } from "ajv/dist/2020.js";
import { expect, test } from "vitest";
const schema = JSON.parse(readFileSync("protocol/docs/contracts/owner/personal-human-request.schema.json", "utf8"));
const validate = new Ajv2020({ strict: true }).compile(schema.properties.native);
test("UPGRADE.T06.906 ACP response schema binds method to protocol and preserves absent legacy Codex discriminator", () => {
  const common = { instanceEpoch: randomUUID(), requestId: 1, revision: 1 };
  const body = { ref: { ...common, threadId: "thread", turnId: "turn", itemId: "item" }, method: "item/commandExecution/requestApproval", params: {}, item: null, contextComplete: false, state: "pending", outcome: "unknown", sequence: 1, observedAt: 100 };
  expect(validate(body), JSON.stringify(validate.errors)).toBe(true);
  const acp = { ...body, ref: { ...common, protocol: "acp-v1", sessionId: "session", toolCallId: "tool", local: { invocationId: randomUUID(), requestOrdinal: 1 } }, method: "session/request_permission" };
  expect(validate(acp), JSON.stringify(validate.errors)).toBe(true);
  expect(validate({ ...acp, ref: { ...acp.ref, turnId: "invented" } })).toBe(false);
  expect(validate({ ...acp, method: body.method })).toBe(false);
  expect(validate({ ...body, method: acp.method })).toBe(false);
});
