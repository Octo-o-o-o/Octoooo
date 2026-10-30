import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {vi} from 'vitest';
import {integrationDigest,signIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {signIntegrationPairingDisposition} from '@anyvia/contracts/integration-pairing-disposition';
import {counterSignHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {BoundedOwnerTestWindow,type BoundedOwnerTestWindowSpec} from '../apps/gateway/src/adapters/bounded-owner-test-window.js';
import {PersonalBoundedOwnerTestAuthority} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-test.js';
import {PersonalIntegrationPairingCompletion} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-completion.js';
import {PersonalIntegrationPairingCompletionPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-completion-placement.js';
import type {IntegrationPairingSetup} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';
import {BOUNDED_OWNER_TEST_OPERATIONS} from '../apps/gateway/src/modules/shared/bounded-owner-test.js';
import {setupFixture} from './integration-pairing-setup-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

/** Isolated real Original/Execution stores; signatures and historical UV are
 * synthetic. This never opens a personal profile or calls a Native/provider. */
export async function boundedOwnerTestFixture(){
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture(),folder=mkdtempSync(join(tmpdir(),'anyvia-bounded-owner-test-'));
  try{
    const setups=f.make(),completion=()=>new PersonalIntegrationPairingCompletion(setups,f.identities,f.application.permissions,f.application.intents,new PersonalIntegrationPairingCompletionPlacement(f.ex.database,f.identities,f.placement,(actor,v)=>setups.assertOriginalCurrent(actor,v),f.now),f.now);
    const signed=(v:IntegrationPairingSetup)=>{
      const s=v.scope,invite=counterSignHostIntegrationPairingProposal(v.proposal!,{tenantId:s.tenantId,actorId:s.actorId,deviceId:s.deviceId,hostId:s.hostId,authorityEpoch:s.authorityEpoch,instanceId:s.instanceId,instanceFingerprint:s.instanceFingerprint,gatewayKeys:new Map([['fixture-gateway',f.ex.signing.publicKey]])},f.host.privateKey,f.now());
      const approval=signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:invite.contractVersion,schemaDigest:invite.schemaDigest,fixturesDigest:invite.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:s.connectionId,connectionEpoch:s.connectionEpoch,tenantId:s.tenantId,actorId:s.actorId,deviceId:s.deviceId,hostId:s.hostId,octodeskInstanceId:s.instanceId,instanceFingerprint:s.instanceFingerprint,hostFingerprint:s.hostFingerprint,credentialId:randomUUID(),publicKey:s.instancePublicKey,grantRef:v.grantId!,grantExpiresAt:v.input.grantExpiresAt,approvedAt:f.now(),operations:invite.operations,workspaces:invite.workspaces,namespaces:invite.namespaces,receivers:invite.receivers,purposes:[]},f.nativeKeys.privateKey);
      return{format:'anyvia.host.integration-pairing-completion/1',invite,approval};
    };
    const negative=(v:IntegrationPairingSetup,invite=signed(v).invite)=>{const publicManifest=v.input.manifest;return{format:'anyvia.host.integration-pairing-disposition/1',invite,publicManifest,disposition:signIntegrationPairingDisposition(invite,{fenceId:'PUBLIC-bound-test-fence-'+v.id,fenceRevision:'1',fencedAt:f.now(),reason:'precondition_rejected',nativeManifestDigest:integrationDigest(publicManifest)},f.nativeKeys.privateKey)};};
    const record=async(v:IntegrationPairingSetup)=>{const {session:_session,...scope}=f.actor.scope;void _session;const hostScope={...scope,actor:f.refs.nodeId,device:null,service:true},challenge=await f.directory.challenge(hostScope,f.directoryIdentity);if(!challenge)throw Error('missing fixture probe');await f.directory.record(hostScope,f.directoryIdentity,{nonce:challenge.nonce,selection:v.selection,manifest:v.input.manifest,digest:integrationDigest({selection:v.selection,manifest:v.input.manifest})});};
    f.input.operations=BOUNDED_OWNER_TEST_OPERATIONS.filter(x=>x!=='task.create'&&x!=='task.cancel');f.input.maxCalls=16;f.input.grantExpiresAt=f.now()+60000;
    const original=await setups.prepare(f.actor,f.input),originalNegative=negative(original);await setups.importDisposition(f.actor,original.id,originalNegative);
    f.advance(60001);clock.mockImplementation(f.now);
    const task=await setups.authorizeFirstTask(f.actor,original.id,{...f.input,operationId:randomUUID(),grantExpiresAt:f.now()+2000,operations:[...f.input.operations,'task.create','task.cancel'],receivers:[original.scope.workspaces[0]!.modelId],maxCostMicros:20000},integrationDigest(originalNegative));
    const approved=signed(task);await completion().import(f.actor,task.id,approved);await record(task);const anchor=await completion().resume(f.actor,task.id);
    f.advance(2500);clock.mockImplementation(f.now);
    const context=()=>({connectionId:anchor.scope.connectionId,previousApprovalDigest:integrationDigest(approved.approval),previousInviteId:anchor.id,previousGrantRef:anchor.grantId!,publicManifest:JSON.stringify(anchor.input.manifest),expiresAt:f.now()+600000});
    const predecessor=await setups.renew(f.actor,anchor.id,{operationId:randomUUID(),grantExpiresAt:f.now()+60000,approvalDigest:integrationDigest(approved.approval),context:context()}),predecessorFile=signed(predecessor);
    f.advance(300001);
    let monotonic=1000;
    const spec:BoundedOwnerTestWindowSpec={format:'anyvia.owner-test-window/1',windowId:randomUUID(),startAtMs:f.now(),hardStopAtMs:f.now()+2700000,ownerStartAuthorized:true,boundedTestAuthorization:{format:'anyvia.bounded-test-authorization/1',enabled:true,source:{kind:'explicit_owner_chat',threadId:randomUUID(),turnId:randomUUID()},bindings:{connectionId:anchor.scope.connectionId,connectionEpoch:'2',nativeInstanceId:anchor.scope.instanceId,nativeFingerprint:anchor.scope.instanceFingerprint,nativeActorId:'PUBLIC-native-owner',nativeTenantId:'PUBLIC-native-tenant',hostId:anchor.host.hostId,hostFingerprint:anchor.host.hostFingerprint,tenantId:anchor.scope.tenantId,actorId:anchor.scope.actorId,deviceId:anchor.scope.deviceId,workspaceId:anchor.input.workspaceId!,agentId:anchor.scope.workspaces[0]!.agentId,modelId:anchor.scope.workspaces[0]!.modelId},previousApprovalDigest:integrationDigest(approved.approval).slice(7),predecessorInvite:{inviteId:predecessorFile.invite.inviteId,inviteDigest:integrationDigest(predecessorFile.invite)},limits:{maximumControlCalls:16,maximumCostMicros:'20000',validationCampaignId:'PUBLIC-isolated-bounded-goal',validationMaximumCalls:128,validationMaximumTokens:1000000,maximumNewTasks:1,maximumProviderAttempts:1,maximumOutputTokens:256,thinking:'disabled',sdkRetries:0,fallback:false,finalRequestReview:'native_human_90s_with_5s_admission'}}};
    const file=join(folder,'window.json'),bytes=JSON.stringify(spec),sha=createHash('sha256').update(bytes).digest('hex');writeFileSync(file,bytes,{flag:'wx',mode:0o600});
    const window=new BoundedOwnerTestWindow(file,sha,f.now,()=>monotonic),authority=new PersonalBoundedOwnerTestAuthority(f.db,f.vault,window,f.now);f.identities.attachBoundedOwnerTestAuthority(authority);f.dispatch.attachBoundedOwnerTestAuthority(authority);
    const actor=await f.identities.boundedTestActor(anchor,approved.approval,predecessorFile.invite),fence=negative(predecessor,predecessorFile.invite);await setups.importDisposition(actor,predecessor.id,fence);
    const request=()=>({operationId:randomUUID(),grantExpiresAt:spec.hardStopAtMs,approvalDigest:integrationDigest(approved.approval),context:context(),dispositionDigest:integrationDigest(fence)});
    return{...f,setups,completion,signed,record,anchor,predecessor,predecessorFile,approved,actor,authority,window,spec,file,sha,folder,fence,request,monotonic:(value:number)=>{monotonic=value;},cleanup:async()=>{await f.close();clock.mockRestore();rmSync(folder,{recursive:true});}};
  }catch(error){await f.close();clock.mockRestore();rmSync(folder,{recursive:true});throw error;}
}
