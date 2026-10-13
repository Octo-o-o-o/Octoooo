import { randomBytes } from "node:crypto";
import { renameSync } from "node:fs";
import { join } from "node:path";
import {
  ensurePrivateDirectory,
  inspectPersistentPath,
  readPrivateFileSync,
  writePrivateFileExclusive,
} from "../private-fs.js";

/** 0600 文件权限保护。这不是加密，云上进程仍能读到明文。 */
export class SecretStore {
  constructor(private readonly root: string) {
    ensurePrivateDirectory(root);
  }

  put(name: string, bytes: Buffer): void {
    if (!/^[a-z0-9-]{8,64}$/.test(name)) throw new Error("凭据名无效");
    const finalPath = join(this.root, name);
    const inspected = inspectPersistentPath(finalPath);
    if (inspected.exists && inspected.stats?.isSymbolicLink() === true) throw new Error("凭据路径不安全");
    const temporary = join(this.root, `.${name}.${randomBytes(6).toString("hex")}.tmp`);
    writePrivateFileExclusive(temporary, bytes);
    renameSync(temporary, finalPath);
  }

  get(name: string): Buffer {
    if (!/^[a-z0-9-]{8,64}$/.test(name)) throw new Error("凭据名无效");
    return Buffer.from(readPrivateFileSync(join(this.root, name)));
  }
}
