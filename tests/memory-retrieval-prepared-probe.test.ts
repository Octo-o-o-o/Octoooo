import { expect, it } from "vitest";
import { PreparedCoverageProbe } from "../scripts/memory-retrieval-prepared-probe.js";
import { probeRank } from "../scripts/memory-retrieval-probe.js";

const docs = [
  { id: "a", semanticKey: "fixture", text: "V2.0 DEC-0054 不允许公网 openGauss", updatedAt: 1 },
  { id: "b", semanticKey: "fixture", text: "V2.01 DEC-00540 允许公网 openGauss", updatedAt: 2 },
  { id: "c", semanticKey: "fixture", text: "张 R/C 短字", updatedAt: 2 },
];
it("prepared coverage preserves the original B1 ranking, exact identifiers, short words and negation", () => {
  const index = new PreparedCoverageProbe(docs);
  try {
    for (const query of ["V2.0 公网", "DEC-0054", "不 openGauss", "张 R/C", "不存在"])
      expect(index.rank(query)).toEqual(probeRank(docs, query, "B1"));
  } finally { index.close(); }
  expect(index.reservedBytes()).toBe(0);
  expect(() => index.rank("公网")).toThrow("probe_closed");
});
it("IDs, semantic keys and unknown caller properties cannot escape the retained projection budget", () => {
  expect(() => new PreparedCoverageProbe([{ ...docs[0]!, id: "x".repeat(129) }])).toThrow("unsupported_corpus");
  expect(() => new PreparedCoverageProbe([{ ...docs[0]!, semanticKey: "x".repeat(201) }])).toThrow("unsupported_corpus");
  const input = [{ ...docs[0]!, extra: "must not be retained" }], index = new PreparedCoverageProbe(input);
  try { expect(index.rank("DEC-0054")[0]).not.toHaveProperty("extra"); } finally { index.close(); }
  expect(() => new PreparedCoverageProbe([{ ...docs[0]!, text: "_".repeat(65536) }], 65536)).toThrow("budget_limited");
});
it("preparation cannot silently expand the corpus reservation or keep mutable caller projections", () => {
  expect(() => new PreparedCoverageProbe(Array.from({ length: 5 }, (_, i) => ({ id: String(i), semanticKey: "key", text: "界".repeat(2000), updatedAt: 1 })), 65536)).toThrow("budget_limited");
  const input = docs.map(d => ({ ...d })), index = new PreparedCoverageProbe(input);
  try {
    input[0]!.text = "替换正文";
    expect(index.rank("DEC-0054")[0]?.text).toBe(docs[0]!.text);
  } finally { index.close(); }
});
it("compact postings match full coverage on shared terms, field boundaries and long complete sources", () => {
  const corpus = Array.from({ length: 160 }, (_, i) => ({ id: String(i), semanticKey: `DEC-${i % 9} source/${i}`, updatedAt: i % 11,
    text: `v2.${i % 5} 不要外发 中文张 R/C ` + (i % 2 ? "shared token，" : "完全无关。").repeat(250) }));
  const index = new PreparedCoverageProbe(corpus);
  try {
    for (const query of ["DEC-3", "v2.1 不", "张 R/C", "shared token", "不存在", "source 中文"])
      expect(index.rank(query)).toEqual(probeRank(corpus, query, "B1"));
    expect(index.rank("shared")[0]?.text.length).toBeGreaterThan(1000);
  } finally { index.close(); }
});

it("asynchronous offline preparation yields before publishing and preserves full-source ranking", async () => {
  const docs = Array.from({ length: 24 }, (_, i) => ({ id: `async-${i}`, semanticKey: `docs/${i}`, text: `完整资料 原约束 ${i} ` + "中文 text mixed\n".repeat(120), updatedAt: i }));
  let otherWorkRan = false;
  setImmediate(() => { otherWorkRan = true; });
  const probe = await PreparedCoverageProbe.prepare(docs);
  try { expect(otherWorkRan).toBe(true); expect(probe.rank("中文 约束")).toEqual(probeRank(docs, "中文 约束", "B1")); }
  finally { probe.close(); }
  await expect(PreparedCoverageProbe.prepare(docs, 65536)).rejects.toThrow("budget_limited");
});

it("async preparation captures every declared field before caller mutation", async () => {
  const input = [
    { id: "first", text: "完整约束 first", semanticKey: "docs/first", updatedAt: 1 },
    { id: "later", text: "完整约束 later", semanticKey: "docs/later", updatedAt: 2 },
  ];
  const expected = input.map(d => ({ ...d }));
  const preparation = PreparedCoverageProbe.prepare(input);
  input[1]!.id = input[0]!.id; input[1]!.text = ""; input[1]!.semanticKey = ""; input[1]!.updatedAt = -1;
  input.pop(); input.push({ id: "injected", text: "完整约束 injected", semanticKey: "docs/injected", updatedAt: 3 });
  const probe = await preparation;
  try { expect(probe.rank("完整约束")).toEqual(probeRank(expected, "完整约束", "B1")); }
  finally { probe.close(); }
});
