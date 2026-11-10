import {test,expect} from 'vitest';
import {generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {canonicalHost} from '@anyvia/contracts/host';
import type {IntegrationCommand,Host2ExecutionTicket} from '@anyvia/contracts/integration';
import {integrationBindingDigest,integrationDigest,integrationPayloadDigest,signHost2Ticket} from '@anyvia/contracts/integration-digest';
import {IntegrationHostJournal,readIntegrationJournalEntry,type IntegrationJournalEntry} from '../apps/agent-host/src/integration-journal.js';
import {retainedOperationRecoveryBody,exportRetainedIntegrationOperation} from '../apps/agent-host/src/integration-operation-recovery.js';
import {readHostFile,writeHostFileExclusive} from '../apps/agent-host/src/private-file.js';
import {enrolledIntegrationHostFixture} from './helpers/integration-host-pairing-fixture.js';
const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
function fixture(){
  const signer=generateKeyPairSync('ed25519'),now=1792648900000,command=structuredClone(vectors.requests.find((c:IntegrationCommand)=>c.operation==='task.create')) as IntegrationCommand<'task.create'>;
  command.deadline=now-10000;command.payload.target.id=command.workspaceId!;command.payload.input={text:'PUBLIC recovery fixture',memoryPackets:[],artifactRefs:[]};command.payload.continuationOf=null;
  command.payload.budget={maxIterations:1,maxIdleIterations:1,maxDurationMs:300000,maxTokens:'65792',maxCostMicros:'20000',maxToolCalls:0,maxParallel:1,hardCostCap:true};
  const make=(c:IntegrationCommand=command):IntegrationJournalEntry=>{
    c.payloadDigest=integrationPayloadDigest(c);
    const ticket:Host2ExecutionTicket={format:'anyvia.host.ticket/2',effectId:'effect-a',origin:{kind:'personal_dispatch',id:'dispatch-a'},tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,hostId:c.hostId,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,octodeskInstanceId:c.octodeskInstanceId,workspaceId:c.workspaceId,operationId:c.operationId,grantRef:c.grantRef,authorityEpoch:c.authorityEpoch,commandDigest:integrationDigest(c),bindingDigest:integrationBindingDigest(c),issuedAt:now-30000,expiresAt:now-20000};
    return{effectId:'effect-a',command:c,ticket,signedTicket:signHost2Ticket(ticket,'issuer',signer.privateKey),bootId:'boot-a',phase:'handoff',receipt:null};
  };
  return{now,make,command,trust:{tenantId:command.tenantId,hostId:command.hostId,authorityEpoch:command.authorityEpoch,keys:new Map([['issuer',signer.publicKey]])}};
}
test('read-only original encrypted journal exports exact existing body without registering a writer or altering evidence',()=>{
  const f=fixture(),dir=mkdtempSync(join(tmpdir(),'anyvia-operation-recovery-')),path=join(dir,'journal.sqlite'),key=randomBytes(32),entry=f.make();
  try{
    const writer=new Database(path);try{const journal=new IntegrationHostJournal(writer,key);journal.receive({...entry,command:f.command});journal.handoff(entry.effectId,entry.bootId);}finally{writer.close();}
    const before=readFileSync(path),db=new Database(path,{readonly:true,fileMustExist:true});
    try{
      const old=readIntegrationJournalEntry(db,key,entry.effectId),body=retainedOperationRecoveryBody(old,f.trust,f.now);
      expect(canonicalHost(body)).toBe(canonicalHost({command:entry.command,signedTicket:entry.signedTicket}));expect(Object.keys(body).sort()).toEqual(['command','signedTicket']);
      expect(db.prepare('SELECT phase,receipt FROM integration_inbox').get()).toEqual({phase:'handoff',receipt:null});
      expect(db.prepare('SELECT count(*) n FROM integration_receipts').get()).toEqual({n:0});
      expect(()=>readIntegrationJournalEntry(db,randomBytes(32),entry.effectId)).toThrow('RESTORE_QUARANTINED');
      expect(readIntegrationJournalEntry(db,key,'missing')).toBeNull();
    }finally{db.close();}
    expect(readFileSync(path)).toEqual(before);
  }finally{key.fill(0);rmSync(dir,{recursive:true,force:true});}
});
test('live, received, resolved, wrong original identity and forged signatures never export',()=>{
  const f=fixture(),entry=f.make();
  expect(()=>retainedOperationRecoveryBody(entry,f.trust,entry.command.deadline)).toThrow('AUTH_REVOKED');
  expect(()=>retainedOperationRecoveryBody({...entry,phase:'received'},f.trust,f.now)).toThrow('DELIVERY_UNKNOWN');
  expect(()=>retainedOperationRecoveryBody({...entry,phase:'receipt'},f.trust,f.now)).toThrow('DELIVERY_UNKNOWN');
  expect(()=>retainedOperationRecoveryBody(null,f.trust,f.now)).toThrow('DELIVERY_UNKNOWN');
  expect(()=>retainedOperationRecoveryBody(entry,{...f.trust,hostId:'other'},f.now)).toThrow('TARGET_CHANGED');
  expect(()=>retainedOperationRecoveryBody({...entry,effectId:'other'},f.trust,f.now)).toThrow('TARGET_CHANGED');
  expect(()=>retainedOperationRecoveryBody({...entry,ticket:{...entry.ticket,operationId:'other'}},f.trust,f.now)).toThrow('TARGET_CHANGED');
  expect(()=>retainedOperationRecoveryBody({...entry,signedTicket:entry.signedTicket.slice(0,-6)+'AAAAAA'},f.trust,f.now)).toThrow('AUTH_REVOKED');
});
test('source-bearing or wider work cannot use bounded recovery export even with valid signatures',()=>{
  const f=fixture();
  const changes:Array<(c:IntegrationCommand<'task.create'>)=>void>=[c=>{c.payload.input.artifactRefs=['artifact-a'];},c=>{c.payload.continuationOf='task-a';},c=>{c.payload.budget.maxIterations=2;},c=>{c.payload.budget.maxTokens='65793';},c=>{c.payload.budget.maxCostMicros='20001';},c=>{c.payload.budget.maxToolCalls=1;},c=>{c.payload.budget.hardCostCap=false;}];
  for(const change of changes){const c=structuredClone(f.command);change(c);expect(()=>retainedOperationRecoveryBody(f.make(c),f.trust,f.now)).toThrow();}
});
test('normal private exporter binds original enrolled home and preserves exact output and unknown DB across repeated reads',async()=>{
  const enrolled=await enrolledIntegrationHostFixture(),f=fixture(),key=randomBytes(32);
  try{
    const base=JSON.parse(readHostFile(join(enrolled.home,'host-config.json')).toString('utf8'));
    f.command.hostId=base.transport.hello.node_id;f.command.tenantId=base.transport.hello.tenant_id;f.command.authorityEpoch=base.authority_epoch;
    const entry=f.make();entry.signedTicket=signHost2Ticket(entry.ticket,base.trusted_keys[0].kid,enrolled.gatewayKeys.privateKey);
    writeHostFileExclusive(join(enrolled.home,'integration-journal.key'),key.toString('base64')+'\n');
    const path=join(enrolled.home,'journal.sqlite'),writer=new Database(path);
    try{const journal=new IntegrationHostJournal(writer,key);journal.receive({...entry,command:f.command});journal.handoff(entry.effectId,entry.bootId);}finally{writer.close();}
    const before=readFileSync(path),result=exportRetainedIntegrationOperation({home:enrolled.home,effectId:entry.effectId},f.now),bytes=readHostFile(result.path).toString('utf8');
    expect(bytes).toBe(canonicalHost({command:entry.command,signedTicket:entry.signedTicket})+'\n');
    expect(result.originalOperationStillUnknown).toBe(true);expect(bytes).not.toContain(key.toString('base64'));
    expect(exportRetainedIntegrationOperation({home:enrolled.home,effectId:entry.effectId},f.now)).toEqual(result);
    expect(readFileSync(path)).toEqual(before);
    expect(()=>exportRetainedIntegrationOperation({home:enrolled.home,effectId:'missing'},f.now)).toThrow('DELIVERY_UNKNOWN');
  }finally{key.fill(0);await enrolled.close();}
});
