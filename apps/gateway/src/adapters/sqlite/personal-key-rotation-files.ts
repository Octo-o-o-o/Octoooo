import {createHash} from "node:crypto";
import {constants,readSync,fstatSync as statBigint,type BigIntStats} from "node:fs";
import {isAbsolute,join} from "node:path";
import type Database from "better-sqlite3";
import {assertExistingDedicatedDirectory,assertSafeReadableFile,ensurePrivateDirectory,inspectPersistentPath,writePrivateFileExclusive} from "../../private-fs.js";
import {openSync,fstatSync,closeSync} from "../../windows-private-fs.js";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,MAX_FRAME=2*1024*1024;
const hash=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
type FileIntent={job_id:string;attachment_id:string;chunk_index:number;old_blob_id:string;new_blob_id:string;old_byte_length:number;new_byte_length:number;old_sha256:string;new_sha256:string;verified:number};
/** Exact intent must precede disk creation. An uncheckpointed existing file is authenticated, never overwritten. */
export class PersonalRotationChunkFiles {
 constructor(private readonly db:Database.Database,private readonly root:string,private readonly repair=false){if(!isAbsolute(root))throw new Error("Rotation attachment directory must be absolute");if(inspectPersistentPath(root).exists)assertExistingDedicatedDirectory(root);}
 private path(blob:string,index:number):string{if(!uuid.test(blob)||!Number.isSafeInteger(index)||index<0||index>=1024)throw new Error("Invalid rotation chunk path");return join(this.root,blob,`${index}.chunk`);}
 private read(blob:string,index:number,expected?:number):Buffer{
  const path=this.path(blob,index);assertExistingDedicatedDirectory(this.root);assertExistingDedicatedDirectory(join(this.root,blob));assertSafeReadableFile(path);const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);let bytes:Buffer|undefined;
  try{const before=fstatSync(fd);if(!before.isFile()||before.nlink!==1||before.size<1||before.size>MAX_FRAME||(expected!==undefined&&before.size!==expected))throw new Error("Rotation chunk file size or identity invalid");bytes=Buffer.alloc(before.size);let offset=0;while(offset<bytes.length){const n=readSync(fd,bytes,offset,bytes.length-offset,offset);if(!n)throw new Error("Rotation chunk truncated");offset+=n;}const after=fstatSync(fd);if(after.size!==before.size||after.ino!==before.ino||after.dev!==before.dev)throw new Error("Rotation chunk changed while reading");const result=bytes;bytes=undefined;return result;}finally{bytes?.fill(0);closeSync(fd);}
 }
 /** Physical reread used immediately before retiring recovery material, never a cached verified bit. */
 openCurrent(blob:string,index:number,byteLength:number,sha256:string):{frame:Buffer;lease:{assertCurrent():void;release():void}}{
  const path=this.path(blob,index);assertExistingDedicatedDirectory(this.root);assertExistingDedicatedDirectory(join(this.root,blob));assertSafeReadableFile(path);
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);let frame:Buffer|undefined,kept=false,closed=false;
  try{const before=statBigint(fd,{bigint:true});if(!before.isFile()||before.nlink!==1n||before.size!==BigInt(byteLength)||byteLength<1||byteLength>MAX_FRAME)throw new Error("Retirement frame identity or length changed");
   frame=Buffer.alloc(byteLength);let offset=0;while(offset<frame.length){const n=readSync(fd,frame,offset,frame.length-offset,offset);if(!n)throw new Error("Retirement frame truncated");offset+=n;}
   const same=(s:BigIntStats)=>s.dev===before.dev&&s.ino===before.ino&&s.size===before.size&&s.nlink===1n&&s.mtimeNs===before.mtimeNs&&s.ctimeNs===before.ctimeNs;
   const assertCurrent=()=>{if(closed||!same(statBigint(fd,{bigint:true})))throw new Error("Authenticated retirement frame changed before commit");assertSafeReadableFile(path);const current=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{if(!same(statBigint(current,{bigint:true})))throw new Error("Authenticated retirement path was replaced");}finally{closeSync(current);}};
   assertCurrent();if(hash(frame)!==sha256)throw new Error("Current rotation attachment differs from its authenticated manifest");
   const result={frame,lease:{assertCurrent,release(){if(!closed){closed=true;closeSync(fd);}}}};frame=undefined;kept=true;return result;
  }finally{frame?.fill(0);if(!kept)closeSync(fd);}
 }
 private intent(jobId:string,id:string,index:number,revision:number,phase:"rewrap"|"verify"="rewrap"):FileIntent{
  const job=this.db.prepare("SELECT job_id,revision,phase FROM personal_key_rotation WHERE singleton=1").get() as {job_id:string;revision:number;phase:string}|undefined;
  if(!job||job.job_id!==jobId||job.revision!==revision||job.phase!==(this.repair?"retire":phase))throw new Error("Rotation file job CAS changed");const intent=this.db.prepare(`SELECT * FROM ${this.repair?"personal_key_rotation_repair_files":"personal_key_rotation_files"} WHERE job_id=? AND attachment_id=? AND chunk_index=?`).get(jobId,id,index) as FileIntent|undefined;
  if(!intent||intent.old_blob_id===intent.new_blob_id||!this.db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? AND blob_id=?").get(jobId,intent.old_blob_id)||!this.db.prepare("SELECT 1 FROM personal_key_rotation_blob_pins WHERE job_id=? AND blob_id=?").get(jobId,intent.new_blob_id))throw new Error("Rotation file has no pinned durable intent");return intent;
 }
 readOriginal(jobId:string,id:string,index:number,revision:number,phase:"rewrap"|"verify"="rewrap"):Buffer{const intent=this.intent(jobId,id,index,revision,phase),bytes=this.read(intent.old_blob_id,index,intent.old_byte_length);if(hash(bytes)!==intent.old_sha256){bytes.fill(0);throw new Error("Original chunk differs from durable intent");}return bytes;}
 readStaged(jobId:string,id:string,index:number,revision:number):Buffer{const intent=this.intent(jobId,id,index,revision,"verify");if(!intent.verified)throw new Error("Rotation chunk write not checkpointed");const bytes=this.read(intent.new_blob_id,index,intent.new_byte_length);if(hash(bytes)!==intent.new_sha256){bytes.fill(0);throw new Error("Staged chunk differs from durable manifest");}return bytes;}
 persist(jobId:string,id:string,index:number,revision:number,frame:Buffer,authenticate:(frame:Buffer)=>void):{sha256:string;byteLength:number;recoveredExisting:boolean}{
  const intent=this.intent(jobId,id,index,revision);if(frame.length<1||frame.length>MAX_FRAME)throw new Error("Rotation frame exceeds bound");const directory=join(this.root,intent.new_blob_id),path=this.path(intent.new_blob_id,index);ensurePrivateDirectory(this.root);ensurePrivateDirectory(directory);
  const existed=inspectPersistentPath(path).exists;if(!existed)writePrivateFileExclusive(path,frame);const persisted=this.read(intent.new_blob_id,index);try{
   authenticate(persisted);const digest=hash(persisted);if(intent.verified&&(intent.new_sha256!==digest||intent.new_byte_length!==persisted.length))throw new Error("Previously verified rotation chunk changed");
   this.db.transaction(()=>{const current=this.intent(jobId,id,index,revision);if(current.old_blob_id!==intent.old_blob_id||current.new_blob_id!==intent.new_blob_id||current.old_sha256!==intent.old_sha256)throw new Error("Rotation file intent changed during durable write");this.db.prepare(`UPDATE ${this.repair?"personal_key_rotation_repair_files":"personal_key_rotation_files"} SET new_byte_length=?,new_sha256=?,verified=1 WHERE job_id=? AND attachment_id=? AND chunk_index=?`).run(persisted.length,digest,jobId,id,index);}).immediate();
   return{sha256:digest,byteLength:persisted.length,recoveredExisting:existed};
  }finally{persisted.fill(0);}
 }
}
