import {createHash,createPublicKey} from 'node:crypto';
import {join,dirname} from 'node:path';
import Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {readHostFile} from './private-file.js';
import {readIntegrationJournalEntry,type IntegrationJournalEntry} from './integration-journal.js';
import {verifiedRetainedIntegrationEntry} from './integration-operation-recovery.js';

const registered=new WeakSet<object>();
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
interface RetainedWindow {format:string;windowId:string;ownerStartAuthorized:boolean;startAtMs:number;hardStopAtMs:number;successorCandidateFiles:{runtimeManifest:string};boundedTestAuthorization:{bindings:{connectionId:string;connectionEpoch:string;tenantId:string;actorId:string;deviceId:string;hostId:string;nativeInstanceId:string;workspaceId:string};successor:{connectionId:string;bindingsDigest:string;operationId:string;issuedAt:number;expiresAt:number;maxCostMicros:string;original:{operationId:string;effectId:string;taskId:string;runId:string};approval:{kind:string;text:string;textDigest:string;maximumNewTasks:number;maximumProviderAttempts:number}}}}
const snapshot=(db:Database.Database,effect:string)=>JSON.stringify(['integration_inbox','integration_receipts','integration_queries'].map(table=>db.prepare(`SELECT * FROM ${table} WHERE effect_id=? ORDER BY rowid`).all(effect)));

/** Host-local exception for exactly one retained operation. The two product
 * authorities still validate the complete permit. This fence only allows
 * same-connection renewal without disposing, replaying or ACKing that record. */
export class HostSuccessorRenewalFence {
  static assertAuthentic(value:HostSuccessorRenewalFence):void{if(!registered.has(value))throw new HostError('AUTH_REVOKED');}
  private constructor(readonly home:string,private readonly file:string,private readonly expected:string,private readonly current:()=>void,private readonly now:()=>number,private readonly raw:RetainedWindow,private readonly retained:string){registered.add(this);}
  static create(home:string,file:string,expected:string,current:()=>void,now=Date.now):HostSuccessorRenewalFence{
    if(!/^[a-f0-9]{64}$/.test(expected))throw new HostError('AUTH_REVOKED');
    const bytes=readHostFile(file);if(digest(bytes)!==expected)throw new HostError('AUTH_REVOKED');
    const raw=JSON.parse(bytes.toString('utf8')) as RetainedWindow,p=raw.boundedTestAuthorization?.successor,b=raw.boundedTestAuthorization?.bindings;
    if(raw.format!=='anyvia.owner-test-window/1'||raw.ownerStartAuthorized!==true||!p||!b||p.connectionId!==b.connectionId||p.bindingsDigest!==integrationDigest(b)||
        p.operationId===p.original?.operationId||p.approval?.kind!=='explicit_owner_chat'||p.approval.textDigest!==integrationDigest(p.approval.text)||
        p.approval.maximumNewTasks!==1||p.approval.maximumProviderAttempts!==1||p.maxCostMicros!=='20000'||p.issuedAt>raw.startAtMs||p.expiresAt<raw.hardStopAtMs||
        !Number.isSafeInteger(raw.startAtMs)||!Number.isSafeInteger(raw.hardStopAtMs)||raw.hardStopAtMs<=raw.startAtMs||raw.hardStopAtMs-raw.startAtMs>2700000)throw new HostError('AUTH_REVOKED');
    const key=Buffer.from(readHostFile(join(home,'integration-journal.key')).toString('utf8').trim(),'base64'),db=new Database(join(home,'journal.sqlite'),{readonly:true,fileMustExist:true});
    try{
      const config=JSON.parse(readHostFile(join(home,'host-config.json')).toString('utf8')) as {home:string;authority_epoch:string;trusted_keys:Array<{kid:string;file:string}>;transport:{hello:{tenant_id:string;node_id:string}}};
      if(config.home!==home||config.transport.hello.tenant_id!==b.tenantId||config.transport.hello.node_id!==b.hostId)throw new HostError('TARGET_CHANGED');
      const entry=readIntegrationJournalEntry(db,key,p.original.effectId),{command}=verifiedRetainedIntegrationEntry(entry,{tenantId:b.tenantId,hostId:b.hostId,authorityEpoch:config.authority_epoch,keys:new Map(config.trusted_keys.map(k=>[k.kid,createPublicKey(readHostFile(k.file,false))]))});
      if(command.operation!=='task.create'||command.operationId!==p.original.operationId||command.octodeskInstanceId!==b.nativeInstanceId||
          ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','workspaceId'].some(k=>command[k as keyof typeof command]!==b[k as keyof typeof b])||
          entry!.receipt?.nativeIds.taskId&&entry!.receipt.nativeIds.taskId!==p.original.taskId||entry!.receipt?.nativeIds.runId&&entry!.receipt.nativeIds.runId!==p.original.runId)throw new HostError('TARGET_CHANGED');
      const fence=new HostSuccessorRenewalFence(home,file,expected,current,now,raw,snapshot(db,p.original.effectId));fence.assertScope(home,b.connectionId);return fence;
    }finally{db.close();key.fill(0);}
  }
  assertScope(home:string,connectionId:string):void{
    if(!registered.has(this)||home!==this.home||connectionId!==this.raw.boundedTestAuthorization.bindings.connectionId||this.current.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');
    const result:unknown=this.current();if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
    if(digest(readHostFile(this.file))!==this.expected||this.now()<this.raw.startAtMs||this.now()>=Math.min(this.raw.startAtMs+2400000,this.raw.hardStopAtMs-300000))throw new HostError('AUTH_REVOKED');
    const base=join(dirname(this.raw.successorCandidateFiles.runtimeManifest),'.anyvia-owner-window-'+this.raw.windowId);
    const root=JSON.parse(readHostFile(base+'.admitted.json').toString('utf8')),host=JSON.parse(readHostFile(base+'.host-participant.json').toString('utf8'));
    if(root.format!=='anyvia.owner-test-window-admission/1'||host.format!=='anyvia.successor-host-participant/1'||host.pid!==process.pid||
        [root,host].some(v=>v.windowId!==this.raw.windowId||v.windowSha256!==this.expected))throw new HostError('AUTH_REVOKED');
    const db=new Database(join(home,'journal.sqlite'),{readonly:true,fileMustExist:true});
    try{if(snapshot(db,this.raw.boundedTestAuthorization.successor.original.effectId)!==this.retained)throw new HostError('TARGET_CHANGED');}finally{db.close();}
  }
  assertParent(approvalDigest:string):void{
    HostSuccessorRenewalFence.assertAuthentic(this);
    const policy=this.raw.boundedTestAuthorization as RetainedWindow['boundedTestAuthorization']&{previousApprovalDigest?:string};
    if(approvalDigest!=='sha256:'+policy.previousApprovalDigest)throw new HostError('TARGET_CHANGED');
  }
  retains(entry:IntegrationJournalEntry):boolean{
    if(!registered.has(this))throw new HostError('AUTH_REVOKED');
    return entry.effectId===this.raw.boundedTestAuthorization.successor.original.effectId&&entry.command.operationId===this.raw.boundedTestAuthorization.successor.original.operationId;
  }
}
