import {a2aScopeDigest} from '../apps/gateway/src/modules/personal/application/integration-a2a-scope.js';
// Explicit synthetic identity port for component tests; this synchronous
// fixture check is not real Owner/Execution authentication or joint proof.
import { it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { createServer } from 'node:http';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ClientFactory, JsonRpcTransportFactory, DefaultAgentCardResolver } from '@a2a-js/sdk/client';
import { SendMessageRequest, GetTaskRequest, SubscribeToTaskRequest, TaskState, type Task } from '@a2a-js/sdk';
import { PersonalVault } from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import { PersonalIntegrationA2A } from '../apps/gateway/src/adapters/sqlite/personal-integration-a2a.js';
import { IntegrationA2A } from '../apps/gateway/src/modules/personal/application/integration-a2a.js';
import { IntegrationCommandCompiler } from '../apps/gateway/src/modules/personal/application/integration-command-compiler.js';
import { PersonalA2AHttp } from '../apps/gateway/src/gateway/personal-a2a-http.js';
import { INTEGRATION_EXTENSIONS, decodeIntegrationReceipt, type IntegrationCommand, type IntegrationReceipt, type IntegrationWorkspace, type IntegrationBudget } from '../protocol/src/integration.js';
import { integrationDigest } from '../protocol/src/integration-digest.js';
import type { IntegrationA2APrincipal } from '../apps/gateway/src/modules/personal/ports/integration-a2a.js';
import {decodeIntegrationHistoryReceipt,integrationHistoryMinimalReceipt} from '../protocol/src/integration-history.js';
const vectors = JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
it('a persisted historical minimal read receipt completes without restoring its removed body or needing a new revision',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC historical A2A fixture');
  try{
    const old=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.11.1/golden.json',import.meta.url),'utf8')),status=vault.status();
    const p:IntegrationA2APrincipal={actor:{scope:{tenant:'tenant-a',actor:'owner-a',device:'device-a',requestId:'request-a',observedAt:Date.now(),service:false},strongAuthAt:Date.now(),ownerBoundary:{nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}},connectionId:'connection-a',client:{clientId:'PUBLIC-client',credentialId:'PUBLIC-credential-0001',credentialRevision:1,credentialEpoch:'PUBLIC-epoch',connectionEpoch:'PUBLIC-connection-epoch',resource:'https://a2a.example.test/v3/a2a',jkt:'A'.repeat(43)},workspace:structuredClone(vectors.requests.find((c:IntegrationCommand)=>c.operation==='task.create').payload.target),manifest:{...vectors.capabilities,capabilities:{...vectors.capabilities.capabilities,execute:[],observe:['task.get','task.list']}},operations:['task.get','task.list']};
    const result={kind:'list',items:[],cursor:'PUBLIC-removed-history-cursor'},receipt=integrationHistoryMinimalReceipt(decodeIntegrationHistoryReceipt({...old.receipt,connectionId:p.connectionId,tenantId:p.actor.scope.tenant,actorId:p.actor.scope.actor,operationId:'PUBLIC-history-read',operation:'task.list',executionState:null,result,resultDigest:integrationDigest(result),evidenceDigest:integrationDigest('PUBLIC native read evidence'),operationUsage:{costState:'observed',tokens:'0',estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest('PUBLIC native read final billing')}}));
    const draft={...old.requests.find((c:IntegrationCommand)=>c.operation==='task.list'),operationId:receipt.operationId,connectionId:p.connectionId,workspaceId:p.workspace.id},repository=new PersonalIntegrationA2A(db,vault);
    repository.transact(p,records=>records.set('PUBLIC-history-task',{scopeDigest:a2aScopeDigest(p),task:{id:'PUBLIC-history-task',contextId:'PUBLIC-history-context',status:{state:'TASK_STATE_WORKING',timestamp:new Date(receipt.receivedAt).toISOString()},history:[],artifacts:[],metadata:{}},operations:[{admission:'observed',draft,inputDigest:integrationDigest(draft),messageId:'PUBLIC-history-message',effectId:'PUBLIC-history-effect',receipt}],revision:1,createdAt:receipt.receivedAt,continuationOf:null}));
    const app=new IntegrationA2A(repository,{submitWithOriginalCommit:async()=>{throw Error('history cannot submit');},operation:async()=>receipt},{assertCurrent:()=>{},assert:async()=>{}},{compile:()=>{throw Error('unused');},cancel:()=>{throw Error('unused');}});
    for(let i=0;i<2;i++){const task=await app.get(p,'PUBLIC-history-task');expect(task.status.state).toBe('TASK_STATE_COMPLETED');expect(task.artifacts).toEqual([]);expect(JSON.stringify(task)).not.toContain('PUBLIC-removed-history-cursor');}
    expect(repository.transact(p,records=>records.get('PUBLIC-history-task')!.revision)).toBe(2);
  }finally{vault.dispose();db.close();}
});
// Official independent SDK against real HTTP and encrypted SQLite projection.
// The command port is a fault fixture; this is not native or joint acceptance.
it('official A2A 1.0 client uses formal binding; retries, safe pause, cancel ACK and terminal history keep their identities',async()=>{
  const root=mkdtempSync(join(tmpdir(),'anyvia-a2a-')),db=new Database(join(root,'personal.sqlite')),vault=new PersonalVault(db);
  await vault.initialize('PUBLIC A2A fixture password');
  const status=vault.status(),base=vectors.requests.find((c:IntegrationCommand)=>c.operation==='task.create') as IntegrationCommand;
  const p:IntegrationA2APrincipal={actor:{scope:{tenant:'tenant-a',actor:'owner-a',device:'device-a',requestId:'request-a',observedAt:Date.now(),service:false},strongAuthAt:Date.now(),ownerBoundary:{nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}},connectionId:'connection-a',client:{clientId:'PUBLIC-client',credentialId:'PUBLIC-credential-0001',credentialRevision:1,credentialEpoch:'PUBLIC-epoch',connectionEpoch:'PUBLIC-connection-epoch',resource:'https://a2a.example.test/v3/a2a',jkt:'A'.repeat(43)},workspace:structuredClone(vectors.requests.find((c:IntegrationCommand)=>c.operation==='task.create').payload.target),manifest:{...vectors.capabilities,capabilities:{...vectors.capabilities.capabilities,execute:['task.create','task.cancel'],observe:['task.get']},extensionUris:Object.values(INTEGRATION_EXTENSIONS)},operations:['task.create','task.cancel','task.get']};
  let revoked=false,submits=0,nativeRevision='1';const receipts=new Map<string,IntegrationReceipt>();
  const authority={assertCurrent:()=>{},assert:async()=>{if(revoked)throw new Error('revoked');}};
  const commands={submitWithOriginalCommit:async(_actor:unknown,draft:{operationId:string;operation:string},commit:()=>void)=>{vault.withObservedTime(()=>db.transaction(commit).immediate());submits++;if(!receipts.has(draft.operationId))receipts.set(draft.operationId,{...vectors.receipt,tenantId:p.actor.scope.tenant,actorId:p.actor.scope.actor,connectionId:p.connectionId,operationId:draft.operationId,operation:draft.operation as IntegrationReceipt['operation'],payloadDigest:integrationDigest(draft.operationId),nativeIds:{...vectors.receipt.nativeIds,taskId:'real-fixture-native-task'},executionState:draft.operation==='task.cancel'?'cancelling':'running'});return{operationId:draft.operationId,effectId:'effect:'+draft.operationId,receipt:receipts.get(draft.operationId)!};},operation:async(_actor:unknown,_connection:string,operationId:string)=>receipts.get(operationId)??null};
  const compiler=new IntegrationCommandCompiler({selected:()=>({target:(base.payload as {target:IntegrationWorkspace}).target,budget:(base.payload as {budget:IntegrationBudget}).budget,memory:{namespaces:[],purposes:[],recipients:[],processingLocations:[],allowCapture:false,deletionEpoch:'1'},approvalPolicy:'ask',commandTtlMs:60000}),currentNativeRevision:()=>nativeRevision});
  const repository=new PersonalIntegrationA2A(db,vault);let app=new IntegrationA2A(repository,commands,authority,compiler);
  let runtime:PersonalA2AHttp;
  const server=createServer((req,res)=>{void runtime.handle(req,res).then(handled=>{if(!handled){res.statusCode=404;res.end();}});});await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const endpoint=`http://127.0.0.1:${(server.address() as {port:number}).port}/a2a`;
  runtime=new PersonalA2AHttp(app,{authenticate:async req=>{if(req.headers.authorization!=='Bearer public-fixture')throw new Error('unauthorized');return p;},assertCurrent:async()=>authority.assert()},{endpoint});
  const externalFetch:typeof fetch=async(input,init)=>{const headers=new Headers(init?.headers);headers.set('Authorization','Bearer public-fixture');headers.set('A2A-Extensions',Object.values(INTEGRATION_EXTENSIONS).join(','));return fetch(input,{...init,headers});};
  const factory=new ClientFactory({transports:[new JsonRpcTransportFactory({fetchImpl:externalFetch})],clientConfig:{polling:true},cardResolver:new DefaultAgentCardResolver({fetchImpl:externalFetch})});
  const request=(id:string)=>SendMessageRequest.fromJSON({message:{messageId:id,role:'ROLE_USER',parts:[{text:'Bounded public deterministic task'}]},configuration:{returnImmediately:true}});
  try{
    const client=await factory.createFromUrl(new URL(endpoint).origin),first=await client.sendMessage(request('message-a')) as Task;
    expect(first.id).toBeTruthy();expect(first.status!.state).toBe(TaskState.TASK_STATE_WORKING);
    expect((await client.sendMessage(request('message-a')) as Task).id).toBe(first.id);expect(submits).toBe(1);
    const rootOperation=[...receipts.keys()][0]!,old=receipts.get(rootOperation)!;
    receipts.set(rootOperation,{...old,revision:'2',executionState:'paused'});
    expect((await client.getTask(GetTaskRequest.fromJSON({id:first.id}))).status!.state).toBe(TaskState.TASK_STATE_WORKING);
    // Restart the application over the original durable encrypted task mapping.
    runtime.dispose();app=new IntegrationA2A(new PersonalIntegrationA2A(db,vault),commands,authority,compiler);runtime=new PersonalA2AHttp(app,{authenticate:async()=>p,assertCurrent:async()=>authority.assert()},{endpoint});
    expect((await client.getTask(GetTaskRequest.fromJSON({id:first.id,historyLength:0}))).history).toEqual([]);
    const cancel=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','a2a-version':'1.0','a2a-extensions':Object.values(INTEGRATION_EXTENSIONS).join(',')},body:JSON.stringify({jsonrpc:'2.0',id:'different-rpc-id',method:'CancelTask',params:{id:first.id,metadata:{[INTEGRATION_EXTENSIONS['durable-control']]:{operationId:'cancel-a'}}}})}).then(r=>r.json());
    expect(cancel.result.status.state).toBe('TASK_STATE_WORKING');expect(cancel.result.metadata[INTEGRATION_EXTENSIONS['execution-control']].stopUnconfirmed).toBe(true);
    nativeRevision='2';await app.cancel(p,first.id,'cancel-a',new Set(Object.values(INTEGRATION_EXTENSIONS)));expect(submits).toBe(2);
    const catalog=vectors.catalogReceipt.result;
    receipts.set(rootOperation,decodeIntegrationReceipt({...old,revision:'3',executionState:'succeeded',result:catalog,resultDigest:integrationDigest(catalog),evidenceDigest:integrationDigest('fixture terminal evidence')}));
    const complete=await client.getTask(GetTaskRequest.fromJSON({id:first.id}));expect(complete.status!.state).toBe(TaskState.TASK_STATE_COMPLETED);
    expect(complete.artifacts).toHaveLength(1);expect(JSON.stringify(complete.artifacts)).toContain('native-workspace');
    receipts.set(rootOperation,{...old,revision:'4',executionState:'running'});
    expect((await client.getTask(GetTaskRequest.fromJSON({id:first.id}))).status!.state).toBe(TaskState.TASK_STATE_COMPLETED);
    await expect(client.resubscribeTask(SubscribeToTaskRequest.fromJSON({id:first.id})).next()).rejects.toThrow();
    expect((await client.getTask(GetTaskRequest.fromJSON({id:first.id}))).history).toHaveLength(1);
    const noNegotiation=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json','a2a-version':'1.0'},body:JSON.stringify({jsonrpc:'2.0',id:91,method:'SendMessage',params:SendMessageRequest.toJSON(request('message-b'))})}).then(r=>r.json());
    expect(noNegotiation.error.code).toBe(-32008);expect(submits).toBe(2);
    expect(db.prepare('SELECT count(*) n FROM personal_integration_a2a_tasks_v2').get()).toMatchObject({n:1});
    revoked=true;await expect(app.get(p,first.id)).rejects.toThrow('revoked');
    revoked=false;p.operations=[];p.manifest.capabilities.observe=[];p.manifest.capabilities.execute=[];
    await expect(app.get(p,first.id)).rejects.toThrow('AUTH_REVOKED');expect((await app.list(p,{})).tasks).toEqual([]);
    db.pragma('wal_checkpoint(TRUNCATE)');expect(readFileSync(join(root,'personal.sqlite')).includes(Buffer.from('Bounded public deterministic task'))).toBe(false);
  }finally{runtime.dispose();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
},30000);
