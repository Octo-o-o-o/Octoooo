import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, symlinkSync, unlinkSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { SecretMountProtection } from './linux-secret-mount.mjs';
function fixture() {
  const root = mkdtempSync(join(homedir(), '.anyvia-mcp-synthetic-'));
  chmodSync(root, 0o700);
  const secrets = join(root, 'secrets'), ledger = join(root, 'ledger');
  mkdirSync(secrets, { mode: 0o700 }); mkdirSync(ledger, { mode: 0o700 });
  const key = join(secrets, 'wrapping.key'), path = join(ledger, 'credentials.sqlite');
  writeFileSync(key, randomBytes(32), { mode: 0o600 });
  return { root, key, path, clean() { rmSync(root, { recursive: true, force: true }); } };
}
test('UPGRADE.T04.867 real Linux explicit secret mount survives restart and authenticates complete binding', () => {
  const f = fixture(); try {
    const first = new SecretMountProtection(f.key, f.path), clear = Buffer.from('synthetic-token-only'), aad = Buffer.from('profile-A|node-A|resource-A');
    const cipher = first.protect(clear, aad); first.close();
    const restarted = new SecretMountProtection(f.key, f.path);
    assert.deepEqual(restarted.unprotect(cipher, aad), clear);
    assert.throws(() => restarted.unprotect(cipher, Buffer.from('profile-B|node-A|resource-A')));
    const damaged = Buffer.from(cipher); damaged[damaged.length - 1] ^= 1;
    assert.throws(() => restarted.unprotect(damaged, aad));
    assert.throws(() => first.unprotect(cipher, aad)); restarted.close();
  } finally { f.clean(); }
});
test('UPGRADE.T04.868 real Linux rejects symlink, broad mode, co-located key and key removal', () => {
  const f = fixture(); try {
    assert.throws(() => new SecretMountProtection(f.key, join(f.root, 'secrets', 'credentials.sqlite')));
    const link = join(f.root, 'secrets', 'alias'); symlinkSync(f.key, link);
    const linked = new SecretMountProtection(link, f.path); assert.equal(linked.status(), 'unavailable'); assert.throws(() => linked.protect(Buffer.from('synthetic'), Buffer.from('bound'))); linked.close();
    chmodSync(f.key, 0o640); const wide = new SecretMountProtection(f.key, f.path); assert.equal(wide.status(), 'unavailable'); assert.throws(() => wide.protect(Buffer.from('synthetic'), Buffer.from('bound'))); wide.close();
    chmodSync(f.key, 0o600); const p = new SecretMountProtection(f.key, f.path);
    const cipher = p.protect(Buffer.from('synthetic'), Buffer.from('bound'));
    unlinkSync(f.key); assert.throws(() => p.unprotect(cipher, Buffer.from('bound')));
    p.close();
  } finally { f.clean(); }
});
