import Database from 'better-sqlite3';
import { createHash, sign, verify, X509Certificate, type KeyObject } from 'node:crypto';
import { existsSync, openSync, closeSync, fsyncSync } from 'node:fs';
import { dirname, join, isAbsolute } from 'node:path';
import { canonicalHost, HostError, decimal, identifier, closedObject } from '@anyvia/contracts/host';
import { ensurePrivateDirectory, ensurePrivateSqlite, readPrivateFileSync, writePrivateFileExclusive, appendPrivateFile, assertSafeWritableFile, existingSqliteSidecarIdentities, finalizePrivateSqlite } from '../private-fs.js';
import { RuntimeWriterLease } from '../runtime-writer-lease.js';
import { assertRecoveryIsolation } from './paths.js';
import {parseRecoveryBundle,recoveryDigest,recoveryInstallationBinding,recoveryPublicFingerprint} from './pairing.js';

interface AuthorityHead { sequence: string; digest: string }
interface AuthorityRecord { id: string; sequence: string; value: unknown }
interface SignedWitness { position: number; digest: string; signature: string }
const hash = (v: unknown) => 'sha256:' + createHash('sha256').update(canonicalHost(v)).digest('hex');
const genesis = 'sha256:genesis';
/** This authority is a separately installed service, not the local_test_authority adapter.
 * Its signing key and fsynced witness stay outside the business/authority DB backup. */
export class RecoveryAuthorityStore {
  readonly db: Database.Database;
  private readonly lease: RuntimeWriterLease;
  private readonly witnessPath: string;
  private quarantined = false;
  constructor(readonly databasePath: string, witnessDirectory: string, private readonly signingKey: KeyObject, private readonly publicKey: KeyObject, private readonly now: () => number = Date.now) {
    if (![databasePath, witnessDirectory].every(isAbsolute) || signingKey.asymmetricKeyType !== 'ed25519' || publicKey.asymmetricKeyType !== 'ed25519') throw new HostError('INVALID_REQUEST');
    assertRecoveryIsolation(databasePath, witnessDirectory, [], []);
    ensurePrivateDirectory(dirname(databasePath)); ensurePrivateDirectory(witnessDirectory); ensurePrivateSqlite(databasePath);
    this.lease = RuntimeWriterLease.acquire(databasePath)!;
    const sidecars = existingSqliteSidecarIdentities(databasePath);
    this.db = new Database(databasePath);
    this.witnessPath = join(witnessDirectory, 'authority-witness.jsonl');
    try {
      this.db.pragma('journal_mode=WAL'); this.db.pragma('synchronous=FULL'); this.db.pragma('foreign_keys=ON'); this.db.pragma('busy_timeout=5000');
      this.db.transaction(() => this.db.exec(`CREATE TABLE IF NOT EXISTS recovery_authority_version(version INTEGER PRIMARY KEY CHECK(version=1)); INSERT OR IGNORE INTO recovery_authority_version VALUES(1);
        CREATE TABLE IF NOT EXISTS authority_log(position INTEGER PRIMARY KEY,previous TEXT NOT NULL,digest TEXT NOT NULL,data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS authority_records(tenant TEXT NOT NULL,id TEXT NOT NULL,sequence INTEGER NOT NULL,value TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(tenant,id),UNIQUE(tenant,sequence));
        CREATE TABLE IF NOT EXISTS authority_heads(tenant TEXT PRIMARY KEY,sequence INTEGER NOT NULL,digest TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS authority_nonces(tenant TEXT NOT NULL,nonce TEXT NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(tenant,nonce));
        CREATE TABLE IF NOT EXISTS authority_clients(tenant TEXT NOT NULL,fingerprint TEXT NOT NULL,state TEXT NOT NULL,revision INTEGER NOT NULL,PRIMARY KEY(tenant,fingerprint));`)).immediate();
      if (!existsSync(this.witnessPath)) {
        if ((this.db.prepare('SELECT count(*) n FROM authority_log').get() as { n: number }).n) throw new HostError('RESTORE_QUARANTINED');
        writePrivateFileExclusive(this.witnessPath, '');
      }
      this.verifyWitness(); finalizePrivateSqlite(databasePath, sidecars);
    } catch (error) { this.db.close(); this.lease.close(); throw error; }
  }
  private verifyWitness(): void {
    this.lease.assertCurrent();
    let previous = genesis, position = 0;
    const digests = new Map<number, string>([[0, genesis]]);
    const heads = new Map<string, { tenant: string; sequence: number; digest: string }>();
    const records = new Map<string, { tenant: string; id: string; sequence: number; value: string; digest: string }>();
    const clients = new Map<string, { tenant: string; fingerprint: string; state: string; revision: number }>();
    const nonces = new Set<string>();
    for (const row of this.db.prepare('SELECT * FROM authority_log ORDER BY position').all() as Array<{ position: number; previous: string; digest: string; data: string }>) {
      const data = JSON.parse(row.data);
      position++; if (row.position !== position || row.previous !== previous || row.digest !== hash({ position, previous, data })) throw new HostError('RESTORE_QUARANTINED');
      if (data.kind === 'append') {
        const prior = heads.get(data.tenant), sequence = Number(data.sequence), key = canonicalHost([data.tenant, data.id]);
        if (!Number.isSafeInteger(sequence) || sequence !== (prior?.sequence ?? 0) + 1 || data.previous !== (prior?.digest ?? genesis) || records.has(key) || data.digest !== hash({ tenant: data.tenant, sequence: data.sequence, previous: data.previous, id: data.id, value: data.value })) throw new HostError('RESTORE_QUARANTINED');
        records.set(key, { tenant: data.tenant, id: data.id, sequence, value: canonicalHost(data.value), digest: data.digest });
        heads.set(data.tenant, { tenant: data.tenant, sequence, digest: data.digest });
      } else if (data.kind === 'client') {
        const key = canonicalHost([data.tenant, data.fingerprint]);
        if (data.expectedRevision !== (clients.get(key)?.revision ?? 0)) throw new HostError('RESTORE_QUARANTINED');
        clients.set(key, { tenant: data.tenant, fingerprint: data.fingerprint, state: data.state, revision: data.expectedRevision + 1 });
      } else if (data.kind === 'nonce') {
        const key = canonicalHost([data.tenant, data.nonce]); if (nonces.has(key)) throw new HostError('RESTORE_QUARANTINED'); nonces.add(key);
      } else throw new HostError('RESTORE_QUARANTINED');
      previous = row.digest; digests.set(position, previous);
    }
    const normalized = (values: readonly unknown[]) => values.map(value => canonicalHost(value)).sort();
    const same = (left: string[], right: string[]) => left.length === right.length && left.every((value, i) => value === right[i]);
    for (const [table, expected] of [['authority_heads', [...heads.values()]], ['authority_records', [...records.values()]], ['authority_clients', [...clients.values()]]] as const) {
      if (!same(normalized(this.db.prepare('SELECT * FROM ' + table).all()), normalized(expected))) throw new HostError('RESTORE_QUARANTINED');
    }
    const actualNonces = this.db.prepare('SELECT tenant,nonce FROM authority_nonces').all() as Array<{ tenant: string; nonce: string }>;
    if (!same(actualNonces.map(n => canonicalHost([n.tenant, n.nonce])).sort(), [...nonces].sort())) throw new HostError('RESTORE_QUARANTINED');
    let last = 0;
    for (const line of readPrivateFileSync(this.witnessPath).split('\n').filter(Boolean)) {
      const w = JSON.parse(line) as SignedWitness;
      if (!Number.isSafeInteger(w.position) || w.position <= last || !digests.has(w.position) || digests.get(w.position) !== w.digest || !verify(null, Buffer.from(canonicalHost({ position: w.position, digest: w.digest })), this.publicKey, Buffer.from(w.signature, 'base64url'))) throw new HostError('RESTORE_QUARANTINED');
      last = w.position;
    }
    // A DB restored behind a witnessed head is rejected. A crash between DB commit and witness fsync is reconciled forward.
    if (last > position) throw new HostError('RESTORE_QUARANTINED');
    if (last < position) this.publishWitness(position, previous);
  }
  private publishWitness(position: number, digest: string): void {
    const pointer = { position, digest };
    appendPrivateFile(this.witnessPath, canonicalHost({ ...pointer, signature: sign(null, Buffer.from(canonicalHost(pointer)), this.signingKey).toString('base64url') }) + '\n');
    assertSafeWritableFile(this.witnessPath); const fd = openSync(this.witnessPath, 'r+'); try { fsyncSync(fd); } finally { closeSync(fd); }
  }
  private change<T>(data: unknown, change: () => T): T {
    if (this.quarantined) throw new HostError('RESTORE_QUARANTINED');
    this.lease.assertCurrent();
    const result = this.db.transaction(() => {
      const prior = this.db.prepare('SELECT position,digest FROM authority_log ORDER BY position DESC LIMIT 1').get() as { position: number; digest: string } | undefined;
      const position = (prior?.position ?? 0) + 1, previous = prior?.digest ?? genesis;
      if (!Number.isSafeInteger(position)) throw new HostError('CAPACITY_EXHAUSTED');
      const value = change(), digest = hash({ position, previous, data });
      this.db.prepare('INSERT INTO authority_log VALUES(?,?,?,?)').run(position, previous, digest, canonicalHost(data));
      return { value, position, digest };
    }).immediate();
    try { this.publishWitness(result.position, result.digest); } catch { this.quarantined = true; throw new HostError('RESTORE_QUARANTINED'); }
    return result.value;
  }
  head(tenant: string): AuthorityHead {
    identifier(tenant); if (this.quarantined) throw new HostError('RESTORE_QUARANTINED'); this.lease.assertCurrent();
    const row = this.db.prepare('SELECT sequence,digest FROM authority_heads WHERE tenant=?').get(tenant) as { sequence: number; digest: string } | undefined;
    return { sequence: String(row?.sequence ?? 0), digest: row?.digest ?? genesis };
  }
  authorize(tenant: string, fingerprint: string, bootstrap: boolean): void {
    const rows = this.db.prepare('SELECT state FROM authority_clients WHERE tenant=? AND UPPER(fingerprint)=?').all(tenant, fingerprint.toUpperCase()) as Array<{ state: string }>;
    if (rows.length ? rows.length !== 1 || rows[0]!.state !== 'active' : !bootstrap) throw new HostError('AUTH_REVOKED');
  }
  client(tenant: string, fingerprint: string, state: 'active' | 'revoked', expectedRevision: number): number {
    identifier(tenant); if (!/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/i.test(fingerprint)) throw new HostError('INVALID_REQUEST');
    const matching = this.db.prepare('SELECT fingerprint FROM authority_clients WHERE tenant=? AND UPPER(fingerprint)=?').all(tenant, fingerprint.toUpperCase()) as Array<{ fingerprint: string }>;
    if (matching.length > 1) throw new HostError('RESTORE_QUARANTINED');
    fingerprint = matching[0]?.fingerprint ?? fingerprint.toUpperCase();
    return this.change({ kind: 'client', tenant, fingerprint, state, expectedRevision }, () => {
      const row = this.db.prepare('SELECT revision FROM authority_clients WHERE tenant=? AND fingerprint=?').get(tenant, fingerprint) as { revision: number } | undefined;
      if ((row?.revision ?? 0) !== expectedRevision) throw new HostError('IDEMPOTENCY_CONFLICT');
      this.db.prepare('INSERT INTO authority_clients VALUES(?,?,?,?) ON CONFLICT(tenant,fingerprint) DO UPDATE SET state=excluded.state,revision=excluded.revision').run(tenant, fingerprint, state, expectedRevision + 1); return expectedRevision + 1;
    });
  }
  /** A signed, owner-issued public bundle is an intent. Persist its immutable
   * installation binding and credential intent before activating the mTLS key.
   * Repeating after a crash queries those same identities and never revives a
   * revoked key. The established read/append ledger remains the authority. */
  pair(request:unknown,fingerprint:string):unknown {
    const r=closedObject(request,['format','tenant','nonce','operation','input']);
    if(r.format!=='anyvia.recovery.request/1'||!['enroll','retire'].includes(String(r.operation)))throw new HostError('INVALID_REQUEST');
    const tenant=identifier(r.tenant),nonce=identifier(r.nonce),input=closedObject(r.input,['bundle']);
    const bundle=parseRecoveryBundle(input.bundle,recoveryPublicFingerprint(this.publicKey.export({type:'spki',format:'pem'}).toString())),pair=bundle.request;
    const certificate=new X509Certificate(bundle.certificate);
    if(pair.tenantId!==tenant||certificate.fingerprint256!==fingerprint||Date.parse(certificate.validFrom)>this.now()||Date.parse(certificate.validTo)<=this.now())throw new HostError('AUTH_REVOKED');
    const expectedBinding=recoveryInstallationBinding(pair),bindingDigest=recoveryDigest(expectedBinding);
    const credential={kind:'installation_credential',requestId:pair.requestId,installationId:pair.installationId,installationBindingDigest:bindingDigest,clientFingerprint:fingerprint,previousClientFingerprint:pair.previousClientFingerprint,requestDigest:recoveryDigest(pair)},id='installation-credential:'+pair.requestId;
    const records=this.db.prepare('SELECT id,value FROM authority_records WHERE tenant=? ORDER BY sequence').all(tenant) as Array<{id:string;value:string}>;
    const binding=records.find(row=>row.id==='installation-binding');
    if(binding&&canonicalHost(JSON.parse(binding.value))!==canonicalHost(expectedBinding))throw new HostError('AUTH_REVOKED');
    const credentials=records.map(row=>({id:row.id,value:JSON.parse(row.value)})).filter(row=>row.value.kind==='installation_credential'),latest=credentials.at(-1);
    const existing=credentials.find(row=>row.id===id);
    // The first durable credential binds the complete installation even when a
    // crash precedes the separate binding record. A preceding certificate alone
    // cannot transfer that tenant to another installation or owner identity.
    if(!binding&&latest&&(latest.value.installationBindingDigest!==undefined?latest.value.installationBindingDigest!==bindingDigest:latest.id!==id||latest.value.requestDigest!==credential.requestDigest))throw new HostError('AUTH_REVOKED');
    if(existing){const expected=existing.value.installationBindingDigest===undefined?Object.fromEntries(Object.entries(credential).filter(([key])=>key!=='installationBindingDigest')):credential;if(canonicalHost(existing.value)!==canonicalHost(expected)||latest?.id!==id)throw new HostError('AUTH_REVOKED');}
    else if(pair.previousClientFingerprint!==(latest?.value.clientFingerprint??null)||r.operation==='retire')throw new HostError('FENCE_STALE');
    const append=(recordId:string,value:unknown,suffix:string)=>{const head=this.head(tenant);this.exchange({format:'anyvia.recovery.request/1',tenant,nonce:nonce+suffix,operation:'append',input:{id:recordId,value,head:head.sequence,digest:head.digest}});};
    const current=this.db.prepare('SELECT state,revision FROM authority_clients WHERE tenant=? AND fingerprint=?').get(tenant,fingerprint) as {state:string;revision:number}|undefined;
    if(r.operation==='enroll'){
      if(current?.state==='revoked'||!existing&&(bundle.issuedAt>this.now()||bundle.expiresAt<=this.now()||pair.createdAt>this.now()||pair.expiresAt<=this.now()))throw new HostError('AUTH_REVOKED');
      // The exact key/request intent is the first durable mutation. A client
      // that proves possession of that same current certificate may finish a
      // crash after its short enrollment window; an expired new intent cannot.
      if(!existing)append(id,credential,':credential');append('installation-binding',expectedBinding,':binding');
      if(!current)this.client(tenant,fingerprint,'active',0);
    }else{
      if(current?.state!=='active'||!binding)throw new HostError('AUTH_REVOKED');
      if(pair.previousClientFingerprint){const previous=this.db.prepare('SELECT state,revision FROM authority_clients WHERE tenant=? AND fingerprint=?').get(tenant,pair.previousClientFingerprint) as {state:string;revision:number}|undefined;if(!previous)throw new HostError('RESTORE_QUARANTINED');if(previous.state!=='revoked')this.client(tenant,pair.previousClientFingerprint,'revoked',previous.revision);}
    }
    return this.exchange({format:'anyvia.recovery.request/1',tenant,nonce,operation:'read',input:{after:'0',head:null,digest:null}});
  }
  exchange(request: unknown): unknown {
    const r = closedObject(request, ['format', 'tenant', 'nonce', 'operation', 'input']);
    if (r.format !== 'anyvia.recovery.request/1' || !['read', 'append'].includes(String(r.operation))) throw new HostError('INVALID_REQUEST');
    const tenant = identifier(r.tenant), nonce = identifier(r.nonce), input = closedObject(r.input, r.operation === 'read' ? ['after', 'head', 'digest'] : ['id', 'value', 'head', 'digest']);
    if (Buffer.byteLength(canonicalHost(r)) > 49152) throw new HostError('CAPACITY_EXHAUSTED');
    this.change({ kind: 'nonce', tenant, nonce }, () => { if (this.db.prepare('SELECT 1 FROM authority_nonces WHERE tenant=? AND nonce=?').get(tenant, nonce)) throw new HostError('AUTH_REVOKED'); this.db.prepare('INSERT INTO authority_nonces VALUES(?,?,?)').run(tenant, nonce, this.now()); });
    let records: AuthorityRecord[], next: string | null = null, head: AuthorityHead;
    if (r.operation === 'append') {
      const id = identifier(input.id); decimal(input.head);
      head = this.head(tenant);
      const old = this.db.prepare('SELECT sequence,value,digest FROM authority_records WHERE tenant=? AND id=?').get(tenant, id) as { sequence: number; value: string; digest: string } | undefined;
      if (old) { if (old.value !== canonicalHost(input.value)) throw new HostError('IDEMPOTENCY_CONFLICT'); records = [{ id, sequence: String(old.sequence), value: JSON.parse(old.value) }]; }
      else {
        if (head.sequence !== input.head || head.digest !== input.digest) throw new HostError('FENCE_STALE');
        const sequence = (BigInt(head.sequence) + 1n).toString(), digest = hash({ tenant, sequence, previous: head.digest, id, value: input.value });
        this.change({ kind: 'append', tenant, sequence, previous: head.digest, id, value: input.value, digest }, () => {
          if (this.head(tenant).sequence !== head.sequence) throw new HostError('FENCE_STALE');
          this.db.prepare('INSERT INTO authority_records VALUES(?,?,?,?,?)').run(tenant, id, sequence, canonicalHost(input.value), digest);
          this.db.prepare('INSERT INTO authority_heads VALUES(?,?,?) ON CONFLICT(tenant) DO UPDATE SET sequence=excluded.sequence,digest=excluded.digest').run(tenant, sequence, digest);
        });
        head = { sequence, digest }; records = [{ id, sequence, value: input.value }];
      }
    } else {
      decimal(input.after); head = this.head(tenant);
      if (input.head !== null && (input.head !== head.sequence || input.digest !== head.digest) || BigInt(String(input.after)) > BigInt(head.sequence)) throw new HostError('FENCE_STALE');
      records = [];
      const rows = this.db.prepare('SELECT id,sequence,value FROM authority_records WHERE tenant=? AND sequence>? ORDER BY sequence LIMIT 100').all(tenant, input.after) as Array<{ id: string; sequence: number; value: string }>;
      for (const row of rows) {
        const record = { id: row.id, sequence: String(row.sequence), value: JSON.parse(row.value) };
        if (records.length && Buffer.byteLength(canonicalHost([...records, record])) > 49152) break;
        records.push(record);
      }
      const through = records.at(-1)?.sequence ?? String(input.after); if (BigInt(through) < BigInt(head.sequence)) next = through;
    }
    const issued = this.now(), page = { format: 'anyvia.recovery.response/1', tenant, nonce, issued_at: issued, expires_at: issued + 30000, ...head, complete: true, records, next };
    return { page, signature: sign(null, Buffer.from(canonicalHost(page)), this.signingKey).toString('base64url') };
  }
  health() { return { format: 'anyvia.recovery.health/1', healthy: !this.quarantined, schemaVersion: 1, witness: 'independent_backup_boundary', signingKeyFingerprint: hash(this.publicKey.export({ format: 'pem', type: 'spki' }).toString()) }; }
  close(): void { this.db.close(); this.lease.close(); }
}
