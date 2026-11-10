import {createHash} from 'node:crypto';
import {constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync,closeSync,writeFileSync,fsyncSync} from 'node:fs';
import {isAbsolute,resolve,dirname,join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {closedObject,HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {decodeBoundedOwnerSuccessorPermit,type BoundedOwnerSuccessorPermit} from '../modules/shared/bounded-owner-successor.js';

export interface BoundedOwnerTestPolicy {
  format:'anyvia.bounded-test-authorization/1';enabled:true;
  source:{kind:'explicit_owner_chat';threadId:string;turnId:string};
  bindings:{connectionId:string;connectionEpoch:'2';nativeInstanceId:string;nativeFingerprint:string;nativeActorId:string;nativeTenantId:string|null;hostId:string;hostFingerprint:string;tenantId:string|null;actorId:string;deviceId:string;workspaceId:string;agentId:string;modelId:string};
  previousApprovalDigest:string;predecessorInvite:{inviteId:string;inviteDigest:string};
  successor?:BoundedOwnerSuccessorPermit;
  limits:{maximumControlCalls:number;maximumCostMicros:'20000';validationCampaignId:string;validationMaximumCalls:128;validationMaximumTokens:1000000;maximumNewTasks:1;maximumProviderAttempts:1;maximumOutputTokens:256;thinking:'disabled';sdkRetries:0;fallback:false;finalRequestReview:'native_human_90s_with_5s_admission'};
}
export interface BoundedOwnerTestWindowSpec {format:'anyvia.owner-test-window/1';windowId:string;startAtMs:number;hardStopAtMs:number;ownerStartAuthorized:true;boundedTestAuthorization:BoundedOwnerTestPolicy;successorCandidateFiles?:{sourceManifest:string;runtimeManifest:string}}
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const opaque=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=256;
const digest=(v:unknown)=>typeof v==='string'&&/^sha256:[0-9a-f]{64}$/.test(v);
function freeze<T>(value:T):T{if(value&&typeof value==='object'){for(const entry of Object.values(value))freeze(entry);Object.freeze(value);}return value;}

/** An immutable opt-in input, not a login credential or a presence proof.
 * Operator pins outside the product's window fields remain bound by the hash. */
export class BoundedOwnerTestWindow {
  readonly spec:BoundedOwnerTestWindowSpec;
  private readonly admittedAt:number;private readonly admittedMonotonic:number;
  private lastWall:number;private lastMonotonic:number;private closed=false;
  private fileIdentity:{dev:number;ino:number}|null=null;
  private admission:{file:string;bytes:Buffer;dev:number;ino:number}|null=null;
  constructor(readonly file:string,readonly sha256:string,private readonly now=Date.now,private readonly monotonic=()=>performance.now()){
    if(!isAbsolute(file)||resolve(file)!==file||!/^[0-9a-f]{64}$/.test(sha256))throw new HostError('AUTH_REVOKED');
    const raw=JSON.parse(this.read().toString('utf8')) as Record<string,unknown>;
    if(raw.format!=='anyvia.owner-test-window/1'||raw.ownerStartAuthorized!==true||!uuid(raw.windowId)||!Number.isSafeInteger(raw.startAtMs)||!Number.isSafeInteger(raw.hardStopAtMs)||Number(raw.startAtMs)<0||Number(raw.hardStopAtMs)<=Number(raw.startAtMs)||Number(raw.hardStopAtMs)-Number(raw.startAtMs)>2700000)throw new HostError('AUTH_REVOKED');
    const hasSuccessor=!!raw.boundedTestAuthorization&&typeof raw.boundedTestAuthorization==='object'&&Object.hasOwn(raw.boundedTestAuthorization,'successor');
    const policy=closedObject(raw.boundedTestAuthorization,['format','enabled','source','bindings','previousApprovalDigest','predecessorInvite','limits',...(hasSuccessor?['successor']:[])]);
    const source=closedObject(policy.source,['kind','threadId','turnId']);
    const bindings=closedObject(policy.bindings,['connectionId','connectionEpoch','nativeInstanceId','nativeFingerprint','nativeActorId','nativeTenantId','hostId','hostFingerprint','tenantId','actorId','deviceId','workspaceId','agentId','modelId']);
    const previous=closedObject(policy.predecessorInvite,['inviteId','inviteDigest']);
    const limits=closedObject(policy.limits,['maximumControlCalls','maximumCostMicros','validationCampaignId','validationMaximumCalls','validationMaximumTokens','maximumNewTasks','maximumProviderAttempts','maximumOutputTokens','thinking','sdkRetries','fallback','finalRequestReview']);
    if(policy.format!=='anyvia.bounded-test-authorization/1'||policy.enabled!==true||source.kind!=='explicit_owner_chat'||!uuid(source.threadId)||!uuid(source.turnId)||bindings.connectionEpoch!=='2'||!digest(bindings.nativeFingerprint)||!digest(bindings.hostFingerprint)||!Object.entries(bindings).every(([k,v])=>['nativeTenantId','tenantId'].includes(k)?v===null||opaque(v):opaque(v))||typeof policy.previousApprovalDigest!=='string'||!/^[0-9a-f]{64}$/.test(policy.previousApprovalDigest)||!opaque(previous.inviteId)||!digest(previous.inviteDigest)||!Number.isSafeInteger(limits.maximumControlCalls)||Number(limits.maximumControlCalls)<1||Number(limits.maximumControlCalls)>16||limits.maximumCostMicros!=='20000'||!opaque(limits.validationCampaignId)||limits.validationMaximumCalls!==128||limits.validationMaximumTokens!==1000000||limits.maximumNewTasks!==1||limits.maximumProviderAttempts!==1||limits.maximumOutputTokens!==256||limits.thinking!=='disabled'||limits.sdkRetries!==0||limits.fallback!==false||limits.finalRequestReview!=='native_human_90s_with_5s_admission')throw new HostError('AUTH_REVOKED');
    if(Object.hasOwn(policy,'successor')){
      const successor=decodeBoundedOwnerSuccessorPermit(policy.successor);
      if(successor.connectionId!==bindings.connectionId||successor.bindingsDigest!==integrationDigest(bindings)||successor.issuedAt>Number(raw.startAtMs)||successor.expiresAt<Number(raw.hardStopAtMs)||successor.approval.threadId!==source.threadId||successor.approval.turnId!==source.turnId)throw new HostError('AUTH_REVOKED');
      policy.successor=successor;
    }
    let successorCandidateFiles:BoundedOwnerTestWindowSpec['successorCandidateFiles'];
    if(raw.successorCandidateFiles!==undefined){const files=closedObject(raw.successorCandidateFiles,['sourceManifest','runtimeManifest']);if(!policy.successor||!Object.values(files).every(f=>typeof f==='string'&&isAbsolute(f)&&resolve(f)===f)||typeof files.sourceManifest!=='string'||typeof files.runtimeManifest!=='string')throw new HostError('AUTH_REVOKED');successorCandidateFiles=files as typeof successorCandidateFiles;}
    if(policy.successor&&!successorCandidateFiles)throw new HostError('AUTH_REVOKED');
    this.spec=freeze({format:'anyvia.owner-test-window/1',windowId:String(raw.windowId),startAtMs:Number(raw.startAtMs),hardStopAtMs:Number(raw.hardStopAtMs),ownerStartAuthorized:true,boundedTestAuthorization:structuredClone(policy) as unknown as BoundedOwnerTestPolicy,...(successorCandidateFiles?{successorCandidateFiles}:{})});
    this.admittedAt=now();this.admittedMonotonic=monotonic();this.lastWall=this.admittedAt;this.lastMonotonic=this.admittedMonotonic;
    if(this.admittedAt<this.spec.startAtMs||this.admittedAt>this.spec.startAtMs+120000){this.closed=true;this.persistClosed();throw new HostError('AUTH_REVOKED');}
    this.assertCurrent();
    if(this.spec.boundedTestAuthorization.successor)this.claimAdmission();
    this.assertCurrent();
  }
  /** Candidate manifest paths are inside the immutable raw window. Moving the
   * window file cannot move this external, pre-DB admission/stop identity. */
  private get successorStateBase(){return this.spec.successorCandidateFiles?join(dirname(this.spec.successorCandidateFiles.runtimeManifest),'.anyvia-owner-window-'+this.spec.windowId):null;}
  private get latchFile(){return this.successorStateBase?this.successorStateBase+'.stopped.json':this.file+'.bounded-test-stop-latch.json';}
  private claimAdmission():void{
    const base=this.successorStateBase;if(!base)throw new HostError('AUTH_REVOKED');
    const file=base+'.admitted.json',directory=dirname(file),parent=lstatSync(directory);
    if(!parent.isDirectory()||parent.isSymbolicLink()||realpathSync(directory)!==directory||typeof process.getuid==='function'&&(parent.uid!==process.getuid()||(parent.mode&0o022)!==0))throw new HostError('AUTH_REVOKED');
    const bytes=Buffer.from(JSON.stringify({format:'anyvia.owner-test-window-admission/1',windowId:this.spec.windowId,windowSha256:this.sha256})+'\n');
    // A partial write also leaves the exclusive name occupied. No retry,
    // overwrite or cleanup can turn a failed admission into another process.
    const fd=openSync(file,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW??0),0o600);
    try{writeFileSync(fd,bytes);fsyncSync(fd);const stat=fstatSync(fd);this.admission={file,bytes,dev:stat.dev,ino:stat.ino};}finally{closeSync(fd);}
  }
  private assertAdmission():void{
    const claim=this.admission;if(!claim)return;
    const before=lstatSync(claim.file);
    if(!before.isFile()||before.isSymbolicLink()||realpathSync(claim.file)!==claim.file||before.dev!==claim.dev||before.ino!==claim.ino||before.size!==claim.bytes.length||typeof process.getuid==='function'&&(before.uid!==process.getuid()||(before.mode&0o022)!==0))throw new HostError('AUTH_REVOKED');
    const fd=openSync(claim.file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
    try{const stat=fstatSync(fd);if(stat.dev!==claim.dev||stat.ino!==claim.ino||!readFileSync(fd).equals(claim.bytes))throw new HostError('AUTH_REVOKED');}finally{closeSync(fd);}
  }
  /** The successor's normal work cutoff leaves five minutes for shutdown. */
  get workStopAtMs(){return this.spec.boundedTestAuthorization.successor?Math.min(this.spec.startAtMs+2400000,this.spec.hardStopAtMs-300000):this.spec.hardStopAtMs;}
  private persistClosed():void{
    let fd:number;try{fd=openSync(this.latchFile,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW??0),0o600);}catch(error){if((error as NodeJS.ErrnoException).code==='EEXIST')return;throw error;}
    try{writeFileSync(fd,JSON.stringify({format:'anyvia.owner-test-window-stopped/1',windowId:this.spec.windowId,windowSha256:this.sha256,closedAt:this.now()})+'\n');fsyncSync(fd);}finally{closeSync(fd);}
  }
  private read():Buffer{
    const before=lstatSync(this.file);
    if(!before.isFile()||before.isSymbolicLink()||realpathSync(this.file)!==this.file||before.size>262144||typeof process.getuid==='function'&&(before.uid!==process.getuid()||(before.mode&0o022)!==0))throw new HostError('AUTH_REVOKED');
    const fd=openSync(this.file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
    try{const current=fstatSync(fd);if(current.dev!==before.dev||current.ino!==before.ino||this.fileIdentity&&(current.dev!==this.fileIdentity.dev||current.ino!==this.fileIdentity.ino))throw new HostError('AUTH_REVOKED');const bytes=readFileSync(fd);if(createHash('sha256').update(bytes).digest('hex')!==this.sha256)throw new HostError('AUTH_REVOKED');this.fileIdentity={dev:current.dev,ino:current.ino};return bytes;}finally{closeSync(fd);}
  }
  assertCurrent():void{
    if(this.closed)throw new HostError('AUTH_REVOKED');
    try{this.read();this.assertAdmission();for(const file of new Set([this.latchFile,this.file+'.bounded-test-stop-latch.json'])){try{lstatSync(file);throw new HostError('AUTH_REVOKED');}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}const exchange=join(dirname(this.file),'exchange',this.spec.windowId);
      for(const name of ['owner-stop.request.json','native-stop-result.json']){
        try{lstatSync(join(exchange,name));}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')continue;throw error;}
        throw new HostError('AUTH_REVOKED');
      }
      const wall=this.now(),mono=this.monotonic();
      if(!Number.isFinite(wall)||!Number.isFinite(mono)||wall<this.lastWall||mono<this.lastMonotonic||wall>=this.workStopAtMs||mono-this.admittedMonotonic>=this.workStopAtMs-this.admittedAt)throw new HostError('AUTH_REVOKED');
      this.lastWall=wall;this.lastMonotonic=mono;
    }catch(error){this.closed=true;this.persistClosed();throw error;}
  }
  close():void{this.closed=true;this.persistClosed();}
}

/** Both explicit inputs are mandatory. No config/UI boolean can opt in. */
export function loadBoundedOwnerTestWindow(env:NodeJS.ProcessEnv=process.env):BoundedOwnerTestWindow|null{
  const file=env.OCTO_BOUNDED_OWNER_TEST_WINDOW_FILE,sha=env.OCTO_BOUNDED_OWNER_TEST_WINDOW_SHA256;
  if(file===undefined&&sha===undefined)return null;
  if(!file||!sha)throw new HostError('AUTH_REVOKED');return new BoundedOwnerTestWindow(file,sha);
}
