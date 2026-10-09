export type { PersonalImportInput, PersonalImportBinding, PersonalImportEntry, PersonalImportReport } from "@anyvia/contracts/types";
import { createHash } from "node:crypto";
import type Database from "better-sqlite3";
import type { PersonalRecord, PersonalRecordInput, PersonalImportBinding, PersonalImportEntry, PersonalImportReport } from "@anyvia/contracts/types";
import { ClientError } from "../../modules/shared/client-error.js";
import { validatePersonalRecord } from "../../modules/personal/domain/policy.js";
import type { PersonalVault } from "./personal-vault.js";

export const personalImportLimits = { contentBytes: 1024 * 1024, records: 100, recordBytes: 64 * 1024 } as const;
export class PersonalImportError extends ClientError {
  constructor(readonly report: PersonalImportReport) { super("导入未提交：存在来源变化、删除限制、缺失派生来源或存储错误，请检查逐项报告", 409); }
}
class PreviewRollback { constructor(readonly report: PersonalImportReport) {} }
interface PreparedRecord { originalId: string; record: PersonalRecordInput; expired: boolean }
interface ParsedInput { records: PreparedRecord[]; digest: string; spaceId: string }

function object(value: unknown, keys: readonly string[], required: readonly string[] = keys): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.keys(value).some(key => !keys.includes(key)) || required.some(key => !Object.hasOwn(value, key))) throw new ClientError("导入结构无效或包含不支持的字段");
  return value as Record<string, unknown>;
}
function text(value: unknown, max = 200): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\u0000")) throw new ClientError("导入标识或文本无效");
  return value;
}
function positive(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw new ClientError("导入版本无效");
  return value as number;
}
function purposes(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) throw new ClientError("请选择明确的导入用途");
  const result = value.map(entry => text(entry, 100));
  if (new Set(result).size !== result.length) throw new ClientError("导入用途不能重复");
  return result;
}
function source(value: unknown) {
  const item = object(value, ["namespace", "eventId", "revision", "actor", "derivedFrom"]);
  const namespace = text(item.namespace), eventId = text(item.eventId), revision = positive(item.revision);
  if (!["owner", "external_agent", "representative", "model"].includes(String(item.actor)) || !Array.isArray(item.derivedFrom) || item.derivedFrom.length > 100) throw new ClientError("导入来源无效");
  return { namespace, eventId, revision, actor: "external_agent" as const, derivedFrom: item.derivedFrom.map(id => text(id)) };
}
function sourceKey(record: PersonalRecordInput): string { return JSON.stringify([record.source.namespace, record.source.eventId]); }
function equalContent(left: PersonalRecordInput, right: PersonalRecordInput): boolean {
  return left.kind === right.kind && left.semanticKey === right.semanticKey && left.text === right.text && left.caseId === right.caseId &&
    left.validUntil === right.validUntil && left.source.revision === right.source.revision &&
    JSON.stringify([...left.purposes].sort()) === JSON.stringify([...right.purposes].sort()) &&
    JSON.stringify([...left.source.derivedFrom].sort()) === JSON.stringify([...right.source.derivedFrom].sort());
}

function parse(input: unknown, now: number): ParsedInput {
  const data = object(input, ["format", "content", "spaceId", "purposes", "source", "semanticKey"], ["format", "content", "spaceId", "purposes"]);
  if (!["text", "markdown", "anyvia-json"].includes(String(data.format)) || typeof data.content !== "string" ||
    !data.content.trim() || Buffer.byteLength(data.content, "utf8") > personalImportLimits.contentBytes) throw new ClientError("导入格式、内容或大小无效（上限 1 MiB）");
  const spaceId = text(data.spaceId), allowedPurposes = purposes(data.purposes);
  let records: PreparedRecord[];
  if (data.format !== "anyvia-json") {
    const origin = object(data.source, ["namespace", "eventId", "revision"]);
    if (Buffer.byteLength(data.content, "utf8") > personalImportLimits.recordBytes) throw new ClientError("纯文本或 Markdown 单条上限 64 KiB");
    records = [{ originalId: "text-input", expired: false, record: {
      spaceId, kind: "observation", semanticKey: text(data.semanticKey), text: data.content, purposes: allowedPurposes,
      validUntil: null, caseId: null,
      source: { namespace: text(origin.namespace), eventId: text(origin.eventId), revision: positive(origin.revision), actor: "external_agent", derivedFrom: [] },
    } }];
  } else {
    if (data.source !== undefined || data.semanticKey !== undefined) throw new ClientError("JSON 导入保留原始来源，不接受覆盖来源或主题");
    let decoded: unknown;
    try { decoded = JSON.parse(data.content.replace(/^\uFEFF/, "")); } catch { throw new ClientError("不是有效的 JSON 导出文件"); }
    const exported = object(decoded, ["schemaVersion", "space", "records", "recoveryPackage"]);
    if (exported.schemaVersion !== 1 || exported.recoveryPackage !== false || !Array.isArray(exported.records) || exported.records.length > personalImportLimits.records) throw new ClientError("仅接受版本 1 的可读资料导出，最多 100 条；不接受恢复包或行动授权");
    const originalSpace = object(exported.space, ["id", "name", "revision"]);
    const originalSpaceId = text(originalSpace.id); text(originalSpace.name, 100); positive(originalSpace.revision);
    const ids = new Set<string>();
    records = exported.records.map(raw => {
      const entry = object(raw, ["id", "revision", "state", "createdAt", "updatedAt", "spaceId", "kind", "semanticKey", "text", "source", "purposes", "validUntil", "caseId"]);
      const originalId = text(entry.id); positive(entry.revision);
      if (ids.has(originalId)) throw new ClientError("导出文件包含重复资料 ID");
      ids.add(originalId);
      if (entry.spaceId !== originalSpaceId || !["confirmed", "candidate", "conflicted"].includes(String(entry.state)) ||
        ![entry.createdAt, entry.updatedAt].every(value => Number.isSafeInteger(value) && (value as number) >= 0)) throw new ClientError("导出记录空间、状态或时间无效");
      const oldPurposes = purposes(entry.purposes), narrowed = oldPurposes.filter(value => allowedPurposes.includes(value));
      if (!narrowed.length) throw new ClientError("导入用途与文件中的用途没有交集，不能扩大用途");
      const record = { spaceId, kind: entry.kind, semanticKey: entry.semanticKey, text: entry.text,
        source: source(entry.source), purposes: narrowed, validUntil: entry.validUntil, caseId: entry.caseId } as PersonalRecordInput;
      const expired = Number.isSafeInteger(record.validUntil) && record.validUntil !== null && record.validUntil <= now;
      // Validate historical expiry without extending it. Expired rows will be reported, never saved.
      validatePersonalRecord(record, expired ? record.validUntil! - 1 : now);
      return { originalId, record, expired };
    });
  }
  const roots = new Set<string>();
  for (const entry of records) {
    validatePersonalRecord(entry.record, entry.expired ? entry.record.validUntil! - 1 : now);
    const key = sourceKey(entry.record);
    if (roots.has(key)) throw new ClientError("导入批次包含重复根来源");
    roots.add(key);
  }
  const digest = createHash("sha256").update(JSON.stringify({ format: data.format, content: data.content, spaceId,
    purposes: [...allowedPurposes].sort(), source: data.source ?? null, semanticKey: data.semanticKey ?? null })).digest("hex");
  return { records, digest, spaceId };
}

/** Owner-controlled import only. No filesystem/network reads and no grant or dispatch creation. */
export class PersonalImport {
  constructor(private readonly db: Database.Database, private readonly vault: PersonalVault, private readonly now: () => number = Date.now) {
    if (!vault.usesDatabase(db)) throw new Error("PersonalImport requires the vault's exact Database instance");
  }
  private binding(digest: string): PersonalImportBinding {
    const state = this.vault.status();
    if (!state.initialized || !state.nodeId || state.state !== "unlocked") throw new ClientError("请先解锁个人资料库", 423);
    return { digest, nodeId: state.nodeId, vaultGeneration: state.vaultGeneration, authorityEpoch: state.authorityEpoch, restrictionSequence: state.restrictionSequence };
  }
  prepare(input: unknown): PersonalImportReport {
    return this.vault.withObservedTime(time => this.prepareAt(input, time), this.now);
  }
  private prepareAt(input: unknown, time: number): PersonalImportReport {
    const parsed = parse(input, time), binding = this.binding(parsed.digest);
    try {
      this.db.transaction(() => { throw new PreviewRollback(this.apply(parsed, binding, false)); })();
    } catch (error) {
      if (error instanceof PreviewRollback || error instanceof PersonalImportError) return error.report;
      throw error;
    }
    throw new Error("Preview must roll back");
  }
  commit(input: unknown, expected: PersonalImportBinding): PersonalImportReport {
    return this.vault.withObservedTime((time, wall) => {
      if (!Number.isSafeInteger(wall) || wall < time) throw new ClientError("系统时钟回拨，不能提交资料导入", 409);
      return this.commitAt(input, expected, time);
    }, this.now);
  }
  private commitAt(input: unknown, expected: PersonalImportBinding, time: number): PersonalImportReport {
    const parsed = parse(input, time), binding = this.binding(parsed.digest);
    object(expected, ["digest", "nodeId", "vaultGeneration", "authorityEpoch", "restrictionSequence"]);
    if ((Object.keys(binding) as Array<keyof PersonalImportBinding>).some(key => binding[key] !== expected[key])) throw new ClientError("预览已失效：内容、空间、用途或资料库权限已变化，请重新预览", 409);
    return this.db.transaction(() => this.apply(parsed, binding, true))();
  }
  private apply(parsed: ParsedInput, binding: PersonalImportBinding, commit: boolean): PersonalImportReport {
    const current = this.binding(parsed.digest);
    if (JSON.stringify(current) !== JSON.stringify(binding)) throw new ClientError("资料库状态已变化，请重新预览", 409);
    const existing = this.vault.records(parsed.spaceId, "", true);
    const bySource = new Map(existing.map(record => [sourceKey(record), record]));
    const mapped = new Map<string, string>();
    const results = new Map<number, PersonalImportEntry>();
    const report = (state: PersonalImportReport["state"]): PersonalImportReport => {
      const entries = [...results.values()].sort((a, b) => a.index - b.index).map(entry => state === "rejected" && entry.outcome !== "duplicate" ? { ...entry, recordId: null } : entry);
      return { state, binding, total: parsed.records.length, entries, authorityRestored: false,
        created: state === "rejected" ? 0 : entries.filter(entry => ["candidate", "conflicted"].includes(entry.outcome)).length,
        duplicates: entries.filter(entry => entry.outcome === "duplicate").length,
        conflicts: entries.filter(entry => entry.outcome === "conflicted").length,
        expiredSkipped: entries.filter(entry => entry.outcome === "expired_skipped").length };
    };
    const reject = (index: number, reason: PersonalImportEntry["reason"]): never => {
      results.set(index, { index, outcome: "rejected", recordId: null, reason });
      throw new PersonalImportError(report("rejected"));
    };
    const pending = new Set(parsed.records.map((_, index) => index));
    while (pending.size) {
      let progressed = false;
      for (const index of [...pending]) {
        const entry = parsed.records[index]!;
        if (entry.expired) {
          results.set(index, { index, outcome: "expired_skipped", recordId: null, reason: "expired" });
          pending.delete(index); progressed = true; continue;
        }
        if (entry.record.source.derivedFrom.some(id => !mapped.has(id))) continue;
        const record = { ...entry.record, source: { ...entry.record.source, derivedFrom: entry.record.source.derivedFrom.map(id => mapped.get(id)!) } };
        const duplicate = bySource.get(sourceKey(record));
        if (duplicate) {
          if (!equalContent(duplicate, record)) reject(index, "source_changed");
          mapped.set(entry.originalId, duplicate.id);
          results.set(index, { index, outcome: "duplicate", recordId: duplicate.id, reason: "same_source" });
        } else {
          let saved: PersonalRecord;
          try { saved = this.vault.saveRecord(record); }
          catch (error) { reject(index, error instanceof ClientError ? "source_rejected" : "storage_error"); }
          mapped.set(entry.originalId, saved!.id); bySource.set(sourceKey(record), saved!);
          results.set(index, { index, outcome: saved!.state === "conflicted" ? "conflicted" : "candidate",
            recordId: commit ? saved!.id : null, reason: saved!.state === "conflicted" ? "conflict" : "requires_confirmation" });
        }
        pending.delete(index); progressed = true;
      }
      if (!progressed) reject([...pending][0]!, "dependency_unavailable");
    }
    return report(commit ? "committed" : "preview");
  }
}
