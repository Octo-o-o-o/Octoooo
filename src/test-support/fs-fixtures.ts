// Explicit test fixture operations, not a production fs shim. Permission modes
// below create and inspect real owner/BUILTIN\Users NTFS ACEs on Windows.
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
export * from "node:fs";
const native = process.platform === "win32" ? createRequire(import.meta.url)(fileURLToPath(new URL("../../artifacts/windows-native/anyvia-fs-fixture.node", import.meta.url))) as { chmod(path: string, mode: number): void; mode(path: string): number; pipe(path: string): void } : null;
export function namedPipeFixture(path: string): void {
  if (!native) throw new Error("Windows named pipe fixture only");
  const name="\\\\.\\pipe\\anyvia-test-"+randomUUID();native.pipe(name);
  fs.symlinkSync(name,path,"file");
}
function pathString(path: fs.PathLike): string { return resolve(path instanceof URL ? fileURLToPath(path) : String(path)); }
function numeric(mode: fs.Mode): number { return typeof mode === "string" ? Number.parseInt(mode, 8) : mode; }
export const chmodSync: typeof fs.chmodSync = (path, mode) => {
  if (native) native.chmod(pathString(path), numeric(mode)); else fs.chmodSync(path, mode);
};
export const mkdirSync = ((path: fs.PathLike, options?: fs.Mode | fs.MakeDirectoryOptions) => {
  const missing: string[] = []; let at=pathString(path);
  while (!fs.existsSync(at)) { missing.push(at); const next=dirname(at); if(next===at)break;at=next; }
  const result=fs.mkdirSync(path, options);
  if(native){const mode=typeof options === "object" ? options.mode ?? (0o777 & ~process.umask()) : options ?? (0o777 & ~process.umask());for(const p of missing.reverse())native.chmod(p,numeric(mode));}
  return result;
}) as typeof fs.mkdirSync;
export const writeFileSync: typeof fs.writeFileSync = (path, data, options) => {
  if(native && typeof path !== "number" && typeof data === "string" && /^#!.*(?:node|node\.exe)\s*\r?\n/.test(data)) {
    const target=pathString(path);const base=target.endsWith(".exe")?target.slice(0,-4):target;
    fs.writeFileSync(target.endsWith(".exe")?base+(/^import\s/m.test(data)?".mjs":".cjs"):base,data,options);
    fs.writeFileSync(base+".nodepath",process.execPath);
    fs.copyFileSync(fileURLToPath(new URL("../../artifacts/windows-native/anyvia-cli-fixture.exe",import.meta.url)),base+".exe");
    native.chmod(base+".exe",0o700);return;
  }
  const created=typeof path !== "number" && !fs.existsSync(path);
  fs.writeFileSync(path,data,options);
  if(native && created && typeof path !== "number") {
    const mode=typeof options === "object" && options ? options.mode ?? (0o666 & ~process.umask()) : (0o666 & ~process.umask());
    native.chmod(pathString(path),numeric(mode));
  }
};
function actualMode<T extends fs.Stats | fs.BigIntStats>(path: fs.PathLike, stats: T): T {
  if(native && !stats.isSymbolicLink()) {
    const mode=native.mode(pathString(path));
    if(typeof stats.mode === "bigint")stats.mode=(stats.mode & ~0o777n)|BigInt(mode);
    else stats.mode=(stats.mode & ~0o777)|mode;
  }
  return stats;
}
export const statSync = ((...args: Parameters<typeof fs.statSync>) => { const stats=fs.statSync(...args); return stats && actualMode(args[0],stats); }) as typeof fs.statSync;
export const lstatSync = ((...args: Parameters<typeof fs.lstatSync>) => { const stats=fs.lstatSync(...args); return stats && actualMode(args[0],stats); }) as typeof fs.lstatSync;
