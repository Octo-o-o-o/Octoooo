import {constants,openSync,fstatSync,closeSync,readFileSync,existsSync,lstatSync,realpathSync,mkdirSync,writeFileSync,fsyncSync} from 'node:fs';
import {isAbsolute,dirname,resolve,join,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {HostError} from '@anyvia/contracts/host';
import {randomUUID} from 'node:crypto';
import {hostPrivatePublisher} from './private-publisher.js';
interface PrivateFileBinding {open(path:string,flags:number):number;isPrivate(fd:number):boolean;release(fd:number):void;mkdir(path:string):void}
let binding:PrivateFileBinding|undefined;
function windowsBinding(){if(!binding){const require=createRequire(import.meta.url);binding=existsSync(fileURLToPath(new URL('./anyvia-private-fs.node',import.meta.url)))?require('./anyvia-private-fs.node') as PrivateFileBinding:require('../../../artifacts/windows-native/anyvia-private-fs.node') as PrivateFileBinding;}return binding;}
/** Uses the existing project native owner/DACL check; no chmod approximation. */
export function readHostFile(path:string,secret=true,maximumBytes=1048576):Buffer{
  if(!isAbsolute(path)||!Number.isSafeInteger(maximumBytes)||maximumBytes<1)throw new HostError('INVALID_REQUEST');
  const native=process.platform==='win32'?windowsBinding():null;
  if(!native){const pathStat=lstatSync(path);if(pathStat.isSymbolicLink()||realpathSync(path)!==path)throw new HostError('AUTH_REVOKED');}
  const fd=native?native.open(path,constants.O_RDONLY):openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{const st=fstatSync(fd);if(!st.isFile()||st.nlink!==1||st.size>maximumBytes||secret&&(native?!native.isPrivate(fd):st.uid!==process.getuid?.()||(st.mode&0o077)!==0))throw new HostError('AUTH_REVOKED');return readFileSync(fd);}finally{native?.release(fd);closeSync(fd);}
}
/** New setup paths use the existing native owner/DACL and ancestor checks.
 * Existing directories are checked, never chmodded or adopted. */
export function assertHostDirectory(path:string):void{
  if(!isAbsolute(path)||resolve(path)!==path)throw new HostError('INVALID_REQUEST');
  const native=process.platform==='win32'?windowsBinding():null;
  if(!native&&(lstatSync(path).isSymbolicLink()||realpathSync(path)!==path))throw new HostError('AUTH_REVOKED');
  const fd=native?native.open(path,constants.O_RDONLY):openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
  try{const st=fstatSync(fd);if(!st.isDirectory()||(native?!native.isPrivate(fd):st.uid!==process.getuid?.()||(st.mode&0o077)!==0))throw new HostError('AUTH_REVOKED');}finally{native?.release(fd);closeSync(fd);}
}
export function createHostDirectory(path:string):void{
  if(!isAbsolute(path)||resolve(path)!==path)throw new HostError('AUTH_REVOKED');
  const parent=dirname(path),canonical=realpathSync(parent);if(process.platform==='win32'?canonical.toLowerCase()!==parent.toLowerCase():canonical!==parent)throw new HostError('AUTH_REVOKED');
  if(process.platform==='win32')windowsBinding().mkdir(path);else mkdirSync(path,{mode:0o700,recursive:false});
  assertHostDirectory(path);
}
export function writeHostFileExclusive(path:string,bytes:string|Buffer):void{
  if(!isAbsolute(path)||resolve(path)!==path)throw new HostError('INVALID_REQUEST');assertHostDirectory(dirname(path));
  const publisher=hostPrivatePublisher(),nonce=randomUUID(),namedStage=join(dirname(path),'.'+basename(path)+'.pending-'+nonce);
  // The existing Win32 binding uses ordinary canonical paths. A long formal
  // basename need not be duplicated in its private, inode-bound staging name.
  // Keep the same parent, exclusive creation, DACL and atomic no-replace checks.
  const stage=process.platform==='win32'&&namedStage.length>=260?join(dirname(path),'.pending-'+nonce):namedStage,native=process.platform==='win32'?windowsBinding():null,flags=constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,fd=native?native.open(stage,flags):openSync(stage,flags,0o600);
  let identity:{inode:string;device:number};
  try{const st=fstatSync(fd);if(!st.isFile()||st.nlink!==1||(native?!native.isPrivate(fd):st.uid!==process.getuid?.()||(st.mode&0o077)!==0))throw new HostError('AUTH_REVOKED');writeFileSync(fd,bytes);fsyncSync(fd);const fixed=fstatSync(fd,{bigint:true});if(fixed.dev>BigInt(Number.MAX_SAFE_INTEGER)||fixed.dev<0n)throw new HostError('AUTH_REVOKED');identity={inode:fixed.ino.toString(),device:Number(fixed.dev)};}finally{native?.release(fd);closeSync(fd);}
  // Only a fully written, flushed private object reaches the formal name.
  // Failed/abandoned stages stay private. They never authorize HTTP submission
  // and are never adopted, overwritten, or interpreted as a business receipt.
  publisher.publish(stage,path,identity.inode,identity.device);
}
