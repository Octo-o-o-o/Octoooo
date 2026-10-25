import {it,expect} from 'vitest';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {HostError} from '@anyvia/contracts/host';
import type {IntegrationCommand} from '@anyvia/contracts/integration';
import type {PersonalA2ACredentialView} from '@anyvia/contracts/personal-execution';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalIntegrationA2ACommands} from '../apps/gateway/src/adapters/sqlite/personal-integration-a2a-commands.js';
import type {IntegrationActor,IntegrationDraft,IntegrationIntentRecord} from '../apps/gateway/src/modules/personal/ports/integration.js';
const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const base=vectors.requests.find((c:IntegrationCommand)=>c.operation==='task.create') as IntegrationCommand<'task.create'>;

// Credential policy component checks. Original authority/command ports below
// are fault fixtures; the SQLite rollback is real, not a Native acceptance.
async function fixture(){
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC A2A credential policy');db.exec('CREATE TABLE public_stage_fixture(id TEXT PRIMARY KEY)');
 const now=Date.now(),status=vault.status(),actor:IntegrationActor={scope:{tenant:'tenant-a',actor:'owner-a',device:'device-a',requestId:'request-a',observedAt:now,service:false},strongAuthAt:now,ownerBoundary:{nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}};
 const credential:PersonalA2ACredentialView={id:'PUBLIC-credential-0001',revision:1,policyRevision:'1',clientId:'PUBLIC-client',credentialEpoch:'PUBLIC-epoch',connectionEpoch:'PUBLIC-connection-epoch',name:'PUBLIC',jkt:'PUBLIC-synthetic-jkt',connectionId:base.connectionId,endpoint:'http://127.0.0.1:18790/v3/a2a',workspace:structuredClone(base.payload.target),operations:['task.create','task.get'],budget:{...base.payload.budget,hardCostCap:true},commandTtlMs:60000,expiresAt:now+120000,state:'active'};
 const draft:IntegrationDraft={operationId:'PUBLIC-command',connectionId:base.connectionId,workspaceId:base.payload.target.id,operation:'task.create',objectId:null,expectedRevision:null,payload:{...structuredClone(base.payload),budget:structuredClone(credential.budget)},deadline:now+30000};
 let active=true,submits=0,queries=0,atStage:()=>void=()=>{},atQuery:()=>void=()=>{};
 const record:IntegrationIntentRecord={key:'PUBLIC-intent',command:{...base,...draft} as IntegrationCommand<'task.create'>,refs:{nodeId:'PUBLIC-node',instanceId:'PUBLIC-instance',spaceId:'PUBLIC-space',checkoutId:'PUBLIC-checkout',profileId:'PUBLIC-profile',personalDispatchId:'PUBLIC-intent'},binding:null,state:'execution_attempted',effectId:null};
 const adapter=new PersonalIntegrationA2ACommands(vault,{assertCurrent:()=>{if(!active)throw new HostError('AUTH_REVOKED');return structuredClone(credential);}},{inspect:()=>structuredClone(record)},{submitWithOriginalCommit:async(_a,_d,commit)=>{submits++;await Promise.resolve();atStage();vault.withObservedTime(()=>db.transaction(()=>{db.prepare('INSERT INTO public_stage_fixture VALUES(?)').run(draft.operationId);commit();}).immediate());return{operationId:draft.operationId,effectId:'PUBLIC-effect',receipt:null};},operation:async()=>{queries++;await Promise.resolve();atQuery();return null;}});
 return{db,vault,actor,credential,draft,record,adapter,revoke:()=>{active=false;},atStage:(fn:()=>void)=>{atStage=fn;},atQuery:(fn:()=>void)=>{atQuery=fn;},counts:()=>({submits,queries}),close:()=>{vault.dispose();db.close();}};
}
it('A2A cannot widen the selected target, any nested budget, or credential command deadline',async()=>{
 const f=await fixture();try{
  const cases:IntegrationDraft[]=[{...f.draft,workspaceId:'PUBLIC-other-workspace'},{...f.draft,deadline:Date.now()+90000},{...f.draft,payload:{...structuredClone(base.payload),target:{...f.credential.workspace,modelId:'PUBLIC-other-model'}}},{...f.draft,payload:{...structuredClone(base.payload),budget:{...f.credential.budget,maxTokens:String(BigInt(f.credential.budget.maxTokens)+1n)}}},{...f.draft,payload:{...structuredClone(base.payload),budget:{...f.credential.budget,hardCostCap:false}}}];
  for(const draft of cases)await expect(f.adapter.submitWithOriginalCommit(f.actor,draft,()=>{})).rejects.toThrow();
  expect(f.counts()).toEqual({submits:0,queries:0});
 }finally{f.close();}
});
it('credential revocation during Original await rolls back staging before the attempted observer',async()=>{
 const f=await fixture();try{
  let committed=false;f.atStage(f.revoke);
  await expect(f.adapter.submitWithOriginalCommit(f.actor,f.draft,()=>{committed=true;})).rejects.toThrow('AUTH_REVOKED');
  expect(committed).toBe(false);expect(f.db.prepare('SELECT count(*) n FROM public_stage_fixture').get()).toEqual({n:0});
 }finally{f.close();}
});
it('read rechecks credential after Original query and cannot query another workspace command',async()=>{
 const f=await fixture();try{
  f.record.command.workspaceId='PUBLIC-other-workspace';await expect(f.adapter.operation(f.actor,f.draft.connectionId,f.draft.operationId)).rejects.toThrow('AUTH_REVOKED');expect(f.counts().queries).toBe(0);
  f.record.command.workspaceId=f.draft.workspaceId;f.atQuery(f.revoke);await expect(f.adapter.operation(f.actor,f.draft.connectionId,f.draft.operationId)).rejects.toThrow('AUTH_REVOKED');expect(f.counts().queries).toBe(1);
 }finally{f.close();}
});
it('non-void or async commit observers cannot escape Original transaction rollback',async()=>{
 const f=await fixture();try{
  let invoked=false;await expect(f.adapter.submitWithOriginalCommit(f.actor,f.draft,async()=>{invoked=true;})).rejects.toThrow('INVALID_REQUEST');expect(invoked).toBe(false);expect(f.counts().submits).toBe(0);
  await expect(f.adapter.submitWithOriginalCommit(f.actor,f.draft,()=>Promise.reject(Error('PUBLIC observer failure')))).rejects.toThrow('INVALID_REQUEST');await Promise.resolve();
  expect(f.db.prepare('SELECT count(*) n FROM public_stage_fixture').get()).toEqual({n:0});
 }finally{f.close();}
});

it('create-only credentials fail before admission, and inherited schedule policy cannot evade narrower caps',async()=>{
 const f=await fixture();try{
  f.credential.operations=['task.create'];await expect(f.adapter.submitWithOriginalCommit(f.actor,f.draft,()=>{})).rejects.toThrow('AUTH_REVOKED');expect(f.counts().submits).toBe(0);
  f.credential.operations=['schedule.runNow','schedule.get'];
  // The original entity policy is deliberately unavailable to this payload-
  // only adapter. Do not infer its budget/endsAt from the credential or scope.
  const run:IntegrationDraft={...f.draft,operation:'schedule.runNow',objectId:'PUBLIC-existing-schedule',expectedRevision:'4',payload:{replayIntentId:'PUBLIC-run-now'}};
  await expect(f.adapter.submitWithOriginalCommit(f.actor,run,()=>{})).rejects.toThrow('CAPABILITY_UNVERIFIED');expect(f.counts().submits).toBe(0);
 }finally{f.close();}
});
