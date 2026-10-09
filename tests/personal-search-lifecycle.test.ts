import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

// An isolated process has no HTTP polling timer to keep a requested rebuild alive.
// beforeExit observes the real work queue rather than inspecting a timer flag.
it.each(["complete", "lock", "dispose"] as const)("UPGRADE.T02.717 requested search work finishes or clears before process exit: %s", async mode => {
  const moduleUrl = pathToFileURL(resolve("apps/gateway/src/adapters/sqlite/personal-vault.ts")).href;
  const source = `
    import Database from 'better-sqlite3';
    import { PersonalVault } from ${JSON.stringify(moduleUrl)};
    const db = new Database(':memory:');
    const vault = new PersonalVault(db, () => 1900000000000, {batchSize:1});
    await vault.initialize('public-search-lifecycle-recovery');
    for(let i=0;i<40;i++) vault.saveRecord({spaceId:'unified',kind:'fact',semanticKey:'record-'+i,
      text:'Public lifecycle text '+i,purposes:['test'],validUntil:null,caseId:null,
      source:{namespace:'lifecycle',eventId:String(i),revision:1,actor:'owner',derivedFrom:[]}});
    vault.searchRecords({spaceId:'unified'});
    const mode = ${JSON.stringify(mode)};
    if(mode !== 'complete') setImmediate(() => mode === 'lock' ? vault.lock() : vault.dispose());
    process.once('beforeExit', () => {
      const diagnostics = vault.searchDiagnostics();
      const complete = diagnostics.queueLength === 0 && (mode === 'complete'
        ? diagnostics.partitions.length === 1 && diagnostics.partitions[0].state === 'ready' && diagnostics.partitions[0].indexed === 40
        : diagnostics.partitions.length === 0 && diagnostics.indexBytes === 0);
      console.log(JSON.stringify({mode,complete,diagnostics}));
      vault.dispose(); db.close(); if(!complete) process.exitCode=1;
    });
  `;
  const result = await promisify(execFile)(process.execPath, ["--import", "tsx", "--input-type=module", "-e", source],
    { cwd: process.cwd(), timeout: 15000, maxBuffer: 64 * 1024 });
  const observed = JSON.parse(result.stdout.trim());
  expect(observed).toMatchObject({ mode, complete: true, diagnostics: { queueLength: 0 } });
});
