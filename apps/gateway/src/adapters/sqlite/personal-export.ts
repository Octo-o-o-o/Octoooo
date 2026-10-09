import type Database from "better-sqlite3";
import type { PersonalRecord, PersonalSpace, PersonalVaultStatus } from "@anyvia/contracts/types";
import { ClientError } from "../../modules/shared/client-error.js";
import type { PersonalVault } from "./personal-vault.js";

type Snapshot = { vault: PersonalVaultStatus; sequence: number };
/** Current readable data only. Recovery archives are a separate explicitly named workflow. */
export class PersonalExport {
  private readonly active = new Set<AbortController>();
  private readonly detach: () => void;
  private disposed = false;
  constructor(private readonly db: Database.Database, private readonly vault: PersonalVault) {
    if (!vault.usesDatabase(db)) throw new Error("PersonalExport requires the vault's exact Database instance");
    this.detach = vault.onLock(() => this.abortAll());
  }
  private abortAll() { for (const controller of this.active) controller.abort(); this.active.clear(); }
  dispose() { this.disposed = true; this.detach(); this.abortAll(); }
  private snapshot(): Snapshot {
    const vault = this.vault.status();
    if (this.disposed || vault.state !== "unlocked") throw new ClientError("请先解锁个人资料库", 423);
    const sequence = (this.db.prepare("SELECT change_sequence FROM personal_search_state WHERE singleton=1").get() as { change_sequence: number }).change_sequence;
    return { vault, sequence };
  }
  stream(spaceId: string, format: "json" | "markdown") {
    if (format !== "json" && format !== "markdown") throw new ClientError("导出格式无效");
    if (typeof spaceId !== "string" || !spaceId || spaceId.length > 200) throw new ClientError("请选择个人空间");
    if (this.db.inTransaction) throw new ClientError("导出不能在外层事务中创建", 409);
    if (this.active.size >= 2) throw new ClientError("导出繁忙，请稍后重试", 429);
    const captured = this.db.transaction(() => {
      const snapshot = this.snapshot(), space = this.vault.spaces().find(item => item.id === spaceId);
      if (!space) throw new ClientError("空间不存在", 404);
      return { snapshot, space };
    })();
    const controller = new AbortController();
    const finish = () => { this.active.delete(controller); };
    controller.signal.addEventListener("abort", finish, { once: true });
    this.active.add(controller);
    const guard = () => {
      if (controller.signal.aborted) throw new ClientError("导出已取消", 409);
      if (JSON.stringify(this.snapshot()) !== JSON.stringify(captured.snapshot)) throw new ClientError("资料在导出期间发生变化，请重新导出", 409);
    };
    const db = this.db, vault = this.vault;
    const generator = (async function* (): AsyncGenerator<Buffer> {
      let after = "", count = 0;
      try {
        guard();
        yield Buffer.from(format === "json" ? `{"schemaVersion":1,"space":${JSON.stringify(captured.space)},"recoveryPackage":false,"records":[` : markdownHeader(captured.space));
        for (;;) {
          const rows = db.transaction(() => {
            guard();
            return db.prepare("SELECT id,revision FROM personal_objects WHERE space_id=? AND kind='record' AND state!='deleted' AND id>? ORDER BY id LIMIT 50")
              .all(spaceId, after) as Array<{ id: string; revision: number }>;
          })();
          if (!rows.length) break;
          for (const row of rows) {
            const record = db.transaction(() => {
              guard();
              const result = vault.recordVersion(spaceId, row.id, row.revision).record;
              guard(); return result;
            })();
            const serialized = format === "json" ? `${count ? "," : ""}${JSON.stringify(record)}` : markdownRecord(record);
            const bytes = Buffer.from(serialized);
            // Bounded chunks preserve HTTP backpressure even for the largest permitted record.
            for (let offset = 0; offset < bytes.length; offset += 16384) {
              guard(); yield bytes.subarray(offset, offset + 16384);
            }
            count++; after = row.id;
          }
        }
        guard(); yield Buffer.from(format === "json" ? "]}\n" : `\n导出完整结束，共 ${count} 条当前资料。\n`);
      } finally { finish(); controller.signal.removeEventListener("abort", finish); }
    })();
    // Return before the first pull must release its slot too.
    const body: AsyncIterableIterator<Buffer> = {
      [Symbol.asyncIterator]() { return this; },
      next: () => generator.next(),
      return: async () => { controller.abort(); finish(); return generator.return(undefined); },
      throw: async error => { controller.abort(); finish(); return generator.throw(error); },
    };
    return { body, signal: controller.signal, fileName: format === "json" ? "anyvia-personal-export.json" : "anyvia-personal-export.md" };
  }
}

function fenced(value: string, language = ""): string {
  const runs = value.match(/`+/g) ?? [];
  const delimiter = "`".repeat(Math.max(3, ...runs.map(run => run.length + 1)));
  return `${delimiter}${language}\n${value}\n${delimiter}\n`;
}
function markdownHeader(space: PersonalSpace): string {
  return `# Anyvia 个人资料可读导出\n\n此文件含明文资料，请自行选择安全的保存和分享位置。它不是完整恢复包，不含附件原件、历史版本或行动授权。\n\n空间：\n${fenced(JSON.stringify(space, null, 2), "json")}\n`;
}
function markdownRecord(record: PersonalRecord): string {
  const { text, ...metadata } = record;
  return `## 当前资料\n\n来源、用途和状态：\n${fenced(JSON.stringify(metadata, null, 2), "json")}\n正文（原文）：\n${fenced(text)}\n`;
}
