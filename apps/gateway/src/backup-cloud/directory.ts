import {constants,readSync,writeSync,fsyncSync,readdirSync,lstatSync,statfsSync,linkSync,unlinkSync} from 'node:fs';
import {openSync,closeSync} from '../windows-private-fs.js';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {setImmediate as yieldIO} from 'node:timers/promises';
import {assertSafeReadableFile,assertSafeWritableFile,ensurePrivateDirectory,hashRegularFileNoFollow} from '../private-fs.js';
import {BackupFailure,backupObjectName,type BackupBackend,type BackupDirectoryProfile,type BackupObject,type BackupUploadCheckpoint} from './types.js';
/** A directory is an explicitly chosen export target; it never silently becomes a cloud provider. */
export class DirectoryBackupBackend implements BackupBackend {
 private identity:string;
 constructor(private profile:BackupDirectoryProfile){ensurePrivateDirectory(profile.directory);this.identity=this.binding();}
 private binding(){const s=lstatSync(this.profile.directory);if(!s.isDirectory()||s.isSymbolicLink())throw new BackupFailure('identity','备份目录不是独立的真实目录');return createHash('sha256').update(JSON.stringify([this.profile.directory,s.dev,s.ino])).digest('hex');}
 private guard(signal:AbortSignal){signal.throwIfAborted();if(this.binding()!==this.identity)throw new BackupFailure('identity','备份目标目录已经变化');}
 private path(object:BackupObject){if(!backupObjectName(object.name)||object.id!==object.name)throw new BackupFailure('identity','备份对象不属于所选目录');return join(this.profile.directory,object.name);}
 async probe(signal:AbortSignal){this.guard(signal);const volume=statfsSync(this.profile.directory),remaining=volume.bavail*volume.bsize;return {accountBinding:this.identity,quotaRemaining:Number.isSafeInteger(remaining)&&remaining>=0?remaining:null};}
 async objects(signal:AbortSignal){this.guard(signal);return readdirSync(this.profile.directory).filter(backupObjectName).map(name=>{const s=assertSafeReadableFile(join(this.profile.directory,name));return {id:name,name,size:s.size};});}
 async upload(name:string,source:string,size:number,checkpoint:BackupUploadCheckpoint,save:(v:BackupUploadCheckpoint)=>void,signal:AbortSignal){this.guard(signal);const object={id:name,name,size},destination=this.path(object),partial=destination+'.partial';const src=assertSafeReadableFile(source);if(src.size!==size)throw new BackupFailure('integrity','待上传文件容量已变化');
  try{const found=assertSafeReadableFile(destination);if(found.size!==size||hashRegularFileNoFollow(destination).sha256!==hashRegularFileNoFollow(source).sha256)throw new BackupFailure('conflict','目标已存在不同内容的备份');save({offset:size,object});return object;}catch(error){try{lstatSync(destination);throw error;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
  let offset=0,fd:number;try{const found=assertSafeWritableFile(partial);offset=found.size;if(offset>size)throw new BackupFailure('integrity','目录续传长度异常');fd=openSync(partial,constants.O_WRONLY|constants.O_APPEND|constants.O_NOFOLLOW);}catch(error){try{lstatSync(partial);throw error;}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw error;}fd=openSync(partial,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);}
  const input=openSync(source,constants.O_RDONLY|constants.O_NOFOLLOW);try{save({offset});const buffer=Buffer.alloc(1024*1024);while(offset<size){this.guard(signal);const n=readSync(input,buffer,0,Math.min(buffer.length,size-offset),offset);if(!n)throw new BackupFailure('integrity','待上传文件提前结束');let written=0;while(written<n)written+=writeSync(fd,buffer,written,n-written);offset+=n;fsyncSync(fd);save({offset});await yieldIO();}buffer.fill(0);fsyncSync(fd);}finally{closeSync(fd);closeSync(input);}this.guard(signal);if(hashRegularFileNoFollow(partial).sha256!==hashRegularFileNoFollow(source).sha256)throw new BackupFailure('integrity','目录续传副本校验失败');linkSync(partial,destination);unlinkSync(partial);save({offset:size,object});return object;
 }
 async read(object:BackupObject,offset:number,maxBytes:number,signal:AbortSignal){this.guard(signal);const path=this.path(object),s=assertSafeReadableFile(path);if(s.size!==object.size||offset<0||offset>s.size||maxBytes<1)throw new BackupFailure('integrity','目录恢复对象长度不符');const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const buffer=Buffer.alloc(Math.min(maxBytes,s.size-offset));const n=readSync(fd,buffer,0,buffer.length,offset);return buffer.subarray(0,n);}finally{closeSync(fd);}}
 async remove(object:BackupObject,signal:AbortSignal){this.guard(signal);const path=this.path(object),s=assertSafeWritableFile(path);if(s.size!==object.size)throw new BackupFailure('identity','删除前备份对象已变化');unlinkSync(path);}
}
