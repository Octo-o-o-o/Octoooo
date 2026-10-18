import { expect, it } from "vitest";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { assertProbeAccounting, compileProbePack, prepareProbeCompiler } from "../scripts/memory-retrieval-budget-probe.js";

const doc = (id: string, text: string) => ({ id, text, semanticKey: id, updatedAt: 1 });
it("offline replay uses the actual encrypted ledger/compiler with full fields and original accounting", async () => {
  const result = await compileProbePack([doc("short", "必须保留完整字段、否定和末尾。")], { hardConstraints: ["仅本地评测"] });
  expect(result).toMatchObject({ state: "compiled", selected: ["short"], omitted: [], fullFieldsVerified: true,
    accountingVerified: true, memoryOnlyVerified: true, tokenBudgetVerified: true });
  expect(result.bytes).toBeGreaterThan(result.mandatoryBytes);
});
it("full optional text is omitted when tokens, rather than bytes, exhaust the shared envelope budget", async () => {
  const result = await compileProbePack([doc("dense", "界".repeat(2500)), doc("short", "短资料")]);
  expect(result).toMatchObject({ state: "compiled", selected: ["short"], omitted: ["dense"], omissionReasons: { dense: "token_limit" } });
  expect(result.tokens).toBeLessThanOrEqual(2000);
  await expect(compileProbePack([], { maxTokens: 2001 })).rejects.toThrow("invalid_budget");
});
it("actual envelope overhead can omit a source that the old diagnostic envelope would admit", async () => {
  const result = await compileProbePack([doc("long", "x".repeat(16200)), doc("short", "短资料")]);
  expect(result).toMatchObject({ state: "compiled", selected: ["short"], omitted: ["long"] });
  expect(result.bytes).toBeLessThanOrEqual(16384);
});
it("mandatory rules cannot be silently omitted to fit optional sources", async () => {
  const empty = await compileProbePack([]), maxBytes = empty.mandatoryBytes + 100;
  expect(await compileProbePack([], { maxBytes })).toMatchObject({ state: "compiled" });
  const rules = ["规则".repeat(100)];
  const result = await compileProbePack([doc("short", "可选资料")], { maxBytes, hardConstraints: rules });
  expect(result).toMatchObject({ state: "mandatory_budget_rejected", selected: [], omitted: ["short"], bytes: null });
  expect(result.mandatoryBytes).toBeGreaterThan(maxBytes);
  const complete = await compileProbePack([], { hardConstraints: rules });
  expect(complete).toMatchObject({ state: "compiled", fullFieldsVerified: true });
  expect(complete.mandatoryBytes - empty.mandatoryBytes).toBeGreaterThanOrEqual(Buffer.byteLength(rules[0]!));
});
it("paired modes reuse actual Case and source identities at exact token boundaries", async () => {
  const compiler = await prepareProbeCompiler([doc("a", "完整来源一。"), doc("b", "完整来源二。")]);
  try {
    const initial = compiler.compile(["a", "b"]);
    if (initial.state !== "compiled") throw new Error("unexpected_fixture_rejection");
    const first = compiler.compile(["a", "b"], { maxTokens: initial.tokens! });
    const second = compiler.compile(["b", "a"], { maxTokens: initial.tokens! });
    expect(first).toMatchObject({ selected: ["a", "b"], tokens: initial.tokens, bytes: initial.bytes, fixtureBinding: compiler.fixtureBinding });
    expect(second).toMatchObject({ selected: ["b", "a"], tokens: initial.tokens, bytes: initial.bytes, fixtureBinding: compiler.fixtureBinding });
    expect(() => compiler.compile(["unknown"])).toThrow("unsupported_selection");
  } finally { compiler.close(); }
  expect(() => compiler.compile([])).toThrow("compiler_fixture_closed");
});
it("empty candidate lists still measure complete rule/envelope bytes; budgets and source caps are enforced", async () => {
  expect(await compileProbePack([])).toMatchObject({ state: "compiled", selected: [], omitted: [], fullFieldsVerified: true });
  await expect(compileProbePack([], { maxBytes: 16385 })).rejects.toThrow("invalid_budget");
  await expect(compileProbePack([doc("huge", "x".repeat(65537))])).rejects.toThrow("unsupported_corpus");
});
it("phantom recipient byte consumption and processor reservations fail even when encrypted and SQL ledgers agree", async () => {
  const db = new Database(":memory:"), vault = new PersonalVault(db);
  try {
    await vault.initialize(randomUUID());
    const write = (id: string, revision: number, used: number, usedBytes: number, reservedBytes = 0) => db.transaction(() => {
      db.prepare("INSERT OR REPLACE INTO personal_data_budget VALUES(?,0,?,?,?)").run(id, reservedBytes, used, usedBytes);
      vault.writeCaseObject("unified", `data-budget:${id}`, revision, { grantId: id, uses_reserved: 0,
        bytes_reserved: reservedBytes, uses_consumed: used, bytes_consumed: usedBytes });
    }).immediate();
    write("processor", 1, 1, 23); write("recipient", 1, 0, 0);
    expect(() => assertProbeAccounting(db, vault, "unified", "processor", "recipient", 23)).not.toThrow();
    write("recipient", 2, 0, 1);
    expect(() => assertProbeAccounting(db, vault, "unified", "processor", "recipient", 23)).toThrow("compiler_accounting_disagreement");
    write("recipient", 3, 0, 0); write("processor", 2, 1, 23, 1);
    expect(() => assertProbeAccounting(db, vault, "unified", "processor", "recipient", 23)).toThrow("compiler_accounting_disagreement");
    write("processor", 3, 1, 23);
    db.transaction(() => vault.writeCaseObject("unified", "data-budget:recipient", 4, { grantId: "recipient", uses_reserved: 0, bytes_reserved: 0, uses_consumed: 0, bytes_consumed: 1 })).immediate();
    expect(() => assertProbeAccounting(db, vault, "unified", "processor", "recipient", 23)).toThrow("compiler_accounting_disagreement");
  } finally { vault.dispose(); db.close(); }
});
it("actual compiler admission includes exact-fit and one-byte boundary cases", async () => {
  const documents = [doc("boundary", "完整来源")], initial = await compileProbePack(documents);
  if (initial.state !== "compiled") throw new Error("unexpected_fixture_rejection");
  expect(await compileProbePack(documents, { maxBytes: initial.bytes })).toMatchObject({ selected: ["boundary"], omitted: [] });
  expect(await compileProbePack(documents, { maxBytes: initial.bytes - 1 })).toMatchObject({ selected: [], omitted: ["boundary"] });
  expect(await compileProbePack(documents, { maxBytes: initial.bytes + 1 })).toMatchObject({ selected: ["boundary"], omitted: [] });
});
