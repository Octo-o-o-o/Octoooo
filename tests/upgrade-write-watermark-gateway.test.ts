import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {randomUUID} from "node:crypto";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {installUpgradeWriteWatermark,inspectUpgradeWrites} from "../apps/gateway/src/upgrade-write-watermark.js";
it("UPGRADE.T11.373 real fully migrated Gateway store and Vault writes invalidate original upgrade rollback checkpoint",async()=>{
  const root=mkdtempSync(join(tmpdir(),"anyvia-upgrade-real-store-"));
  if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error("Invalid fixture path");
  const store=new Store(join(root,"gateway.sqlite")),vault=new PersonalVault(store.database);
  try{
    const mark=installUpgradeWriteWatermark(store.database,randomUUID());
    expect(inspectUpgradeWrites(store.database,mark)).toBe("unchanged");
    await vault.initialize("PUBLIC isolated upgrade watermark recovery phrase");
    expect(vault.status().state).toBe("unlocked");
    expect(inspectUpgradeWrites(store.database,mark)).toBe("changed");
  }finally{vault.dispose();store.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);
