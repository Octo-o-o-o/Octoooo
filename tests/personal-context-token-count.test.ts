import { expect, it } from "vitest";
import { Tiktoken } from "js-tiktoken/lite";
import ranks from "js-tiktoken/ranks/o200k_base";
import { createExactTokenCounter } from "../apps/gateway/src/adapters/personal-context-token-count.js";

it("count-only heap BPE matches the pinned ordinary-text encoder exactly", () => {
  const reference = new Tiktoken(ranks), count = createExactTokenCounter(ranks);
  const cases = ["", "\n\r\t ", "<|endoftext|><|fim_prefix|>", "v1.4.20 DEC-0054 不允许外发，张 R/C", "😀e\u0301界\u0000", "https://local.invalid/a/b?x=123456789", ".-_{}[]:".repeat(200), "中文长句不要外发保留否定完整正文".repeat(150)];
  let seed = 74291;
  for (let i = 0; i < 100; i++) {
    let value = "";
    for (let j = 0; j < 150; j++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; value += String.fromCharCode(32 + seed % 20000); }
    cases.push(JSON.stringify({ revision: i, text: value, values: ["不", i % 3] }));
  }
  for (const text of cases) expect(count(text)).toBe(reference.encode(text, [], []).length);
});
it("repeated and interleaved counts retain no private text or prior result dependency", () => {
  const reference = new Tiktoken(ranks), count = createExactTokenCounter(ranks);
  const a = " abcabc abcabc 没有授权不外发 ".repeat(80), b = "改版本与空白 v1.4.2\n".repeat(60);
  for (const text of [a, b, a, "", b]) expect(count(text)).toBe(reference.encode(text, [], []).length);
});
