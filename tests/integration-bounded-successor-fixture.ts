import {createHash,randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationCommand} from '@anyvia/contracts/integration';
import {boundedOwnerTestFixture} from './integration-bounded-owner-test-fixture.js';
import {BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET} from '../apps/gateway/src/modules/shared/bounded-owner-test.js';
import type {BoundedOwnerSuccessorPermit} from '../apps/gateway/src/modules/shared/bounded-owner-successor.js';
import type {IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';
import {readBoundedOwnerGoal} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-goal.js';
import {BoundedOwnerTestWindow} from '../apps/gateway/src/adapters/bounded-owner-test-window.js';
import {PersonalBoundedOwnerTestAuthority} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-test.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import {PersonalIntegrationPairingSetups} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import {PersonalIntegrationPairingCompletion} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-completion.js';
import {PersonalIntegrationPairingCompletionPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-completion-placement.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import type {IntegrationPairingSetup} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';

/** Real isolated Original/Execution stores. The old Native identifiers and
 * candidate verifier are synthetic; no owner profile or provider is opened. */
export async function successorFixture(change?:(p:BoundedOwnerSuccessorPermit)=>void,options:{deferActivation?:boolean}={}){
  const f=await boundedOwnerTestFixture();
  try{
    const proposed=await f.setups.renew(f.actor,f.predecessor.id,f.request()),signed=f.signed(proposed);
    await f.completion().import(f.actor,proposed.id,signed);await f.record(proposed);const previous=await f.completion().resume(f.actor,proposed.id);
    const draft:IntegrationDraft={operationId:randomUUID(),connectionId:previous.scope.connectionId,workspaceId:previous.input.workspaceId,operation:'task.create',objectId:null,expectedRevision:null,payload:{input:{text:BOUNDED_OWNER_TEST_TEXT,memoryPackets:[],artifactRefs:[]},target:previous.scope.workspaces[0]!,budget:BOUNDED_OWNER_TEST_BUDGET,continuationOf:null},deadline:f.now()+300000};
    const old=f.application.intents.stage(f.actor,draft);f.application.intents.beginExecution(f.actor,old.key);
    const oldOffer={dispatchId:old.key,effectId:old.key,signedTicket:'PUBLIC-unused-isolated-ticket',command:decodeIntegrationCommand(old.command)};
    f.application.intents.beforeOffer(oldOffer);f.dispatch.markUnknown(old.key,{hostId:previous.host.hostId,connectionId:previous.scope.connectionId});
    const goal=readBoundedOwnerGoal(f.db,f.vault,previous.scope.connectionId)!;
    f.authority.close('PUBLIC previous fixture window closed');f.advance(f.spec.hardStopAtMs-f.now()+1);
    const permit:BoundedOwnerSuccessorPermit={format:'anyvia.bounded-owner-successor/1',permitId:randomUUID(),connectionId:previous.scope.connectionId,bindingsDigest:integrationDigest(f.spec.boundedTestAuthorization.bindings),original:{goalDigest:goal.goalDigest,goalClaimDigest:integrationDigest(goal),authorizationDigest:goal.reference!.authorizationDigest,operationId:draft.operationId,taskId:'PUBLIC-old-native-task',runId:'PUBLIC-old-native-run',effectId:old.key,scopeGrantId:previous.grantId!},candidate:{anyviaSourceDigest:integrationDigest('PUBLIC-source'),anyviaRuntimeDigest:integrationDigest('PUBLIC-runtime'),nativeSourceDigest:integrationDigest('PUBLIC-native-source'),nativeRuntimeDigest:integrationDigest('PUBLIC-native-runtime')},approval:{kind:'explicit_owner_chat',threadId:randomUUID(),turnId:randomUUID(),text:'PUBLIC fixture explicitly permits one additional Task, one new provider attempt and $0.02; old unknown remains reserved.',textDigest:'',approvedAt:f.now(),maximumNewTasks:1,maximumProviderAttempts:1,additionalCostMicros:'20000'},operationId:randomUUID(),issuedAt:f.now(),expiresAt:f.now()+2700000,maxCostMicros:'20000'};
    permit.approval.textDigest=integrationDigest(permit.approval.text);change?.(permit);
    const spec={...structuredClone(f.spec),windowId:randomUUID(),startAtMs:f.now(),hardStopAtMs:f.now()+2700000,successorCandidateFiles:{sourceManifest:join(f.folder,'PUBLIC-source-manifest.json'),runtimeManifest:join(f.folder,'PUBLIC-runtime-manifest.json')},boundedTestAuthorization:{...structuredClone(f.spec.boundedTestAuthorization),source:{kind:'explicit_owner_chat' as const,threadId:permit.approval.threadId,turnId:permit.approval.turnId},previousApprovalDigest:integrationDigest(signed.approval).slice(7),predecessorInvite:{inviteId:previous.id,inviteDigest:integrationDigest(signed.invite)},successor:permit}};
    const file=join(f.folder,'successor-window.json'),bytes=JSON.stringify(spec);writeFileSync(file,bytes,{flag:'wx',mode:0o600});
    const window=new BoundedOwnerTestWindow(file,createHash('sha256').update(bytes).digest('hex'),f.now,()=>1000),authority=new PersonalBoundedOwnerTestAuthority(f.db,f.vault,window,f.now,()=>{}),dispatch=new PersonalDispatch(f.db,f.vault,f.now);
    let fresh=async()=>{};
    const identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=> 'PUBLIC operation auth Owner',f.now,dispatch,()=>fresh());
    dispatch.attachBoundedOwnerTestAuthority(authority);identities.attachBoundedOwnerTestAuthority(authority);
    const application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey}),placement=new PersonalIntegrationPairingPlacement(f.ex.database,identities,'default',f.now),setups=new PersonalIntegrationPairingSetups(f.db,f.vault,dispatch,application.permissions,identities,placement,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now,application.intents),completion=new PersonalIntegrationPairingCompletion(setups,identities,application.permissions,application.intents,new PersonalIntegrationPairingCompletionPlacement(f.ex.database,identities,placement,(a,v)=>setups.assertOriginalCurrent(a,v),f.now),f.now);
    // Operations tests must observe the real driver's first activation, before
    // a new Original successor slot exists. The retained actor is used only
    // for the synthetic Host registration while activation is deferred.
    const actor=options.deferActivation?f.actor:await identities.boundedTestActor(previous,signed.approval,signed.invite);
    const{session:_session,...ownerScope}=actor.scope;void _session;const hostScope={...ownerScope,observedAt:f.now(),actor:f.refs.nodeId,device:null,service:true};
    await new HostDirectory(f.ex.database).heartbeat(hostScope,f.refs.nodeId,'1');
    await f.directory.hello(hostScope,f.directoryIdentity,{protocol:'anyvia.host/2',encoding:'anyvia-json/1',connectionEpoch:'1',stream:{id:'PUBLIC-successor-stream',epoch:'1',sequence:'0'},effectId:'PUBLIC-successor-hello',ticket:null,kind:'hello',body:{tenantId:actor.scope.tenant,hostId:f.refs.nodeId,bootId:'PUBLIC-domain-fixture-boot',contractVersion:previous.input.manifest.contractVersion,schemaDigest:previous.input.manifest.schemaDigest,manifestDigest:integrationDigest('manifest-a'),protocols:['anyvia.host/1','anyvia.host/2']}});
    const record=async(v:IntegrationPairingSetup)=>{const current={...hostScope,observedAt:f.now()},challenge=await f.directory.challenge(current,f.directoryIdentity);if(!challenge)throw Error('PUBLIC missing successor probe');await f.directory.record(current,f.directoryIdentity,{nonce:challenge.nonce,selection:v.selection,manifest:v.input.manifest,digest:integrationDigest({selection:v.selection,manifest:v.input.manifest})});};
    const renew=async()=>{const child=await setups.renew(actor,previous.id,{operationId:randomUUID(),grantExpiresAt:window.spec.hardStopAtMs,approvalDigest:integrationDigest(signed.approval),context:{connectionId:previous.scope.connectionId,previousApprovalDigest:integrationDigest(signed.approval),previousInviteId:previous.id,previousGrantRef:previous.grantId!,publicManifest:JSON.stringify(previous.input.manifest),expiresAt:f.now()+600000}});await completion.import(actor,child.id,f.signed(child));await record(child);return completion.resume(actor,child.id);};
    const newDraft=():IntegrationDraft=>({...structuredClone(draft),operationId:permit.operationId,deadline:f.now()+300000});
    const snapshot=()=>({goal:f.vault.readServiceObject('integration','integration-owner-test-goal:'+goal.goalDigest.slice(7)),definition:f.vault.readServiceObject('integration','integration-owner-test-definition:'+integrationDigest(permit.connectionId).slice(7)),intent:f.vault.readServiceObject('integration','integration-intent:'+old.key.slice('integration:'.length)),dispatch:f.vault.readServiceObject('dispatch','dispatch:'+old.key),budget:f.vault.readServiceObject('dispatch_budget','budget:'+previous.grantId)});
    const ciphertextSnapshot=()=>f.db.prepare('SELECT * FROM personal_objects WHERE id IN (?,?,?,?,?) ORDER BY id').all('integration-owner-test-goal:'+goal.goalDigest.slice(7),'integration-owner-test-definition:'+integrationDigest(permit.connectionId).slice(7),'integration-intent:'+old.key.slice('integration:'.length),'dispatch:'+old.key,'budget:'+previous.grantId);
    return{...f,previous,previousFile:signed,old,oldOffer,goal,permit,spec,file,window,authority,dispatch,identities,application,setups,completion,actor,renew,record,newDraft,snapshot,ciphertextSnapshot,freshHook:(hook:()=>Promise<void>)=>{fresh=hook;}};
  }catch(error){await f.cleanup();throw error;}
}
