// Standalone Node build tools use the same native ACL implementation as the
// gateway. No tsx loader or POSIX chmod emulation is required.
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
export * from "node:fs";
const native=process.platform==="win32"?createRequire(import.meta.url)(fileURLToPath(new URL("../artifacts/windows-native/anyvia-private-fs.node",import.meta.url))):null;
export function mkdtempSync(prefix){if(!native)return fs.mkdtempSync(prefix);const path=resolve(prefix+randomBytes(16).toString("hex"));native.mkdir(path);return path;}
export function openSync(path,flags,mode){
  if(!native)return fs.openSync(path,flags,mode);
  const codes={r:fs.constants.O_RDONLY,"r+":fs.constants.O_RDWR,wx:fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL};
  if(typeof flags!=="number" && codes[flags]===undefined)throw new Error("Unsupported private tool open flags");
  return native.open(resolve(path),typeof flags==="number"?flags:codes[flags]);
}
export function closeSync(fd){native?.release(fd);fs.closeSync(fd);}
export function fchmodSync(fd,mode){if(native){if(mode!==0o600 && mode!==0o700)throw new Error("Unsupported private mode");native.secure(fd);}else fs.fchmodSync(fd,mode);}
export function fstatSync(fd){const stats=fs.fstatSync(fd);if(native){stats.ino=fs.fstatSync(fd,{bigint:true}).ino;stats.mode=(stats.mode&~0o777)|(native.isPrivate(fd)?(stats.isDirectory()?0o700:0o600):0o777);}return stats;}
export function chmodSync(path,mode){if(!native)return fs.chmodSync(path,mode);const fd=openSync(path,fs.constants.O_WRONLY);try{fchmodSync(fd,mode);}finally{closeSync(fd);}}

// Called only for newly generated output under a private staging tree. The
// native handle pins a strict private parent, rejects reparse/hardlink, and
// accepts only creator TokenOwner plus current-user-only full-control ACEs.
export function secureNewGeneratedPath(path,mode){
  if(!native)return fs.chmodSync(path,mode);
  if(mode!==0o600 && mode!==0o700)throw new Error("Unsupported private mode");
  const absolute=resolve(path);
  if(native.inspect(absolute))return;
  const fd=native.openGeneratedOutput(absolute);
  try{native.secure(fd);}finally{closeSync(fd);}
}
