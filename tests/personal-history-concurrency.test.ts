import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it, vi } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";

it("UPGRADE.T02.556 a concurrent committed deletion cannot disclose a historical body already decoded", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-history-race-")), path = join(directory, "vault.sqlite");
  const db = new Database(path), vault = new PersonalVault(db);
  let other: Database.Database | undefined, writer: PersonalVault | undefined, restore: (() => void) | undefined;
  try {
    await vault.initialize("public-history-concurrency-recovery");
    const record = vault.saveRecord({spaceId:"unified",kind:"fact",semanticKey:"race",text:"Public historical body",purposes:["reply"],validUntil:null,caseId:null,
      source:{namespace:"history-race",eventId:"1",revision:1,actor:"owner",derivedFrom:[]}});
    other = new Database(path); writer = new PersonalVault(other); await writer.unlock("public-history-concurrency-recovery");
    // Execute real decryption, then a real second-connection deletion at this read boundary.
    const internal = vault as unknown as {readInContext(...args: unknown[]): unknown};
    const original = internal.readInContext; let deleted = false;
    const spy = vi.spyOn(internal, "readInContext").mockImplementation(function (...args) {
      const value = original.apply(vault, args);
      if (!deleted) { deleted = true; writer!.deleteRecord("unified", record.id, record.revision); }
      return value;
    });
    restore = () => spy.mockRestore();
    expect(() => vault.recordVersion("unified", record.id, 1)).toThrow(/变化|不存在/);
    expect(deleted).toBe(true);
    expect(other.prepare("SELECT envelope FROM personal_record_versions WHERE record_id=?").get(record.id)).toEqual({envelope:""});
  } finally {
    restore?.(); writer?.dispose(); other?.close(); vault.dispose(); db.close();
    rmSync(directory, {recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
});
