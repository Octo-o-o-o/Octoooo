import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open,lstat,realpath,readlink,readdir,mkdir,symlink,chmod} from 'node:fs/promises';
import {join,dirname,resolve,relative,isAbsolute,sep} from 'node:path';

type Entry={path:string;sha256:string;bytes:number}|{path:string;link:string}|{path:string;directory:true};
/** Deployment input, never an Owner claim. The complete closure is fixed before
 * namespace creation; extra files, mutable parents and escaping links reject. */
export async function verifyOpenClawClosure(root:string,manifestPath:string,expectedSha256:string,signal:AbortSignal,snapshotRoot?:string):Promise<{root:string;manifestSha256:string;files:number;bytes:number}> {
 if(!['linux','darwin'].includes(process.platform)||!isAbsolute(root)||!isAbsolute(manifestPath)||!/^[a-f0-9]{64}$/.test(expectedSha256))throw Error('OpenClaw closure configuration invalid');
 const current=()=>{if(signal.aborted)throw new DOMException('Closure verification cancelled','AbortError');};
 const safeStat=async(path:string)=>{const s=await lstat(path);if(s.uid!==process.getuid?.()||(s.mode&0o022))throw Error('OpenClaw closure is not privately controlled');return s;};
 const rs=await safeStat(root);if(!rs.isDirectory()||rs.isSymbolicLink()||(rs.mode&0o077)||await realpath(root)!==root)throw Error('OpenClaw closure root unsafe');
 const mf=await open(manifestPath,constants.O_RDONLY|constants.O_NOFOLLOW);let raw:Buffer;
 try{const s=await mf.stat();if(!s.isFile()||s.uid!==process.getuid?.()||(s.mode&0o022)||s.size>32*1024*1024)throw Error('OpenClaw manifest unsafe');raw=await mf.readFile();}finally{await mf.close();}
 if(createHash('sha256').update(raw).digest('hex')!==expectedSha256)throw Error('OpenClaw manifest changed');
 const entries:Entry[]=JSON.parse(raw.toString('utf8'));if(!Array.isArray(entries)||!entries.length||entries.length>100000)throw Error('OpenClaw closure capacity invalid');
 if(snapshotRoot){if(!isAbsolute(snapshotRoot)||snapshotRoot===root||snapshotRoot.startsWith(root+sep))throw Error('OpenClaw snapshot must be independent');const d=await safeStat(snapshotRoot);if(!d.isDirectory()||d.isSymbolicLink()||(d.mode&0o077)||await realpath(snapshotRoot)!==snapshotRoot||(await readdir(snapshotRoot)).length)throw Error('OpenClaw snapshot root unsafe');}
 const seen=new Set<string>(),dirs=new Set<string>();let bytes=0;
 for(const e of entries){current();if(!e||typeof e.path!=='string'||!e.path.startsWith('node_modules/')||e.path.includes('\\')||e.path.includes('\0')||e.path.length>2048||e.path.split('/').length>24||e.path.split('/').some(p=>!p||p==='.'||p==='..')||seen.has(e.path))throw Error('OpenClaw closure path invalid');seen.add(e.path);if('directory' in e)dirs.add(e.path);let d=dirname(e.path);while(d!=='.'){dirs.add(d);d=dirname(d);}}
 for(const d of dirs){const s=await safeStat(join(root,d));if(!s.isDirectory()||s.isSymbolicLink())throw Error('OpenClaw closure directory changed');}
 if(new Set([...seen,...dirs]).size>100000)throw Error('OpenClaw complete closure entry capacity exceeded');
 if(snapshotRoot)for(const d of [...dirs].sort((a,b)=>a.split('/').length-b.split('/').length)){await mkdir(join(snapshotRoot,d),{mode:0o700});}
 for(const e of entries){current();const path=join(root,e.path),s=await lstat(path);
  if('directory' in e){if(Object.keys(e).sort().join(',')!=='directory,path'||e.directory!==true||!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid?.()||(s.mode&0o022))throw Error('OpenClaw closure directory invalid');dirs.add(e.path);}
  else if('link' in e){if(Object.keys(e).sort().join(',')!=='link,path'||typeof e.link!=='string'||!s.isSymbolicLink()||s.uid!==process.getuid?.()||isAbsolute(e.link)||await readlink(path)!==e.link)throw Error('OpenClaw closure link changed');const resolved=await realpath(path),rel=relative(join(root,'node_modules'),resolved);if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel)||!resolved.startsWith(resolve(root,'node_modules')+sep))throw Error('OpenClaw closure link escapes');if(snapshotRoot)await symlink(e.link,join(snapshotRoot,e.path));}
  else{if(Object.keys(e).sort().join(',')!=='bytes,path,sha256'||!/^[a-f0-9]{64}$/.test(e.sha256)||!Number.isSafeInteger(e.bytes)||e.bytes<0||e.bytes>256*1024*1024||!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.uid!==process.getuid?.()||(s.mode&0o022)||s.size!==e.bytes)throw Error('OpenClaw closure file invalid');bytes+=e.bytes;if(bytes>4*1024*1024*1024)throw Error('OpenClaw closure byte capacity exceeded');const fd=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);let output:Awaited<ReturnType<typeof open>>|undefined;try{if(snapshotRoot)output=await open(join(snapshotRoot,e.path),constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o400);const a=await fd.stat();if(a.dev!==s.dev||a.ino!==s.ino)throw Error('OpenClaw closure replaced');const h=createHash('sha256'),buffer=Buffer.allocUnsafe(65536);let position=0;while(true){current();const r=await fd.read(buffer,0,buffer.length,position);if(!r.bytesRead)break;position+=r.bytesRead;if(position>e.bytes)throw Error('OpenClaw closure exceeded registered bytes');h.update(buffer.subarray(0,r.bytesRead));if(output){let sent=0;while(sent<r.bytesRead){const written=await output.write(buffer,sent,r.bytesRead-sent,position-r.bytesRead+sent);if(written.bytesWritten<1)throw Error('OpenClaw snapshot short write');sent+=written.bytesWritten;}}}const b=await fd.stat();if(position!==e.bytes||a.size!==b.size||a.mtimeMs!==b.mtimeMs||a.ctimeMs!==b.ctimeMs||h.digest('hex')!==e.sha256)throw Error('OpenClaw closure contents changed');}finally{try{await output?.close();}finally{await fd.close();}}}
 }
 // Inventory is exact, including empty or unexpected new directories. No dynamic
 // plugin/package insertion may become a namespace input outside the manifest.
 for(const d of dirs){current();for(const name of await readdir(join(root,d))){const p=d+'/'+name;if(!seen.has(p)&&!dirs.has(p))throw Error('OpenClaw closure contains unregistered input');}}
 const after=await safeStat(root);if(after.dev!==rs.dev||after.ino!==rs.ino)throw Error('OpenClaw closure root changed');
 if(snapshotRoot){for(const d of [...dirs].sort((a,b)=>b.split('/').length-a.split('/').length))await chmod(join(snapshotRoot,d),0o500);await chmod(snapshotRoot,0o500);}
 return{root:snapshotRoot??root,manifestSha256:expectedSha256,files:entries.length,bytes};
}
