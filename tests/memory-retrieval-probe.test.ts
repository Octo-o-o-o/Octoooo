import { expect, it } from "vitest";
import { probeConfiguration, probePack, probeRank, probeTerms, type ProbeDocument } from "../scripts/memory-retrieval-probe.js";
import { PersonalSearchIndex } from "../apps/gateway/src/adapters/sqlite/personal-search-index.js";

const doc = (id: string, text: string, updatedAt = 1): ProbeDocument => ({ id, text, semanticKey: id, updatedAt });
it("offline B0 agrees with the real legacy SQLite index on literal/recent behavior", () => {
  const docs = [doc("a", "客户要求使用 openGauss 数据库"), doc("b", "1.4.20 不要公网部署", 2), doc("c", "1.4.2 可以公网部署", 3)];
  const index = new PersonalSearchIndex();
  try {
    for (const value of docs) index.append({ ...value, revision: 1, state: "candidate", createdAt: 1, kind: "fact", spaceId: "synthetic", purposes: ["probe"], validUntil: null, caseId: null,
      source: { namespace: "synthetic-probe", eventId: value.id, revision: 1, actor: "model", derivedFrom: [] } });
    for (const query of ["客户 数据库", "数据库", "1.4.2", "不", "公网部署", "OPENGAUSS"])
      expect(probeRank(docs, query, "B0").map(row => row.id)).toEqual(index.search(query.toLowerCase(), 5, true, 1, null).map(row => row.id));
  } finally { index.close(); }
});
it.each(["B1", "B2"] as const)("%s preserves exact versions/identifiers before ranking", mode => {
  const docs = [doc("correct", "1.4.2 DEC-0054 数据库"), doc("prefix", "1.4.20 DEC-00540 数据库"), doc("none", "1.4.2 数据库")];
  expect(probeRank(docs, "1.4.2 DEC-0054 数据库", mode).map(row => row.id)).toEqual(["correct"]);
  expect(probeRank([doc("v2", "版本V2.0正文"), doc("v201", "版本V2.01正文")], "请按V2.0说明", mode).map(row => row.id)).toEqual(["v2"]);
});
it.each(["B1", "B2"] as const)("%s finds separated mixed-language terms without losing short words/negation", mode => {
  const docs = [doc("a", "客户要求使用 openGauss 数据库"), doc("b", "其他资料")];
  expect(probeRank(docs, "客户 数据库", mode)[0]?.id).toBe("a");
  expect(probeTerms("张 不 没 R/C openGauss")).toEqual(["张", "不", "没", "r", "c", "opengauss"]);
  expect(probeRank(docs, '" OR * NEAR(foo)', mode)).toEqual([]);
});
it.each(["B1", "B2"] as const)("%s exact identity vectors change only one identifier at a time", mode => {
  for (const [query, correct, prefix] of [
    ["1.4.2", "1.4.2 DEC-0054", "1.4.20 DEC-0054"],
    ["DEC-0054", "1.4.2 DEC-0054", "1.4.2 DEC-00540"],
    ["a".repeat(40), "a".repeat(40), "a".repeat(41)],
  ]) expect(probeRank([doc("exact", correct!), doc("prefix", prefix!, 2)], query!, mode).map(row => row.id)).toEqual(["exact"]);
});
it("complete-field packing refuses oversized optional text without fabricating a snippet", () => {
  const short = doc("a", "短资料"), long = doc("b", "界".repeat(6000));
  const result = probePack([long, short]);
  expect(result.omitted).toEqual([long.id]); expect(result.records).toEqual([{ id: short.id, values: { text: short.text, semanticKey: short.semanticKey } }]);
  expect(result.bytes).toBeLessThanOrEqual(16384); expect(result.tokenBudgetVerified).toBe(false);
  expect(probeConfiguration.productAdoption).toBe(false);
});
it("unsupported inputs fail instead of truncating or expanding corpus budgets", () => {
  expect(() => probeRank([], "字".repeat(201), "B1")).toThrow("unsupported_query");
  expect(() => probeRank([doc("a", "x".repeat(65537))], "x", "B2")).toThrow("unsupported_corpus");
  expect(() => probePack([], 16385)).toThrow("invalid_budget");
});
it("B2 uses the final recent tie breaker before its forty-candidate cap", () => {
  const docs = Array.from({ length: 41 }, (_, i) => ({ ...doc(`r${String(i + 1).padStart(2, "0")}`, "相同正文", i === 40 ? 100 : 1), semanticKey: "shared" }));
  expect(probeRank(docs, "相同正文", "B1")[0]?.id).toBe("r41");
  expect(probeRank(docs, "相同正文", "B2").map(row => row.id)).toEqual(probeRank(docs, "相同正文", "B1").map(row => row.id));
});
it("byte budgets must include the empty envelope", () => {
  expect(() => probePack([], 1)).toThrow("invalid_budget");
  expect(() => probePack([], 25)).toThrow("invalid_budget");
  expect(probePack([], 26).bytes).toBe(26);
});
it("expanded offline corpora require an explicit bounded capacity and preserve all three rankings", () => {
  const docs = Array.from({ length: 501 }, (_, i) => doc(String(i), i === 500 ? "DEC-0054 完整材料" : "无关园艺", i + 1));
  for (const mode of ["B0", "B1", "B2"] as const) {
    expect(() => probeRank(docs, "DEC-0054", mode)).toThrow("unsupported_corpus");
    expect(probeRank(docs, "DEC-0054", mode, { maxDocuments: 10000 }).map(r => r.id)).toEqual(["500"]);
  }
  expect(() => probeRank(docs, "DEC-0054", "B1", { maxDocuments: 10001 })).toThrow("invalid_corpus_limit");
});
