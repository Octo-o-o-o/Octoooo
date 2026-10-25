import {HostError} from '@anyvia/contracts/host';
import {types} from 'node:util';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationBudget,IntegrationWorkspace} from '@anyvia/contracts/integration';
import type {PersonalA2ACredentialView} from '@anyvia/contracts/personal-execution';
import type {IntegrationActor,IntegrationDraft} from '../../modules/personal/ports/integration.js';
import type {IntegrationCommands} from '../../modules/personal/application/integration-commands.js';
import type {PersonalIntegrationA2ACredentials} from './personal-integration-a2a-credentials.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';
import type {PersonalVault} from './personal-vault.js';

/** Required pending engineering: these operations inherit policy from a
 * pre-existing Native entity. A payload-only budget check cannot authorize
 * them for a narrower credential. Keep them denied until the actual Original
 * entity policy/revision can be pinned and rechecked at dispatch; this is not
 * an optional capability or a passing full A2A implementation. */
const inheritedPolicy=new Set(['task.append','task.steer','session.bind','session.append','session.steer','plan.input','loop.reviseBudgets','schedule.enable','schedule.runNow','schedule.fireOccurrence','schedule.catchUp','schedule.transferPrepare','schedule.transferFence','schedule.transferCommit','schedule.transferActivate','approval.decision']);
const readOperation=(operation:string)=>{const prefix=operation.split('.')[0]!;return /^(task|session|plan|loop|schedule|approval)$/.test(prefix)?`${prefix}.get`:operation;};
/** A transport credential only narrows the Original authorization. Original
 * scope, once-UV, data grants, shared quotas and actual dispatch remain in the
 * SAME IntegrationCommands service. This adapter does not authorize response
 * disclosure to an external client; the actual writer still needs fresh Source
 * and Native receiver evidence before production composition may enable it. */
export class PersonalIntegrationA2ACommands {
 constructor(private readonly vault:PersonalVault,private readonly credentials:Pick<PersonalIntegrationA2ACredentials,'assertCurrent'>,private readonly original:Pick<PersonalIntegrationIntents,'inspect'>,private readonly commands:Pick<IntegrationCommands,'submitWithOriginalCommit'|'operation'>){}
 private policy(actor:IntegrationActor,draft:{connectionId:string;workspaceId:string|null;operation:string;deadline:number;payload:unknown},admission:boolean):PersonalA2ACredentialView{
  return this.vault.withObservedTime(time=>{
   const c=this.credentials.assertCurrent(actor);
   if(draft.connectionId!==c.connectionId||draft.workspaceId!==c.workspace.id||!c.operations.includes((admission?draft.operation:readOperation(draft.operation)) as typeof c.operations[number]))throw new HostError('AUTH_REVOKED');
   if(admission&&(!c.operations.includes(readOperation(draft.operation) as typeof c.operations[number])))throw new HostError('AUTH_REVOKED');
   if(admission&&inheritedPolicy.has(draft.operation))throw new HostError('CAPABILITY_UNVERIFIED');
   if(admission&&(!Number.isSafeInteger(draft.deadline)||draft.deadline<=time||draft.deadline>time+c.commandTtlMs||draft.deadline>c.expiresAt))throw new HostError('APPROVAL_EXPIRED');
   const visit=(value:unknown):void=>{
    if(!value||typeof value!=='object')return;
    if(Array.isArray(value)){for(const child of value)visit(child);return;}
    const r=value as Record<string,unknown>;
    if(typeof r.canonicalIdentity==='string'&&integrationDigest(r as unknown as IntegrationWorkspace)!==integrationDigest(c.workspace))throw new HostError('TARGET_CHANGED');
    if(admission&&typeof r.maxIterations==='number'&&typeof r.maxCostMicros==='string'){
     const budget=r as unknown as IntegrationBudget;
     for(const key of ['maxIterations','maxIdleIterations','maxDurationMs','maxToolCalls','maxParallel']as const)if(!Number.isSafeInteger(budget[key])||budget[key]<0||budget[key]>c.budget[key])throw new HostError('AUTH_REVOKED');
     for(const key of ['maxTokens','maxCostMicros']as const)if(!/^(0|[1-9][0-9]*)$/.test(budget[key])||BigInt(budget[key])>BigInt(c.budget[key]))throw new HostError('AUTH_REVOKED');
     if(c.budget.hardCostCap&&!budget.hardCostCap)throw new HostError('AUTH_REVOKED');
    }
    if(admission&&(typeof r.leaseId==='string'&&typeof r.expiresAt==='number'&&r.expiresAt>c.expiresAt||typeof r.scheduleId==='string'&&typeof r.endsAt==='number'&&r.endsAt>c.expiresAt))throw new HostError('AUTH_REVOKED');
    for(const child of Object.values(r))visit(child);
   };visit(draft.payload);return c;
  });
 }
 async submitWithOriginalCommit(actor:IntegrationActor,input:IntegrationDraft,commit:()=>void){
  if(types.isAsyncFunction(commit))throw new HostError('INVALID_REQUEST');
  const draft=structuredClone(input);this.policy(actor,draft,true);
  const result=await this.commands.submitWithOriginalCommit(actor,draft,()=>{
   // IntegrationCommands invokes this synchronously inside Original staging.
   // Any changed credential or policy rolls back staging and its quota/UV,
   // together with the A2A attempted transition.
   this.policy(actor,draft,true);const committed:unknown=commit();
   if(committed!==undefined){if(committed!==null&&(typeof committed==='object'||typeof committed==='function')&&typeof (committed as {then?:unknown}).then==='function')void Promise.resolve(committed).catch(()=>{});throw new HostError('INVALID_REQUEST');}
  });
  this.policy(actor,draft,false);return result;
 }
 async operation(actor:IntegrationActor,connectionId:string,operationId:string){
  const before=this.original.inspect(actor,connectionId,operationId);if(!before)throw new HostError('DELIVERY_UNKNOWN');
  this.policy(actor,before.command,false);
  const result=await this.commands.operation(actor,connectionId,operationId);
  const after=this.original.inspect(actor,connectionId,operationId);if(!after||integrationDigest(before.command)!==integrationDigest(after.command))throw new HostError('RECEIPT_CONFLICT');
  this.policy(actor,after.command,false);return result;
 }
}
