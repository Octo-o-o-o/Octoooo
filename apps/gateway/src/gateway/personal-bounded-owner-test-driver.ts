import {randomUUID} from 'node:crypto';
import {HostError,closedObject} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET} from '../modules/shared/bounded-owner-test.js';
import type {IntegrationDraft,IntegrationActor} from '../modules/personal/ports/integration.js';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {PersonalBoundedOwnerTestAuthority} from '../adapters/sqlite/personal-bounded-owner-test.js';
import {BoundedOwnerTestExchange} from '../adapters/bounded-owner-test-exchange.js';
import type {PersonalIntegrationPairingSetups} from '../adapters/sqlite/personal-integration-pairing.js';
import type {HostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {decodeIntegrationPairingInvite} from '@anyvia/contracts/integration';
import type {PersonalIntegrationPairingCompletion} from '../adapters/sqlite/personal-integration-pairing-completion.js';
import type {PersonalIntegrationIdentities} from '../adapters/sqlite/personal-integration-identities.js';
import type {IntegrationCommands} from '../modules/personal/application/integration-commands.js';
import type {IntegrationPairingSetup} from '../adapters/sqlite/personal-integration-pairing-types.js';

export interface BoundedOwnerTestDriverPorts {
  personal:PersonalVault;authority:PersonalBoundedOwnerTestAuthority;pairings:PersonalIntegrationPairingSetups;completion:PersonalIntegrationPairingCompletion;
  identities:PersonalIntegrationIdentities;commands:IntegrationCommands;publicSetup(setup:IntegrationPairingSetup):HostIntegrationPairingFile;assertRuntime():void;
  hostReady(setup:IntegrationPairingSetup,bootId:string):Promise<boolean>;
}
/** Only the immutable explicit window installs this in-process driver. It
 * never mints an Owner cookie, WebAuthn proof or Native M140. The last actual
 * model request is dispatched to Native's existing human full-request gate. */
export class PersonalBoundedOwnerTestDriver {
  private stopped=false;private started=false;private work:Promise<void>|null=null;private timer:ReturnType<typeof setTimeout>|null=null;private wake:(()=>void)|null=null;
  private state='waiting_for_ordinary_vault_unlock';private stage=this.state;private failedStage:string|null=null;private error:string|null=null;private actor:IntegrationActor|null=null;
  readonly exchange:BoundedOwnerTestExchange;
  constructor(private readonly p:BoundedOwnerTestDriverPorts){this.exchange=new BoundedOwnerTestExchange(p.authority.window);}
  start(){if(this.started)throw new HostError('AUTH_REVOKED');this.started=true;this.work=this.run().catch(error=>{this.failedStage=this.stage;this.error=error instanceof HostError?error.code:'DRIVER_FAILED_QUERY_ORIGINAL';this.state='stopped_query_original';try{this.exchange.writePublic('owner-stop-result',this.status());}catch{/* Preserve the first failure; no writes outside an expired window. */}try{this.exchange.requestStop('runtime');}catch{/* An existing stop or invalid immutable window already denies admission. */}try{this.p.authority.close(this.error);}catch{this.error+=';CLOSE_AUDIT_PENDING';}});}
  status(){return{format:'anyvia.owner-test-driver-status/1',state:this.state,error:this.error,failedStage:this.failedStage,windowId:this.p.authority.window.spec.windowId,windowSha256:this.p.authority.window.sha256,authorizationSource:'bounded_owner_test',modelConfirmation:'native_human_required'};}
  publicStatus(){let active=false;try{this.p.authority.window.assertCurrent();active=!this.stopped;}catch{/* Reading status cannot reactivate a stopped source. */}return{kind:'bounded_owner_test' as const,active,windowId:this.p.authority.window.spec.windowId,hardStopAtMs:this.p.authority.window.spec.hardStopAtMs,finalModelReview:'human_required' as const};}
  requestStop(){if(this.stopped)return;this.exchange.requestStop('owner');this.stopped=true;this.state='stopped_by_owner';if(this.timer)clearTimeout(this.timer);this.timer=null;this.wake?.();this.wake=null;this.p.authority.close('owner disabled test mode');}
  private current(){if(this.stopped)throw new HostError('AUTH_REVOKED');this.p.assertRuntime();this.p.authority.window.assertCurrent();}
  private pause(){return new Promise<void>(resolve=>{this.wake=resolve;this.timer=setTimeout(()=>{this.timer=null;this.wake=null;resolve();},250);});}
  private async until<T>(read:()=>T|null):Promise<T>{for(;;){this.current();const value=read();if(value!==null)return value;await this.pause();}}
  private async file(stem:string){return this.until(()=>this.exchange.readPublic(stem));}
  private step(name:string,details:unknown={}){this.current();this.state=name;this.stage=name;this.exchange.writePublic('owner-state-'+name.replaceAll('_','-'),{...this.status(),details});}
  private async run(){
    await this.until(()=>this.p.personal.status().state==='unlocked'?true:null);
    const {authority,pairings,identities,completion,commands}=this.p,{boundedTestAuthorization:policy,hardStopAtMs}=authority.window.spec;
    this.stage='discovering_retained_original';const retained=pairings.boundedTestOriginalConnection(policy.bindings.connectionId,policy.previousApprovalDigest,policy.predecessorInvite.inviteId,policy.successor);this.stage='verifying_retained_predecessor';const invite=await this.file('predecessor-invite');
    if(integrationDigest(invite)!==policy.predecessorInvite.inviteDigest)throw new HostError('TARGET_CHANGED');
    const previous=retained.approvedIncomplete;
    if(previous){
      this.stage='verifying_retained_native_approval';
      const raw=closedObject(await this.file('native-retained-approval'),['format','approval','approvalDigest','historicalOnly','previousWindowId','previousWindowSha256']),source=previous.scope.boundedTestAuthorization!;
      if(raw.format!=='anyvia.native-retained-renewal/1'||raw.historicalOnly!==true||raw.approvalDigest!==policy.previousApprovalDigest||integrationDigest(raw.approval)!==integrationDigest(previous.completion!.file.approval)||raw.previousWindowId!==source.windowId||raw.previousWindowSha256!==source.windowSha256)throw new HostError('TARGET_CHANGED');
    }
    this.actor=await identities.boundedTestActor(retained.anchor,(previous??retained.anchor).completion!.file.approval,decodeIntegrationPairingInvite(invite),previous?{setup:previous,assertOriginalCurrent:()=>pairings.assertBoundedIncompleteCurrent(retained.anchor,previous,authority.reference)}:undefined,value=>{this.stage=value;});
    const actor=this.actor;if(authority.status().taskClaimed)throw new HostError('IDEMPOTENCY_CONFLICT');
    this.step('original_verified',{anchorSetupId:retained.anchor.id,predecessorSetupId:retained.predecessor.id});
    let dispositionDigest:string|undefined;
    if(!previous&&!policy.successor){const disposition=await this.file('host-predecessor-disposition');await pairings.importDisposition(actor,retained.predecessor.id,disposition);
      const ready=await pairings.renewalStatus(actor,retained.predecessor.id);if(ready.blockedReason||!ready.inputTemplate||!ready.dispositionDigest||ready.successorSetupId)throw new HostError('AUTH_REVOKED');dispositionDigest=ready.dispositionDigest;
    }
    this.step('ready_for_fresh_native_context');this.exchange.writeContextRequest();
    const context=await this.file('native-context'),request={operationId:randomUUID(),grantExpiresAt:Math.floor(hardStopAtMs/1000)*1000,approvalDigest:'sha256:'+policy.previousApprovalDigest,context,...(dispositionDigest?{dispositionDigest}:{})};
    this.exchange.writePublic('owner-renewal-request',request);this.current();this.stage='preparing_new_source_renewal';const proposed=previous?await pairings.continueApprovedIncomplete(actor,previous.id,request):await pairings.renew(actor,retained.predecessor.id,request);
    this.exchange.writePublic('owner-renewal-public',this.p.publicSetup(proposed));this.step('waiting_for_native_test_approval',{setupId:proposed.id});
    const approval=await this.file('host-renewal-approval');this.current();this.stage='importing_new_native_approval';const imported=await completion.import(actor,proposed.id,approval);
    if(imported.completion?.phase!=='probe_requested')throw new HostError('DELIVERY_UNKNOWN');this.exchange.writePublic('owner-probe-ready',{setupId:proposed.id,connectionId:proposed.scope.connectionId});
    const probe=closedObject(await this.file('host-probe-result'),['format','setupId','connectionId','manifestDigest']);
    if(probe.format!=='anyvia.owner-test-host-probe/1'||probe.setupId!==proposed.id||probe.connectionId!==proposed.scope.connectionId)throw new HostError('TARGET_CHANGED');
    this.current();this.stage='completing_new_source_renewal';const active=await completion.resume(actor,proposed.id);if(active.state!=='active')throw new HostError('DELIVERY_UNKNOWN');
    if(probe.manifestDigest!==active.completion?.approval?.digest)throw new HostError('RECEIPT_CONFLICT');
    this.step('renewal_active',{setupId:active.id,grantId:active.grantId});
    const running=closedObject(await this.file('host-run-ready'),['format','connectionId','inviteId','configSha256','bootId']);
    if(running.format!=='anyvia.owner-test-host-running/1'||running.connectionId!==active.scope.connectionId||running.inviteId!==active.id||typeof running.configSha256!=='string'||!/^[0-9a-f]{64}$/.test(running.configSha256)||typeof running.bootId!=='string'||!running.bootId||running.bootId.length>256)throw new HostError('TARGET_CHANGED');
    const hostWait=Date.now()+15000;
    for(;;){this.current();if(await this.p.hostReady(active,running.bootId))break;if(Date.now()>=hostWait)throw new HostError('NODE_UNAVAILABLE');await this.pause();}
    const delegated=await identities.delegatedActor(active.grantId!,randomUUID());
    const draft:IntegrationDraft={operationId:policy.successor?.operationId??randomUUID(),connectionId:active.scope.connectionId,workspaceId:active.input.workspaceId,operation:'task.create',objectId:null,expectedRevision:null,payload:{input:{text:BOUNDED_OWNER_TEST_TEXT,memoryPackets:[],artifactRefs:[]},target:active.scope.workspaces[0]!,budget:BOUNDED_OWNER_TEST_BUDGET,continuationOf:null},deadline:Math.min(Date.now()+300000,hardStopAtMs-60000)};
    this.exchange.writePublic('owner-sole-task-request',draft);this.current();this.step('sole_task_submitting_final_native_human_review');
    const submitted=await commands.submit(delegated,draft);this.exchange.writePublic('owner-sole-task-submitted',submitted);
    // Queries of the same Original operation only; no new submit/context/UUID.
    for(;;){this.current();const receipt=await commands.operation(delegated,draft.connectionId,draft.operationId);
      if(receipt&&(receipt.deliveryState==='rejected'||receipt.deliveryState==='accepted'&&receipt.executionState!==null&&['succeeded','failed','cancelled'].includes(receipt.executionState))){this.step('sole_task_command_accounted',{operationId:draft.operationId,receipt});this.state='waiting_for_original_native_task_terminal';return;}
      await this.pause();
    }
  }
  async close(){if(!this.stopped){try{this.exchange.requestStop('runtime');}catch{/* Expiry or an existing stop is already irreversible. */}}this.stopped=true;if(this.timer)clearTimeout(this.timer);this.timer=null;this.wake?.();this.wake=null;this.p.authority.close('runtime closed');await this.work;}
}
