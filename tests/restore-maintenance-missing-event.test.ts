import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import Database from "better-sqlite3";
import { expect, test } from "vitest";
import { mkdtempSync } from "../apps/gateway/src/windows-private-fs.js";
import { writePrivateFileExclusive } from "../apps/gateway/src/private-fs.js";
import { RestoreMaintenanceJournal } from "../apps/gateway/src/restore-maintenance-journal.js";

test("UPGRADE.T11.409 missing latest preparation event cannot fall back to older terminal operation", () => {
 const home=mkdtempSync(join(tmpdir(),"anyvia-root-audit-gap-"));
 if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("cleanup path invalid");
 writePrivateFileExclusive(join(home,"gateway.env"),"PUBLIC_ORIGINAL=1\n");
 const journal=new RestoreMaintenanceJournal(home),direct=new Database(journal.path);
 try {
  const first=journal.begin();journal.rollbackBeforeStart(first.id,first.revision);
  const second=journal.begin();expect(journal.current()?.id).toBe(second.id);
  direct.prepare("DELETE FROM restore_events WHERE operation_id=?").run(second.id);
  expect(()=>journal.current()).toThrow();
  expect(()=>journal.selectedEnv()).toThrow();
 } finally { direct.close();journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100}); }
});
