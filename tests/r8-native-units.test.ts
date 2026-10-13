import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

// The watch storage API is supplied by the device, not the Node test host.
vi.mock("@system.storage", () => ({ default: { get: vi.fn(), set: vi.fn() } }));

// Execute the production ArkTS formatter as TypeScript; this is not a native UI gate.
const model = resolve("surfaces/mobile/harmonyos/entry/src/main/ets/model/SyncCache.ets");
const compiled = ts.transpileModule(readFileSync(model, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const exports: Record<string, unknown> = {};
new Function("exports", compiled)(exports);
const label = exports.usageLabel as (item: { value: Record<string, unknown> }) => string;

describe("native usage unit labels", () => {
  it.each([
    ["used_percent", 132, "已用 132%"],
    ["token_count", 15300, "1.5 万 token"],
    ["token_count", 36, "36 token"],
    ["future_metric", 3, "未知"],
    ["used_percent", null, "未知"],
  ])("Harmony formats %s %s", (metric, value, expected) => {
    expect(label({ value: { metric, value } })).toBe(expected);
  });
  it("GT3 keeps token counts out of the legacy percent field", async () => {
    const protocolSource = readFileSync(resolve(model, "../GT3Protocol.ets"), "utf8");
    const result: Record<string, unknown> = {};
    new Function("exports", "require", ts.transpileModule(protocolSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(result, () => exports);
    const Protocol = result.GT3Protocol as new () => {
      update(state: unknown): void;
      headline(): Array<{ value: number | null; usage_label: string }>;
      notice(): string[];
    };
    const protocol = new Protocol();
    protocol.update({ connected: true, items: [{ kind: "usage", id: "u", value: { metric: "token_count", value: 15300 } }] });
    const row = protocol.headline()[0]!;
    expect(row.value).toBeNull();
    expect(row.usage_label).toBe("1.5 万 token");
    expect(protocol.notice()[1]).toContain("1.5 万 token");
    expect(protocol.notice()[1]).not.toContain("%");
    const page = (await import(pathToFileURL(resolve("surfaces/HuaWei_GT3/watch/entry/src/main/js/MainAbility/pages/bridge/index.js")).href)).default;
    const state = { rows: [row], detail: "" };
    page.open.call(state, 0);
    expect(state.detail).toContain("1.5 万 token");
    expect(state.detail).not.toContain("%");
  });
});
