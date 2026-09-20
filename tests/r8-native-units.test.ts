import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Execute the production ArkTS formatter as TypeScript; this is not a native UI gate.
const model = resolve("surfaces/mobile/harmonyos/entry/src/main/ets/model/SyncCache.ets");
const compiled = ts.transpileModule(readFileSync(model, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exports: Record<string, unknown> = {};
new Function("exports", compiled)(exports);
const label = exports.usageLabel as (item: { value: Record<string, unknown> }) => string;

describe("r8 real native formatters", () => {
  it.each([
    ["used_percent", 132, null, "已用 132%"],
    ["used_tokens", 15300, null, "已用 15300 tokens"],
    ["spent_amount", 3.25, "USD", "已花费 USD 3.25"],
    ["balance_amount", 0, "CNY", "余额 CNY 0"],
    ["spent_amount", 0.001, "USD", "已花费 USD 0.001"],
    ["used_tokens", 1.5, null, "未知"],
    ["spent_amount", 3, null, "未知"],
    ["spent_amount", 3, "usd", "未知"],
    ["balance_amount", null, "CNY", "未知"],
    ["future_metric", 3, null, "未知"],
  ])("Harmony formats %s %s %s", (metric, value, currency, expected) => {
    expect(label({ value: { metric, value, currency } })).toBe(expected);
  });
  it("GT3 carries a unit label and never sends a token/amount as a legacy percentage", async () => {
    const protocolSource = readFileSync(resolve(model, "../GT3Protocol.ets"), "utf8");
    const result: Record<string, unknown> = {};
    new Function("exports", "require", ts.transpileModule(protocolSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(result, () => exports);
    const Protocol = result.GT3Protocol as new () => {
      update(state: unknown): void;
      headline(): Array<{ value: number | null; usage_label: string }>;
      notice(): string[];
    };
    const protocol = new Protocol();
    protocol.update({ connected: true, items: [{ kind: "usage", id: "u", value: { metric: "spent_amount", currency: "USD", value: 3.25 } }] });
    const row = protocol.headline()[0]!;
    expect(row.value).toBeNull(); expect(row.usage_label).toBe("已花费 USD 3.25");
    expect(protocol.notice()[1]).toContain("USD 3.25"); expect(protocol.notice()[1]).not.toContain("%");
    const page = (await import(pathToFileURL(resolve("surfaces/HuaWei_GT3/watch/entry/src/main/js/MainAbility/pages/bridge/index.js")).href)).default;
    const state = { rows: [row], detail: "" };
    page.open.call(state, 0);
    expect(state.detail).toContain("USD 3.25"); expect(state.detail).not.toContain("%");
  });
});
