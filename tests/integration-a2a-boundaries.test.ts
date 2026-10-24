import {a2aScopeDigest} from '../apps/gateway/src/modules/personal/application/integration-a2a-scope.js';
import { it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { createServer, request } from 'node:http';
import { readFileSync } from 'node:fs';
import { PersonalIntegrationA2A } from '../apps/gateway/src/adapters/sqlite/personal-integration-a2a.js';
import { PersonalA2AHttp } from '../apps/gateway/src/gateway/personal-a2a-http.js';
import type { PersonalVault } from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import type { IntegrationA2A } from '../apps/gateway/src/modules/personal/application/integration-a2a.js';
import type { A2ATaskRecord, IntegrationA2APrincipal } from '../apps/gateway/src/modules/personal/ports/integration-a2a.js';
const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const p={actor:{scope:{tenant:'tenant-a',actor:'actor-a',device:'device-a',requestId:'fixture-request',observedAt:Date.now(),service:false},strongAuthAt:Date.now(),ownerBoundary:{nodeId:'fixture-owner',authorityEpoch:1,vaultGeneration:1,restrictionSequence:0}},connectionId:'connection-a',client:{clientId:'PUBLIC-client',credentialId:'PUBLIC-credential-0001',credentialRevision:1,credentialEpoch:'PUBLIC-epoch',connectionEpoch:'PUBLIC-connection-epoch',resource:'https://a2a.example.test/v3/a2a',jkt:'A'.repeat(43)},workspace:structuredClone(f.requests.find((c:{operation:string})=>c.operation==='task.create').payload.target),manifest:f.capabilities,operations:[]} as IntegrationA2APrincipal;

it('rejects the 5001st projection before persisting it and leaves earlier receipts readable',()=>{
  const db=new Database(':memory:'),objects=new Map<string,{revision:number;value:unknown}>();
  // The SQLite transaction is real; this fixture isolates the capacity index
  // from encryption cost. Encryption/restart are covered by the SDK test.
  db.exec(`CREATE TABLE personal_recovery_source_versions(version INTEGER PRIMARY KEY);CREATE TABLE personal_objects(id TEXT PRIMARY KEY,kind TEXT,revision INTEGER,state TEXT);CREATE TABLE personal_recovery_metadata_events(object_id TEXT,object_revision INTEGER);CREATE TABLE personal_integration_a2a_tasks_v2(id TEXT PRIMARY KEY,node_id TEXT,tenant_id TEXT,actor_id TEXT,device_id TEXT,connection_id TEXT,scope_digest TEXT,object_id TEXT UNIQUE,revision INTEGER);`);
  for(let version=1;version<=14;version++)db.prepare('INSERT INTO personal_recovery_source_versions VALUES(?)').run(version);
  const vault={usesDatabase:(other:Database.Database)=>other===db,withObservedTime:(fn:()=>unknown)=>fn(),assertOwnerWriteBoundary:()=>{},readServiceObject:(_kind:string,id:string)=>objects.get(id),writeServiceObject:(_kind:string,id:string,revision:number,value:unknown)=>{objects.set(id,{revision,value:structuredClone(value)});db.prepare("INSERT INTO personal_objects VALUES(?,'integration',?,'active') ON CONFLICT(id) DO UPDATE SET revision=excluded.revision").run(id,revision);},assertIntegrationMemoryMetadata:()=>{},recordIntegrationMemoryMetadata:(id:string)=>db.prepare('INSERT INTO personal_recovery_metadata_events VALUES(?,?)').run(id,objects.get(id)!.revision)} as unknown as PersonalVault;
  const repo=new PersonalIntegrationA2A(db,vault);
  const record=(id:string)=>({scopeDigest:a2aScopeDigest(p),revision:1,task:{id,contextId:'context-a',status:{state:'TASK_STATE_COMPLETED',timestamp:new Date(0).toISOString()},history:[],artifacts:[],metadata:{}},operations:[{admission:'prepared',draft:{...f.requests.find((c:{operation:string})=>c.operation==='task.create'),connectionId:p.connectionId,workspaceId:p.workspace.id,operationId:'operation:'+id},inputDigest:'capacity-fixture',messageId:'message:'+id,effectId:null,receipt:null}],createdAt:0,continuationOf:null}) as A2ATaskRecord;
  try{
    repo.transact(p,records=>{for(let i=0;i<5000;i++){const id='task-'+i;records.set(id,record(id));}});
    expect(()=>repo.transact(p,records=>records.set('overflow',record('overflow')))).toThrow('CAPACITY_EXHAUSTED');
    expect(db.prepare('SELECT count(*) n FROM personal_integration_a2a_tasks_v2').get()).toEqual({n:5000});
    expect(repo.transact(p,records=>records.get('task-0')!.task.id)).toBe('task-0');
  }finally{db.close();}
});

it('a rejected fifth HTTP request cannot release another active request slot',async()=>{
  const server=createServer((req,res)=>{void runtime.handle(req,res);});
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const endpoint=`http://127.0.0.1:${(server.address() as {port:number}).port}/a2a`;
  const runtime=new PersonalA2AHttp({} as IntegrationA2A,{authenticate:async()=>p,assertCurrent:async()=>{}},{endpoint});
  const observed=runtime as unknown as {inflight:Set<AbortController>;active:Map<string,number>};
  const held:ReturnType<typeof request>[]=[];
  try{
    for(let i=0;i<4;i++){const req=request(endpoint,{method:'POST',headers:{'content-type':'application/json'}});req.on('error',()=>{});req.flushHeaders();held.push(req);}
    // The real adapter has admitted each request and is awaiting its body.
    for(let i=0;i<100&&observed.inflight.size<4;i++)await new Promise(resolve=>setTimeout(resolve,10));
    expect(observed.inflight.size).toBe(4);
    for(let i=0;i<2;i++){
      const reply=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
      expect(reply.status).toBe(429);expect(await reply.json()).toEqual({error:'concurrency_limited'});
    }
    expect([...observed.active.values()]).toEqual([4]);
  }finally{for(const req of held)req.destroy();runtime.dispose();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
