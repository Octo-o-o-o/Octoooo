import { constants, openSync, closeSync, fstatSync, readSync } from 'node:fs';
import { isAbsolute, normalize, dirname, relative } from 'node:path';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/** Explicit service-account secret mount, not a claim of hardware or Keychain protection. */
export class SecretMountProtection {
  readonly id = 'linux-explicit-secret-mount-v1';
  private closed = false;
  constructor(private readonly reference: string, ledgerPath: string) {
    if (process.platform !== 'linux' || !isAbsolute(reference) || normalize(reference) !== reference || reference.includes('\0')) throw new Error('Explicit Linux absolute secret reference required');
    const relation = relative(dirname(ledgerPath), reference);
    if (!relation.startsWith('../') && relation !== '..') throw new Error('Secret must be outside the credential ledger directory');
  }
  status() { try { const key = this.readKey(); key.fill(0); return 'available'; } catch { return 'unavailable'; } }
  private readKey(): Buffer {
    if (this.closed) throw new Error('Credential protection closed');
    // Linux /proc/self/fd directory handles anchor every path component. No symlink
    // traversal or path-based second read, even if a parent is renamed meanwhile.
    const descriptors: number[] = [];
    let key: Buffer | undefined;
    try {
      let parent = openSync('/', constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      descriptors.push(parent);
      const parts = this.reference.slice(1).split('/');
      const uid = process.getuid!();
      for (const component of parts.slice(0, -1)) {
        if (!component || component === '.' || component === '..') throw new Error('Invalid secret reference');
        parent = openSync(`/proc/self/fd/${parent}/${component}`, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        descriptors.push(parent);
        const st = fstatSync(parent);
        if (!st.isDirectory() || ![0, uid].includes(st.uid) || (st.mode & 0o022) !== 0) throw new Error('Secret directory is not privately controlled');
      }
      const fd = openSync(`/proc/self/fd/${parent}/${parts.at(-1)!}`, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      descriptors.push(fd);
      const before = fstatSync(fd, { bigint: true });
      if (!before.isFile() || before.uid !== BigInt(uid) || before.nlink !== 1n || (before.mode & 0o077n) !== 0n || before.size !== 32n) throw new Error('Secret must be a private account-owned 32-byte regular file');
      key = Buffer.alloc(33);
      const count = readSync(fd, key, 0, 33, 0);
      const after = fstatSync(fd, { bigint: true });
      if (count !== 32 || before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) throw new Error('Secret changed during read');
      const result = Buffer.from(key.subarray(0, 32)); key.fill(0); return result;
    } finally { key?.fill(0); for (const fd of descriptors.reverse()) closeSync(fd); }
  }
  private aad(entropy: Buffer) { return Buffer.concat([Buffer.from(this.id + '\0'), createHash('sha256').update(this.reference).digest(), entropy]); }
  protect(clear: Buffer, entropy: Buffer): Buffer {
    if (clear.length > 16384 || entropy.length > 16384) throw new Error('Credential envelope exceeds bound');
    const key = this.readKey();
    try { const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, nonce); cipher.setAAD(this.aad(entropy)); const body = Buffer.concat([cipher.update(clear), cipher.final()]); return Buffer.concat([Buffer.from('AMSM1'), nonce, cipher.getAuthTag(), body]); }
    finally { key.fill(0); }
  }
  unprotect(ciphertext: Buffer, entropy: Buffer): Buffer {
    if (ciphertext.length < 33 || ciphertext.length > 16417 || entropy.length > 16384 || ciphertext.subarray(0, 5).toString() !== 'AMSM1') throw new Error('Invalid protected credential envelope');
    const key = this.readKey(); let clear: Buffer | undefined;
    try { const cipher = createDecipheriv('aes-256-gcm', key, ciphertext.subarray(5, 17)); cipher.setAAD(this.aad(entropy)); cipher.setAuthTag(ciphertext.subarray(17, 33)); clear = cipher.update(ciphertext.subarray(33)); const tail = cipher.final(); return Buffer.concat([clear, tail]); }
    finally { key.fill(0); clear?.fill(0); }
  }
  cleanup(): 'external_reference_retained' { return 'external_reference_retained'; }
  close() { this.closed = true; }
}
