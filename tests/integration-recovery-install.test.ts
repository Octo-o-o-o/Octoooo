import { it, expect } from 'vitest';
import { createServer } from 'node:net';
import { generateKeyPairSync, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync, existsSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { installRecoveryAuthority, finishRecoveryAuthorityInstallation, transitionRecoveryService,recoveryServiceProgram, type Launchctl } from '../apps/gateway/src/recovery-authority/install.js';
import { assertRecoveryIsolation } from '../apps/gateway/src/recovery-authority/paths.js';
import { composeRecoveryAuthority } from '../apps/gateway/src/recovery-authority/main.js';
import { RemoteRecoveryAnchor } from '../apps/gateway/src/adapters/host-transport/remote-recovery.js';
import { ensurePrivateDirectory, writePrivateFileExclusive } from '../apps/gateway/src/private-fs.js';

it('binds AC-only power assertion to the exact managed utility without shell or display wake',()=>{
  const utility=['/private/pinned Node/node','/private/release & unchanged/authority.mjs','/private/instance/authority.json'] as const;
  expect(recoveryServiceProgram(...utility)).toEqual(['/usr/bin/caffeinate','-s',utility[0],utility[1],'run',utility[2]]);
  expect(recoveryServiceProgram(...utility,'legacy_no_assertion')).toEqual([utility[0],utility[1],'run',utility[2]]);
});
it('installs private certificates and a separate authority, then uses the real production client over mTLS', async () => {
  const root = mkdtempSync(join(tmpdir(), 'anyvia-authority-install-')), client = join(root, 'client'); ensurePrivateDirectory(client);
  const openssl = execFileSync(process.platform === 'win32' ? 'where.exe' : '/usr/bin/which', ['openssl'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0]!;
  const key = join(client, 'client.key'), csr = join(client, 'client.csr'), cert = join(client, 'client.pem');
  writePrivateFileExclusive(key, generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'pem', type: 'pkcs8' }).toString());
  execFileSync(openssl, ['req', '-new', '-key', key, '-out', csr, '-subj', '/CN=Anyvia Integration Test Client'], { stdio: 'pipe', timeout: 10000 });
  const listener = createServer(); await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve)); const port = (listener.address() as { port: number }).port; await new Promise<void>(resolve => listener.close(() => resolve()));
  const installed = installRecoveryAuthority({ home: join(root, 'authority'), openssl, bind: '127.0.0.1', port, sans: ['127.0.0.1'], tenant: 'tenant-a', clientCsr: csr, clientCertificateOutput: cert, businessBackupRoots: [join(root, 'business-backups')] });
  const publicHash = createHash('sha256').update(readFileSync(installed.authorityPublic)).digest('hex');
  unlinkSync(join(root,'authority','installation.json'));
  expect(() => finishRecoveryAuthorityInstallation(installed.home,cert,'0'.repeat(64))).toThrow('RESTORE_QUARANTINED');
  const resumed = finishRecoveryAuthorityInstallation(installed.home,cert,publicHash);
  expect(resumed.authorityPublicKeySha256).toBe(publicHash);
  expect(finishRecoveryAuthorityInstallation(installed.home,cert,publicHash).authorityPublicKeySha256).toBe(publicHash);
  const service = composeRecoveryAuthority(installed.config); await service.start();
  const anchor = new RemoteRecoveryAnchor({ kind: 'https_authority', endpoint: installed.endpoint, ca: installed.ca, cert, key, authority_key: installed.authorityPublic });
  try { expect(JSON.parse(readFileSync(installed.config, 'utf8')).faultDomain.independentOfBusinessBackup).toBe(true); expect((await anchor.append('tenant-a', 'revocation-1', { revocationEpoch: '1' })).sequence).toBe('1'); expect((await anchor.read('tenant-a')).records).toHaveLength(1); }
  finally { anchor.close(); await service.stop(); rmSync(root, { recursive: true, force: true }); }
}, 30000);
it('rejects backup descendants and aliases before creating installation material', () => {
  const root = mkdtempSync(join(tmpdir(), 'anyvia-authority-boundary-'));
  try {
    const backup = join(root, 'backup'); ensurePrivateDirectory(backup);
    for (const name of ['authority', '..authority']) {
      const home = join(backup, name);
      expect(() => installRecoveryAuthority({ home, openssl: join(root, 'openssl'), bind: '127.0.0.1', port: 18445, sans: ['127.0.0.1'], tenant: 'tenant', clientCsr: join(root, 'client.csr'), clientCertificateOutput: join(root, name + '.pem'), businessBackupRoots: [backup] })).toThrow('RESTORE_QUARANTINED');
      expect(existsSync(home)).toBe(false);
    }
    const database = join(root, 'database', 'authority.sqlite');
    expect(() => assertRecoveryIsolation(database, join(root, 'database', '..authority'), [], [])).toThrow('RESTORE_QUARANTINED');
    const alias = join(root, 'backup-alias'); symlinkSync(backup, alias, process.platform === 'win32' ? 'junction' : 'dir');
    expect(() => assertRecoveryIsolation(database, join(root, 'witness'), [join(alias, 'secret.key')], [backup])).toThrow();
  } finally { rmSync(root, { recursive: true, force: true }); }
});
it('supports install→stop→start and repeated lifecycle requests without deleting recovery material', () => {
  let loaded = false, running = false;
  const calls: string[][] = [];
  const run: Launchctl = args => {
    calls.push(args);
    if (args[0] === 'print') return loaded ? { status: 0, stdout: running ? 'running' : 'stopped', stderr: '' } : { status: 113, stdout: '', stderr: 'Could not find service in domain for user' };
    if (args[0] === 'bootstrap') { if (loaded) return { status: 5, stdout: '', stderr: 'already loaded' }; loaded = running = true; }
    if (args[0] === 'kickstart') { if (!loaded) return { status: 113, stdout: '', stderr: 'Could not find service' }; running = true; }
    if (args[0] === 'bootout') loaded = running = false;
    return { status: 0, stdout: '', stderr: '' };
  };
  for (const action of ['install','install','stop','stop','start','status','uninstall','uninstall','start'] as const) transitionRecoveryService('gui/501', 'test.authority', '/private/test/authority.plist', action, run);
  expect(loaded && running).toBe(true);
  expect(calls.filter(c => c[0] === 'bootstrap')).toHaveLength(3);
  expect(() => transitionRecoveryService('gui/501', 'test.authority', '/private/test/authority.plist', 'start', () => ({ status: 125, stdout: '', stderr: 'Domain does not exist' }))).toThrow('NODE_UNAVAILABLE');
});
