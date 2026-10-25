import { it, expect,vi } from 'vitest';
import { mkdtempSync, rmSync, readFileSync,writeFileSync,truncateSync,readdirSync } from 'node:fs';
import { join,dirname,resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { RealSoakRunner, SoakJournal, validateSoakPlan, type SoakPlan,type SoakClient,type SoakModelRoute,type SoakNativeCatalogue } from '../scripts/integration-soak.js';
import type {IntegrationMemoryReceiverRegistration} from '@anyvia/contracts/integration-memory-lifecycle';
import { ensurePrivateDirectory, writePrivateFileExclusive, appendPrivateFile } from '../apps/gateway/src/private-fs.js';
import { integrationDigest } from '../protocol/src/integration-digest.js';
import {INTEGRATION_CONTRACT_VERSION,INTEGRATION_EXTENSIONS} from '../protocol/src/integration.js';
const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
function publicModelRoute(c:SoakClient):SoakModelRoute{
  const receiver=structuredClone(vectors.memoryLifecycle.modelReceiver) as IntegrationMemoryReceiverRegistration;
  if(receiver.subject.kind!=='native'||receiver.binding.kind!=='native_model')throw Error('PUBLIC expected model fixture');
  receiver.subject.instanceId=c.instanceId;receiver.subject.instanceFingerprint=c.instanceFingerprint;receiver.subject.workspace={id:c.workspaceId,canonicalIdentity:c.canonicalIdentity,agentId:c.agentId,accountId:c.accountId,modelId:c.modelId};
  receiver.binding.target.modelId=c.modelId;receiver.binding.target.agentId=c.agentId;receiver.expiresAt=Date.now()+3600000;
  c.modelBindingDigest=integrationDigest(receiver.binding.target);c.modelReceiverDigest=integrationDigest(receiver);
  return{clientId:c.id,connectionId:c.connectionId,instanceId:c.instanceId,workspaceId:c.workspaceId,accountId:c.accountId,modelId:c.modelId,agentId:c.agentId,modelFamily:'deepseek',receiver,nativeReceiptDigest:integrationDigest('PUBLIC synthetic Native catalogue receipt: '+c.id)};
}

it('retains an fsynced handoff identity across restart and rejects a torn evidence chain',()=>{
  const root=mkdtempSync(join(tmpdir(),'soak-journal-'));ensurePrivateDirectory(root);
  try{const path=join(root,'evidence.jsonl'),one=new SoakJournal(path,'boot-a');one.append('intent',{id:'step-a',step:{operationId:'stable-operation',clientId:'client-a',state:'intent',taskId:null,terminalState:null,estimatedCostMicros:'100'}});one.append('observation',{monotonicMs:234,latencies:{round:5}});
    const two=new SoakJournal(path,'boot-b');expect(two.state.steps.get('step-a')!.operationId).toBe('stable-operation');expect(two.state.activeMs).toBe(234);expect(two.state.steps.get('step-a')!.state).toBe('intent');
    // This is persistence arithmetic, never a 72-hour wall-clock acceptance claim.
    appendPrivateFile(path,'{"torn":');expect(()=>new SoakJournal(path)).toThrow('JOURNAL_TORN_TAIL_REQUIRES_INSPECTION');
  }finally{rmSync(root,{recursive:true,force:true});}
});

it('blocks reference-only or missing full-client evidence before any model request and never invents elapsed time',async()=>{
  const root=mkdtempSync(join(tmpdir(),'soak-preflight-'));ensurePrivateDirectory(root);
  try{
    const contract=join(root,'contract.json'),peer=join(root,'peer.json'),proof=join(root,'preflight.json');
    const pin={contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:vectors.schemaDigest,fixturesDigest:vectors.capabilities.fixturesDigest};writePrivateFileExclusive(contract,JSON.stringify(pin));writePrivateFileExclusive(peer,JSON.stringify({...pin,providerBuild:'REFERENCE_PEER_NO_NATIVE_EXECUTION'}));writePrivateFileExclusive(proof,JSON.stringify({format:'anyvia.integration.soak-preflight/1',configurationDigest:integrationDigest('test plan'),runId:'test-run',observedAt:Date.now(),fullClients:[],nodes:[],workspaces:[]}));
    const clients=[0,1,2].map(i=>({id:'client-'+i,endpoint:'https://test.invalid/a2a',credentialFile:join(root,'absent-credential'),connectionId:'connection-'+i,instanceId:'node-'+i%2,instanceFingerprint:integrationDigest(i),workspaceId:'isolated-'+i%2,canonicalIdentity:integrationDigest(i),modelId:'deepseek',accountId:'authorized-local-account',agentId:'test-agent'}));
    const plan:SoakPlan={format:'anyvia.integration.real-soak/1',runId:'test-run',directory:join(root,'run'),contractManifest:contract,peerManifest:peer,preflightEvidence:proof,clients,steps:[{id:'task',clientId:'client-0',atActiveMs:0,operation:'task.create',objectId:null,expectedRevision:null,payload:{},estimatedCostMicros:'100',expectedTaskState:'TASK_STATE_COMPLETED',scenario:'task'}],cleanupSteps:[{id:'stop',clientId:'client-0',atActiveMs:0,operation:'task.cancel',objectId:'${step:task:nativeIds.taskId}',expectedRevision:'${step:task:entityRevision}',payload:{reason:'stop bounded test load'},estimatedCostMicros:'0',expectedTaskState:'TASK_STATE_COMPLETED',scenario:'cleanup'}],durationMs:72*3600000,pollMs:2000,maximumObservationGapMs:20000,windowEndAt:Date.now()+4*86400000,limits:{maximumCommands:100,maximumPending:8,maximumRunnerRssBytes:1024*1024*1024,maximumFailures:3,maximumReservedCostMicros:'10000'}};
    const result=await new RealSoakRunner(plan).run(true);expect(result.status).toBe('BLOCKED');expect(result.activeMs).toBe(0);expect(result.blocked).toContain('two_real_matching_candidate_builds');expect(result.blocked).toContain('three_complete_authorized_clients');
    expect(()=>validateSoakPlan({...plan,durationMs:1})).toThrow('INVALID_BOUNDED_SOAK_PLAN');expect(()=>validateSoakPlan({...plan,limits:{...plan.limits,maximumCommands:Infinity}})).toThrow('FINITE_INTEGER_LIMITS_REQUIRED');
  }finally{rmSync(root,{recursive:true,force:true});}
});

it('rejects complete-line rollback using the separate retained witness and preserves a forward fsync gap',()=>{
  const root=mkdtempSync(join(tmpdir(),'soak-rollback-'));ensurePrivateDirectory(root);
  try{const path=join(root,'evidence.jsonl'),journal=new SoakJournal(path);journal.append('intent',{id:'one',step:{operationId:'op-one'}});const firstBytes=Buffer.byteLength(readFileSync(path));journal.append('intent',{id:'two',step:{operationId:'op-two'}});
    const complete=readFileSync(path),witness=readFileSync(journal.witnessPath,'utf8');
    truncateSync(path,firstBytes);expect(()=>new SoakJournal(path)).toThrow('JOURNAL_ROLLBACK_OR_WITNESS_MISMATCH');
    writeFileSync(path,complete);writeFileSync(journal.witnessPath,witness.slice(0,witness.indexOf('\n')+1));
    const resumed=new SoakJournal(path);expect(resumed.state.steps.get('two')!.operationId).toBe('op-two');expect(readFileSync(journal.witnessPath,'utf8').trim().split('\n')).toHaveLength(2);
  }finally{rmSync(root,{recursive:true,force:true});}
});

// Synthetic proof and fetch isolate runner fail-closed behavior. These tests
// are neither native conformance nor real elapsed-time/three-client evidence.
function controlFixture(root:string){
  ensurePrivateDirectory(root);const contract=join(root,'contract.json'),peer=join(root,'peer.json'),proof=join(root,'proof.json'),credential=join(root,'credential');
  const pin={contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:vectors.schemaDigest,fixturesDigest:vectors.capabilities.fixturesDigest,providerBuild:'FIXTURE_NOT_ACCEPTANCE'};
  for(const path of [contract,peer])writePrivateFileExclusive(path,JSON.stringify(pin));writePrivateFileExclusive(credential,'public-fixture-bearer');
  const clients:SoakClient[]=[0,1,2].map(i=>({id:'client-'+i,endpoint:'https://fixture.invalid/a2a',credentialFile:credential,connectionId:'connection-'+i,instanceId:'node-'+i%2,instanceFingerprint:integrationDigest(i%2),workspaceId:'isolated-'+i%2,canonicalIdentity:integrationDigest(i%2),modelId:'f20c4e29-545e-4f02-bc27-47f47c98000'+i,accountId:'approved-account',agentId:'approved-agent'}));
  const modelRoutes=clients.map(publicModelRoute);
  const c=clients[0]!,target={id:c.workspaceId,canonicalIdentity:c.canonicalIdentity,accountId:c.accountId,agentId:c.agentId,modelId:c.modelId};
  const plan:SoakPlan={format:'anyvia.integration.real-soak/1',runId:'control-test',directory:join(root,'run'),contractManifest:contract,peerManifest:peer,preflightEvidence:proof,clients,steps:[{id:'create',clientId:c.id,atActiveMs:0,operation:'task.create',objectId:null,expectedRevision:null,payload:{...structuredClone(vectors.requests.find((r:{operation:string})=>r.operation==='task.create').payload),target},estimatedCostMicros:'100',expectedTaskState:'TASK_STATE_COMPLETED',scenario:'task'}],cleanupSteps:[{id:'stop',clientId:c.id,atActiveMs:0,operation:'task.cancel',objectId:'${step:create:nativeIds.taskId}',expectedRevision:'${step:create:entityRevision}',payload:{reason:'stop public fixture'},estimatedCostMicros:'0',expectedTaskState:'TASK_STATE_COMPLETED',scenario:'cleanup'}],durationMs:72*3600000,pollMs:1000,maximumObservationGapMs:20000,windowEndAt:Date.now()+73*3600000,limits:{maximumCommands:10,maximumPending:8,maximumRunnerRssBytes:2*1024*1024*1024,maximumFailures:1,maximumReservedCostMicros:'1000'}};
  writePrivateFileExclusive(proof,JSON.stringify({format:'anyvia.integration.soak-preflight/1',runId:plan.runId,configurationDigest:integrationDigest('synthetic control fixture'),observedAt:Date.now(),fullClients:clients.map(c=>({...c,authenticated:true,mainJourneyVerified:true,observationId:'synthetic-control-test'})),nodes:[0,1].map(i=>({instanceId:'node-'+i,nativeHealthy:true,buildDigest:integrationDigest(i),stopGuideVerified:true})),workspaces:[0,1].map(i=>({id:'isolated-'+i,isolated:true,noSensitiveData:true,noExternalRecipients:true,defaultMemoryDisabled:true,enabledSchedules:20,queuedOrRunningTasks:8,authorityUnique:true,evidenceDigest:integrationDigest(i)})),stopSwitchVerified:true,resourceLimitsVerified:true,failureThresholdsVerified:true,modelRoutes,finiteCostReservationMicros:'1000',requiredMixedScenarios:['task','plan','loop','schedule','approval','memory_injection','memory_forget','reconnect','unknown','recovery']}));
  const actualRoutes=structuredClone(modelRoutes);
  const catalogue:SoakNativeCatalogue={read:async client=>({route:structuredClone(actualRoutes.find(r=>r.clientId===client.id)!),observedAt:Date.now()})};
  return{plan,pin,peer,c,catalogue,actualRoutes};
}
type TestRpc={id:string;method:string;params:{metadata?:Record<string,{operationId:string;operation:string;deadline:number}>}};
const reply=(rpc:TestRpc,result:unknown)=>new Response(JSON.stringify({jsonrpc:'2.0',id:rpc.id,result}),{status:200,headers:{'content-type':'application/json'}});

it.each(['missing_collector','other_family','receiver_id','receiver_revision','receiver_epoch','stale_catalogue']as const)('rejects %s even when an editable preflight JSON claims the route is ready',async change=>{
  const root=mkdtempSync(join(tmpdir(),'soak-catalogue-authority-')),f=controlFixture(root);
  try{
    const proof=JSON.parse(readFileSync(f.plan.preflightEvidence,'utf8'));
    if(change.startsWith('receiver_')){
      const receiver=f.actualRoutes[0]!.receiver;
      if(change==='receiver_id')receiver.registeredRecipientId='other-native-receiver';
      if(change==='receiver_revision')receiver.revision=String(BigInt(receiver.revision)+1n);
      if(change==='receiver_epoch')receiver.configurationEpoch=String(BigInt(receiver.configurationEpoch)+1n);
      proof.modelRoutes[0].receiver=structuredClone(receiver);writeFileSync(f.plan.preflightEvidence,JSON.stringify(proof));
      // Both the JSON hint and trusted fixture reader now agree, but the
      // original complete receiver pin still forbids adopting new authority.
    }
    const catalogue:SoakNativeCatalogue={read:async(client,signal)=>{
      const original=await f.catalogue.read(client,signal);
      if(change==='other_family')return{...original,route:{...original.route,modelFamily:'other-family'}} as unknown as Awaited<ReturnType<SoakNativeCatalogue['read']>>;
      if(change==='stale_catalogue')return{...original,observedAt:Date.now()-30000};
      return original;
    }};
    const result=await new RealSoakRunner(f.plan,change==='missing_collector'?undefined:catalogue).run(true);
    expect(result.status).toBe('BLOCKED');expect(result.activeMs).toBe(0);expect(result.blocked).toContain('current_native_deepseek_route_evidence');
    if(change==='missing_collector')expect(result.blocked).toContain('authenticated_native_route_collector');
  }finally{rmSync(root,{recursive:true,force:true});}
});

it.each(['opaque','other_account','other_instance','changed_model_config','missing_route','expired_receiver','unproven_family','legacy_no_pin']as const)('uses current pinned Native route evidence for %s without guessing from opaque model IDs',async change=>{
  const root=mkdtempSync(join(tmpdir(),'soak-model-routes-')),f=controlFixture(root);
  try{
    const proof=JSON.parse(readFileSync(f.plan.preflightEvidence,'utf8')),route=proof.modelRoutes[0] as SoakModelRoute;
    if(change==='other_account')route.accountId='other-account';
    if(change==='other_instance')route.instanceId='other-instance';
    if(change==='changed_model_config'&&route.receiver.binding.kind==='native_model')route.receiver.binding.target.credentialRevision++;
    if(change==='missing_route')proof.modelRoutes.pop();
    if(change==='expired_receiver')route.receiver.expiresAt=Date.now()-1;
    if(change==='unproven_family')Reflect.deleteProperty(route,'modelFamily');
    if(change==='legacy_no_pin')Reflect.deleteProperty(f.c,'modelBindingDigest');
    writeFileSync(f.plan.preflightEvidence,JSON.stringify(proof));
    const result=await new RealSoakRunner(f.plan,f.catalogue).run(true);
    expect(result.status).toBe(change==='opaque'?'READY':'BLOCKED');expect(result.activeMs).toBe(0);
    if(change!=='opaque')expect(result.blocked).toContain('current_native_deepseek_route_evidence');
  }finally{rmSync(root,{recursive:true,force:true});}
});

it.each(['candidate','route','foreign_task'] as const)('blocks %s before admitting unrelated native work',async kind=>{
  const root=mkdtempSync(join(tmpdir(),'soak-control-'));const fixture=controlFixture(root),requests:TestRpc[]=[];
  if(kind==='route'){const target=(fixture.plan.steps[0]!.payload as {target:{accountId:string;modelId:string}}).target;target.accountId='different-account';target.modelId='different-model';}
  vi.stubGlobal('fetch',vi.fn(async(_url:unknown,init:RequestInit)=>{const rpc=JSON.parse(String(init.body)) as TestRpc;requests.push(rpc);if(rpc.method==='GetExtendedAgentCard'){if(kind==='candidate')writeFileSync(fixture.peer,JSON.stringify({...fixture.pin,providerBuild:'DIFFERENT_CANDIDATE'}));return reply(rpc,{version:INTEGRATION_CONTRACT_VERSION});}if(rpc.method==='SendMessage')return reply(rpc,{task:{id:'foreign-task',contextId:'foreign-context',status:{state:'TASK_STATE_COMPLETED',timestamp:new Date().toISOString()},history:[],artifacts:[],metadata:{[INTEGRATION_EXTENSIONS['execution-control']]:{connectionId:fixture.c.connectionId,nativeIds:vectors.receipt.nativeIds},[INTEGRATION_EXTENSIONS['durable-control']]:{operations:[{operationId:'foreign-operation'}]}}}});return reply(rpc,{tasks:[],nextPageToken:''});}));
  try{const result=await new RealSoakRunner(fixture.plan,fixture.catalogue).run();expect(result.status).toBe('STOPPED_PENDING_RECONCILIATION');const evidence=readFileSync(join(fixture.plan.directory,'evidence.jsonl'),'utf8');expect(evidence).not.toContain('"kind":"taskEvidence"');if(kind==='foreign_task'){expect(requests.filter(r=>r.method==='SendMessage')).toHaveLength(1);expect(evidence).toContain('HANDOFF_UNKNOWN_QUERY_ONLY');}else{expect(requests.some(r=>r.method==='SendMessage')).toBe(false);expect(evidence).toContain(kind==='candidate'?'candidate_changed_requires_new_run':'SOAK_MODEL_ACCOUNT_OR_TARGET_CHANGED');}}
  finally{vi.unstubAllGlobals();rmSync(root,{recursive:true,force:true});}
},10000);

it('uses a fresh bounded cleanup deadline after the observation window, without claiming the native task stopped',async()=>{
  const root=mkdtempSync(join(tmpdir(),'soak-stop-window-')),fixture=controlFixture(root),calls:TestRpc[]=[];let clock=Date.now(),active:unknown;
  const time=vi.spyOn(Date,'now').mockImplementation(()=>clock);
  const task=(operationId:string,terminal:boolean)=>({id:terminal?'cancel-command':'original-task',contextId:'native-context',status:{state:terminal?'TASK_STATE_COMPLETED':'TASK_STATE_WORKING',timestamp:new Date(clock).toISOString()},history:[],artifacts:[{artifactId:'receipt',parts:[{data:{kind:'entity',entity:{revision:'1'}}}]}],metadata:{[INTEGRATION_EXTENSIONS['execution-control']]:{connectionId:fixture.c.connectionId,nativeIds:vectors.receipt.nativeIds},[INTEGRATION_EXTENSIONS['durable-control']]:{operations:[{operationId}]}}});
  vi.stubGlobal('fetch',vi.fn(async(_url:unknown,init:RequestInit)=>{const rpc=JSON.parse(String(init.body)) as TestRpc;calls.push(rpc);if(rpc.method==='GetExtendedAgentCard')return reply(rpc,{version:INTEGRATION_CONTRACT_VERSION});if(rpc.method==='GetTask')return reply(rpc,active);if(rpc.method==='ListTasks')return reply(rpc,{tasks:[],nextPageToken:''});const command=rpc.params.metadata![INTEGRATION_EXTENSIONS['execution-control']]!;if(command.operation==='task.create'){active=task(command.operationId,false);clock=fixture.plan.windowEndAt+1;return reply(rpc,{task:active});}return reply(rpc,{task:task(command.operationId,true)});}));
  try{const result=await new RealSoakRunner(fixture.plan,fixture.catalogue).run();expect(result.status).toBe('STOPPED_PENDING_RECONCILIATION');const control=calls.filter(r=>r.method==='SendMessage').map(r=>r.params.metadata![INTEGRATION_EXTENSIONS['execution-control']]!);expect(control).toHaveLength(2);expect(control[1]!.operation).toBe('task.cancel');expect(control[1]!.deadline).toBeGreaterThan(clock);expect(control[1]!.deadline).toBeLessThanOrEqual(clock+180000);expect(readFileSync(join(fixture.plan.directory,'evidence.jsonl'),'utf8')).toContain('command acceptance is not native stop confirmation');}
  finally{time.mockRestore();vi.unstubAllGlobals();rmSync(root,{recursive:true,force:true});}
},10000);

it('keeps the retained witness outside a run directory named soak-witnesses',async()=>{
  const root=mkdtempSync(join(tmpdir(),'soak-witness-location-')),fixture=controlFixture(root);fixture.plan.directory=join(root,'soak-witnesses');
  try{await new RealSoakRunner(fixture.plan,fixture.catalogue).run(true);expect(readdirSync(fixture.plan.directory).filter(name=>name.endsWith('.jsonl'))).toEqual(['evidence.jsonl']);const retained=readdirSync(root).filter(name=>name.startsWith('.anyvia-soak-witness-'));expect(retained).toHaveLength(1);expect(readFileSync(join(root,retained[0]!,'retained-heads.jsonl'),'utf8')).toContain('anyvia.integration.soak-witness/1');}
  finally{rmSync(root,{recursive:true,force:true});}
});

it('recovers unknown native IDs before issuing cleanup on an expired-window restart',async()=>{
  const root=mkdtempSync(join(tmpdir(),'soak-restart-stop-')),fixture=controlFixture(root),sent:TestRpc[]=[];let operationId='',phase=1,clock=Date.now(),runner:RealSoakRunner;
  const time=vi.spyOn(Date,'now').mockImplementation(()=>clock);
  const task=(id:string,terminal=false)=>({id:terminal?'stop-task':'native-task',contextId:'native-context',status:{state:terminal?'TASK_STATE_COMPLETED':'TASK_STATE_WORKING',timestamp:new Date(clock).toISOString()},history:[],artifacts:[{artifactId:'receipt',parts:[{data:{kind:'entity',entity:{revision:'1'}}}]}],metadata:{[INTEGRATION_EXTENSIONS['execution-control']]:{connectionId:fixture.c.connectionId,nativeIds:vectors.receipt.nativeIds},[INTEGRATION_EXTENSIONS['durable-control']]:{operations:[{operationId:id}]}}});
  vi.stubGlobal('fetch',vi.fn(async(_url:unknown,init:RequestInit)=>{const rpc=JSON.parse(String(init.body)) as TestRpc;sent.push(rpc);if(rpc.method==='GetExtendedAgentCard')return reply(rpc,{version:INTEGRATION_CONTRACT_VERSION});if(rpc.method==='ListTasks')return reply(rpc,{tasks:phase===1?[]:[task(operationId)],nextPageToken:''});if(rpc.method==='GetTask')return reply(rpc,task(operationId));const command=rpc.params.metadata![INTEGRATION_EXTENSIONS['execution-control']]!;if(phase===1){operationId=command.operationId;runner.stop();throw Error('fixture accepted handoff reply lost');}return reply(rpc,{task:task(command.operationId,true)});}));
  try{runner=new RealSoakRunner(fixture.plan,fixture.catalogue);await runner.run();expect(sent.filter(r=>r.method==='SendMessage')).toHaveLength(1);sent.length=0;phase=2;clock=fixture.plan.windowEndAt+1;await new RealSoakRunner(fixture.plan,fixture.catalogue).run();expect(sent[0]!.method).toBe('ListTasks');const stops=sent.filter(r=>r.method==='SendMessage');expect(stops).toHaveLength(1);expect(stops[0]!.params.metadata![INTEGRATION_EXTENSIONS['execution-control']]!.operation).toBe('task.cancel');}
  finally{time.mockRestore();vi.unstubAllGlobals();rmSync(root,{recursive:true,force:true});}
},10000);

it('sends a known native stop before bounded history recovery can consume the cleanup window',async()=>{
  const root=mkdtempSync(join(tmpdir(),'soak-cleanup-fairness-')),fixture=controlFixture(root),sent:TestRpc[]=[];let clock=Date.now();const time=vi.spyOn(Date,'now').mockImplementation(()=>clock);
  const b=fixture.plan.clients[1]!;
  fixture.plan.steps.push({...fixture.plan.steps[0]!,id:'create-b',clientId:b.id});fixture.plan.cleanupSteps.push({...fixture.plan.cleanupSteps[0]!,id:'stop-b',clientId:b.id,objectId:'${step:create-b:nativeIds.taskId}',expectedRevision:'${step:create-b:entityRevision}'});
  try{
    await new RealSoakRunner(fixture.plan,fixture.catalogue).run(true);
    const journal=new SoakJournal(join(fixture.plan.directory,'evidence.jsonl'),'seed-existing-handoff',join(dirname(resolve(fixture.plan.directory)),'.anyvia-soak-witness-'+integrationDigest(resolve(fixture.plan.directory)).slice(7),'retained-heads.jsonl'));
    journal.append('intent',{id:'create',step:{operationId:'original-a',clientId:fixture.c.id,state:'unknown',taskId:null,terminalState:null,estimatedCostMicros:'100'}});
    journal.append('intent',{id:'create-b',step:{operationId:'original-b',clientId:b.id,state:'accepted',taskId:'native-b-task',nativeIds:{...vectors.receipt.nativeIds,taskId:'native-b'},entityRevision:'1',terminalState:null,estimatedCostMicros:'100'}});
    clock=fixture.plan.windowEndAt+1;
    vi.stubGlobal('fetch',vi.fn(async(_url:unknown,init:RequestInit)=>{const rpc=JSON.parse(String(init.body)) as TestRpc;sent.push(rpc);
      if(rpc.method==='ListTasks'){clock+=10000;return reply(rpc,{tasks:[],nextPageToken:'more-original-history'});}
      const operationId=rpc.method==='SendMessage'?rpc.params.metadata![INTEGRATION_EXTENSIONS['execution-control']]!.operationId:'original-b';
      const task={id:rpc.method==='SendMessage'?'b-cancel-command':'native-b-task',contextId:'b-context',status:{state:rpc.method==='SendMessage'?'TASK_STATE_COMPLETED':'TASK_STATE_WORKING'},history:[],artifacts:[],metadata:{[INTEGRATION_EXTENSIONS['execution-control']]:{connectionId:b.connectionId,nativeIds:{...vectors.receipt.nativeIds,taskId:'native-b'}},[INTEGRATION_EXTENSIONS['durable-control']]:{operations:[{operationId}]}}};
      return reply(rpc,rpc.method==='SendMessage'?{task}:task);
    }));
    const result=await new RealSoakRunner(fixture.plan,fixture.catalogue).run();expect(result.status).toBe('BLOCKED');expect(sent[0]!.method).toBe('SendMessage');
    expect(sent.filter(r=>r.method==='SendMessage')).toHaveLength(1);expect(sent.filter(r=>r.method==='ListTasks').length).toBeLessThanOrEqual(2);
    expect(readFileSync(join(fixture.plan.directory,'evidence.jsonl'),'utf8')).toContain('QUERY_BUDGET_EXHAUSTED');
  }finally{time.mockRestore();vi.unstubAllGlobals();rmSync(root,{recursive:true,force:true});}
},10000);
