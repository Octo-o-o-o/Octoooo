import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync as posixMkdtemp } from "node:fs";
import { ensurePrivateDirectory } from "../private-fs.js";

// Node's POSIX mkdtemp creates a private 0700 fixture. On Windows, create the
// equivalent protected NTFS DACL rather than weakening production validation.
export function mkdtempSync(prefix: string): string {
  if (process.platform !== "win32") return posixMkdtemp(prefix);
  for(let attempt=0;attempt<10;attempt++) {
    const path=prefix+randomBytes(12).toString("hex");
    if(existsSync(path))continue;
    ensurePrivateDirectory(path);return path;
  }
  throw new Error("Unable to allocate a private test directory");
}
