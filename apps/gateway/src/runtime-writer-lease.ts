import Database from "better-sqlite3";
import {realpathSync} from "node:fs";
import {resolve} from "node:path";
import {ensurePrivateSqlite,assertSafeWritableFile,existingSqliteSidecarIdentities,finalizePrivateSqlite,type PrivateCreationTracker} from "./private-fs.js";
/** Process exclusion only. This dedicated lock database contains no business
 * rows (journal_mode=MEMORY holds only disposable lock-file rollback state) and never holds a transaction in the authoritative business database.
 * An obtainable lease proves nothing about an older, nonparticipating writer. */
export class RuntimeWriterLease {
 private closed=false;
 private constructor(private lock:Database.Database,readonly databasePath:string,readonly lockPath:string,private databaseIdentity:{dev:number;ino:number|bigint},private lockIdentity:{dev:number;ino:number|bigint}){}
 static acquire(path:string,tracker?:PrivateCreationTracker):RuntimeWriterLease|null {
  if(path===":memory:")return null;
  ensurePrivateSqlite(path,tracker);const canonical=realpathSync(resolve(path)),business=assertSafeWritableFile(canonical),lockPath=canonical+".writer-lease.sqlite";
  ensurePrivateSqlite(lockPath,tracker);const prior=existingSqliteSidecarIdentities(lockPath),identity=assertSafeWritableFile(lockPath),lock=new Database(lockPath,{timeout:0});
  try{lock.pragma("busy_timeout=0");if(lock.pragma("journal_mode=MEMORY",{simple:true})!=="memory")throw Error("维护锁临时日志模式不可用");lock.exec("BEGIN IMMEDIATE");finalizePrivateSqlite(lockPath,prior,tracker);const value=new RuntimeWriterLease(lock,canonical,lockPath,{dev:business.dev,ino:business.ino},{dev:identity.dev,ino:identity.ino});value.assertCurrent();return value;}
  catch(error){lock.close();throw new Error("此资料库已有写者或维护锁不可验证；请明确停止原写者后重试",{cause:error});}
 }
 assertCurrent():void {
  if(this.closed||!this.lock.inTransaction)throw Error("写者租约已失效");
  for(const [path,identity] of [[this.databasePath,this.databaseIdentity],[this.lockPath,this.lockIdentity]] as const){const actual=assertSafeWritableFile(path);if(actual.dev!==identity.dev||actual.ino!==identity.ino||realpathSync(path)!==path)throw Error("写者租约绑定的文件身份已变化");}
 }
 close():void {if(this.closed)return;try{if(this.lock.inTransaction)this.lock.exec("ROLLBACK");}finally{this.lock.close();this.closed=true;}}
}
