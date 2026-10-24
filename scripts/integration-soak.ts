import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve,dirname,relative,sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { HostError, canonicalHost } from '../protocol/src/host.js';
import { INTEGRATION_CONTRACT_VERSION, INTEGRATION_EXTENSIONS, decodeIntegrationCommand } from '../protocol/src/integration.js';
import { integrationDigest } from '../protocol/src/integration-digest.js';
import {assertIntegrationMemoryReceiver,type IntegrationMemoryReceiverRegistration} from '../protocol/src/integration-memory-lifecycle.js';
import { appendPrivateFile, ensurePrivateDirectory, readPrivateFileSync, writePrivateFileExclusive } from '../apps/gateway/src/private-fs.js';
import { RuntimeWriterLease } from '../apps/gateway/src/runtime-writer-lease.js';
import type { A2ATask } from '../apps/gateway/src/modules/personal/ports/integration-a2a.js';
import { integrationBudgetRequirements } from '../apps/gateway/src/modules/shared/integration-budget.js';

export interface SoakClient { id:string; endpoint:string; credentialFile:string; connectionId:string; instanceId:string; instanceFingerprint:string; workspaceId:string; canonicalIdentity:string; modelId:string; accountId:string; agentId:string;modelBindingDigest?:string;modelReceiverDigest?:string }
/** Collected from the current authenticated original Native catalogue/receiver
 * receipt. This is preflight provenance, not a self-registering model grant.
 * modelId/accountId remain the original opaque native identities. */
export interface SoakModelRoute {clientId:string;connectionId:string;instanceId:string;workspaceId:string;accountId:string;modelId:string;agentId:string;modelFamily:'deepseek';receiver:IntegrationMemoryReceiverRegistration;nativeReceiptDigest:string}
/** Trusted application port, never loaded from the preflight JSON. A concrete
 * collector must authenticate the real current Native catalogue/receipt and
 * derive modelFamily from that authority's configuration. Its absence blocks
 * fresh work; retained unknown operations still have query/cleanup access. */
export interface SoakNativeCatalogue {
  read(client:Readonly<SoakClient>,signal:AbortSignal):Promise<{route:SoakModelRoute;observedAt:number}>;
}
export interface SoakStep {id:string;clientId:string;atActiveMs:number;operation:string;objectId:string|null;expectedRevision:string|null;payload:unknown;estimatedCostMicros:string;expectedTaskState:'TASK_STATE_COMPLETED'|'TASK_STATE_FAILED'|'TASK_STATE_CANCELED'|'TASK_STATE_REJECTED';scenario:string}
export interface SoakPlan {
  format:'anyvia.integration.real-soak/1';runId:string;directory:string;contractManifest:string;peerManifest:string;preflightEvidence:string;
  clients:SoakClient[];steps:SoakStep[];cleanupSteps:SoakStep[];durationMs:number;pollMs:number;maximumObservationGapMs:number;windowEndAt:number;
  limits:{maximumCommands:number;maximumPending:number;maximumRunnerRssBytes:number;maximumFailures:number;maximumReservedCostMicros:string};
}
type Entry={sequence:number;previous:string;wallTime:number;bootId:string;kind:string;value:Record<string,unknown>;digest:string};
type StepState={operationId:string;clientId:string;taskId:string|null;state:'intent'|'unknown'|'accepted'|'terminal';terminalState:string|null;estimatedCostMicros:string;lastTaskDigest?:string;nativeIds?:Record<string,string|null>;entityRevision?:string};
interface State {activeMs:number;steps:Map<string,StepState>;failures:number;complete:boolean;samples:Record<string,number[]>;sampleIds:Set<string>;lastSequence:number;lastDigest:string;candidatePin:string|null}
interface JournalWitness {format:'anyvia.integration.soak-witness/1';sequence:number;digest:string;bytes:number}
interface SoakPreflightEvidence {
  format:string;runId:string;configurationDigest:string;observedAt:number;
  fullClients?:Array<{id:string;endpoint:string;authenticated:boolean;mainJourneyVerified:boolean;observationId:string}>;
  nodes?:Array<{instanceId:string;nativeHealthy:boolean;buildDigest:string;stopGuideVerified:boolean}>;
  workspaces?:Array<{id:string;isolated:boolean;noSensitiveData:boolean;noExternalRecipients:boolean;defaultMemoryDisabled:boolean;enabledSchedules:number;queuedOrRunningTasks:number;authorityUnique:boolean;evidenceDigest:string}>;
  stopSwitchVerified?:boolean;resourceLimitsVerified?:boolean;failureThresholdsVerified?:boolean;
  modelRoutes?:SoakModelRoute[];finiteCostReservationMicros?:string;requiredMixedScenarios?:string[];
}
/** Evidence only; business idempotency remains in the original two authorities. */
export class SoakJournal {
  readonly state:State={activeMs:0,steps:new Map(),failures:0,complete:false,samples:{},sampleIds:new Set(),lastSequence:0,lastDigest:'genesis',candidatePin:null};
  private bytes=0;private failed=false;
  constructor(readonly path:string,readonly bootId:string=randomUUID(),readonly witnessPath:string=path+'.witness.jsonl'){
    if(resolve(path)===resolve(witnessPath))throw Error('INDEPENDENT_JOURNAL_WITNESS_REQUIRED');
    if(!existsSync(path))writePrivateFileExclusive(path,'');
    const source=readPrivateFileSync(path);if(source&&!source.endsWith('\n'))throw new Error('JOURNAL_TORN_TAIL_REQUIRES_INSPECTION');
    const heads=new Map<number,{digest:string;bytes:number}>([[0,{digest:'genesis',bytes:0}]]);
    for(const line of source.split('\n').filter(Boolean)){const item=JSON.parse(line) as Entry,{digest,...body}=item;if(item.sequence!==this.state.lastSequence+1||item.previous!==this.state.lastDigest||integrationDigest(body)!==digest)throw new Error('JOURNAL_CHAIN_MISMATCH');this.bytes+=Buffer.byteLength(line+'\n');heads.set(item.sequence,{digest,bytes:this.bytes});this.apply(item);}
    if(!existsSync(witnessPath)){if(this.state.lastSequence!==0)throw Error('JOURNAL_WITNESS_MISSING_REQUIRES_RECONCILIATION');ensurePrivateDirectory(dirname(witnessPath));writePrivateFileExclusive(witnessPath,'');}
    const witnesses=readPrivateFileSync(witnessPath);if(witnesses&&!witnesses.endsWith('\n'))throw Error('WITNESS_TORN_TAIL_REQUIRES_INSPECTION');let prior=0;
    for(const line of witnesses.split('\n').filter(Boolean)){const head=JSON.parse(line) as JournalWitness,current=heads.get(head.sequence);if(head.format!=='anyvia.integration.soak-witness/1'||!Number.isSafeInteger(head.sequence)||head.sequence<=prior||!current||current.digest!==head.digest||current.bytes!==head.bytes)throw Error('JOURNAL_ROLLBACK_OR_WITNESS_MISMATCH');prior=head.sequence;}
    // Journal fsync precedes witness fsync and all external calls. A crash in
    // that gap can only leave a forward, complete intent; preserve and index it.
    if(prior<this.state.lastSequence)this.witness();
  }
  private witness(){appendPrivateFile(this.witnessPath,canonicalHost({format:'anyvia.integration.soak-witness/1',sequence:this.state.lastSequence,digest:this.state.lastDigest,bytes:this.bytes})+'\n',{fsync:true});}
  append(kind:string,value:Record<string,unknown>){if(this.failed)throw Error('JOURNAL_REQUIRES_RECONCILIATION');const body={sequence:this.state.lastSequence+1,previous:this.state.lastDigest,wallTime:Date.now(),bootId:this.bootId,kind,value},item={...body,digest:integrationDigest(body)},wire=canonicalHost(item)+'\n';try{appendPrivateFile(this.path,wire,{fsync:true});this.bytes+=Buffer.byteLength(wire);this.apply(item);this.witness();}catch(error){this.failed=true;throw error;}}
  private apply(entry:Entry){const s=this.state,v=entry.value;s.lastSequence=entry.sequence;s.lastDigest=entry.digest;
    if(entry.kind==='observation'){if(typeof v.monotonicMs!=='number'||!Number.isFinite(v.monotonicMs)||v.monotonicMs<0||v.monotonicMs>60000)throw Error('INVALID_OBSERVED_DURATION');s.activeMs+=v.monotonicMs;for(const [key,ms]of Object.entries(v.latencies as Record<string,number>??{}))(s.samples[key]??=[]).push(ms);}
    if(entry.kind==='intent')s.steps.set(String(v.id),structuredClone(v.step as StepState));
    if(entry.kind==='measurement'){if(s.sampleIds.has(String(v.id)))throw Error('DUPLICATE_MEASUREMENT');s.sampleIds.add(String(v.id));(s.samples[String(v.metric)]??=[]).push(Number(v.ms));}
    if(entry.kind==='step'){const step=s.steps.get(String(v.id));if(!step)throw Error('MISSING_DURABLE_INTENT');Object.assign(step,v.update);}
    if(entry.kind==='failure')s.failures++;
    if(entry.kind==='complete')s.complete=true;
    if(entry.kind==='candidate'){if(s.candidatePin!==null&&s.candidatePin!==v.pin)throw Error('JOURNAL_CANDIDATE_CHANGED');s.candidatePin=String(v.pin);}
  }
}
const hashFile=(path:string)=>createHash('sha256').update(readFileSync(path)).digest('hex');
const percentile=(values:number[],p:number)=>values.length?[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!:null;
export function validateSoakPlan(p:SoakPlan):SoakPlan{
  if(![p.durationMs,p.pollMs,p.maximumObservationGapMs,p.limits.maximumCommands,p.limits.maximumPending,p.limits.maximumFailures,p.limits.maximumRunnerRssBytes].every(Number.isSafeInteger))throw Error('FINITE_INTEGER_LIMITS_REQUIRED');
  if(p.format!=='anyvia.integration.real-soak/1'||!isAbsolute(p.directory)||!p.runId||!Number.isSafeInteger(p.windowEndAt)||p.windowEndAt<=0||p.windowEndAt>Date.now()+7*86400000||p.durationMs<72*3600000||p.durationMs>7*86400000||p.pollMs<1000||p.pollMs>20000||p.maximumObservationGapMs<2*p.pollMs||p.maximumObservationGapMs>60000||p.clients.length<3||p.clients.length>16||new Set(p.clients.map(c=>c.id)).size!==p.clients.length||new Set(p.clients.map(c=>c.instanceId)).size<2||!p.steps.length||p.steps.length>p.limits.maximumCommands||p.limits.maximumCommands>10000||p.limits.maximumCommands<1||p.limits.maximumPending<8||p.limits.maximumPending>128||p.limits.maximumFailures<1||p.limits.maximumRunnerRssBytes<128*1024*1024||BigInt(p.limits.maximumReservedCostMicros)<=0n)throw Error('INVALID_BOUNDED_SOAK_PLAN');
  for(const c of p.clients){const u=new URL(c.endpoint);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!isAbsolute(c.credentialFile)||![c.modelId,c.accountId,c.agentId].every(id=>typeof id==='string'&&id.length>0)||[c.modelBindingDigest,c.modelReceiverDigest].some(pin=>pin!==undefined&&!/^sha256:[a-f0-9]{64}$/.test(pin)))throw Error('REAL_HTTPS_NATIVE_ROUTE_REQUIRED');}
  if(new Set(p.steps.map(s=>s.id)).size!==p.steps.length||p.steps.some(s=>!p.clients.some(c=>c.id===s.clientId)||!Number.isSafeInteger(s.atActiveMs)||s.atActiveMs<0||s.atActiveMs>=p.durationMs||!/^(task|session|plan|loop|schedule|approval|memory|artifacts|usage|connection|replication)\./.test(s.operation)||!/^(0|[1-9][0-9]*)$/.test(s.estimatedCostMicros)||!['TASK_STATE_COMPLETED','TASK_STATE_FAILED','TASK_STATE_CANCELED','TASK_STATE_REJECTED'].includes(s.expectedTaskState)||!s.scenario))throw Error('INVALID_SOAK_STEPS');
  if(!p.cleanupSteps.length||new Set([...p.steps,...p.cleanupSteps].map(s=>s.id)).size!==p.steps.length+p.cleanupSteps.length||p.cleanupSteps.some(s=>!['schedule.disable','loop.pause','plan.pause','task.cancel','session.cancel'].includes(s.operation)||!p.clients.some(c=>c.id===s.clientId)||!/^\$\{step:[^:}]+:nativeIds\.[a-zA-Z]+\}$/.test(s.objectId??'')||BigInt(s.estimatedCostMicros)!==0n))throw Error('MANAGED_OBJECT_STOP_PLAN_REQUIRED');
  return p;
}
function modelRoutesMatch(clients:SoakClient[],routes:SoakModelRoute[]|undefined,now:number):boolean{
  // An old plan without the new catalogue pin can still query/clean up its
  // durable unknown operations. It cannot admit fresh workload.
  if(!Array.isArray(routes)||routes.length!==clients.length||new Set(routes.map(r=>r.clientId)).size!==clients.length)return false;
  try{return clients.every(c=>{
    const r=routes.find(r=>r.clientId===c.id);if(!r||r.modelFamily!=='deepseek'||!/^sha256:[a-f0-9]{64}$/.test(r.nativeReceiptDigest)||!c.modelBindingDigest||!c.modelReceiverDigest)return false;
    for(const key of ['connectionId','instanceId','workspaceId','accountId','modelId','agentId']as const)if(r[key]!==c[key])return false;
    const receiver=assertIntegrationMemoryReceiver(r.receiver,now);if(receiver.binding.kind!=='native_model'||receiver.subject.kind!=='native'||!receiver.uses.includes('model_send'))return false;
    const {subject,binding}=receiver,w=subject.workspace;
    return subject.instanceId===c.instanceId&&subject.instanceFingerprint===c.instanceFingerprint&&w.id===c.workspaceId&&w.canonicalIdentity===c.canonicalIdentity&&w.accountId===c.accountId&&w.agentId===c.agentId&&w.modelId===c.modelId&&binding.target.agentId===c.agentId&&binding.target.modelId===c.modelId&&integrationDigest(binding.target)===c.modelBindingDigest&&integrationDigest(receiver)===c.modelReceiverDigest;
  });}catch{return false;}
}
function load(path:string):SoakPlan{if(!isAbsolute(path))throw Error('ABSOLUTE_PRIVATE_PLAN_REQUIRED');return validateSoakPlan(JSON.parse(readPrivateFileSync(path)) as SoakPlan);}
/** A2A JSON-RPC requests may change IDs; every step retains its business ID. */
export class RealSoakRunner {
  private readonly plan:SoakPlan;
  private readonly journal:SoakJournal;private readonly lease:RuntimeWriterLease;private readonly pin:string;private stopped=false;private rpc=0;private abort=new AbortController();private cleaning=false;private cleanupUntil=0;
  constructor(plan:SoakPlan,private readonly catalogue?:SoakNativeCatalogue){this.plan=plan=structuredClone(plan);validateSoakPlan(plan);ensurePrivateDirectory(plan.directory);const proof=JSON.parse(readFileSync(plan.preflightEvidence,'utf8'));this.pin=integrationDigest({plan,contract:hashFile(plan.contractManifest),peer:hashFile(plan.peerManifest),configurationDigest:proof.configurationDigest??null});
    const pinPath=join(plan.directory,'candidate-pin.json');if(existsSync(pinPath)){if(JSON.parse(readPrivateFileSync(pinPath)).pin!==this.pin)throw Error('CANDIDATE_CHANGED_REQUIRES_NEW_RUN_AND_OLD_OPERATION_DRAIN');}else writePrivateFileExclusive(pinPath,JSON.stringify({pin:this.pin,runId:plan.runId})+'\n');
    const lease=RuntimeWriterLease.acquire(join(plan.directory,'runner-state.sqlite'));if(!lease)throw Error('SOAK_WRITER_LOCK_REQUIRED');this.lease=lease;
    try{
      const runDirectory=resolve(plan.directory),witnessDirectory=join(dirname(runDirectory),'.anyvia-soak-witness-'+integrationDigest(runDirectory).slice(7)),within=relative(runDirectory,witnessDirectory);
      if(within===''||!isAbsolute(within)&&within!=='..'&&!within.startsWith('..'+sep))throw Error('WITNESS_MUST_BE_OUTSIDE_RUN_DIRECTORY');
      this.journal=new SoakJournal(join(runDirectory,'evidence.jsonl'),randomUUID(),join(witnessDirectory,'retained-heads.jsonl'));
      if(this.journal.state.candidatePin!==this.pin){if(this.journal.state.lastSequence!==0)throw Error('JOURNAL_CANDIDATE_CHANGED');this.journal.append('candidate',{pin:this.pin,runId:plan.runId});}
    }catch(error){lease.close();throw error;}
  }
  stop(){this.stopped=true;this.abort.abort();}
  private async request<T>(c:SoakClient,method:string,params:unknown,until=Number.POSITIVE_INFINITY):Promise<T>{
    if(!this.cleaning&&(this.stopped||existsSync(join(this.plan.directory,'STOP'))))throw Error('STOP_REQUESTED');
    if(this.cleaning&&Date.now()>=this.cleanupUntil)throw Error('CLEANUP_WINDOW_EXHAUSTED');
    const bearer=readPrivateFileSync(c.credentialFile).trim();if(!bearer||bearer.includes('\n'))throw Error('SCOPED_CREDENTIAL_UNAVAILABLE');
    const id=`${this.journal.bootId}:${++this.rpc}`;
    if(Date.now()>=until)throw Error('QUERY_BUDGET_EXHAUSTED');
    const timeout=Math.max(1,Math.min(15000,until-Date.now(),this.cleaning?this.cleanupUntil-Date.now():15000));
    const response=await fetch(c.endpoint,{method:'POST',headers:{authorization:'Bearer '+bearer,'content-type':'application/json','a2a-version':'1.0','a2a-extensions':Object.values(INTEGRATION_EXTENSIONS).join(',')},body:JSON.stringify({jsonrpc:'2.0',id,method,params}),redirect:'error',signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(timeout)])});
    if(!response.ok)throw Error('A2A_HTTP_'+response.status);
    const reader=response.body?.getReader();if(!reader)throw Error('A2A_EMPTY_RESPONSE');
    const chunks:Uint8Array[]=[];let length=0;
    try{for(;;){const part=await reader.read();if(part.done)break;length+=part.value.byteLength;if(length>4194304)throw Error('A2A_RESPONSE_TOO_LARGE');chunks.push(part.value);}}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    const reply=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {jsonrpc?:string;id?:unknown;error?:{code?:unknown};result?:unknown};
    if(Date.now()>=until)throw Error('QUERY_BUDGET_EXHAUSTED');
    if(reply.jsonrpc!=='2.0'||reply.id!==id)throw Error('A2A_RESPONSE_ID_MISMATCH');if(reply.error)throw Error('A2A_RPC_'+String(reply.error.code));return reply.result as T;
  }
  private async findOriginal(c:SoakClient,operationId:string,until=Number.POSITIVE_INFINITY):Promise<A2ATask|null>{let pageToken='';for(let page=0;page<(this.cleaning?2:100);page++){const result=await this.request<{tasks?:A2ATask[];nextPageToken?:string}>(c,'ListTasks',{pageToken,pageSize:100,historyLength:0,includeArtifacts:true},until);for(const task of result.tasks??[]){const control=task.metadata?.[INTEGRATION_EXTENSIONS['durable-control']] as {operations?:Array<{operationId:string}>}|undefined;if(control?.operations?.some(o=>o.operationId===operationId))return task;}pageToken=result.nextPageToken??'';if(!pageToken)return null;}throw Error('HISTORY_QUERY_CAPACITY');}
  private record(id:string,task:A2ATask){const terminal=['TASK_STATE_COMPLETED','TASK_STATE_FAILED','TASK_STATE_CANCELED','TASK_STATE_REJECTED'].includes(task.status.state);const step=[...this.plan.steps,...this.plan.cleanupSteps].find(s=>s.id===id)!,digest=integrationDigest(task);if(this.journal.state.steps.get(id)?.lastTaskDigest===digest)return;
    const state=this.journal.state.steps.get(id),binding=task.metadata?.[INTEGRATION_EXTENSIONS['execution-control']] as {connectionId?:string}|undefined,durable=task.metadata?.[INTEGRATION_EXTENSIONS['durable-control']] as {operations?:Array<{operationId:string}>}|undefined,client=this.plan.clients.find(c=>c.id===step.clientId)!;
    if(!state||!task.id||state.taskId!==null&&state.taskId!==task.id||binding?.connectionId!==client.connectionId||!durable?.operations?.some(o=>o.operationId===state.operationId))throw Error('FOREIGN_A2A_TASK_OR_OPERATION');
    this.journal.append('taskEvidence',{id,task});this.journal.append('step',{id,update:{taskId:task.id,state:terminal?'terminal':'accepted',terminalState:terminal?task.status.state:null,lastTaskDigest:digest}});
    const control=task.metadata[INTEGRATION_EXTENSIONS['execution-control']] as {nativeIds?:Record<string,string|null>},entity=task.artifacts.flatMap(a=>a.parts).map(p=>p.data as {kind?:string;entity?:{revision?:string}}).find(v=>v.kind==='entity');
    if(control?.nativeIds||entity?.entity?.revision)this.journal.append('step',{id,update:{...(control?.nativeIds?{nativeIds:control.nativeIds}:{}),...(entity?.entity?.revision?{entityRevision:entity.entity.revision}:{})}});
    if(terminal&&task.status.state!==step.expectedTaskState)this.journal.append('failure',{code:'UNEXPECTED_NATIVE_TASK_OUTCOME',id,expected:step.expectedTaskState,actual:task.status.state});
  }
  private async inspectUnknown(until=Number.POSITIVE_INFINITY){const unavailable=new Set<string>(),clientDeadlines=new Map<string,number>();for(const [id,state]of this.journal.state.steps){if(state.state==='terminal'||unavailable.has(state.clientId))continue;if(this.cleaning&&Date.now()>=until)break;const c=this.plan.clients.find(c=>c.id===state.clientId)!;if(this.cleaning&&!clientDeadlines.has(c.id))clientDeadlines.set(c.id,Math.min(until,Date.now()+5000));const deadline=clientDeadlines.get(c.id)??until;try{const task=state.taskId?await this.request<A2ATask>(c,'GetTask',{id:state.taskId,historyLength:0},deadline):await this.findOriginal(c,state.operationId,deadline);if(task)this.record(id,task);}catch(error){if(!this.cleaning)throw error;unavailable.add(c.id);this.journal.append('cleanupQueryUnknown',{id,clientId:c.id,reason:error instanceof Error?error.message:'UNKNOWN',stopConfirmed:false});}}}
  private async submit(step:SoakStep){const c=this.plan.clients.find(c=>c.id===step.clientId)!,operationId='soak:'+integrationDigest([this.plan.runId,step.id]).slice(7),state:StepState={operationId,clientId:c.id,taskId:null,state:'intent',terminalState:null,estimatedCostMicros:step.estimatedCostMicros};
    const resolveReference=(value:unknown):unknown=>{if(typeof value==='string'){const match=/^\$\{step:([^:}]+):(entityRevision|nativeIds\.[a-zA-Z]+)\}$/.exec(value);if(!match)return value;const source=this.journal.state.steps.get(match[1]!);if(!source||source.clientId!==c.id)throw Error('NATIVE_REFERENCE_NOT_READY');const result=match[2]==='entityRevision'?source.entityRevision:source.nativeIds?.[match[2]!.slice(10)];if(!result)throw Error('NATIVE_REFERENCE_NOT_READY');return result;}if(Array.isArray(value))return value.map(resolveReference);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,resolveReference(v)]));return value;};
    const draft=resolveReference({operationId,workspaceId:c.workspaceId,operation:step.operation,objectId:step.objectId,expectedRevision:step.expectedRevision,payload:step.payload,deadline:this.cleaning?Math.min(this.cleanupUntil,Date.now()+60000):Math.min(this.plan.windowEndAt,Date.now()+60000)}) as Record<string,unknown>;
    const validateRoute=(value:unknown):void=>{if(!value||typeof value!=='object')return;if(Array.isArray(value)){value.forEach(validateRoute);return;}const record=value as Record<string,unknown>;for(const [key,expected]of Object.entries({modelId:c.modelId,accountId:c.accountId,agentId:c.agentId,canonicalIdentity:c.canonicalIdentity,workspaceId:c.workspaceId}))if(Object.hasOwn(record,key)&&record[key]!==expected)throw Error('SOAK_MODEL_ACCOUNT_OR_TARGET_CHANGED');if(Object.hasOwn(record,'canonicalIdentity')&&record.id!==c.workspaceId)throw Error('SOAK_WORKSPACE_CHANGED');Object.values(record).forEach(validateRoute);};validateRoute(draft.payload);
    const manifest=JSON.parse(readFileSync(this.plan.contractManifest,'utf8'));
    decodeIntegrationCommand({...draft,connectionId:c.connectionId,connectionEpoch:'1',tenantId:'validation-only',actorId:'validation-only',deviceId:'validation-only',hostId:'validation-only',octodeskInstanceId:c.instanceId,authorityEpoch:'1',grantRef:'validation-only',traceId:'validation-only',protocolVersion:'anyvia.integration/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:manifest.schemaDigest,payloadDigest:integrationDigest(null)});
    const inspect=(v:unknown):void=>{if(!v||typeof v!=='object')return;for(const [key,value]of Object.entries(v)){if(['expiresAt','endsAt'].includes(key)&&typeof value==='number'&&value>this.plan.windowEndAt)throw Error('AUTONOMOUS_WORK_EXCEEDS_WINDOW');inspect(value);}};inspect(draft.payload);
    if(integrationBudgetRequirements(draft.payload).maximumCost>BigInt(step.estimatedCostMicros))throw Error('STEP_COST_RESERVATION_UNDERESTIMATED');
    this.journal.append('intent',{id:step.id,step:state,draftDigest:integrationDigest(draft)});
    try{const result=await this.request<{task:A2ATask}>(c,'SendMessage',{message:{messageId:operationId,role:'ROLE_USER',parts:[{data:{publicDeterministicSoak:true,stepId:step.id}}]},configuration:{returnImmediately:true},metadata:{[INTEGRATION_EXTENSIONS['execution-control']]:draft}},this.cleaning?Date.now()+5000:Number.POSITIVE_INFINITY);this.record(step.id,result.task);}catch{this.journal.append('step',{id:step.id,update:{state:'unknown'}});throw Error('HANDOFF_UNKNOWN_QUERY_ONLY:'+step.id);}
  }
  private async currentNativeRoutes(expected:SoakModelRoute[]|undefined):Promise<boolean>{
    if(!this.catalogue||!modelRoutesMatch(this.plan.clients,expected,Date.now()))return false;
    try{
      const current:SoakModelRoute[]=[];
      for(const client of this.plan.clients){
        const signal=AbortSignal.any([this.abort.signal,AbortSignal.timeout(5000)]);
        const observation=await new Promise<{route:SoakModelRoute;observedAt:number}>((resolve,reject)=>{
          const aborted=()=>reject(Error('NATIVE_CATALOGUE_UNAVAILABLE'));
          if(signal.aborted){aborted();return;}signal.addEventListener('abort',aborted,{once:true});
          Promise.resolve().then(()=>this.catalogue!.read(structuredClone(client),signal)).then(resolve,reject).finally(()=>signal.removeEventListener('abort',aborted));
        });
        const now=Date.now();if(!Number.isSafeInteger(observation.observedAt)||observation.observedAt>now+2000||now-observation.observedAt>=30000)return false;
        const route=structuredClone(observation.route),declared=expected!.find(r=>r.clientId===client.id);
        if(integrationDigest(route)!==integrationDigest(declared))return false;current.push(route);
      }
      return modelRoutesMatch(this.plan.clients,current,Date.now());
    }catch{return false;}
  }
  private async gates():Promise<string[]>{const blocked:string[]=[],contract=JSON.parse(readFileSync(this.plan.contractManifest,'utf8')),peer=JSON.parse(readFileSync(this.plan.peerManifest,'utf8')),proof=JSON.parse(readFileSync(this.plan.preflightEvidence,'utf8')) as SoakPreflightEvidence;
    if(this.pin!==integrationDigest({plan:this.plan,contract:hashFile(this.plan.contractManifest),peer:hashFile(this.plan.peerManifest),configurationDigest:proof.configurationDigest??null}))blocked.push('candidate_changed_requires_new_run');
    if(Date.now()>=this.plan.windowEndAt)blocked.push('observation_window_expired_cleanup_only');
    if(contract.contractVersion!==INTEGRATION_CONTRACT_VERSION||peer.contractVersion!==contract.contractVersion||peer.schemaDigest!==contract.schemaDigest||peer.fixturesDigest!==contract.fixturesDigest||/REFERENCE|MOCK|STUB/i.test(String(peer.providerBuild)))blocked.push('two_real_matching_candidate_builds');
    if(proof.format!=='anyvia.integration.soak-preflight/1'||proof.runId!==this.plan.runId||!/^sha256:[0-9a-f]{64}$/.test(proof.configurationDigest??'')||!Number.isSafeInteger(proof.observedAt)||Date.now()-Number(proof.observedAt)>60000||Number(proof.observedAt)>Date.now()+2000)blocked.push('fresh_preflight_evidence');
    const clients=proof.fullClients??[];if(this.plan.clients.some(c=>!clients.some(p=>p.id===c.id&&p.authenticated===true&&p.mainJourneyVerified===true&&p.endpoint===c.endpoint&&p.observationId)))blocked.push('three_complete_authorized_clients');
    if(new Set(proof.nodes?.filter(n=>n.nativeHealthy===true&&n.buildDigest&&n.stopGuideVerified===true).map(n=>n.instanceId)).size<2)blocked.push('two_healthy_native_nodes_and_stop_guides');
    const workspaces=[...new Set(this.plan.clients.map(c=>c.workspaceId))];if(workspaces.some(id=>!proof.workspaces?.some(w=>w.id===id&&w.isolated===true&&w.noSensitiveData===true&&w.noExternalRecipients===true&&w.defaultMemoryDisabled===true&&w.enabledSchedules>=20&&w.queuedOrRunningTasks>=8&&w.authorityUnique===true&&w.evidenceDigest)))blocked.push('isolated_workspaces_20_schedules_8_tasks');
    if(!this.catalogue)blocked.push('authenticated_native_route_collector');
    if(!await this.currentNativeRoutes(proof.modelRoutes))blocked.push('current_native_deepseek_route_evidence');
    if(proof.stopSwitchVerified!==true||proof.resourceLimitsVerified!==true||proof.failureThresholdsVerified!==true||proof.finiteCostReservationMicros!==this.plan.limits.maximumReservedCostMicros)blocked.push('bounded_resources_cost_routes_and_stop_switch');
    const scenarios=proof.requiredMixedScenarios;
    if(!Array.isArray(scenarios)||!['task','plan','loop','schedule','approval','memory_injection','memory_forget','reconnect','unknown','recovery'].every(k=>scenarios.includes(k)))blocked.push('complete_mixed_load_scenario_plan');
    return blocked;
  }
  private measurements(){const proof=JSON.parse(readFileSync(this.plan.preflightEvidence,'utf8'));for(const sample of proof.samples??[]){
    if(this.journal.state.sampleIds.has(sample.id))continue;
    if(!sample.id||!['LAN_projection','LAN_accounting','reachable_reconnect'].includes(sample.metric)||!Number.isFinite(sample.ms)||sample.ms<0||!Number.isSafeInteger(sample.occurredAt)||sample.occurredAt>Date.now()+2000||Date.now()-sample.occurredAt>60000||!this.plan.clients.some(c=>c.id===sample.clientId&&c.instanceId===sample.instanceId)||!sample.hardware||!sample.sourceEvidenceDigest)throw Error('INVALID_REAL_CLIENT_MEASUREMENT');
    this.journal.append('measurement',sample);
  }}
  private cleanupReferenceReady(step:SoakStep):boolean{
    const visit=(value:unknown):boolean=>{if(typeof value==='string'){const match=/^\$\{step:([^:}]+):(entityRevision|nativeIds\.[a-zA-Z]+)\}$/.exec(value);if(!match)return true;const source=this.journal.state.steps.get(match[1]!);return !!source&&source.clientId===step.clientId&&!!(match[2]==='entityRevision'?source.entityRevision:source.nativeIds?.[match[2]!.slice(10)]);}if(Array.isArray(value))return value.every(visit);return !value||typeof value!=='object'||Object.values(value).every(visit);};return visit(step);
  }
  private async cleanup(){
    this.cleaning=true;this.cleanupUntil=Date.now()+180000;this.abort=new AbortController();
    const queues=this.plan.clients.map(c=>this.plan.cleanupSteps.filter(s=>s.clientId===c.id)),ordered:SoakStep[]=[];
    while(queues.some(q=>q.length))for(const queue of queues){const step=queue.shift();if(step)ordered.push(step);}
    const sendReady=async()=>{for(const step of ordered){if(this.journal.state.steps.has(step.id)||!this.cleanupReferenceReady(step))continue;if(Date.now()>=this.cleanupUntil){this.journal.append('cleanupUnknown',{id:step.id,reason:'CLEANUP_WINDOW_EXHAUSTED',stopConfirmed:false});break;}try{await this.submit(step);}catch(error){this.journal.append('cleanupUnknown',{id:step.id,reason:error instanceof Error?error.message:'UNKNOWN',stopConfirmed:false});}}};
    // Known objects get their stop intent before history pagination. Recovery
    // queries have a separate small budget, then newly resolved objects get a
    // second stop sweep; accepted/unknown stop commands are never resubmitted.
    await sendReady();await this.inspectUnknown(Math.min(this.cleanupUntil-60000,Date.now()+30000));await sendReady();await this.inspectUnknown(Math.min(this.cleanupUntil,Date.now()+30000)).catch(()=>{});
    this.journal.append('cleanupStatus',{meaning:'command acceptance is not native stop confirmation',unresolved:[...this.journal.state.steps.entries()].filter(([,s])=>s.state!=='terminal').map(([id,s])=>({id,operationId:s.operationId,taskId:s.taskId,state:s.state})),journalRetained:true});
  }
  async run(preflightOnly=false){let admitted=false;try{
    const blocked=await this.gates();this.journal.append('preflight',{pin:this.pin,status:blocked.length?'BLOCKED':'PASS',blocked,modelCallsStarted:0});if(blocked.length||preflightOnly)return{status:blocked.length?'BLOCKED':'READY',blocked,activeMs:this.journal.state.activeMs};
    for(const c of this.plan.clients){const card=await this.request<{version:string}>(c,'GetExtendedAgentCard',{});if(card.version!==INTEGRATION_CONTRACT_VERSION)throw Error('REAL_CLIENT_CONTRACT_CHANGED');}
    admitted=true;
    if(this.journal.state.complete)return{status:'SOAK_WINDOW_OBSERVED',activeMs:this.journal.state.activeMs};
    // A fresh process queries every durable prior handoff. It never submits it again.
    await this.inspectUnknown();let previous=performance.now();
    while(!this.stopped&&!existsSync(join(this.plan.directory,'STOP'))){this.lease.assertCurrent();const state=this.journal.state;
      if(Date.now()>=this.plan.windowEndAt){this.journal.append('stopIntent',{reason:'OBSERVATION_WINDOW_ENDED'});break;}
      if(process.memoryUsage().rss>this.plan.limits.maximumRunnerRssBytes){this.journal.append('failure',{code:'RUNNER_RSS_THRESHOLD'});break;}
      if(state.failures>=this.plan.limits.maximumFailures){this.journal.append('stopIntent',{reason:'FAILURE_THRESHOLD'});break;}
      if(state.activeMs>=this.plan.durationMs)break;
      const start=performance.now();try{
        const blocked=await this.gates();if(blocked.length)throw Error('LIVE_PREFLIGHT_BLOCKED:'+blocked.join(','));this.measurements();
        await this.inspectUnknown();const pending=[...state.steps.values()].filter(s=>s.state!=='terminal');
        for(const step of this.plan.steps.filter(s=>s.atActiveMs<=state.activeMs&&!state.steps.has(s.id))){
          const reserved=[...state.steps.values()].reduce((sum,s)=>sum+BigInt(s.estimatedCostMicros),0n)+BigInt(step.estimatedCostMicros);
          if(pending.length>=this.plan.limits.maximumPending)break;
          if(reserved>BigInt(this.plan.limits.maximumReservedCostMicros))throw Error('COST_RESERVATION_THRESHOLD');
          await this.submit(step);pending.push(state.steps.get(step.id)!);
        }
        const now=performance.now(),gap=now-previous;if(gap>this.plan.maximumObservationGapMs)throw Error('OBSERVATION_GAP');
        this.journal.append('observation',{monotonicMs:gap,latencies:{round:now-start},runnerRssBytes:process.memoryUsage().rss,hardware:{platform:process.platform,arch:process.arch,node:process.version},pending:pending.length});previous=now;
      }catch(error){this.journal.append('failure',{code:error instanceof Error?error.message:'FAILED',activeMs:state.activeMs});previous=performance.now();}
      await new Promise<void>(resolve=>setTimeout(resolve,this.plan.pollMs));
    }
    const state=this.journal.state,pending=[...state.steps.values()].filter(s=>s.state!=='terminal');
    // Elapsed time alone never accepts the integration. Persist real duration;
    // joint gates, SLOs and scenario evidence retain their independent verdicts.
    const complete=state.activeMs>=this.plan.durationMs&&this.plan.steps.every(s=>state.steps.get(s.id)?.state==='terminal')&&!pending.length&&state.failures===0;
    const samples=Object.fromEntries(Object.entries(state.samples).map(([key,v])=>[key,{count:v.length,p95:percentile(v,.95),worst:v.reduce((max,n)=>Math.max(max,n),0)}]));
    const slo=Object.fromEntries(Object.entries({LAN_projection:2000,LAN_accounting:1000,reachable_reconnect:10000}).map(([metric,limit])=>[metric,{limitMs:limit,samples:samples[metric]?.count??0,status:!samples[metric]?'NOT_RUN':samples[metric]!.p95!<=limit?'PASS':'FAIL',legacyStricterSlo:'EVALUATE_SEPARATELY_RETAIN_OLD_FAILURES'}]));
    this.journal.append(complete?'complete':'stopped',{activeMs:state.activeMs,wallTime:new Date().toISOString(),pendingOperationIds:pending.map(s=>s.operationId),status:complete?'SOAK_WINDOW_OBSERVED':'STOPPED_PENDING_RECONCILIATION',integrationAcceptance:'NOT_EVALUATED',samples,slo});
    return{status:complete?'SOAK_WINDOW_OBSERVED':'STOPPED_PENDING_RECONCILIATION',activeMs:state.activeMs,pending:pending.length};
  }finally{try{if(admitted||!preflightOnly&&this.journal.state.steps.size>0)await this.cleanup();}finally{this.lease.close();}}}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){const [file,mode]=process.argv.slice(2);if(!file||!['preflight','run'].includes(mode??''))throw Error('Usage: node --import tsx scripts/integration-soak.ts <absolute-private-plan.json> <preflight|run>');const runner=new RealSoakRunner(load(file));for(const signal of ['SIGINT','SIGTERM']as const)process.once(signal,()=>runner.stop());void runner.run(mode==='preflight').then(result=>{console.log(JSON.stringify(result));if(result.status==='BLOCKED')process.exitCode=2;}).catch(error=>{console.error(JSON.stringify({status:'STOPPED',code:error instanceof HostError?error.code:error instanceof Error?error.message:'FAILED'}));process.exitCode=1;});}
