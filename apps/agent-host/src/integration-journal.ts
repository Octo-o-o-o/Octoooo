import type Database from 'better-sqlite3';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { canonicalHost, HostError } from '@anyvia/contracts/host';
import { decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION,type IntegrationCommand, type Host2ExecutionTicket } from '@anyvia/contracts/integration';
import {decodeIntegrationHistoryCommand,decodeIntegrationHistoryReceipt,integrationHistoryReceiptDigest,integrationHistoryMinimalReceipt,type IntegrationHistoryCommand,type IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import { integrationDigest } from '@anyvia/contracts/integration-digest';
import type { IntegrationOperationHandle } from '@anyvia/connector-api/integration';
import {migrateIntegrationJournal,registerIntegrationJournalWriter,assertIntegrationJournalReady} from './integration-journal-migration.js';
import {receiptConflict,withReceiptConflictReason} from './integration-receipt-conflict.js';
export interface IntegrationJournalEntry { effectId: string; command: IntegrationHistoryCommand; ticket: Host2ExecutionTicket; signedTicket: string; bootId: string; phase: 'received' | 'handoff' | 'receipt'; receipt: IntegrationHistoryReceipt | null }
function openJournalValue<T>(key:Buffer,id:string,value:string):T {
  try { const bytes=Buffer.from(value,'base64'),decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));decipher.setAuthTag(bytes.subarray(12,28));decipher.setAAD(Buffer.from(id));return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8')) as T; }
  catch { throw new HostError('RESTORE_QUARANTINED'); }
}
/** Evidence reader: no writer registration, migration, PRAGMA or mutation. */
export function readIntegrationJournalEntry(db:Database.Database,key:Buffer,effectId:string):IntegrationJournalEntry|null {
  if(key.length!==32)throw new HostError('INVALID_REQUEST');
  const row=db.prepare('SELECT * FROM integration_inbox WHERE effect_id=?').get(effectId) as {phase:IntegrationJournalEntry['phase'];data:string;receipt:string|null}|undefined;
  if(!row)return null;
  const value=openJournalValue<Omit<IntegrationJournalEntry,'phase'|'receipt'>>(key,effectId,row.data),command=decodeIntegrationHistoryCommand(value.command),receipt=row.receipt?withReceiptConflictReason('stored_receipt_integrity',()=>decodeIntegrationHistoryReceipt(openJournalValue(key,effectId,row.receipt!))):null;
  if(value.effectId!==effectId||!['received','handoff','receipt'].includes(row.phase))throw new HostError('RESTORE_QUARANTINED');
  if(receipt)withReceiptConflictReason('stored_receipt_integrity',()=>integrationHistoryReceiptDigest(receipt));
  return {...value,command,phase:row.phase,receipt:receipt&&receipt.contractVersion!==INTEGRATION_CONTRACT_VERSION?integrationHistoryMinimalReceipt(receipt):receipt};
}
/** Uses the existing Host journal database and FULL commit boundary. Payloads are encrypted at rest. */
export class IntegrationHostJournal {
  constructor(private readonly db: Database.Database, private readonly key: Buffer,options:{existingOnly?:true}={}) {
    if (key.length !== 32) throw new HostError('INVALID_REQUEST');
    registerIntegrationJournalWriter(db);
    db.pragma('synchronous=FULL');
    if(options.existingOnly){assertIntegrationJournalReady(db);return;}
    db.transaction(() => db.exec(`CREATE TABLE IF NOT EXISTS integration_journal_version(version INTEGER PRIMARY KEY CHECK(version=1)); INSERT OR IGNORE INTO integration_journal_version VALUES(1);
      CREATE TABLE IF NOT EXISTS integration_inbox(effect_id TEXT PRIMARY KEY,identity_key TEXT NOT NULL UNIQUE,payload_digest TEXT NOT NULL,phase TEXT NOT NULL,boot_id TEXT NOT NULL,data TEXT NOT NULL,receipt TEXT);
      CREATE TABLE IF NOT EXISTS integration_receipts(position INTEGER PRIMARY KEY AUTOINCREMENT,effect_id TEXT NOT NULL,data TEXT NOT NULL,acknowledged INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS integration_peer_cursors(connection_id TEXT PRIMARY KEY,stream_id TEXT NOT NULL,epoch TEXT NOT NULL,sequence TEXT NOT NULL,deletion_epoch TEXT NOT NULL DEFAULT '0');
      CREATE TABLE IF NOT EXISTS integration_queries(effect_id TEXT PRIMARY KEY,identity_digest TEXT NOT NULL,receipt_revision TEXT NOT NULL,receipt_digest TEXT NOT NULL);`)).immediate();
    migrateIntegrationJournal(db);
  }
  private seal(id: string, value: unknown): string {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv); cipher.setAAD(Buffer.from(id));
    const data = Buffer.concat([cipher.update(canonicalHost(value), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
  }
  private open<T>(id: string, value: string): T {
    return openJournalValue<T>(this.key,id,value);
  }
  get(effectId: string): IntegrationJournalEntry | null {
    return readIntegrationJournalEntry(this.db,this.key,effectId);
  }
  receive(entry: Omit<IntegrationJournalEntry, 'phase' | 'receipt'>&{command:IntegrationCommand}): { duplicate: boolean; entry: IntegrationJournalEntry } {
    decodeIntegrationCommand(entry.command);
    return this.db.transaction(() => {
      const old = this.get(entry.effectId);
      if (old) { if (old.command.payloadDigest !== entry.command.payloadDigest || integrationDigest(old.command) !== integrationDigest(entry.command)) throw new HostError('IDEMPOTENCY_CONFLICT'); return { duplicate: true, entry: old }; }
      const c = entry.command, identity = canonicalHost([c.tenantId, c.actorId, c.connectionId, c.operationId]);
      const identityRow = this.db.prepare('SELECT effect_id FROM integration_inbox WHERE identity_key=?').get(identity) as { effect_id: string } | undefined;
      if (identityRow) throw new HostError('IDEMPOTENCY_CONFLICT');
      if ((this.db.prepare("SELECT count(*) n FROM integration_inbox WHERE phase!='receipt'").get() as { n: number }).n >= 128) throw new HostError('CAPACITY_EXHAUSTED');
      this.db.prepare("INSERT INTO integration_inbox VALUES(?,?,?,'received',?,?,NULL)").run(entry.effectId, identity, c.payloadDigest, entry.bootId, this.seal(entry.effectId, entry));
      return { duplicate: false, entry: { ...entry, phase: 'received' as const, receipt: null } };
    }).immediate();
  }
  handoff(effectId: string, bootId: string): void { if(this.get(effectId)?.command.contractVersion!==INTEGRATION_CONTRACT_VERSION)throw new HostError('PROTOCOL_INCOMPATIBLE');if (this.db.prepare("UPDATE integration_inbox SET phase='handoff' WHERE effect_id=? AND boot_id=? AND phase='received'").run(effectId, bootId).changes !== 1) throw new HostError('DELIVERY_UNKNOWN'); }
  recordQuery(effectId: string, handle: IntegrationOperationHandle, receipt: IntegrationHistoryReceipt): void {
    const original = this.get(effectId); if (original) { this.record(effectId, receipt); return; }
    withReceiptConflictReason('incoming_receipt_integrity',()=>decodeIntegrationHistoryReceipt(receipt));
    if(receipt.contractVersion!==INTEGRATION_CONTRACT_VERSION)receipt=integrationHistoryMinimalReceipt(receipt);
    for (const key of ['tenantId','actorId','connectionId','connectionEpoch','operationId','operation','payloadDigest'] as const) if (receipt[key] !== handle[key]) throw receiptConflict('query_binding_mismatch');
    if(receipt.contractVersion!==(handle.contractVersion??INTEGRATION_CONTRACT_VERSION)||handle.schemaDigest!==undefined&&handle.schemaDigest!==receipt.schemaDigest)throw receiptConflict('query_binding_mismatch');
    this.db.transaction(() => {
      const identity = integrationDigest(Object.fromEntries(['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','workspaceId','operationId','operation','payloadDigest','authorityEpoch'].map(name=>[name,handle[name as keyof IntegrationOperationHandle]]))), digest = withReceiptConflictReason('incoming_receipt_integrity',()=>integrationHistoryReceiptDigest(receipt)), prior = this.db.prepare('SELECT * FROM integration_queries WHERE effect_id=?').get(effectId) as { identity_digest: string; receipt_revision: string; receipt_digest: string } | undefined;
      if (prior && prior.identity_digest !== identity) throw receiptConflict('query_identity_changed');
      if (prior && BigInt(prior.receipt_revision) > BigInt(receipt.revision)) throw receiptConflict('query_revision_regression');
      if (prior?.receipt_revision === receipt.revision && prior.receipt_digest !== digest) throw receiptConflict('same_revision_changed');
      if (prior?.receipt_digest === digest) return;
      this.db.prepare('INSERT INTO integration_queries VALUES(?,?,?,?) ON CONFLICT(effect_id) DO UPDATE SET receipt_revision=excluded.receipt_revision,receipt_digest=excluded.receipt_digest').run(effectId, identity, receipt.revision, digest);
      this.db.prepare('INSERT INTO integration_receipts(effect_id,data) VALUES(?,?)').run(effectId, this.seal(effectId, receipt));
    }).immediate();
  }
  record(effectId: string, receipt: IntegrationHistoryReceipt): void {
    withReceiptConflictReason('incoming_receipt_integrity',()=>integrationHistoryReceiptDigest(receipt));
    if(receipt.contractVersion!==INTEGRATION_CONTRACT_VERSION)receipt=integrationHistoryMinimalReceipt(receipt);
    this.db.transaction(() => {
      const old = this.get(effectId); if (!old || old.command.operationId !== receipt.operationId || old.command.operation!==receipt.operation||old.command.contractVersion!==receipt.contractVersion||old.command.payloadDigest !== receipt.payloadDigest || old.command.actorId !== receipt.actorId || old.command.tenantId !== receipt.tenantId || old.command.connectionId !== receipt.connectionId||old.command.connectionEpoch!==receipt.connectionEpoch||old.command.schemaDigest!==receipt.schemaDigest) throw receiptConflict('journal_binding_mismatch');
      if (old.receipt) {
        if (BigInt(old.receipt.revision) > BigInt(receipt.revision)) return;
        if (old.receipt.revision === receipt.revision) { if (integrationHistoryReceiptDigest(old.receipt) !== integrationHistoryReceiptDigest(receipt)) throw receiptConflict('same_revision_changed'); return; }
        if (['succeeded', 'failed', 'cancelled'].includes(old.receipt.executionState ?? '') && old.receipt.executionState !== receipt.executionState) throw receiptConflict('terminal_state_regression');
        if(old.receipt.deliveryState!=='unknown'&&old.receipt.deliveryState!==receipt.deliveryState)throw receiptConflict('delivery_state_regression');
        if(old.receipt.operationUsage.billingFinal&&(!receipt.operationUsage.billingFinal||old.receipt.operationUsage.observedCostMicros!==receipt.operationUsage.observedCostMicros))throw receiptConflict('final_billing_regression');
        for(const key of Object.keys(old.receipt.nativeIds) as Array<keyof typeof receipt.nativeIds>)if(old.receipt.nativeIds[key]!==null&&old.receipt.nativeIds[key]!==receipt.nativeIds[key])throw receiptConflict('known_native_id_changed');
      }
      this.db.prepare("UPDATE integration_inbox SET phase='receipt',receipt=? WHERE effect_id=?").run(this.seal(effectId, receipt), effectId);
      this.db.prepare('INSERT INTO integration_receipts(effect_id,data) VALUES(?,?)').run(effectId, this.seal(effectId, receipt));
    }).immediate();
  }
  pending(effectId?:string): Array<{ position: number; effectId: string; receipt: IntegrationHistoryReceipt }> { return ((effectId===undefined?this.db.prepare('SELECT position,effect_id,data FROM integration_receipts WHERE acknowledged=0 ORDER BY position LIMIT 100').all():this.db.prepare('SELECT position,effect_id,data FROM integration_receipts WHERE acknowledged=0 AND effect_id=? ORDER BY position LIMIT 100').all(effectId)) as Array<{ position: number; effect_id: string; data: string }>).map(r => {const receipt=withReceiptConflictReason('pending_receipt_integrity',()=>decodeIntegrationHistoryReceipt(this.open(r.effect_id,r.data)));withReceiptConflictReason('pending_receipt_integrity',()=>integrationHistoryReceiptDigest(receipt));return { position: r.position, effectId: r.effect_id, receipt:receipt.contractVersion===INTEGRATION_CONTRACT_VERSION?receipt:integrationHistoryMinimalReceipt(receipt) };}); }
  acknowledge(position: number): void { if (!Number.isSafeInteger(position) || position < 1) throw new HostError('INVALID_REQUEST'); this.db.prepare('UPDATE integration_receipts SET acknowledged=1 WHERE position=?').run(position); }
  unresolved(): IntegrationJournalEntry[] { return (this.db.prepare("SELECT effect_id FROM integration_inbox WHERE phase!='receipt' OR effect_id IN (SELECT effect_id FROM integration_receipts WHERE acknowledged=0) LIMIT 128").all() as Array<{ effect_id: string }>).map(r => this.get(r.effect_id)!); }
}
