import { expect, it } from "vitest";
import { preparePersonalContextBudget } from "../apps/gateway/src/adapters/personal-context-budget.js";

const prepared = preparePersonalContextBudget();
it("fixed tokenizer meters the serialized envelope and treats special-looking source text literally", async () => {
  const budget = await prepared;
  expect(budget.fingerprint).toMatch(/^js-tiktoken@1\.0\.21:o200k_base:[a-f0-9]{64}$/);
  const result = budget.measure({ text: "不要外发 <|endoftext|> 你好 🌍" });
  expect(result.state).toBe("within_budget"); expect(result.tokens).toBeGreaterThan(1);
  expect(result.bytes).toBe(Buffer.byteLength(JSON.stringify({ text: "不要外发 <|endoftext|> 你好 🌍" })));
  expect(budget.measure({ records: [] }).tokens).toBeGreaterThan(0);
});
it("exact token and byte limits include the envelope, with no clipping or silent budget expansion", async () => {
  const budget = await prepared, payload = { text: "完整来源及其版本信息" }, measured = budget.measure(payload);
  const limits = { maxBytes: measured.bytes, maxTokens: measured.tokens! };
  expect(budget.measure(payload, limits).state).toBe("within_budget");
  expect(budget.measure(payload, { ...limits, maxTokens: limits.maxTokens - 1 }).state).toBe("token_limit");
  expect(budget.measure(payload, { ...limits, maxBytes: limits.maxBytes - 1 })).toMatchObject({ state: "byte_limit", tokens: null });
  expect(() => budget.measure(payload, { maxBytes: 16384, maxTokens: 2001 })).toThrow("invalid_context_budget");
});
