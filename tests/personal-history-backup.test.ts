import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { mkdtempSync } from "../apps/gateway/src/windows-private-fs.js";
import { writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import { Store } from "../apps/gateway/src/store.js";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalDispatch, dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { createBackup, prepareRestore, verifyBackup } from "../apps/gateway/src/backup.js";
import type { PersonalRecordInput } from "@anyvia/contracts/types";

it("UPGRADE.T11.302 real backup roundtrip preserves each historical body and source without restoring action rights", { timeout: 60_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-history-backup-"));
  const dbPath = join(directory, "state.sqlite"), store = new Store(dbPath);
  let now = 1_900_000_000_000;
  const vault = new PersonalVault(store.database, () => now);
  const phrase = "history-roundtrip-public-fixture-recovery-phrase";
  writePrivateFileExclusive(join(directory, ".env"), "\n");
  writePrivateFileExclusive(join(directory, "events.jsonl"), "");
  const input = (spaceId: string, event: string, text: string): PersonalRecordInput => ({
    spaceId, kind: "fact", semanticKey: event, text, purposes: ["reply"], validUntil: now + 1000, caseId: null,
    source: { namespace: "history-roundtrip-fixture", eventId: event, revision: 1, actor: "owner", derivedFrom: [] },
  });
  try {
    await vault.initialize(phrase);
    const spaces = ["unified", vault.createSpace("第二空间").id];
    const expected = [];
    for (const spaceId of spaces) {
      const first = vault.saveRecord(input(spaceId, `original-${spaceId}`, "原始正文 / first body"));
      const second = vault.saveRecord(input(spaceId, `edited-${spaceId}`, "第二版正文 / edited body"), { id: first.id, revision: 1 });
      const third = vault.confirmRecord(spaceId, first.id, second.revision);
      expected.push({ spaceId, id: first.id, versions: [1, 2, 3].map(revision => vault.recordVersion(spaceId, first.id, revision)) });
      expect(third.revision).toBe(3);
    }
    const erased = vault.saveRecord(input("unified", "deleted-before-backup", "should not be restored"));
    vault.deleteRecord("unified", erased.id, erased.revision);
    const service = new PersonalDispatch(store.database, vault, () => now);
    const payload = { question: "fixture only" }, selected = expected[0]!;
    const grantInput = { hostId: "fixture-host", connectionId: "fixture-connection", sessionId: "fixture-session", nativeRequestId: null,
      spaceId: "unified", purpose: "reply", recordIds: [selected.id], parameterDigest: dispatchEffectDigest(payload), expiresAt: now + 60000,
      maxCalls: 1, maxCostMicros: 0, costUnit: "unit" };
    const grant = service.createGrant(grantInput);
    const dispatch = service.enqueue({ id: randomUUID(), grantId: grant.id, grantRevision: grant.revision, hostId: grant.hostId,
      connectionId: grant.connectionId, sessionId: grant.sessionId, nativeRequestId: null,
      recordRevisions: { [selected.id]: 3 }, expiresAt: now + 60000, maxCostMicros: 0, payload });
    now += 2000;
    expect(vault.contextPreview("unified", "reply", null)).toEqual([]);
    const before = vault.status(), oldCursor = vault.recordHistory("unified", selected.id, 1).nextCursor!;
    const backup = await createBackup({ DOTENV_CONFIG_PATH: join(directory, ".env"), OCTO_DB_PATH: dbPath,
      OCTO_EVENT_LOG: join(directory, "events.jsonl"), OCTO_BACKUP_DIR: join(directory, "backups") }, process.cwd());
    expect(verifyBackup(backup.backup).status).toBe("verified");
    const target = join(directory, "restored");
    expect(prepareRestore(backup.backup, target).status).toBe("prepared");
    const restored = new Store(join(target, "octoooo.sqlite")), restoredVault = new PersonalVault(restored.database, () => now + 2000);
    try {
      expect(restoredVault.status()).toMatchObject({ state: "locked", restoreQuarantined: true });
      await restoredVault.unlock(phrase);
      expect(restoredVault.contextPreview("unified", "reply", null)).toEqual([]);
      for (const record of expected) {
        expect(restoredVault.recordHistory(record.spaceId, record.id)).toMatchObject({ currentRevision: 3, historyStartRevision: 1, earlierVersionsUnavailable: false });
        for (const version of record.versions) expect(restoredVault.recordVersion(record.spaceId, record.id, version.record.revision)).toEqual(version);
      }
      expect(() => restoredVault.recordVersion("unified", erased.id, 1)).toThrow("资料不存在");
      expect(() => restoredVault.saveRecord({ ...input("unified", "deleted-before-backup", "should not be restored"), validUntil: null })).toThrow("旧来源");
      expect(() => restoredVault.recordHistory("unified", selected.id, 1, oldCursor)).toThrow("失效");
      const restoredDispatch = new PersonalDispatch(restored.database, restoredVault, () => now + 2000);
      expect(restoredDispatch.inspect(dispatch.id).state).toBe("unknown");
      expect(() => restoredDispatch.createGrant(grantInput)).toThrow("隔离");
      expect(restoredVault.status().authorityEpoch).toBeGreaterThan(before.authorityEpoch);
      expect(restoredVault.status().restrictionSequence).toBeGreaterThanOrEqual(before.restrictionSequence);
      expect(restoredVault.status().restoreQuarantined).toBe(true);
    } finally { restoredVault.dispose(); restored.close(); }
  } finally { vault.dispose(); store.close(); rmSync(directory, { recursive: true, force: true }); }
});
