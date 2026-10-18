import { createHash } from "node:crypto";
import { createExactTokenCounter } from "./personal-context-token-count.js";

export const personalContextLimits = Object.freeze({ maxBytes: 16384, maxTokens: 2000 });
export interface PersonalContextBudget {
  readonly fingerprint: string;
  measure(payload: unknown, limits?: { maxBytes: number; maxTokens: number }): {
    state: "within_budget" | "byte_limit" | "token_limit"; bytes: number; tokens: number | null;
  };
}

/** Prepare public tokenizer assets outside authority transactions. No text is cached,
 * fetched or sent anywhere. An off capability need not load the ranks or encoder. */
export async function preparePersonalContextBudget(): Promise<PersonalContextBudget> {
  const { default: ranks } = await import("js-tiktoken/ranks/o200k_base");
  const count = createExactTokenCounter(ranks);
  const fingerprint = `js-tiktoken@1.0.21:o200k_base:${createHash("sha256").update(JSON.stringify(ranks)).digest("hex")}`;
  return Object.freeze({ fingerprint, measure(payload: unknown, limits: { maxBytes: number; maxTokens: number } = personalContextLimits) {
    if (!Number.isSafeInteger(limits.maxBytes) || limits.maxBytes < 1 || limits.maxBytes > personalContextLimits.maxBytes ||
      !Number.isSafeInteger(limits.maxTokens) || limits.maxTokens < 1 || limits.maxTokens > personalContextLimits.maxTokens)
      throw new Error("invalid_context_budget");
    const json = JSON.stringify(payload);
    if (typeof json !== "string") throw new Error("invalid_context_payload");
    const bytes = Buffer.byteLength(json, "utf8");
    if (bytes > limits.maxBytes) return { state: "byte_limit" as const, bytes, tokens: null };
    // User text resembling special tokens remains ordinary text. Count the complete
    // serialized envelope, including record/version refs and mandatory Case rules.
    const tokens = count(json);
    return { state: tokens > limits.maxTokens ? "token_limit" as const : "within_budget" as const, bytes, tokens };
  } });
}
