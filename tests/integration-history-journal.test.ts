import {expect,test,vi} from 'vitest';
import Database from 'better-sqlite3';
import {createCipheriv,randomBytes} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonicalHost} from '../protocol/src/host.js';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import {IntegrationHostSupervisor} from '../apps/agent-host/src/integration-supervisor.js';
import type {IntegrationConnector} from '@anyvia/connector-api/integration';
import {integrationDigest} from '../protocol/src/integration-digest.js';
import {integrationHistoryReceiptDigest} from '../protocol/src/integration-history.js';
const original=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.11.1/golden.json',import.meta.url),'utf8'));

function legacy(db:Database.Database,key:Buffer){
  db.exec(`CREATE TABLE integration_journal_version(version INTEGER PRIMARY KEY CHECK(version=1));INSERT INTO integration_journal_version VALUES(1);
    CREATE TABLE integration_inbox(effect_id TEXT PRIMARY KEY,identity_key TEXT NOT NULL UNIQUE,payload_digest TEXT NOT NULL,phase TEXT NOT NULL,boot_id TEXT NOT NULL,data TEXT NOT NULL,receipt TEXT);
    CREATE TABLE integration_receipts(position INTEGER PRIMARY KEY AUTOINCREMENT,effect_id TEXT NOT NULL,data TEXT NOT NULL,acknowledged INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE integration_peer_cursors(connection_id TEXT PRIMARY KEY,stream_id TEXT NOT NULL,epoch TEXT NOT NULL,sequence TEXT NOT NULL,deletion_epoch TEXT NOT NULL DEFAULT '0');
    CREATE TABLE integration_queries(effect_id TEXT PRIMARY KEY,identity_digest TEXT NOT NULL,receipt_revision TEXT NOT NULL,receipt_digest TEXT NOT NULL);`);
  const command=structuredClone(original.requests.find((v:{operation:string})=>v.operation==='task.create'));
  const ticket={format:'anyvia.host.ticket/2' as const,effectId:'legacy-effect',origin:{kind:'personal_dispatch' as const,id:'original-dispatch'},tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,octodeskInstanceId:command.octodeskInstanceId,workspaceId:command.workspaceId,operationId:command.operationId,grantRef:command.grantRef,authorityEpoch:command.authorityEpoch,commandDigest:integrationDigest(command),bindingDigest:integrationDigest('PUBLIC original binding fixture'),issuedAt:1792648800000,expiresAt:1792648810000};
  const entry={effectId:'legacy-effect',command,ticket,signedTicket:'PUBLIC opaque original ticket; never executed',bootId:'original-boot'};
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(entry.effectId));
  const bytes=Buffer.concat([cipher.update(canonicalHost(entry),'utf8'),cipher.final()]);
  db.prepare("INSERT INTO integration_inbox VALUES(?,?,?,'received',?,?,NULL)").run(entry.effectId,canonicalHost([command.tenantId,command.actorId,command.connectionId,command.operationId]),command.payloadDigest,entry.bootId,Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64'));
  return entry;
}

test('journal migration retains original ciphertext and reopens unknown work as query-only across real SQLite reconnects',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'anyvia-legacy-journal-')),path=join(directory,'journal.sqlite'),key=randomBytes(32);
  let db=new Database(path);
  try{
    const entry=legacy(db,key),before=db.prepare('SELECT * FROM integration_inbox').get();
    const journal=new IntegrationHostJournal(db,key);
    expect(db.prepare('SELECT * FROM integration_inbox').get()).toEqual(before);
    expect(journal.get(entry.effectId)?.command.contractVersion).toBe('1.11.1');
    expect(()=>journal.handoff(entry.effectId,'original-boot')).toThrow('PROTOCOL_INCOMPATIBLE');
    expect(()=>journal.receive(entry)).toThrow();
    let writes=0,queries=0;
    const result={kind:'list',items:[],cursor:'PUBLIC-source-only-cursor'},receipt={...original.receipt,result,resultDigest:integrationDigest(result)};
    const connector:IntegrationConnector={id:entry.command.octodeskInstanceId,binding:{...entry.command,instanceId:entry.command.octodeskInstanceId,instanceFingerprint:entry.command.schemaDigest,workspaceIdentities:{}},probe:async()=>{throw Error('probe must not run');},prepare:async()=>{writes++;throw Error('must not replay');},queryOperation:async()=>{queries++;return queries===1?null:receipt;},events:async()=>[],snapshot:async()=>{throw Error('snapshot must not run');},close:async()=>{}};
    const supervisor=new IntegrationHostSupervisor(journal,{tenantId:entry.command.tenantId,hostId:entry.command.hostId,bootId:'new-boot',trustedKeys:new Map(),now:Date.now,revoked:()=>false,connector:()=>connector});
    expect(await supervisor.reconcile(entry.effectId)).toBeNull();expect(writes).toBe(0);
    expect((await supervisor.reconcile(entry.effectId))?.contractVersion).toBe('1.11.1');expect(queries).toBe(2);expect(writes).toBe(0);
    expect(journal.pending()).toHaveLength(1);expect(journal.pending()[0]!.receipt.result).toBeNull();
    expect(integrationHistoryReceiptDigest(journal.pending()[0]!.receipt)).toBe(integrationHistoryReceiptDigest(receipt));
    db.close();db=new Database(path);
    expect(()=>db.exec('INSERT OR IGNORE INTO integration_journal_version VALUES(1)')).toThrow('no such function');
    expect(db.prepare('SELECT count(*) n FROM integration_receipts WHERE acknowledged=0').get()).toEqual({n:1});
    const resumed=new IntegrationHostJournal(db,key);expect(resumed.pending()).toHaveLength(1);
    resumed.acknowledge(resumed.pending()[0]!.position);expect(resumed.pending()).toEqual([]);
    expect(resumed.get(entry.effectId)?.command).toEqual(entry.command);
    expect(()=>resumed.handoff(entry.effectId,'original-boot')).toThrow('PROTOCOL_INCOMPATIBLE');
  }finally{db.close();rmSync(directory,{recursive:true,force:true});}
});

test('migration rolls back interrupted guards and refuses future metadata before any original write',()=>{
  const db=new Database(':memory:'),key=randomBytes(32);
  try{
    legacy(db,key);const originalRows=db.prepare('SELECT * FROM integration_inbox').all(),exec=db.exec.bind(db);
    const fault=vi.spyOn(db,'exec').mockImplementation(sql=>{if(sql.startsWith('CREATE TRIGGER integration_receipts_writer_v2_insert'))throw Error('fixture interrupted migration');return exec(sql);});
    try{expect(()=>new IntegrationHostJournal(db,key)).toThrow('fixture interrupted migration');}finally{fault.mockRestore();}
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name='integration_journal_migrations' OR name LIKE '%_writer_v2_%'").all()).toEqual([]);
    expect(db.prepare('SELECT * FROM integration_inbox').all()).toEqual(originalRows);
    new IntegrationHostJournal(db,key);new IntegrationHostJournal(db,key);
    db.prepare('UPDATE integration_journal_migrations SET version=3').run();const before=db.prepare('SELECT name,sql FROM sqlite_master ORDER BY name').all();
    expect(()=>new IntegrationHostJournal(db,key)).toThrow('RESTORE_QUARANTINED');
    expect(db.prepare('SELECT name,sql FROM sqlite_master ORDER BY name').all()).toEqual(before);
    expect(db.prepare('SELECT * FROM integration_inbox').all()).toEqual(originalRows);
  }finally{db.close();}
});
