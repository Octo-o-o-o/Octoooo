import * as fs from "node:fs";
import { createRequire } from "node:module";
import { dirname, parse, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

interface NativePrivateFs {
  protectLocal(input: Buffer, entropy: Buffer): Buffer;
  unprotectLocal(input: Buffer, entropy: Buffer): Buffer;
  inspect(path: string): boolean;
  remove(path: string, expectedIno: string, directory: boolean, volume: number): void;
  open(path: string, flags: number): number;
  openSqliteSidecar(path: string): number;
  isPrivate(fd: number): boolean;
  secure(fd: number): void;
  release(fd: number): void;
  mkdir(path: string): void;
  access(path: string, flags: number): void;
}
let native: NativePrivateFs | undefined;
export type PrivateStats = Omit<fs.Stats, "ino"> & { ino: number | bigint };
function binding(): NativePrivateFs {
  if (!native) {
    const require = createRequire(import.meta.url);
    // Fixed package-relative locations; no PATH or environment supplied helper.
    // Literal specifiers keep the workspace boundary checker's no-computed-require rule.
    const adjacent = fileURLToPath(new URL("./anyvia-private-fs.node", import.meta.url));
    if (fs.existsSync(adjacent)) {
      native = require("./anyvia-private-fs.node") as NativePrivateFs;
    } else {
      try {
        // Development layout: repository-root artifacts/windows-native.
        native = require("../../../artifacts/windows-native/anyvia-private-fs.node") as NativePrivateFs;
      } catch {
        // Archived 1.0 backport layout: archive/src beside archive/artifacts.
        native = require("../artifacts/windows-native/anyvia-private-fs.node") as NativePrivateFs;
      }
    }
  }
  return native;
}
function mode(stats: PrivateStats, secure: boolean): PrivateStats {
  // POSIX-shaped result is derived from a checked NTFS owner + protected DACL,
  // never from Windows' emulated chmod bits.
  stats.mode = (stats.mode & ~0o777) | (secure ? (stats.isDirectory() ? 0o700 : 0o600) : 0o777);
  return stats;
}
export function lstatSync(path: string): PrivateStats {
  if (process.platform !== "win32") return fs.lstatSync(path);
  const absolute = resolve(path);
  if (absolute === parse(absolute).root) return fs.lstatSync(absolute);
  // Metadata inspection must describe unsafe objects too (including broken
  // links) without following them. Every actual read/write still uses the
  // pinned native open and rejects such objects before accessing content.
  const stats: PrivateStats = fs.lstatSync(absolute);
  stats.ino = fs.lstatSync(absolute, { bigint: true }).ino;
  let secure = false;
  if (!stats.isSymbolicLink()) { try { secure = binding().inspect(absolute); } catch { /* Unsafe metadata remains untrusted. */ } }
  return mode(stats, secure);
}
export function mkdtempSync(prefix: string): string {
  if (process.platform !== "win32") return fs.mkdtempSync(prefix);
  const path = resolve(prefix + randomBytes(16).toString("hex"));
  binding().mkdir(path);
  return path;
}
export function fstatSync(fd: number): PrivateStats {
  const stats: PrivateStats = fs.fstatSync(fd);
  // NTFS file IDs are 64-bit; Number rounding can merge distinct objects.
  if (process.platform === "win32") stats.ino = fs.fstatSync(fd, { bigint: true }).ino;
  return process.platform === "win32" ? mode(stats, binding().isPrivate(fd)) : stats;
}
export function openSync(path: string, flags: number, permissions?: number): number {
  return process.platform === "win32" ? binding().open(resolve(path), flags) : fs.openSync(path, flags, permissions);
}
export function openNewSqliteSidecar(path: string): number {
  return process.platform === "win32" ? binding().openSqliteSidecar(resolve(path)) : fs.openSync(path, fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW);
}
export function closeSync(fd: number): void {
  if (process.platform === "win32") binding().release(fd);
  fs.closeSync(fd);
}
export function accessSync(path: string, flags: number): void {
  if (process.platform === "win32") binding().access(resolve(path), flags);
  else fs.accessSync(path, flags);
}
export function fchmodSync(fd: number, permissions: number): void {
  if (process.platform === "win32") binding().secure(fd);
  else fs.fchmodSync(fd, permissions);
}
export function mkdirSync(path: string, options: { recursive: false; mode: number }): void {
  if (process.platform === "win32") binding().mkdir(resolve(path));
  else fs.mkdirSync(path, options);
}
export function inspectWindowsPath(path: string) {
  const lexical = resolve(path);
  const root = parse(lexical).root;
  let current = root;
  let existingParent = root;
  const parts = lexical.slice(root.length).split("\\").filter(Boolean);
  for (let index = 0; index < parts.length; index++) {
    current = resolve(current, parts[index]!);
    let stats: PrivateStats;
    try { stats = lstatSync(current); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return { lexical, canonical: lexical, existingParent, stats: null, exists: false, realpath: lexical.toLowerCase() };
    }
    if (stats.isSymbolicLink()) {
      if (index < parts.length - 1) throw new Error("持久化路径不安全");
      let realpath: string | undefined;
      try { realpath = fs.realpathSync(current).toLowerCase(); } catch { /* Broken links remain unsafe objects, not absent files. */ }
      return { lexical, canonical: current, existingParent, stats, exists: true, ...(realpath === undefined ? {} : { realpath }) };
    }
    if (index < parts.length - 1 && !stats.isDirectory()) throw new Error("持久化路径不是目录");
    if (stats.isDirectory()) existingParent = current;
    if (index === parts.length - 1) return { lexical, canonical: lexical, existingParent, stats, exists: true, realpath: fs.realpathSync(current).toLowerCase() };
  }
  return { lexical, canonical: lexical, existingParent: dirname(lexical), stats: fs.lstatSync(root), exists: true, realpath: root.toLowerCase() };
}

/** Exact-object removal; callers must retain the identity observed when selecting the owned object. */
export function removePrivateSync(path: string, expected: { ino: number | bigint; dev: number; type: "file" | "directory" }): void {
  if (!expected || !Number.isSafeInteger(expected.dev) || expected.dev < 0 || expected.dev > 0xffffffff || (expected.type !== "file" && expected.type !== "directory") ||
    (typeof expected.ino !== "bigint" && (typeof expected.ino !== "number" || !Number.isSafeInteger(expected.ino))) || expected.ino < 0) throw new Error("Invalid removal identity");
  if (process.platform !== "win32") throw Object.assign(new Error("Handle-bound private removal unavailable on this platform"), { code: "ENOTSUP" });
  binding().remove(resolve(path), String(expected.ino), expected.type === "directory", expected.dev);
}

export function protectLocal(input: Buffer, entropy: Buffer): Buffer {
  if (process.platform !== "win32") throw new Error("OS local protection unavailable");
  return binding().protectLocal(input, entropy);
}
export function unprotectLocal(input: Buffer, entropy: Buffer): Buffer {
  if (process.platform !== "win32") throw new Error("OS local protection unavailable");
  return binding().unprotectLocal(input, entropy);
}

export function localProtectionAvailable(): boolean {
  if (process.platform !== "win32") return false;
  try { const value = binding(); return typeof value.protectLocal === "function" && typeof value.unprotectLocal === "function"; } catch { return false; }
}
