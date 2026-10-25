import {a2aScopeDigest} from '../apps/gateway/src/modules/personal/application/integration-a2a-scope.js';
import {it,expect} from 'vitest';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {INTEGRATION_EXTENSIONS,type IntegrationCommand,type IntegrationWorkspace} from '@anyvia/contracts/integration';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalIntegrationA2A} from '../apps/gateway/src/adapters/sqlite/personal-integration-a2a.js';
import {IntegrationA2A} from '../apps/gateway/src/modules/personal/application/integration-a2a.js';
import {IntegrationCommandCompiler} from '../apps/gateway/src/modules/personal/application/integration-command-compiler.js';
import type {A2ATaskRecord,IntegrationA2APrincipal,IntegrationA2ARepository} from '../apps/gateway/src/modules/personal/ports/integration-a2a.js';
import type {IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';

// Actual encrypted SQLite/Recovery projection. Identities, Native command port
// and current authorization are explicit synthetic fixtures, not joint evidence.
const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const base=vectors.requests.find((v:IntegrationCommand)=>v.operation==='task.create') as IntegrationCommand;
const workspace=(base.payload as {target:IntegrationWorkspace}).target;
const authority={assert:async()=>{},assertCurrent:()=>{}};
const extensions=new Set(Object.values(INTEGRATION_EXTENSIONS));
async function fixture(){
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC Source14 A2A recovery fixture');const status=vault.status();
 const principal:IntegrationA2APrincipal={actor:{scope:{tenant:'tenant-a',actor:'owner-a',device:'device-a',requestId:'request-a',observedAt:Date.now(),service:false},strongAuthAt:Date.now(),ownerBoundary:{nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}},connectionId:'connection-a',client:{clientId:'PUBLIC-client',credentialId:'PUBLIC-credential-0001',credentialRevision:1,credentialEpoch:'PUBLIC-epoch',connectionEpoch:'PUBLIC-connection-epoch',resource:'https://a2a.example.test/v3/a2a',jkt:'A'.repeat(43)},workspace:Object.freeze(structuredClone(workspace)),manifest:{...vectors.capabilities,capabilities:{...vectors.capabilities.capabilities,execute:['task.create','task.cancel'],observe:['task.get']},extensionUris:Object.values(INTEGRATION_EXTENSIONS)},operations:['task.create','task.cancel','task.get']};
 const repository=new PersonalIntegrationA2A(db,vault);
 const draft=(p:IntegrationA2APrincipal,id:string):IntegrationDraft=>({operationId:id,connectionId:p.connectionId,workspaceId:p.workspace.id,operation:'task.create',objectId:null,expectedRevision:null,payload:{...structuredClone(base.payload as IntegrationCommand<'task.create'>['payload']),target:structuredClone(p.workspace)},deadline:Date.now()+60000});
 const record=(p:IntegrationA2APrincipal,id:string):A2ATaskRecord=>({scopeDigest:a2aScopeDigest(p),task:{id,contextId:'context:'+id,status:{state:'TASK_STATE_WORKING',timestamp:new Date().toISOString()},history:[{messageId:'message:'+id,role:'ROLE_USER',parts:[{text:'PUBLIC scoped body '+id}]}],artifacts:[],metadata:{}},operations:[{admission:'attempted',draft:draft(p,'operation:'+id),inputDigest:integrationDigest(id),messageId:'message:'+id,effectId:null,receipt:null}],revision:1,createdAt:Date.now(),continuationOf:null});
 return{db,vault,principal,repository,draft,record,close:()=>{vault.dispose();db.close();}};
}
function compiler(){return new IntegrationCommandCompiler({selected:p=>({target:structuredClone(p.workspace),budget:structuredClone((base.payload as IntegrationCommand<'task.create'>['payload']).budget),memory:{namespaces:[],purposes:[],recipients:[],processingLocations:[],allowCapture:false,deletionEpoch:'1'},approvalPolicy:'ask',commandTtlMs:60000}),currentNativeRevision:()=>{throw Error('fixture must not manufacture a Native revision');}});}
const noSubmit={submitWithOriginalCommit:async()=>{throw Error('fixture must not submit');},operation:async()=>null};

it('same Owner and workspace do not share task, request-key or cursor namespaces across external clients and credential epochs',async()=>{
 const f=await fixture();try{
  const p=f.principal;f.repository.transact(p,r=>{r.set('one',f.record(p,'one'));r.set('two',f.record(p,'two'));});
  const app=new IntegrationA2A(f.repository,noSubmit,authority,compiler());
  const page=await app.list(p,{pageSize:1});expect(page.nextPageToken).not.toBe('');
  const changes=[{clientId:'PUBLIC-other-client'},{credentialId:'PUBLIC-other-credential'},{credentialRevision:2},{credentialEpoch:'PUBLIC-new-epoch'},{connectionEpoch:'PUBLIC-next-connection'},{resource:'https://other.example.test/v3/a2a'},{jkt:'B'.repeat(43)}];
  const message={messageId:'same-stable-public-request',role:'ROLE_USER' as const,parts:[{text:'PUBLIC'}]};
  const {connectionId:_connection,...extension}=f.draft(p,'same-explicit-request');void _connection;
  for(const change of changes){
   const other={...p,client:{...p.client,...change}};
   expect((await app.list(other,{})).tasks).toEqual([]);
   await expect(app.get(other,'one')).rejects.toThrow('Task not found');
   await expect(app.cancel(other,'one','same-cancel',extensions)).rejects.toThrow('Task not found');
   await expect(app.list(other,{pageSize:1,pageToken:page.nextPageToken})).rejects.toThrow('Invalid page token');
   await expect(app.send(other,message,{...extension,continuationOf:'one'},extensions)).rejects.toThrow('Continuation task not found');
   expect(compiler().compile(other,message,undefined).operationId).not.toBe(compiler().compile(p,message,undefined).operationId);
   expect(compiler().compile(other,message,extension).operationId).not.toBe(compiler().compile(p,message,extension).operationId);
   expect(compiler().compile(other,message,extension).payload).toEqual(extension.payload);
  }
  expect((await app.list(p,{})).tasks.map(t=>t.id)).toEqual(['one','two']);
  const records=new Map([['one',f.record(p,'one')]]),other={...p,client:{...p.client,clientId:'PUBLIC-other-client'}};
  const leaky:IntegrationA2ARepository={transact:(_p,write)=>write(records)};
  const strict=new IntegrationA2A(leaky,noSubmit,authority,compiler());
  await expect(strict.get(other,'one')).rejects.toThrow('AUTH_REVOKED');
  expect((await strict.list(other,{})).tasks).toEqual([]);
  await expect(strict.send(other,message,{...extension,continuationOf:'one'},extensions)).rejects.toThrow('AUTH_REVOKED');
 }finally{f.close();}
});

it('missing client scope and mismatched encrypted/index scope are quarantined rather than inferred',async()=>{
 const f=await fixture();try{
  const p=f.principal;f.repository.transact(p,r=>r.set('one',f.record(p,'one')));
  expect(()=>f.repository.transact({...p,client:undefined} as unknown as IntegrationA2APrincipal,()=>null)).toThrow();
  const before=f.db.prepare("SELECT id,revision,envelope FROM personal_objects WHERE id GLOB 'integration-a2a-task:*'").all();
  f.db.prepare('UPDATE personal_integration_a2a_tasks_v2 SET scope_digest=? WHERE id=?').run(integrationDigest('PUBLIC-wrong-scope'),'one');
  expect(()=>f.repository.transact(p,()=>null)).toThrow('RESTORE_QUARANTINED');
  expect(f.db.prepare("SELECT id,revision,envelope FROM personal_objects WHERE id GLOB 'integration-a2a-task:*'").all()).toEqual(before);
 }finally{f.close();}
});

it('same connection credentials keep different workspace and canonical target task histories separate',async()=>{
 const f=await fixture();try{
  const one=f.principal,two={...one,workspace:Object.freeze({...one.workspace,id:'other/native/workspace'})};
  f.repository.transact(one,r=>r.set('one',f.record(one,'one')));f.repository.transact(two,r=>r.set('two',f.record(two,'two')));
  const app=new IntegrationA2A(f.repository,noSubmit,authority,compiler());
  expect((await app.list(one,{})).tasks.map(t=>t.id)).toEqual(['one']);await expect(app.get(one,'two')).rejects.toThrow('Task not found');
  await expect(app.cancel(one,'two','cancel-cross',extensions)).rejects.toThrow('Task not found');
  const {connectionId:_connection,...extension}=f.draft(one,'continue-operation');void _connection;
  await expect(app.send(one,{messageId:'continue-cross',role:'ROLE_USER',parts:[{text:'PUBLIC'}]}, {...extension,continuationOf:'two'},extensions)).rejects.toThrow('Continuation task not found');
  const changed={...one,workspace:Object.freeze({...one.workspace,modelId:'other/native/model'})};expect((await app.list(changed,{})).tasks).toEqual([]);
  const message={messageId:'same-public-message',role:'ROLE_USER' as const,parts:[{text:'PUBLIC'}]};
  expect(compiler().compile(one,message,undefined).operationId).not.toBe(compiler().compile(changed,message,undefined).operationId);
  // Full coverage is checked before workspace filtering: another workspace's
  // missing index cannot silently disappear from this credential's read.
  f.db.prepare('DELETE FROM personal_integration_a2a_tasks_v2 WHERE id=?').run('two');
  await expect(app.list(one,{})).rejects.toThrow('RESTORE_QUARANTINED');
 }finally{f.close();}
});

it('service rejects cross-workspace records even if a repository port accidentally exposes them',async()=>{
 const f=await fixture();try{
  const p=f.principal,other={...p,workspace:{...p.workspace,canonicalIdentity:'PUBLIC-different-canonical-workspace'}},records=new Map([['foreign',f.record(other,'foreign')]]);
  const leaky:IntegrationA2ARepository={transact:(_p,write)=>write(records)};
  const app=new IntegrationA2A(leaky,noSubmit,authority,compiler());
  await expect(app.get(p,'foreign')).rejects.toThrow('AUTH_REVOKED');expect((await app.list(p,{})).tasks).toEqual([]);
  await expect(app.cancel(p,'foreign','cancel-cross',extensions)).rejects.toThrow('AUTH_REVOKED');
  const d=f.draft(p,'continuation-cross'),{connectionId:_connection,...extension}=d;void _connection;
  await expect(app.send(p,{messageId:'continue-cross',role:'ROLE_USER',parts:[{text:'PUBLIC'}]}, {...extension,continuationOf:'foreign'},extensions)).rejects.toThrow('AUTH_REVOKED');
  expect(records.size).toBe(1);
 }finally{f.close();}
});

it('async and promise-returning repository callbacks cannot commit or leave unhandled rejections',async()=>{
 const f=await fixture();try{
  const p=f.principal;f.repository.transact(p,r=>r.set('original',f.record(p,'original')));
  const before=f.db.prepare("SELECT id,revision,envelope FROM personal_objects WHERE id GLOB 'integration-a2a-task:*'").all();
  const events=f.db.prepare('SELECT count(*) n FROM personal_recovery_metadata_events').get();let invoked=false;
  expect(()=>f.repository.transact(p,async r=>{invoked=true;r.get('original')!.revision++;await Promise.resolve();})).toThrow('INVALID_REQUEST');expect(invoked).toBe(false);
  expect(()=>f.repository.transact(p,r=>{r.get('original')!.revision++;return Promise.reject(Error('PUBLIC intentional rejected thenable'));})).toThrow('INVALID_REQUEST');
  expect(()=>f.repository.transact(p,r=>{r.set('new',f.record(p,'new'));return{then(resolve:(value:void)=>void){resolve();}};})).toThrow('INVALID_REQUEST');
  await Promise.resolve();await Promise.resolve();
  expect(f.db.prepare("SELECT id,revision,envelope FROM personal_objects WHERE id GLOB 'integration-a2a-task:*'").all()).toEqual(before);
  expect(f.db.prepare('SELECT count(*) n FROM personal_recovery_metadata_events').get()).toEqual(events);
  expect([...f.repository.transact(p,r=>r.keys())]).toEqual(['original']);
 }finally{f.close();}
});

it('lost return after original commit retains attempted and retry only queries the same operation',async()=>{
 const f=await fixture();try{
  let submits=0,queries=0;const ids:string[]=[];
  const commands={submitWithOriginalCommit:async(_actor:unknown,draft:IntegrationDraft,commit:()=>void)=>{submits++;ids.push(draft.operationId);f.vault.withObservedTime(()=>f.db.transaction(commit).immediate());throw new HostError('DELIVERY_UNKNOWN');},operation:async(_actor:unknown,_connection:string,id:string)=>{queries++;ids.push(id);return null;}};
  const app=new IntegrationA2A(f.repository,commands,authority,compiler()),message={messageId:'lost-return',role:'ROLE_USER' as const,parts:[{text:'PUBLIC bounded task'}]};
  await expect(app.send(f.principal,message,undefined,extensions)).rejects.toThrow('DELIVERY_UNKNOWN');
  const task=await app.send(f.principal,message,undefined,extensions);expect(task.status.state).toBe('TASK_STATE_SUBMITTED');expect(submits).toBe(1);expect(queries).toBe(1);expect(new Set(ids).size).toBe(1);
  const op=f.repository.transact(f.principal,r=>r.get(task.id)!.operations[0]!);expect(op.admission).toBe('attempted');expect(op.effectId).toBeNull();
 }finally{f.close();}
});
