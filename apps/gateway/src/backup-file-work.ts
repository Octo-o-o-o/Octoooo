import {constants,fsyncSync,ftruncateSync,readdirSync,writeSync} from 'node:fs';
import {join,relative,resolve,isAbsolute} from 'node:path';
import {openSync,closeSync,fstatSync,lstatSync,type PrivateStats} from './windows-private-fs.js';
import {PrivateCreationTracker,ensurePrivateDirectory,readPrivateFileSync,writePrivateFileExclusive,assertSafeReadableFile} from './private-fs.js';
type Owned={path:string;dev:number;ino:string};
/** Keep empty metadata for audit; release contents through a verified open
 * descriptor. Never recursively delete a pathname or claim secure erasure. */
export class BackupFileWork extends PrivateCreationTracker {
 private readonly owned=new Map<string,Owned>();
 private readonly journal:string;
 private readonly journalFd:number;
 constructor(readonly directory:string){super();ensurePrivateDirectory(directory);this.journal=join(directory,'owned-files.jsonl');writePrivateFileExclusive(this.journal,'');this.journalFd=openSync(this.journal,constants.O_WRONLY|constants.O_APPEND|constants.O_NOFOLLOW);}
 private log(item:Owned){const bytes=Buffer.from(JSON.stringify(item)+'\n');let at=0;while(at<bytes.length){const n=writeSync(this.journalFd,bytes,at,bytes.length-at);if(n<=0)throw Error('备份清理凭证写入失败');at+=n;}fsyncSync(this.journalFd);}
 close(){closeSync(this.journalFd);}
 override recordFile(path:string,stats:PrivateStats){super.recordFile(path,stats);const item={path:resolve(path),dev:stats.dev,ino:String(stats.ino)};this.within(item.path);this.owned.set(item.path,item);this.log(item);}
 capture(path:string){this.recordFile(path,lstatSync(path));}
 rename(from:string,to:string){for(const item of [...this.owned.values()])if(item.path===from||item.path.startsWith(from+ (process.platform==='win32'?'\\':'/'))){const path=join(to,relative(from,item.path));const next={...item,path};this.owned.set(path,next);this.log(next);}}
 private within(path:string){const part=relative(this.directory,path);if(!part||part==='..'||part.startsWith('..'+(process.platform==='win32'?'\\':'/'))||isAbsolute(part))throw Error('备份工作文件越界');}
 release(keep?:string){return releaseOwned(this.directory,[...this.owned.values()],keep);}
}
function releaseOwned(directory:string,items:Owned[],keep?:string){let released=0;const pending:string[]=[];
 for(const item of items){const part=relative(directory,item.path);if(!part||part.startsWith('..')||isAbsolute(part)){pending.push('invalid-entry');continue;}if(keep&&(item.path===keep||item.path.startsWith(keep+(process.platform==='win32'?'\\':'/'))))continue;
  let fd:number|undefined;try{lstatSync(item.path);const safe=assertSafeReadableFile(item.path);if(safe.dev!==item.dev||String(safe.ino)!==item.ino||safe.nlink!==1)throw Error('identity changed');fd=openSync(item.path,constants.O_WRONLY|constants.O_NOFOLLOW);const current=fstatSync(fd);if(!current.isFile()||current.nlink!==1||current.dev!==item.dev||String(current.ino)!==item.ino)throw Error('identity changed');ftruncateSync(fd,0);fsyncSync(fd);released++;}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')pending.push(part);}finally{if(fd!==undefined)closeSync(fd);}
 }
 return {released,pending,status:pending.length?'cleanup_pending':'contents_released'};
}
export function backupWorkUsage(root:string){ensurePrivateDirectory(root);let bytes=0,files=0;const scan=(path:string,depth:number)=>{if(depth>12)throw Error('备份工作目录层级异常');for(const entry of readdirSync(path)){const child=join(path,entry),stat=lstatSync(child);if(stat.isSymbolicLink()||stat.nlink>1&&!stat.isDirectory())throw Error('备份工作目录存在不安全文件');if(stat.isDirectory())scan(child,depth+1);else if(stat.isFile()){bytes+=stat.size;files++;if(files>100000||bytes>10*1024**3)throw Error('备份暂存达到 10 GiB 或文件数量上限，请先清理已完成任务');}else throw Error('备份工作目录类型异常');}};scan(root,0);return {bytes,files};}
export function cleanBackupWork(directory:string){const journal=join(directory,'owned-files.jsonl');if(assertSafeReadableFile(journal).size>8*1024**2)throw Error('清理凭证超限');const latest=new Map<string,Owned>();for(const line of readPrivateFileSync(journal).split('\n').filter(Boolean)){const item=JSON.parse(line) as Owned;if(typeof item.path!=='string'||!Number.isSafeInteger(item.dev)||typeof item.ino!=='string'||!/^\d+$/.test(item.ino))throw Error('清理凭证无效');latest.set(item.path,item);}return releaseOwned(directory,[...latest.values()]);}
