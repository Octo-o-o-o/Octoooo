import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalExport } from "../apps/gateway/src/adapters/sqlite/personal-export.js";
import type { PersonalRecordInput } from "@anyvia/contracts/types";

const phrase = "readable-export-public-test-recovery-phrase";
const input = (event: string, patch: Partial<PersonalRecordInput> = {}): PersonalRecordInput => ({
  spaceId: "unified", kind: "fact", semanticKey: event, text: `原始正文-${event}`, purposes: ["reply"], caseId: null, validUntil: null,
  source: { namespace: "export-fixture", eventId: event, revision: 1, actor: "owner", derivedFrom: [] }, ...patch,
});
async function fixture() {
  const db = new Database(":memory:"); let time = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => time), exporter = new PersonalExport(db, vault);
  await vault.initialize(phrase);
  return { db, vault, exporter, advance: () => { time += 2000; }, close: () => { exporter.dispose(); vault.dispose(); db.close(); } };
}
async function consume(body: AsyncIterable<Buffer>) { const chunks: Buffer[] = []; for await (const chunk of body) chunks.push(Buffer.from(chunk)); return Buffer.concat(chunks).toString("utf8"); }

it("UPGRADE.T02.970 readable JSON exports every page including expired and candidate records without another space or deleted bodies", async () => {
  const f = await fixture();
  try {
    const other = f.vault.createSpace("其他空间");
    f.vault.saveRecord(input("foreign", { spaceId: other.id, text: "foreign-body-must-not-leak" }));
    for (let index = 0; index < 121; index++) f.vault.saveRecord(input(String(index)));
    const expired = f.vault.saveRecord(input("expired", { validUntil: 1_900_000_001_000 }));
    const deleted = f.vault.saveRecord(input("deleted")); f.vault.deleteRecord("unified", deleted.id, 1);
    f.vault.saveRecord(input("candidate", { source: { namespace: "file", eventId: "candidate", revision: 1, actor: "external_agent", derivedFrom: [] } }));
    f.advance();
    expect(() => f.vault.exportSpace("unified")).toThrow("流式导出");
    const changes = f.db.prepare("SELECT total_changes() AS n").get();
    const value = JSON.parse(await consume(f.exporter.stream("unified", "json").body));
    expect(value).toMatchObject({ schemaVersion: 1, recoveryPackage: false, space: { id: "unified" } });
    expect(value.records).toHaveLength(123);
    expect(new Set(value.records.map((record: { id: string }) => record.id)).size).toBe(123);
    expect(value.records.find((record: { id: string }) => record.id === expired.id).validUntil).toBe(expired.validUntil);
    expect(value.records.find((record: { semanticKey: string }) => record.semanticKey === "candidate").state).toBe("candidate");
    expect(JSON.stringify(value)).not.toContain("foreign-body-must-not-leak");
    expect(value.records.some((record: { id: string }) => record.id === deleted.id)).toBe(false);
    expect(f.db.prepare("SELECT total_changes() AS n").get()).toEqual(changes);
  } finally { f.close(); }
});
it("UPGRADE.T02.971 lock cancels unstarted and backpressured exports and releases both slots", async () => {
  const f = await fixture();
  try {
    f.vault.saveRecord(input("large", { text: "文".repeat(21000) }));
    const a = f.exporter.stream("unified", "json"), b = f.exporter.stream("unified", "markdown");
    expect((await a.body.next()).done).toBe(false);
    expect(() => f.exporter.stream("unified", "json")).toThrow("繁忙");
    f.vault.lock(); expect(a.signal.aborted).toBe(true); expect(b.signal.aborted).toBe(true);
    await expect(a.body.next()).rejects.toThrow(); await expect(b.body.next()).rejects.toThrow();
    f.advance(); await f.vault.unlock(phrase);
    const c = f.exporter.stream("unified", "json"), d = f.exporter.stream("unified", "json");
    await c.body.return?.(); await d.body.return?.();
    expect(JSON.parse(await consume(f.exporter.stream("unified", "json").body)).records).toHaveLength(1);
  } finally { f.close(); }
});
it("UPGRADE.T02.972 changed source snapshot produces a failed partial stream, never a valid complete JSON archive", async () => {
  const f = await fixture();
  try {
    const record = f.vault.saveRecord(input("mutable")), stream = f.exporter.stream("unified", "json");
    const header = (await stream.body.next()).value!.toString();
    f.vault.deleteRecord("unified", record.id, record.revision);
    await expect(stream.body.next()).rejects.toThrow("变化");
    expect(() => JSON.parse(header)).toThrow();
    expect(JSON.parse(await consume(f.exporter.stream("unified", "json").body)).records).toEqual([]);
  } finally { f.close(); }
});
it("UPGRADE.T02.973 markdown contains exact original text inside a non-escapable fence and explicitly excludes recovery authority", async () => {
  const f = await fixture();
  try {
    const text = "正文\n```\n<script>fixture</script>\n``````\n# 原始标题";
    const record = f.vault.saveRecord(input("markdown", { text }));
    const rendered = await consume(f.exporter.stream("unified", "markdown").body);
    expect(rendered).toContain(`\n\`\`\`\`\`\`\`\n${text}\n\`\`\`\`\`\`\`\n`);
    expect(rendered).toContain(record.source.namespace);
    expect(rendered).toContain("不是完整恢复包"); expect(rendered).toContain("导出完整结束，共 1 条当前资料");
  } finally { f.close(); }
});
