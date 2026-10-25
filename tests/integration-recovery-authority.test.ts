import { test, expect,vi } from 'vitest';
import { createHash, createPrivateKey, generateKeyPairSync, sign,X509Certificate } from 'node:crypto';
import { canonicalHost } from '../protocol/src/host.js';
import { mkdtempSync, writeFileSync, rmSync, copyFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RecoveryAuthorityStore } from '../apps/gateway/src/recovery-authority/store.js';
import { RecoveryAuthorityServer } from '../apps/gateway/src/recovery-authority/server.js';
import { RemoteRecoveryAnchor } from '../apps/gateway/src/adapters/host-transport/remote-recovery.js';
import { publicTlsFixture } from './w13-public-tls-fixture.js';
test('production recovery authority uses real mTLS, fresh nonce, CAS, durable heads, rotation and independent rollback witness', async () => {
  const root = mkdtempSync(join(tmpdir(), 'anyvia-production-authority-')), keys = generateKeyPairSync('ed25519'), { key, cert } = publicTlsFixture('localhost');
  const databasePath = join(root, 'database', 'authority.sqlite'), witness = join(root, 'independent-witness');
  let store = new RecoveryAuthorityStore(databasePath, witness, keys.privateKey, keys.publicKey);
  const server = new RecoveryAuthorityServer(store, { key, cert, ca: cert, clients: [{ tenant: 'tenant-a', fingerprint: new X509Certificate(cert).fingerprint256, administrator: true }] });
  const address = await server.start('127.0.0.1', 0);
  const paths = { key: join(root, 'client.key'), cert: join(root, 'client.pem'), ca: join(root, 'ca.pem'), authority_key: join(root, 'authority.pub') };
  writeFileSync(paths.key, key, { mode: 0o600 }); writeFileSync(paths.cert, cert); writeFileSync(paths.ca, cert); writeFileSync(paths.authority_key, keys.publicKey.export({ type: 'spki', format: 'pem' }));
  const anchor = new RemoteRecoveryAnchor({ kind: 'https_authority', endpoint: `https://localhost:${address.port}/`, ...paths });
  try {
    expect((await anchor.read('tenant-a')).records).toEqual([]);
    expect((await anchor.append('tenant-a', 'first-delete', { deletionEpoch: '1' })).sequence).toBe('1');
    expect((await anchor.currentHead('tenant-a','1')).sequence).toBe('1');
    expect((await anchor.append('tenant-a', 'first-delete', { deletionEpoch: '1' })).sequence).toBe('1');
    await expect(anchor.append('tenant-a', 'first-delete', { deletionEpoch: '2' })).rejects.toMatchObject({ code: 'RESTORE_QUARANTINED' });
    await expect(anchor.read('other-tenant')).rejects.toMatchObject({ code: 'AUTH_REVOKED' });
    const request = { format: 'anyvia.recovery.request/1', tenant: 'tenant-a', nonce: 'fixed-nonce', operation: 'read', input: { after: '0', head: null, digest: null } };
    store.exchange(request); expect(() => store.exchange(request)).toThrow('AUTH_REVOKED');
    expect(() => store.exchange({ ...request, nonce: 'fresh-nonce', operation: 'append', input: { id: 'second-delete', value: {}, head: '0', digest: 'sha256:genesis' } })).toThrow('FENCE_STALE');
    const fp = new X509Certificate(cert).fingerprint256;
    expect(store.client('tenant-a', fp, 'revoked', 0)).toBe(1);
    await expect(anchor.read('tenant-a')).rejects.toMatchObject({ code: 'AUTH_REVOKED' });
    expect(store.client('tenant-a', fp, 'active', 1)).toBe(2);
    const backup = join(root, 'old.sqlite'); await store.db.backup(backup);
    // A private restored copy must reach the independent rollback-witness check.
    chmodSync(backup, 0o600);
    await anchor.append('tenant-a', 'second-delete', { deletionEpoch: '2' });
    anchor.close(); await server.stop(); store.close();
    store = new RecoveryAuthorityStore(databasePath, witness, keys.privateKey, keys.publicKey);
    expect(store.head('tenant-a').sequence).toBe('2'); store.close();
    copyFileSync(backup, databasePath);
    expect(() => new RecoveryAuthorityStore(databasePath, witness, keys.privateKey, keys.publicKey)).toThrow('RESTORE_QUARANTINED');
    expect(createPrivateKey(key).type).toBe('private');
  } finally {
    anchor.close(); await server.stop().catch(() => {}); try { if (store.db.open) store.close(); } catch { /* Constructor rollback closes its own resources. */ }
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
test('binds signed nonce freshness to the local monotone request interval across independent clocks',async()=>{
  const root=mkdtempSync(join(tmpdir(),'anyvia-authority-clock-')),keys=generateKeyPairSync('ed25519'),{key,cert}=publicTlsFixture('localhost');
  let authorityNow=Date.now()+3000;
  const store=new RecoveryAuthorityStore(join(root,'db','authority.sqlite'),join(root,'witness'),keys.privateKey,keys.publicKey,()=>authorityNow),server=new RecoveryAuthorityServer(store,{key,cert,ca:cert,clients:[{tenant:'tenant-a',fingerprint:new X509Certificate(cert).fingerprint256,administrator:true}]}),address=await server.start('127.0.0.1',0);
  const paths={key:join(root,'client.key'),cert:join(root,'client.pem'),ca:join(root,'ca.pem'),authority_key:join(root,'authority.pub')};
  writeFileSync(paths.key,key,{mode:0o600});writeFileSync(paths.cert,cert);writeFileSync(paths.ca,cert);writeFileSync(paths.authority_key,keys.publicKey.export({type:'spki',format:'pem'}));
  let localWall=Date.now()-600000,clock=0;const anchor=new RemoteRecoveryAnchor({kind:'https_authority',endpoint:`https://localhost:${address.port}/`,...paths},()=>localWall,()=>clock);
  const original=store.exchange.bind(store);let mutate:((page:Record<string,unknown>)=>void)|null=null,elapsed=0;
  const intercepted=vi.spyOn(store,'exchange').mockImplementation(input=>{const result=original(input) as {page:Record<string,unknown>;signature:string};if(mutate){mutate(result.page);result.signature=sign(null,Buffer.from(canonicalHost(result.page)),keys.privateKey).toString('base64url');}clock+=elapsed;return result;});
  try{
    expect((await anchor.read('tenant-a')).complete).toBe(true);expect(anchor.freshnessEvidence()).toMatchObject({elapsedMs:0,requestIssuedAt:localWall});
    localWall=Date.now()+600000;elapsed=1;expect((await anchor.read('tenant-a')).complete).toBe(true);
    for(const invalid of [
      (p:Record<string,unknown>)=>{p.nonce='a-previous-request';},
      (p:Record<string,unknown>)=>{p.tenant='other-tenant';},
      (p:Record<string,unknown>)=>{p.expires_at=p.issued_at;},
      (p:Record<string,unknown>)=>{p.expires_at=Number(p.issued_at)+60001;},
    ]){mutate=invalid;await expect(anchor.read('tenant-a')).rejects.toMatchObject({code:'RESTORE_QUARANTINED'});}
    mutate=null;
    for(const invalidDuration of [30000,30001,-1,Number.NaN]){clock=0;elapsed=invalidDuration;await expect(anchor.read('tenant-a')).rejects.toMatchObject({code:'RESTORE_QUARANTINED'});}
    clock=0;elapsed=1;
    mutate=()=>{localWall+=600000;authorityNow+=600000;const head=store.head('tenant-a');original({format:'anyvia.recovery.request/1',tenant:'tenant-a',nonce:'separate-revocation-during-suspend',operation:'append',input:{id:'revocation-during-suspend',value:{kind:'PUBLIC revocation fixture'},head:head.sequence,digest:head.digest}});};
    // Linux CLOCK_MONOTONIC excludes suspend. A still-valid nonce in a delayed
    // signed response cannot turn that old head into a fresh one after resume.
    await expect(anchor.read('tenant-a')).rejects.toMatchObject({code:'RESTORE_QUARANTINED'});expect(store.head('tenant-a').sequence).toBe('1');
    mutate=()=>{localWall-=1;};await expect(anchor.read('tenant-a')).rejects.toMatchObject({code:'RESTORE_QUARANTINED'});
    mutate=null;
    clock=0;elapsed=2;expect((await anchor.read('tenant-a')).complete).toBe(true);
  }finally{intercepted.mockRestore();anchor.close();await server.stop();store.close();rmSync(root,{recursive:true,force:true});}
});
test('restarts after more than 24 records and 4096 nonces and preserves case-independent revocation', () => {
  const root = mkdtempSync(join(tmpdir(), 'anyvia-authority-long-ledger-')), keys = generateKeyPairSync('ed25519');
  const database = join(root, 'database', 'authority.sqlite'), witness = join(root, 'witness');
  let store = new RecoveryAuthorityStore(database, witness, keys.privateKey, keys.publicKey);
  const fp = Array.from({ length: 32 }, () => 'AB').join(':');
  try {
    for (let n = 0; n < 25; n++) { const head = store.head('tenant'); store.exchange({ format: 'anyvia.recovery.request/1', tenant: 'tenant', nonce: 'append-' + n, operation: 'append', input: { id: 'record-' + n, value: { deletionEpoch: String(n) }, head: head.sequence, digest: head.digest } }); }
    // A valid, bulk-seeded journal exercises restart cardinality without thousands
    // of unrelated Windows ACL probes/fsyncs. The mTLS test covers real appends.
    store.db.transaction(() => {
      const tail = store.db.prepare('SELECT position,digest FROM authority_log ORDER BY position DESC LIMIT 1').get() as { position: number; digest: string };
      let position = tail.position, previous = tail.digest;
      for (let n = 0; n < 4097; n++) {
        const data = { kind: 'nonce', tenant: 'tenant', nonce: 'read-' + n };
        position++; const digest = 'sha256:' + createHash('sha256').update(canonicalHost({ position, previous, data })).digest('hex');
        store.db.prepare('INSERT INTO authority_nonces VALUES(?,?,?)').run('tenant', data.nonce, Date.now());
        store.db.prepare('INSERT INTO authority_log VALUES(?,?,?,?)').run(position, previous, digest, canonicalHost(data)); previous = digest;
      }
    })();
    store.client('tenant', fp.toLowerCase(), 'revoked', 0);
    expect(() => store.authorize('tenant', fp, true)).toThrow('AUTH_REVOKED');
    store.close(); store = new RecoveryAuthorityStore(database, witness, keys.privateKey, keys.publicKey);
    expect(store.head('tenant').sequence).toBe('25');
    expect(() => store.authorize('tenant', fp, true)).toThrow('AUTH_REVOKED');
    expect(() => store.authorize('tenant', fp.toLowerCase(), true)).toThrow('AUTH_REVOKED');
    store.db.prepare('UPDATE authority_records SET value=? WHERE id=?').run('{}', 'record-0');
    store.close();
    expect(() => new RecoveryAuthorityStore(database, witness, keys.privateKey, keys.publicKey)).toThrow('RESTORE_QUARANTINED');
  } finally { if (store.db.open) store.close(); rmSync(root, { recursive: true, force: true }); }
}, 90000);
