import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {randomUUID} from "node:crypto";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {installUpgradeWriteWatermark,inspectUpgradeWrites} from "../apps/gateway/src/upgrade-write-watermark.js";
function fixture(){
  const root=mkdtempSync(join(tmpdir(),"anyvia-upgrade-watermark-"));
  if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error("Invalid fixture path");
  const path=join(root,"public.sqlite"),db=new Database(path);
  db.exec("CREATE TABLE records(value TEXT); CREATE TABLE sqlitex_user_records(value TEXT); INSERT INTO records VALUES('PUBLIC original')");
  return {root,path,db,cleanup:()=>{if(db.open)db.close();rmSync(root,{recursive:true,force:true});}};
}
it("UPGRADE.T11.370 durable actual SQLite writes survive reopen and cannot enter clean rollback branch",()=>{
  const f=fixture();let reopened:Database.Database|undefined;
  try{const mark=installUpgradeWriteWatermark(f.db,randomUUID());expect(inspectUpgradeWrites(f.db,mark)).toBe("unchanged");
    f.db.prepare("INSERT INTO sqlitex_user_records VALUES(?)").run("PUBLIC new write");f.db.close();reopened=new Database(f.path);
    expect(inspectUpgradeWrites(reopened,mark)).toBe("changed");expect(reopened.prepare("SELECT value FROM sqlitex_user_records").get()).toEqual({value:"PUBLIC new write"});
  }finally{reopened?.close();f.cleanup();}
});
it("UPGRADE.T11.371 rolled back business transaction rolls back its watermark; missing state prevents new writes",()=>{
  const f=fixture();try{const mark=installUpgradeWriteWatermark(f.db,randomUUID());
    expect(()=>f.db.transaction(()=>{f.db.exec("UPDATE records SET value='PUBLIC rejected'");throw Error("PUBLIC rollback");})()).toThrow("PUBLIC rollback");
    expect(inspectUpgradeWrites(f.db,mark)).toBe("unchanged");expect(f.db.prepare("SELECT value FROM records").get()).toEqual({value:"PUBLIC original"});
    f.db.exec("DELETE FROM anyvia_upgrade_write_watermark");expect(()=>f.db.exec("DELETE FROM records")).toThrow("watermark unavailable");expect(()=>inspectUpgradeWrites(f.db,mark)).toThrow("damaged");
  }finally{f.cleanup();}
});
it("UPGRADE.T11.372 exact trigger restoration after uncovered mutation still invalidates captured schema generation",()=>{
  const f=fixture();try{const mark=installUpgradeWriteWatermark(f.db,randomUUID());
    const trigger=f.db.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' AND tbl_name='records' AND sql LIKE '%AFTER UPDATE%'").get() as {name:string;sql:string};
    f.db.exec('DROP TRIGGER "'+trigger.name+'"');f.db.exec("UPDATE records SET value='PUBLIC uncovered'");f.db.exec(trigger.sql);
    expect(()=>inspectUpgradeWrites(f.db,mark)).toThrow("coverage changed");expect(()=>installUpgradeWriteWatermark(f.db,randomUUID())).toThrow("already watched");
  }finally{f.cleanup();}
});
