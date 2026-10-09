import Database from "better-sqlite3";
import { existsSync, mkdtempSync, rmdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { quarantineRestoredWork } from "../apps/gateway/src/adapters/sqlite/restore.js";
import type { PersonalRecordInput } from "@anyvia/contracts/types";

const password = "test recovery phrase - not a production secret";
const resources: Array<{ vault: PersonalVault; db: Database.Database }> = [];
afterEach(() => { for (const {vault,db} of resources.splice(0)) { vault.dispose(); db.close(); } });
async function fixture() {
  const db = new Database(":memory:"); let now = 1_800_000_000_000;
  const vault = new PersonalVault(db, () => now); resources.push({vault,db});
  await vault.initialize(password);
  return {db,vault,advance: (ms = 2000) => { now += ms; }};
}
function record(eventId = "owner-event-1", patch: Partial<PersonalRecordInput> = {}): PersonalRecordInput {
  return { spaceId: "unified", kind: "preference", semanticKey: "delivery.depth", text: "请先说明重要限定，再给完整分析。",
    source: {namespace:"owner-input",eventId,revision:1,actor:"owner",derivedFrom:[]}, purposes: ["delivery"],validUntil:null,caseId:null,...patch };
}

describe("personal vault production repository", () => {
  it("UPGRADE.T02.405 migration preserves durable metadata timestamps and rejects corrupt dispatch time", async () => {
    const { vault, db } = await fixture();
    vault.saveRecord(record("metadata-floor", { validUntil: 1_800_000_001_000 }));
    db.prepare("UPDATE personal_audit SET created_at=? WHERE operation='record.saved'").run(1_800_000_002_000);
    vault.dispose(); db.exec("DROP TABLE personal_vault_clock");
    const migrated = new PersonalVault(db, () => 1_800_000_000_500);
    try {
      await migrated.unlock(password);
      expect(migrated.contextPreview("unified", "delivery", null)).toEqual([]);
      expect(db.prepare("SELECT high_water FROM personal_vault_clock").get()).toEqual({ high_water: 1_800_000_002_000 });
      db.prepare("UPDATE personal_dispatch_clock SET high_water=?").run("corrupt");
      expect(() => migrated.records("unified")).toThrow("时钟损坏");
      expect(() => new PersonalVault(db)).toThrow("时钟损坏");
    } finally { migrated.dispose(); }
  });
  it("UPGRADE.T02.401 persists observed expiry across actual close/reopen and clock rollback", async () => {
    const directory = mkdtempSync(join(tmpdir(), "anyvia-vault-clock-")), path = join(directory, "vault.sqlite");
    let now = 1_800_000_000_000, db = new Database(path), vault = new PersonalVault(db, () => now);
    try {
      await vault.initialize(password);
      const saved = vault.saveRecord(record("temporary-disk", { kind: "context", validUntil: now + 1000 }));
      const candidate = vault.saveRecord(record("candidate-disk", { semanticKey: "other", validUntil: now + 1000,
        source: { namespace: "model", eventId: "candidate-disk", revision: 1, actor: "model", derivedFrom: [] } }));
      now += 2000;
      expect(vault.contextPreview("unified", "delivery", null)).toEqual([]);
      vault.dispose(); db.close(); now -= 1500;
      db = new Database(path); vault = new PersonalVault(db, () => now);
      expect(vault.status().state).toBe("locked"); await vault.unlock(password);
      expect(vault.contextPreview("unified", "delivery", null)).toEqual([]);
      expect(vault.records("unified", "", true).map(r => r.id).sort()).toEqual([saved.id, candidate.id].sort());
      expect(vault.exportSpace("unified").records).toHaveLength(2);
      expect(() => vault.confirmRecord("unified", candidate.id, 1)).toThrow("时钟回拨");
      expect(() => vault.saveRecord(record("new-with-rolled-clock", { validUntil: now + 1000 }))).toThrow("时钟回拨");
      expect(() => vault.saveRecord(record("renew-expired", { validUntil: now + 10000 }), { id: saved.id, revision: 1 })).toThrow("时钟回拨");
      now += 1500; expect(() => vault.confirmRecord("unified", candidate.id, 1)).toThrow("过期");
      expect(vault.records("unified")).toEqual([]);
    } finally {
      vault.dispose(); db.close();
      for (const file of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(file)) unlinkSync(file);
      rmdirSync(directory);
    }
  });
  it("UPGRADE.T02.402 persists time before failed writes and rejects unscoped outer transactions", async () => {
    const { vault, db, advance } = await fixture();
    const saved = vault.saveRecord(record("expiring", { validUntil: 1_800_000_001_000 }));
    advance();
    expect(() => vault.saveRecord(record("invalid", { text: "" }))).toThrow("无效");
    expect(db.prepare("SELECT high_water FROM personal_vault_clock").get()).toEqual({ high_water: 1_800_000_002_000 });
    advance(-1500);
    expect(vault.records("unified")).toEqual([]);
    expect(() => db.transaction(() => vault.records("unified"))()).toThrow("外层事务之前");
    expect(() => vault.withObservedTime(() => db.transaction(() => { vault.records("unified"); throw new Error("rollback"); })())).toThrow("rollback");
    // A rollback cannot undo the watermark, but deletion remains available to reduce stored data.
    expect(vault.deleteRecord("unified", saved.id, 1).deleted).toEqual([saved.id]);
  });
  it("UPGRADE.T02.403 snapshots one time for a whole read and migrates an existing vault", async () => {
    const { db, vault } = await fixture();
    for (let i = 0; i < 5; i++) vault.saveRecord(record(`snapshot-${i}`, { semanticKey: `key-${i}`, validUntil: 1_800_000_010_000 }));
    vault.dispose(); db.exec("DROP TABLE personal_vault_clock");
    let calls = 0, now = 1_800_000_000_000;
    const migrated = new PersonalVault(db, () => { calls++; return now++; });
    try {
      await migrated.unlock(password); calls = 0;
      expect(migrated.contextPreview("unified", "delivery", null)).toHaveLength(5); expect(calls).toBe(1);
      calls = 0; expect(migrated.exportSpace("unified").records).toHaveLength(5); expect(calls).toBe(1);
      now = Number.NaN; expect(() => migrated.records("unified")).toThrow("时钟不可置信");
    } finally { now = 1_800_000_001_000; migrated.dispose(); }
  });
  it("UPGRADE.T01.104 failed initialization keeps clock history but no key or partial vault", async () => {
    const db = new Database(":memory:"); let now = 1_800_000_000_000;
    const vault = new PersonalVault(db, () => now); resources.push({ vault, db });
    db.exec("CREATE TRIGGER fail_init BEFORE INSERT ON personal_audit WHEN NEW.operation='vault.initialized' BEGIN SELECT RAISE(ABORT,'init audit failed'); END;");
    await expect(vault.initialize(password)).rejects.toThrow("init audit failed");
    expect(vault.status()).toMatchObject({ state: "locked", initialized: false });
    expect(db.prepare("SELECT COUNT(*) AS n FROM personal_objects").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT high_water FROM personal_vault_clock").get()).toEqual({ high_water: now });
    now += 2000; db.exec("DROP TRIGGER fail_init"); await vault.initialize(password);
    vault.lock(); now += 2000;
    const previous = db.prepare("SELECT high_water FROM personal_vault_clock").get();
    expect(() => vault.records("unified")).toThrow("解锁");
    expect(db.prepare("SELECT high_water FROM personal_vault_clock").get()).toEqual(previous);
    vault.dispose(); db.close(); expect(() => vault.dispose()).not.toThrow(); resources.pop();
  });
  it("UPGRADE.T02.101 persists only encrypted content and binds ciphertext to object identity", async () => {
    const {db,vault} = await fixture(); const value=vault.saveRecord(record());
    const raw=JSON.stringify(db.prepare("SELECT * FROM personal_objects").all());
    expect(raw).not.toContain(value.text); expect(raw).not.toContain("delivery.depth"); expect(raw).not.toContain("owner-event-1");
    expect(vault.records("unified")[0]?.text).toBe(value.text);
    expect(() => db.prepare("UPDATE personal_objects SET revision=revision+1 WHERE id=?").run(value.id)).toThrow("record history required");
    expect(vault.records("unified")[0]?.text).toBe(value.text);
  });
  it("UPGRADE.T02.102 isolates spaces and never confirms machine inference implicitly", async () => {
    const {vault} = await fixture(); const other=vault.createSpace("私人");
    vault.saveRecord(record());
    const candidate=vault.saveRecord(record("model-event",{spaceId:other.id,source:{namespace:"model",eventId:"model-event",revision:1,actor:"model",derivedFrom:[]}}));
    expect(candidate.state).toBe("candidate"); expect(vault.contextPreview(other.id,"delivery",null)).toEqual([]);
    expect(vault.records(other.id)).toHaveLength(1); expect(vault.records("unified")).toHaveLength(1);
    expect(() => vault.deleteRecord("unified",candidate.id,1)).toThrow("不存在");
  });
  it("UPGRADE.T02.103 recomputes conflicts when two devices confirm candidates", async () => {
    const {vault} = await fixture();
    const source=(id:string)=>({namespace:"agent",eventId:id,revision:1,actor:"external_agent" as const,derivedFrom:[]});
    const first=vault.saveRecord(record("a",{text:"short",source:source("a")}));
    const second=vault.saveRecord(record("b",{text:"long",source:source("b")}));
    vault.confirmRecord("unified",first.id,first.revision);
    expect(() => vault.confirmRecord("unified",second.id,second.revision)).toThrow("冲突");
    expect(vault.contextPreview("unified","delivery",null).map(r=>r.text)).toEqual(["short"]);
    vault.deleteRecord("unified",first.id,2);
    expect(vault.confirmRecord("unified",second.id,1).state).toBe("confirmed");
  });
  it("UPGRADE.T02.104 deletion suppresses older revisions, late extraction, descendants and cross-space reimports", async () => {
    const {vault,db}=await fixture();
    const input=record(); input.source.revision=2;
    const root=vault.saveRecord(input);
    const derived=vault.saveRecord(record("derived",{source:{namespace:"model",eventId:"derived",revision:1,actor:"model",derivedFrom:[root.id]}}));
    expect(vault.deleteRecord("unified",root.id,1).deleted.sort()).toEqual([root.id,derived.id].sort());
    input.source.revision=1;
    expect(()=>vault.saveRecord(input)).toThrow("旧来源");
    expect(()=>vault.saveRecord({...input,spaceId:vault.createSpace("其他").id})).toThrow("旧来源");
    expect(()=>vault.saveRecord(record("late",{source:{namespace:"model",eventId:"late",revision:1,actor:"model",derivedFrom:[root.id]}}))).toThrow("已删除");
    expect(db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(root.id)).toEqual({envelope:""});
    expect(vault.saveRecord(record("explicit-new-statement")).state).toBe("confirmed");
  });
  it("UPGRADE.T02.107 edits preserve deletion lineage and reject cyclic provenance", async () => {
    const {vault}=await fixture();
    const root=vault.saveRecord(record("lineage-root"));
    const childInput=record("lineage-child",{semanticKey:"derived.preference",source:{namespace:"model",eventId:"lineage-child",revision:1,actor:"model",derivedFrom:[root.id]}});
    const child=vault.saveRecord(childInput);
    const changed=vault.saveRecord({...childInput,text:"edited",source:{...childInput.source,actor:"owner",derivedFrom:[]}},{id:child.id,revision:1});
    expect(changed.source.derivedFrom).toEqual([root.id]);
    expect(changed.state).toBe("candidate");
    expect(()=>vault.saveRecord({...record("lineage-root"),source:{...root.source,derivedFrom:[child.id]}},{id:root.id,revision:1})).toThrow("循环");
    expect(vault.deleteRecord("unified",root.id,1).deleted.sort()).toEqual([root.id,child.id].sort());
    expect(vault.records("unified")).toEqual([]);
  });
  it("UPGRADE.T02.105 rejects stale edits and keeps restriction/audit/data atomic", async () => {
    const {vault,db}=await fixture();const saved=vault.saveRecord(record());
    const changed=vault.saveRecord({...record(),text:"新要求"},{id:saved.id,revision:1});
    expect(changed.revision).toBe(2);expect(()=>vault.saveRecord(record(),{id:saved.id,revision:1})).toThrow("变化");
    const before=vault.status();
    db.exec("CREATE TRIGGER reject_delete_audit BEFORE INSERT ON personal_audit WHEN NEW.operation='record.deleted' BEGIN SELECT RAISE(ABORT,'fault audit'); END;");
    expect(()=>vault.deleteRecord("unified",saved.id,2)).toThrow("fault audit");
    expect(vault.records("unified")[0]?.text).toBe("新要求");expect(vault.status()).toEqual(before);
  });
  it("UPGRADE.T02.106 expires temporary context without changing the long-term preference",async()=>{
    const {vault,advance}=await fixture();vault.saveRecord(record());
    vault.saveRecord(record("temporary",{kind:"context",text:"这次短一点",validUntil:1_800_000_001_000}));
    expect(vault.contextPreview("unified","delivery",null)[0]?.text).toBe("这次短一点");advance();
    expect(vault.contextPreview("unified","delivery",null)[0]?.text).toBe(record().text);
    expect(vault.contextPreview("unified","ungranted-purpose",null)).toEqual([]);
  });
  it("UPGRADE.T11.101 locks on restart; old backup never restores action authority",async()=>{
    const {vault,db,advance}=await fixture();vault.saveRecord(record());
    db.prepare("INSERT INTO personal_dispatches VALUES('d','o','pending',1,NULL,0)").run();
    const old=vault.status();vault.lock();advance();
    expect(()=>vault.records("unified")).toThrow("解锁");
    quarantineRestoredWork(db);
    expect(vault.status().authorityEpoch).toBeGreaterThan(old.authorityEpoch);
    expect(vault.status().restoreQuarantined).toBe(true);
    await vault.unlock(password);expect(vault.records("unified")).toHaveLength(1);
    expect(vault.status().restoreQuarantined).toBe(true);
    expect(db.prepare("SELECT state FROM personal_dispatches").get()).toEqual({state:"cancelled"});
    db.prepare("UPDATE personal_dispatches SET state='admitted'").run();quarantineRestoredWork(db);
    expect(db.prepare("SELECT state FROM personal_dispatches").get()).toEqual({state:"unknown"});
  });
  it("UPGRADE.T01.101 rejects wrong keys, concurrent unlocking and late completion after lock",async()=>{
    const {vault,advance}=await fixture();vault.lock();advance();
    await expect(vault.unlock("wrong long recovery phrase")).rejects.toThrow("口令错误");advance();
    const pending=vault.unlock(password);await expect(vault.unlock(password)).rejects.toThrow("正在处理");
    vault.lock();await expect(pending).rejects.toThrow("取消");expect(vault.status().state).toBe("locked");
    advance();await vault.unlock(password);expect(vault.status().state).toBe("unlocked");
  });
  it("UPGRADE.T01.102 an obsolete initializer cannot clear a newer unlock generation",async()=>{
    const db=new Database(":memory:");let now=1000;const vault=new PersonalVault(db,()=>now);resources.push({vault,db});
    const old=vault.initialize(password).catch(error=>error as Error);vault.lock();now+=2000;
    const current=vault.initialize(password);await old;await current;
    expect(vault.status().state).toBe("unlocked");expect(vault.spaces()[0]?.id).toBe("unified");
  });
});
