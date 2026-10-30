import {PersonalIntegrationA2ACredentials} from '../adapters/sqlite/personal-integration-a2a-credentials.js';
import {PersonalIntegrationOwnerControls} from '../adapters/sqlite/personal-integration-owner-control.js';
import {OWNER_INTEGRATION_CONTROLS} from '@anyvia/contracts/personal-execution';
import {createHash,createPrivateKey,createPublicKey,generateKeyPairSync,randomBytes,randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import {networkInterfaces} from 'node:os';
import Database from 'better-sqlite3';
import {HostError,identifier,decimal,HOST_LIMITS} from '@anyvia/contracts/host';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {RegistrationResponseJSON,AuthenticationResponseJSON} from '@simplewebauthn/server';
import {ensurePrivateDirectory,ensurePrivateSqlite,existingSqliteSidecarIdentities,finalizePrivateSqlite,readPrivateFileSync,writePrivateFileExclusive} from '../private-fs.js';
import {RuntimeWriterLease} from '../runtime-writer-lease.js';
import {SqliteExecutionDatabase} from '../adapters/sqlite/execution.js';
import {ScopedKeyring,ScopedPayloadEncryption} from '../adapters/scoped-vault.js';
import {PasskeySessions} from '../adapters/host-transport/passkey.js';
import {PersonalIntegrationIdentities} from '../adapters/sqlite/personal-integration-identities.js';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {PersonalDispatch} from '../adapters/sqlite/personal-dispatch.js';
import {PersonalDataAccess} from '../adapters/sqlite/personal-data-access.js';
import {LocalDataPrincipals} from '../adapters/sqlite/personal-data-principals.js';
import type {IntegrationExecutionTransactions} from '../modules/execution/application/integration-transactions.js';
import type {IntegrationCommands} from '../modules/personal/application/integration-commands.js';
import type {PersonalIntegrationPermissions} from '../adapters/sqlite/personal-integration-permissions.js';
import type {PersonalIntegrationIntents} from '../adapters/sqlite/personal-integration.js';
import type {TxScope,Write,StoredEntity} from '../modules/execution/ports/database.js';
import {ExecutionLifecycleLease} from './execution-lifecycle.js';
import {PersonalExecutionRecovery} from './personal-execution-recovery.js';
import {SqlitePersonalRecoverySource} from '../adapters/sqlite/personal-recovery-source.js';
import {composePersonalIntegrationCommands} from './personal-integration-runtime.js';
import {PersonalIntegrationScheduleRuntime} from './personal-integration-schedule-runtime.js';
import {composePersonalIntegrationMemory} from './personal-integration-memory-runtime.js';
import {PersonalExecutionHostControl,type PersonalHostNetwork} from './personal-execution-host-control.js';
import {personalOwnerExecutionDatabase} from './personal-execution-owner-database.js';
import {HostDirectory} from '../modules/execution/application/host-directory.js';
import type {IntegrationActor} from '../modules/personal/ports/integration.js';
import type {ResourceVector} from '@anyvia/contracts/host';
import type {PersonalHostIdentity} from '@anyvia/contracts/personal-execution';
import {hostEnrollmentNeedsReauthorization} from '../modules/execution/domain/host-enrollment.js';
import type {PersonalHumanRuntime} from './personal-human-runtime.js';
import {PersonalIntegrationOperationAuthentication} from '../adapters/sqlite/personal-integration-operation-auth.js';
import type {PersonalIntegrationOwnerRequest,PersonalIntegrationOwnerResult} from '@anyvia/contracts/personal-execution';
import {prepareHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {PersonalIntegrationPairingSetups} from '../adapters/sqlite/personal-integration-pairing.js';
import {PersonalIntegrationPairingCompletion} from '../adapters/sqlite/personal-integration-pairing-completion.js';
import {PersonalIntegrationPairingCompletionPlacement} from './personal-integration-pairing-completion-placement.js';
import type {IntegrationPairingSetup} from '../adapters/sqlite/personal-integration-pairing-types.js';
import type {PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';
import type {PrivatePairingOwnerRequest,PrivatePairingOwnerResult} from './personal-integration-owner-private.js';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationCommand,decodeIntegrationReceipt,INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {integrationHistoryReceiptDigest} from '@anyvia/contracts/integration-history';
import {PersonalIntegrationPairingPlacement} from './personal-integration-pairing-placement.js';
import {memoryOwnerRequest} from './personal-memory-owner-runtime.js';
import type {PersonalMemoryOwnerRequest} from '@anyvia/contracts/personal-execution';
import {PersonalBoundedOwnerTestAuthority} from '../adapters/sqlite/personal-bounded-owner-test.js';
import type {BoundedOwnerTestWindow} from '../adapters/bounded-owner-test-window.js';
import {createBoundedSuccessorCandidateVerifier} from '../adapters/bounded-owner-successor-candidate.js';
import {PersonalBoundedOwnerTestDriver} from './personal-bounded-owner-test-driver.js';

interface PersonalExecutionIdentity {format:'anyvia.personal.execution-installation/1';id:string;tenant:string;actor:string;device:string;authority:string;origin:string}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const hostState=(node:StoredEntity,time:number)=>node.revoked_at!==null?'revoked' as const:hostEnrollmentNeedsReauthorization(node)?'reapproval_required' as const:node.draining===true?'draining' as const:Number(node.last_seen_at)+HOST_LIMITS.staleMs>time?'online' as const:'offline' as const;
/** Ordinary Gateway's private SQLite execution store. Setup cannot grant work:
 * a fresh install is quarantined and all original execution budgets start at zero. */
export class PersonalExecutionRuntime {
  readonly sessions:PasskeySessions;readonly identities:PersonalIntegrationIdentities;readonly integration:IntegrationExecutionTransactions;readonly recovery:PersonalExecutionRecovery;
  readonly commands:IntegrationCommands;readonly permissions:PersonalIntegrationPermissions;readonly intents:PersonalIntegrationIntents;
  readonly hosts:PersonalExecutionHostControl;
  readonly controls:PersonalIntegrationOwnerControls;
  readonly a2aCredentials:PersonalIntegrationA2ACredentials;
  readonly memory:ReturnType<typeof composePersonalIntegrationMemory>;
  readonly schedules:PersonalIntegrationScheduleRuntime;
  private readonly pairings:PersonalIntegrationPairingSetups;
  private readonly pairingCompletion:PersonalIntegrationPairingCompletion;
  private readonly pairingIssuer:{kid:string;key:ReturnType<typeof createPrivateKey>};
  private originalAuthentication:PersonalIntegrationOperationAuthentication|null=null;
  private boundedOwnerTest:PersonalBoundedOwnerTestDriver|null=null;
  private human:PersonalHumanRuntime|null=null;
  private closing:Promise<void>|undefined;private disposed=false;private readonly pending=new Set<Promise<unknown>>();
  private constructor(home:string,readonly identity:PersonalExecutionIdentity,readonly database:SqliteExecutionDatabase,private readonly keys:ScopedKeyring,private readonly lifecycle:ExecutionLifecycleLease,private readonly writer:RuntimeWriterLease,private readonly personal:PersonalVault,private readonly personalDb:Database.Database,private readonly dispatch:PersonalDispatch,private readonly ownerFingerprint:()=>string,signing:ReturnType<typeof createPrivateKey>,data:PersonalDataAccess){
    this.sessions=new PasskeySessions(database,{origin:identity.origin,rp_id:new URL(identity.origin).hostname});
    this.recovery=new PersonalExecutionRecovery(home,identity,database,signing,Date.now,new SqlitePersonalRecoverySource(personalDb,personal));
    this.identities=new PersonalIntegrationIdentities(personalDb,personal,database,ownerFingerprint,Date.now,dispatch,()=>this.recovery.assertFresh());
    const application=composePersonalIntegrationCommands({personalDb,personal,dispatch,database,encryption:new ScopedPayloadEncryption(keys),identities:this.identities,installationId:identity.id,signing});
    this.integration=application.integration;this.commands=application.commands;this.permissions=application.permissions;this.intents=application.intents;
    this.schedules=new PersonalIntegrationScheduleRuntime({personalDb,personal,intents:this.intents,identities:this.identities,permissions:this.permissions,commands:this.commands,lifecycle:{assertCurrent:()=>{if(this.disposed)throw new HostError('AUTH_REVOKED');this.lifecycle.assertCurrent();this.writer.assertCurrent();},run:action=>this.run(action)}});
    this.a2aCredentials=new PersonalIntegrationA2ACredentials(personalDb,personal,dispatch,this.identities,this.intents,new URL('/v3/a2a',identity.origin).href);
    this.controls=new PersonalIntegrationOwnerControls(personalDb,personal,this.identities,this.intents,this.permissions,this.commands,()=>this.originalAuthentication);
    this.pairingIssuer={kid:identity.id,key:signing};const placement=new PersonalIntegrationPairingPlacement(database,this.identities,'default');
    this.pairings=new PersonalIntegrationPairingSetups(personalDb,personal,dispatch,this.permissions,this.identities,placement,this.pairingIssuer,Date.now,this.intents);
    this.pairingCompletion=new PersonalIntegrationPairingCompletion(this.pairings,this.identities,this.permissions,this.intents,new PersonalIntegrationPairingCompletionPlacement(database,this.identities,placement,(actor,setup)=>this.pairings.assertOriginalCurrent(actor,setup)));
    this.memory=composePersonalIntegrationMemory({personalDb,personal,dispatch,data,identities:this.identities,intents:this.intents,commands:this.commands,recovery:this.recovery,lifecycle:{assertCurrent:()=>{if(this.disposed)throw new HostError('AUTH_REVOKED');this.lifecycle.assertCurrent();this.writer.assertCurrent();},run:action=>this.run(action)}});
    this.hosts=new PersonalExecutionHostControl({home,installationId:identity.id,tenant:identity.tenant,database,encryption:new ScopedPayloadEncryption(keys),signing,sessions:this.sessions,recovery:this.recovery,integration:this.integration,commands:this.commands,memory:this.memory.authority,strongAuthentication:{authorize:request=>this.run(async()=>{if(!this.originalAuthentication)throw new HostError('CAPABILITY_UNVERIFIED');const owner=this.ownerFence(),assertCurrent=()=>{owner();this.lifecycle.assertCurrent();this.writer.assertCurrent();};assertCurrent();return this.originalAuthentication.authorizeWire(request,{...this.pairingIssuer,assertCurrent},this.recovery);})}});
  }
  /** Attach the SAME Owner WebAuthn credential store and Original Dispatch.
   * Registering an Execution passkey alone never manufactures this proof. */
  attachHuman(human:PersonalHumanRuntime):void{
    if(this.human||this.originalAuthentication||!human.sessions.usesDatabase(this.personalDb))throw new HostError('AUTH_REVOKED');
    const auth=human.configureWebAuthn({origin:this.identity.origin,rpId:new URL(this.identity.origin).hostname});
    const original=new PersonalIntegrationOperationAuthentication(this.personalDb,this.personal,this.dispatch,this.identities,this.intents,this.permissions,()=>human.webAuthn);
    auth.attachIntegrationTargets(original);this.permissions.attachStrongAuthentication(original,this.personalDb);
    this.originalAuthentication=original;this.human=human;
  }
  /** Private startup composition only; not exposed by Owner/Surface RPC. */
  installBoundedOwnerTest(window:BoundedOwnerTestWindow):void{
    if(this.boundedOwnerTest||this.disposed)throw new HostError('AUTH_REVOKED');
    const policy=window.spec.boundedTestAuthorization;
    if(policy.successor){
      if(this.personal.status().state==='unlocked')throw new HostError('AUTH_REVOKED');
      const b=policy.bindings;
      this.integration.restrictHostPolling({tenantId:b.tenantId,hostId:b.hostId,operationId:policy.successor.operationId,
        effectId:'integration:'+integrationDigest([b.tenantId,b.actorId,b.connectionId,policy.successor.operationId]).slice(7),assertCurrent:()=>window.assertCurrent()});
    }
    const authority=new PersonalBoundedOwnerTestAuthority(this.personalDb,this.personal,window,Date.now,createBoundedSuccessorCandidateVerifier(window));
    this.identities.attachBoundedOwnerTestAuthority(authority);this.dispatch.attachBoundedOwnerTestAuthority(authority);
    const driver=new PersonalBoundedOwnerTestDriver({personal:this.personal,authority,pairings:this.pairings,completion:this.pairingCompletion,identities:this.identities,commands:this.commands,
      assertRuntime:()=>{if(this.disposed)throw new HostError('AUTH_REVOKED');this.lifecycle.assertCurrent();this.writer.assertCurrent();},
      hostReady:(setup,bootId)=>this.database.transact(this.scope(),{readOnly:true,reads:[{name:'node',table:'nodes',where:{id:setup.host.hostId}}],apply:(rows,time)=>{const node=rows.get('node')?.[0],transport=node?.integration_transport as {bootId?:unknown;connectionEpoch?:unknown}|undefined;return{result:!!node&&node.revoked_at===null&&node.draining===false&&!hostEnrollmentNeedsReauthorization(node)&&node.boot_id===bootId&&transport?.bootId===bootId&&transport.connectionEpoch===node.connection_epoch&&Number(node.last_seen_at)+HOST_LIMITS.staleMs>time,writes:[]};}}),
      publicSetup:v=>{if(!v.proposal||!v.scope.boundedTestAuthorization)throw new HostError('AUTH_REVOKED');return prepareHostIntegrationPairingFile(v.proposal,{connectionId:v.scope.connectionId,checkoutId:v.selection.checkoutId,profileId:v.profileId,spaceId:v.selection.spaceId,connectorRevision:v.selection.connectorRevision,nodeGeneration:v.host.nodeGeneration,resourceFence:v.host.resourceFence,authorityId:v.host.authorityId},this.pairingIssuer.kid,this.pairingIssuer.key);}});
    this.boundedOwnerTest=driver;driver.start();
  }
  stopBoundedOwnerTest(expected:PersonalWriteBoundary,windowId:string){
    expected=structuredClone(expected);const owner=this.ownerFence();return this.run(async()=>{
      owner();const driver=this.boundedOwnerTest;if(!driver||driver.publicStatus().windowId!==windowId)throw new HostError('TARGET_CHANGED');
      this.personal.withObservedTime(()=>this.personalDb.transaction(()=>{owner();this.personal.assertOwnerWriteBoundary(expected);driver.requestStop();}).immediate());
      return{kind:'bounded_owner_test_stopped' as const,windowId,executionAuthorized:false as const};
    });
  }
  ownerIntegration(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,cookie:string|undefined,input:PersonalIntegrationOwnerRequest|PrivatePairingOwnerRequest,deliver:(result:PersonalIntegrationOwnerResult|PrivatePairingOwnerResult)=>void):Promise<void>{
    expected=structuredClone(expected);input=structuredClone(input);const owner=this.ownerFence();
    return this.run(async()=>{
      owner();const session=await this.sessions.authenticate(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);
      const actor=await this.identities.actor(session,expected,randomUUID());owner();
      let result:PersonalIntegrationOwnerResult|PrivatePairingOwnerResult;
      if(input.action==='a2a.prepare'){
        result={kind:'a2a_credential_prepared',...await this.a2aCredentials.prepare(actor,input.input)};
      }else if(input.action==='a2a.list'){
        result={kind:'a2a_credentials',connectionId:input.connectionId,items:await this.a2aCredentials.list(actor,input.connectionId)};
      }else if(input.action==='a2a.revoke'){
        result={kind:'a2a_credentials',connectionId:input.connectionId,items:[await this.a2aCredentials.revoke(actor,input.connectionId,input.id,input.expectedRevision)]};
      }else if(input.action==='control.prepare'){
        result={kind:'control_intent',connectionId:input.input.draft.connectionId,intent:await this.controls.prepare(actor,input.input)};
      }else if(input.action==='control.get'||input.action==='control.preview'){
        result={kind:'control_intent',connectionId:input.connectionId,intent:await this.controls.get(actor,input.connectionId,input.action==='control.preview')};
      }else if(input.action==='control.execute'||input.action==='control.cancel'){
        result={kind:'control_intent',connectionId:input.connectionId,intent:await this.controls[input.action==='control.execute'?'execute':'cancel'](actor,input.connectionId,input.id,input.expectedRevision)};
      }else if(input.action==='control.reconcile'){
        result={kind:'control_intent',connectionId:input.connectionId,intent:await this.controls.reconcile(actor,input.connectionId,input.id)};
      }else if(input.action==='control.authenticate'||input.action==='control.renewAuthentication'){
        if(!this.human)throw new HostError('CAPABILITY_UNVERIFIED');result=await this.human.sessions.run(cookie,()=>this.controls.authenticate(actor,input.connectionId,input.id,input.expectedRevision,input.action==='control.renewAuthentication'));
      }else if(input.action==='pairing.renewal.get'){
        if((await this.pairings.get(actor,input.setupId)).scope.connectionId!==input.connectionId)throw new HostError('TARGET_CHANGED');
        result=await this.pairings.renewalStatus(actor,input.setupId);
      }else if(input.action==='pairing.renewal.prepare'){
        if((await this.pairings.get(actor,input.setupId)).scope.connectionId!==input.connectionId||input.confirmed!==true)throw new HostError('TARGET_CHANGED');
        result=this.pairingStatus(actor,await this.pairings.renew(actor,input.setupId,{operationId:input.operationId,grantExpiresAt:input.grantExpiresAt,approvalDigest:input.approvalDigest,context:input.context,...(input.dispositionDigest===undefined?{}:{dispositionDigest:input.dispositionDigest})}));
      }else if(input.action==='pairing.renewal.reconcile'){
        if((await this.pairings.get(actor,input.setupId)).scope.connectionId!==input.connectionId)throw new HostError('TARGET_CHANGED');
        result=await this.pairings.reconcileRenewalRequest(actor,input.setupId,{operationId:input.operationId,grantExpiresAt:input.grantExpiresAt,approvalDigest:input.approvalDigest,context:input.context,...(input.dispositionDigest===undefined?{}:{dispositionDigest:input.dispositionDigest})});
      }else if(input.action==='pairing.task.get'){
        if((await this.pairings.get(actor,input.setupId)).scope.connectionId!==input.connectionId)throw new HostError('TARGET_CHANGED');
        const v=await this.pairings.taskAuthorization(actor,input.setupId);result={kind:'pairing_list',items:v?[this.pairingStatus(actor,v)]:[],next:null};
      }else if(input.action==='pairing.task.authorize'){
        if((await this.pairings.get(actor,input.setupId)).scope.connectionId!==input.connectionId)throw new HostError('TARGET_CHANGED');
        if(input.confirmed!==true)throw new HostError('AUTH_REVOKED');result=this.pairingStatus(actor,await this.pairings.authorizeFirstTask(actor,input.setupId,input.input,input.dispositionDigest));
      }else if(input.action==='pairing.prepare'){
        const v=await this.pairings.prepare(actor,input.input);if(v.state!=='proposed'||!v.proposal)throw new HostError('CAPABILITY_UNVERIFIED');
        result={kind:'pairing_prepared',setupId:v.id,operationId:v.input.operationId,connectionId:v.scope.connectionId,hostId:v.host.hostId,instanceId:v.scope.instanceId,state:'proposed',grantExpiresAt:v.input.grantExpiresAt,fileName:'anyvia-octodesk-'+v.id+'.json',file:prepareHostIntegrationPairingFile(v.proposal,{connectionId:v.scope.connectionId,checkoutId:v.selection.checkoutId,profileId:v.profileId,spaceId:v.selection.spaceId,connectorRevision:v.selection.connectorRevision,nodeGeneration:v.host.nodeGeneration,resourceFence:v.host.resourceFence,authorityId:v.host.authorityId},this.pairingIssuer.kid,this.pairingIssuer.key)};
      }else if(input.action==='pairing.list'){
        const page=await this.pairings.list(actor,input.after);result={kind:'pairing_list',items:page.items.map(v=>this.pairingStatus(actor,v)),next:page.next};
      }else if(input.action==='pairing.disposition.import'){
        result=this.pairingStatus(actor,await this.pairings.importDisposition(actor,input.setupId,input.file));
      }else if(input.action==='pairing.reprepare'){
        result=this.pairingStatus(actor,await this.pairings.reprepare(actor,input.setupId,input.input));
      }else if(input.action==='pairing.get'||input.action==='pairing.import'||input.action==='pairing.resume'){
        const v=input.action==='pairing.get'?await this.pairings.get(actor,input.setupId):input.action==='pairing.import'?await this.pairingCompletion.import(actor,input.setupId,input.file):await this.pairingCompletion.resume(actor,input.setupId);
        result=this.pairingStatus(actor,v);
      }else if(input.action==='auth.prepare'||input.action==='auth.renew'){
        if(!this.originalAuthentication||!this.human)throw new HostError('CAPABILITY_UNVERIFIED');
        const prepared=await this.human.sessions.run(cookie,()=>input.action==='auth.renew'?this.originalAuthentication!.renew(actor,input.draft):this.originalAuthentication!.prepare(actor,input.draft)),t=prepared.target;
        result={kind:'authentication_challenge',challengeId:prepared.challengeId,operationId:t.operationId,operation:input.draft.operation,spaceId:t.spaceId,workspaceId:t.workspaceId,nativeObjectId:t.nativeObjectId,nativeRevision:t.nativeRevision,commandInputDigest:t.commandInputDigest,expiresAt:t.expiresAt};
      }else if(input.action==='auth.confirm'){
        if(!this.originalAuthentication||!this.human)throw new HostError('CAPABILITY_UNVERIFIED');
        result={kind:'authentication_confirmed',...await this.human.sessions.run(cookie,()=>this.originalAuthentication!.confirm(actor,input.challengeId,input.proofRef))};
      }else if(input.action==='operation.list'){
        await this.identities.assert(actor,false);result={kind:'operation_history',connectionId:input.connectionId,...this.intents.ownerHistory(actor,input.connectionId,input.after)};
      }else if(input.action==='operation.result'){
        const receipt=await this.commands.operation(actor,input.connectionId,input.operationId);
        result={kind:'operation_result',operationId:input.operationId,receipt:receipt?decodeIntegrationReceipt(receipt):null};
      }else if(input.action==='command.submit'||input.action==='operation.get'){
        let receipt:Awaited<ReturnType<IntegrationCommands['operation']>>,effectId:string|null;
        if(input.action==='command.submit'){if((OWNER_INTEGRATION_CONTROLS as readonly string[]).includes(input.draft.operation))throw new HostError('INVALID_REQUEST');const submitted=await this.commands.submit(actor,input.draft);receipt=submitted.receipt;effectId=submitted.effectId;}
        else{receipt=await this.commands.operation(actor,input.connectionId,input.operationId);effectId=this.intents.inspect(actor,input.connectionId,input.operationId)?.effectId??null;}
        const operationId=input.action==='command.submit'?input.draft.operationId:input.operationId;
        result={kind:'operation',operationId,effectId,receipt:receipt?{revision:receipt.revision,deliveryState:receipt.deliveryState,executionState:receipt.executionState,nativeIds:structuredClone(receipt.nativeIds),reason:receipt.reason,receivedAt:receipt.receivedAt,payloadDigest:receipt.payloadDigest}:null};
      }else if(input.action.startsWith('memory.'))result=await memoryOwnerRequest(this.memory,actor,input as PersonalMemoryOwnerRequest);
      else throw new HostError('INVALID_REQUEST');
      // Protect actual response bytes after the last awaited proof/DB call.
      // Leaving an observing browser later does not cancel admitted work.
      const respond=()=>{owner();this.lifecycle.assertCurrent();this.writer.assertCurrent();this.identities.assertCurrent(actor,!['a2a.list','control.get','control.reconcile','operation.list','operation.get','pairing.get','pairing.list','pairing.task.get','pairing.renewal.get','pairing.renewal.reconcile','pairing.disposition.import','memory.receivers.list','memory.keys.list','memory.sources.list','memory.sources.get','memory.intents.get','memory.intents.list','memory.intents.reconcile','memory.intents.lookup'].includes(input.action));deliver(result);};
      if(result.kind==='a2a_credential_prepared'){const body=result;this.personal.withObservedTime(()=>this.personalDb.transaction(()=>{this.a2aCredentials.assertPreparation(actor,body.credential);respond();}).immediate());
      }else if(result.kind==='control_intent'&&result.intent?.preview!==null&&result.intent){const body=result;this.personal.withObservedTime(()=>this.personalDb.transaction(()=>{this.controls.assertPreview(actor,body.connectionId,body.intent!.id,body.intent!.revision,body.intent!.authenticationReady);respond();}).immediate());
      }else if(input.action==='operation.result'&&result.kind==='operation_result'){
        // Result bodies are a fresh disclosure, unlike minimal reconciliation.
        // Check the Original scope at the actual byte-write boundary, after
        // Execution's await; never hold an Original transaction over I/O.
        const body=result;
        this.personal.withObservedTime(()=>this.personalDb.transaction(()=>{
          const original=this.intents.inspect(actor,input.connectionId,input.operationId);if(!original)throw new HostError('DELIVERY_UNKNOWN');
          const command=decodeIntegrationCommand(original.command),connection=this.intents.connectionMetadata(input.connectionId);
          for(const key of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','authorityEpoch']as const)if(command[key]!==connection[key])throw new HostError('AUTH_REVOKED');
          if(command.octodeskInstanceId!==connection.instanceId||command.schemaDigest!==connection.manifest.schemaDigest||this.dispatch.inspectGrant(command.grantRef).integrationBinding?.scopeGrantId!==connection.originalScopeRef)throw new HostError('AUTH_REVOKED');
          this.permissions.inspectTarget(actor,connection,command);
          if(body.receipt){
            const receipt=body.receipt;integrationHistoryReceiptDigest(receipt);
            for(const key of ['connectionId','connectionEpoch','tenantId','actorId','operationId','operation','payloadDigest','schemaDigest']as const)if(receipt[key]!==command[key])throw new HostError('RECEIPT_CONFLICT');
          }
          respond();
        }).immediate());
      }else respond();
    });
  }
  private pairingStatus(actor:IntegrationActor,v:IntegrationPairingSetup):PersonalIntegrationPairingStatus {
    const grant=v.grantId?this.dispatch.inspectGrant(v.grantId):null;
    const r=this.pairings.recoveryStatus(actor,v),last=r?.observations.at(-1),current=v.proposal?.body.contractVersion===INTEGRATION_CONTRACT_VERSION;
    const recovery=last?{fenceId:last.file.disposition.fenceId,fenceRevision:last.file.disposition.fenceRevision,fencedAt:last.file.disposition.fencedAt,reason:last.file.disposition.reason,dispositionDigest:last.fileDigest,replacementSetupId:r!.replacement?.setupId??null,inputTemplate:{hostId:v.input.hostId,manifest:structuredClone(last.file.publicManifest),instancePublicKey:v.input.instancePublicKey,confirmedInstanceFingerprint:v.input.confirmedInstanceFingerprint,workspaceId:v.input.workspaceId,namespaceIds:structuredClone(v.input.namespaceIds),operations:structuredClone(v.input.operations),receivers:structuredClone(v.input.receivers),purposes:structuredClone(v.input.purposes),maxCalls:v.input.maxCalls,maxCostMicros:v.input.maxCostMicros}}:null;
    const originalGrantState=!grant?'missing':integrationDigest(v.expected)!==integrationDigest(actor.ownerBoundary)?'stale':!grant.active?'revoked':grant.expiresAt<=Date.now()?'expired':'active';
    return{kind:'pairing_status',setupId:v.id,operationId:v.input.operationId,connectionId:v.scope.connectionId,hostId:v.host.hostId,instanceId:v.scope.instanceId,workspaceId:v.selection.workspaceId,checkoutId:v.selection.checkoutId,profileId:v.profileId,revision:v.revision,state:v.state,phase:v.completion?.phase??null,grantExpiresAt:v.input.grantExpiresAt,originalGrantState,probeExpiresAt:v.completion?.probe?.expiresAt??null,executionAuthorized:false,contractVersion:v.proposal?.body.contractVersion??null,inviteExpiresAt:v.proposal?.body.expiresAt??null,recoveryOf:v.recoveryOf?.setupId??null,renewalOf:v.renewalOf?.setupId??null,recovery,fileName:'anyvia-octodesk-'+v.id+'.json',file:v.proposal&&current&&!r?prepareHostIntegrationPairingFile(v.proposal,{connectionId:v.scope.connectionId,checkoutId:v.selection.checkoutId,profileId:v.profileId,spaceId:v.selection.spaceId,connectorRevision:v.selection.connectorRevision,nodeGeneration:v.host.nodeGeneration,resourceFence:v.host.resourceFence,authorityId:v.host.authorityId},this.pairingIssuer.kid,this.pairingIssuer.key):null};
  }
  static async open(home:string,origin:string,personalDb:Database.Database,personal:PersonalVault,dispatch:PersonalDispatch,ownerFingerprint:()=>string,data=new PersonalDataAccess(personalDb,personal,new LocalDataPrincipals(personal)),boundedWindow:BoundedOwnerTestWindow|null=null):Promise<PersonalExecutionRuntime>{
    if(!isAbsolute(home)||!personal.usesDatabase(personalDb)||!dispatch.usesDatabase(personalDb)||!data.usesDatabase(personalDb))throw new HostError('INVALID_REQUEST');
    const u=new URL(origin);if(u.origin!==origin||u.username||u.password||!(u.protocol==='https:'||u.protocol==='http:'&&u.hostname==='localhost'))throw new HostError('AUTH_REVOKED');
    home=resolve(home);ensurePrivateDirectory(home);
    const identityPath=join(home,'installation.json'),lifecycle=ExecutionLifecycleLease.acquire(home,identityPath,[]),keys=new ScopedKeyring();let writer:RuntimeWriterLease|undefined,raw:Database.Database|undefined,createdRuntime:PersonalExecutionRuntime|undefined;
    try{
      if(!existsSync(identityPath))writePrivateFileExclusive(identityPath,JSON.stringify({format:'anyvia.personal.execution-installation/1',id:randomUUID(),tenant:'personal-'+randomUUID(),actor:'owner-'+randomUUID(),device:'device-'+randomUUID(),authority:randomUUID(),origin} satisfies PersonalExecutionIdentity)+'\n');
      const identity=JSON.parse(readPrivateFileSync(identityPath)) as PersonalExecutionIdentity;
      if(identity.format!=='anyvia.personal.execution-installation/1'||identity.origin!==origin||Object.keys(identity).sort().join(',')!=='actor,authority,device,format,id,origin,tenant')throw new HostError('RESTORE_QUARANTINED');
      for(const id of [identity.id,identity.tenant,identity.actor,identity.device,identity.authority])identifier(id);
      const path=join(home,'execution.sqlite'),keyPath=join(home,'vault.key'),signingPath=join(home,'ticket.key');
      if(existsSync(path)&&(!existsSync(keyPath)||!existsSync(signingPath)))throw new HostError('RESTORE_QUARANTINED');
      if(!existsSync(keyPath))writePrivateFileExclusive(keyPath,randomBytes(32).toString('base64'));
      if(!existsSync(signingPath))writePrivateFileExclusive(signingPath,generateKeyPairSync('ed25519').privateKey.export({format:'pem',type:'pkcs8'}).toString());
      const key=Buffer.from(readPrivateFileSync(keyPath),'base64'),signing=createPrivateKey(readPrivateFileSync(signingPath));
      if(key.length!==32||signing.asymmetricKeyType!=='ed25519')throw new HostError('RESTORE_QUARANTINED');
      keys.unlock({id:'initial-vault-key',key,tenant:identity.tenant,owner:identity.actor,vault:'private:'+identity.actor,authorizationGeneration:'1'});key.fill(0);
      writer=RuntimeWriterLease.acquire(path)??undefined;if(!writer)throw new HostError('RESTORE_QUARANTINED');
      ensurePrivateSqlite(path);const sidecars=existingSqliteSidecarIdentities(path);raw=new Database(path);
      const database=new SqliteExecutionDatabase(raw,{migrate:true,wallClock:Date.now,writerGuard:()=>{lifecycle.assertCurrent();writer!.assertCurrent();}});finalizePrivateSqlite(path,sidecars);
      raw.prepare('INSERT OR IGNORE INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES(?,?,0)').run(identity.tenant,identity.authority);
      const guard=raw.prepare('SELECT authority_id FROM collaboration_tenant_guard WHERE tenant_id=?').get(identity.tenant) as {authority_id:string};if(guard.authority_id!==identity.authority)throw new HostError('RESTORE_QUARANTINED');
      const scope:TxScope={tenant:identity.tenant,actor:'personal-installation',device:null,service:true,recoveryAuthorization:true,requestId:randomUUID(),observedAt:Date.now()};
      await database.transact(scope,{reads:[{name:'tenant',table:'tenants',where:{id:identity.tenant}},{name:'member',table:'memberships',where:{id:identity.actor}},{name:'device',table:'devices',where:{id:identity.device}}],apply:rows=>{
        const tenant=rows.get('tenant')![0],member=rows.get('member')![0],device=rows.get('device')![0];
        if(tenant){if(tenant.authority_id!==identity.authority||member?.user_id!==identity.actor||device?.user_id!==identity.actor)throw new HostError('RESTORE_QUARANTINED');return{result:null,writes:[]};}
        if(member||device)throw new HostError('RESTORE_QUARANTINED');
        const writes:Write[]=[],add=(table:Write['table'],id:string,value:Record<string,unknown>)=>writes.push({table,expectedRevision:null,value:{id,revision:'1',...value}});
        add('tenants',identity.tenant,{status:'active',authority_id:identity.authority,authority_epoch:'1',quarantined:true,installation_id:identity.id});
        add('memberships',identity.actor,{user_id:identity.actor,status:'active',role:'owner'});
        add('devices',identity.device,{user_id:identity.actor,credential_generation:'1',revoked_at:null,bootstrap_token_digest:null,bootstrap_expires_at:0});
        add('spaces','default',{owner_id:identity.actor,members:[identity.actor]});
        for(const [id,kind,space]of [['actor-budget',null,null],['scope:tenant','tenant',null],['scope:space:default','space','default']])add('budgets',id!,{owner_id:identity.actor,root_id:null,...(kind?{scope_kind:kind,space_id:space}:{}),max_calls:'0',max_cost_micros:'0',calls_reserved:'0',calls_settled:'0',cost_reserved_micros:'0',cost_settled_micros:'0'});
        add('vaults','private:'+identity.actor,{owner_id:identity.actor,authority_id:identity.authority,generation:'1',locked:false});
        return{result:null,writes};
      }});
      // Export only a public key; no model credentials or another product's DB.
      const publicPath=join(home,'ticket.pub'),publicKey=createPublicKey(signing).export({format:'pem',type:'spki'}).toString();if(existsSync(publicPath)){if(readPrivateFileSync(publicPath)!==publicKey)throw new HostError('RESTORE_QUARANTINED');}else writePrivateFileExclusive(publicPath,publicKey);
      const runtime=new PersonalExecutionRuntime(home,identity,database,keys,lifecycle,writer,personal,personalDb,dispatch,ownerFingerprint,signing,data);
      createdRuntime=runtime;
      // Install the restriction before a retained Host listener can accept any
      // request. A bounded window never starts ordinary schedule reconciliation.
      if(boundedWindow)runtime.installBoundedOwnerTest(boundedWindow);
      await runtime.hosts.restore();if(!boundedWindow)runtime.schedules.start();return runtime;
    }catch(error){const failures:unknown[]=[error];if(createdRuntime){try{await createdRuntime.close();}catch(cleanup){failures.push(cleanup);}}else{keys.close();try{raw?.close();}catch(cleanup){failures.push(cleanup);}if(!raw?.open){try{writer?.close();lifecycle.close();}catch(cleanup){failures.push(cleanup);}}}if(failures.length>1)throw new AggregateError(failures,'Personal execution initialization failed',{cause:error});throw error;}
  }
  private scope():TxScope{return{tenant:this.identity.tenant,actor:'personal-setup',device:null,service:true,observedAt:Date.now(),requestId:randomUUID()};}
  private run<T>(action:()=>Promise<T>):Promise<T>{if(this.disposed)return Promise.reject(new HostError('AUTH_REVOKED'));const promise=Promise.resolve().then(action);this.pending.add(promise);void promise.then(()=>this.pending.delete(promise),()=>this.pending.delete(promise));return promise;}
  private ownerFence(){const original=this.ownerFingerprint();return()=>{if(this.disposed||this.ownerFingerprint()!==original)throw new HostError('AUTH_REVOKED');};}
  status(){return this.run(async()=>{const recovery=await this.recovery.status(),identityLink=this.personal.status().state==='unlocked'?this.identities.describe({tenant:this.identity.tenant,actor:this.identity.actor,device:this.identity.device}):{state:'unlinked' as const,revision:0};return this.database.transact(this.scope(),{readOnly:true,reads:[{name:'identities',table:'identities',where:{user_id:this.identity.actor}}],apply:rows=>({result:{...(this.boundedOwnerTest?{testMode:this.boundedOwnerTest.publicStatus()}:{}),installed:true as const,engine:'sqlite' as const,origin:this.identity.origin,tenantId:this.identity.tenant,actorId:this.identity.actor,deviceId:this.identity.device,strongAuthenticationRegistered:rows.get('identities')!.some(i=>i.active===true),recoveryState:recovery.state,recovery,identityLink,executionAuthorized:false as const},writes:[]})});});}
  registrationOptions(expected:PersonalWriteBoundary){expected=structuredClone(expected);const owner=this.ownerFence();return this.run(async()=>{
    owner();
    this.personal.withObservedTime(()=>this.personalDb.transaction(()=>this.personal.assertOwnerWriteBoundary(expected)).immediate());
    const token=randomBytes(32).toString('base64url');
    await this.database.transact(this.scope(),{reads:[{name:'identities',table:'identities',where:{user_id:this.identity.actor}},{name:'device',table:'devices',where:{id:this.identity.device}}],apply:(rows,time)=>{owner();if(rows.get('identities')!.length)throw new HostError('AUTH_REVOKED');const device=rows.get('device')![0];if(!device||device.revoked_at!==null)throw new HostError('AUTH_REVOKED');return{result:null,writes:[{table:'devices',expectedRevision:device.revision,value:{...device,revision:String(BigInt(device.revision)+1n),bootstrap_token_digest:hash(token),bootstrap_expires_at:time+60000}}]};}});
    owner();const result=await this.sessions.registrationOptions(this.identity.tenant,this.identity.device,token);owner();return result;
  });}
  registrationFinish(expected:PersonalWriteBoundary,id:string,response:RegistrationResponseJSON){expected=structuredClone(expected);response=structuredClone(response);const owner=this.ownerFence();return this.run(()=>{owner();return this.sessions.registrationFinish(this.identity.tenant,id,response,()=>{owner();this.personal.withObservedTime(()=>this.personalDb.transaction(()=>this.personal.assertOwnerWriteBoundary(expected)).immediate());});});}
  loginOptions(){return this.run(()=>this.sessions.loginOptions(this.identity.tenant,this.identity.device));}
  loginFinish(id:string,response:AuthenticationResponseJSON){return this.run(()=>this.sessions.loginFinish(this.identity.tenant,id,response));}
  setupSession(bearer:string){return this.run(()=>this.sessions.authenticateSetup(this.identity.tenant,bearer));}
  private async setup(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,owner:()=>void){owner();const session=await this.sessions.authenticateSetup(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);this.personal.withObservedTime(()=>this.personalDb.transaction(()=>this.personal.assertOwnerWriteBoundary(expected)).immediate());return session;}
  recoveryRequest(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary){expected=structuredClone(expected);const owner=this.ownerFence();return this.run(async()=>{await this.setup(bearer,csrf,origin,expected,owner);const result=await this.recovery.request();owner();return result;});}
  recoveryConnect(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,bundle:unknown,authorityFingerprint:string){expected=structuredClone(expected);bundle=structuredClone(bundle);const owner=this.ownerFence();return this.run(async()=>{await this.setup(bearer,csrf,origin,expected,owner);await this.recovery.connect(bundle,authorityFingerprint,async()=>{await this.setup(bearer,csrf,origin,expected,owner);});owner();return{configured:true as const};});}
  logout(bearer:string,csrf:string,origin:string){return this.run(async()=>{const session=await this.sessions.authenticateLogout(this.identity.tenant,bearer);this.sessions.csrf(session,csrf,origin);await this.sessions.logout(session);return{authenticated:false as const};});}
  rotate(bearer:string,csrf:string,origin:string){return this.run(async()=>{const session=await this.sessions.authenticateSetup(this.identity.tenant,bearer);this.sessions.csrf(session,csrf,origin);return this.sessions.rotate(session,bearer);});}
  link(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,confirmed:{tenantId:string;actorId:string;deviceId:string;expectedRevision:number}){expected=structuredClone(expected);confirmed=structuredClone(confirmed);const owner=this.ownerFence();return this.run(async()=>{owner();const session=await this.sessions.authenticate(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);return this.identities.link(session,expected,confirmed);});}
  private activateHosts(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,network:PersonalHostNetwork|undefined,resume:boolean){expected=structuredClone(expected);network=network?structuredClone(network):undefined;const owner=this.ownerFence();return this.run(async()=>{
    owner();const session=await this.sessions.authenticate(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);
    const actor=await this.identities.actor(session,expected,randomUUID());
    const authorize=async()=>{owner();await this.identities.assert(actor,true);owner();},commit=(complete:()=>PersonalHostIdentity)=>this.ownerDatabase(actor,owner).transact(actor.scope,{reads:[],apply:()=>({result:complete(),writes:[]})});
    return resume?this.hosts.resumeConfigured(authorize,commit):this.hosts.start(network,authorize,commit);
  });}
  startHosts(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,network:PersonalHostNetwork){return this.activateHosts(bearer,csrf,origin,expected,network,false);}
  resumeHosts(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary){return this.activateHosts(bearer,csrf,origin,expected,undefined,true);}
  hostStatus(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary){expected=structuredClone(expected);const owner=this.ownerFence();return this.run(async()=>{
    await this.setup(bearer,csrf,origin,expected,owner);owner();
    return{...this.hosts.status(),addresses:[...new Set(Object.values(networkInterfaces()).flat().flatMap(row=>row?[row.address]:[]))].sort()};
  });}
  hostBootstrap(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary){expected=structuredClone(expected);const owner=this.ownerFence();return this.run(async()=>{
    owner();const session=await this.sessions.authenticate(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);
    const actor=await this.identities.actor(session,expected,randomUUID());await this.identities.assert(actor,true);owner();const hosts=this.hosts.current();
    // Signing happens synchronously inside the same final identity fence as
    // Host setup mutations, including the current Original authority epoch.
    return this.ownerDatabase(actor,owner).transact(actor.scope,{reads:[{name:'bootstrap_tenant',table:'tenants',where:{id:actor.scope.tenant}}],apply:rows=>{
      const tenant=rows.get('bootstrap_tenant')![0]!;
      return{result:hosts.bootstrap({tenantId:actor.scope.tenant,actorId:actor.scope.actor,deviceId:actor.scope.device!,authorityId:String(tenant.authority_id),authorityEpoch:String(tenant.authority_epoch)}),writes:[]};
    }});
  });}
  private ownerDatabase(actor:IntegrationActor,owner:()=>void){
    const original=this.identities.ownerCommitFence(actor);
    return personalOwnerExecutionDatabase(this.database,actor,{...original,assertCurrent:()=>{owner();original.assertCurrent();}});
  }
  hostCertificateRecover(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,input:unknown){expected=structuredClone(expected);input=structuredClone(input);const owner=this.ownerFence();return this.run(async()=>{
    owner();const session=await this.sessions.authenticate(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);
    const actor=await this.identities.actor(session,expected,randomUUID());await this.identities.assert(actor,true);owner();
    const result=await this.hosts.current().enrollment.recoverCertificate(input,this.ownerDatabase(actor,owner),actor.scope);
    return{node_id:result.node_id};
  });}
  hostPairingApprove(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,input:{userCode:string;keyThumbprint:string;capacity:ResourceVector}){expected=structuredClone(expected);input=structuredClone(input);const owner=this.ownerFence();return this.run(async()=>{
    owner();const session=await this.sessions.authenticate(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);
    const actor=await this.identities.actor(session,expected,randomUUID());await this.identities.assert(actor,true);owner();this.hosts.current();
    return new HostDirectory(this.ownerDatabase(actor,owner)).approvePairing(actor.scope,input.userCode,input.keyThumbprint,input.capacity,actor.strongAuthAt);
  });}
  hostManage(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary,nodeId:string,operation:'drain'|'resume'|'revoke',expectedRevision:string){expected=structuredClone(expected);identifier(nodeId);decimal(expectedRevision);const owner=this.ownerFence();return this.run(async()=>{
    if(!['drain','resume','revoke'].includes(operation))throw new HostError('INVALID_REQUEST');
    owner();const session=await this.sessions.authenticate(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);
    const actor=await this.identities.actor(session,expected,randomUUID());await this.identities.assert(actor,true);owner();
    const directory=new HostDirectory(this.ownerDatabase(actor,owner));if(operation==='revoke')await directory.revoke(actor.scope,nodeId,expectedRevision);else await directory.manage(actor.scope,nodeId,operation,expectedRevision);
    return{nodeId,operation,recorded:true as const};
  });}
  hostList(bearer:string,csrf:string,origin:string,expected:PersonalWriteBoundary){expected=structuredClone(expected);const owner=this.ownerFence();return this.run(async()=>{
    owner();const session=await this.sessions.authenticate(this.identity.tenant,bearer);owner();this.sessions.csrf(session,csrf,origin);
    const actor=await this.identities.actor(session,expected,randomUUID()),database=this.ownerDatabase(actor,owner);
    return database.transact(actor.scope,{readOnly:true,reads:[{name:'nodes',table:'nodes',where:{owner_id:actor.scope.actor}},{name:'pairings',table:'pairings'}],apply:(rows,time)=>({result:{observedAt:time,nodes:rows.get('nodes')!.map(node=>({nodeId:node.id,revision:node.revision,os:String(node.os??'unknown'),arch:String(node.arch??'unknown'),keyThumbprint:String(node.enrollment_key),state:hostState(node,time),lastSeenAt:Number(node.last_seen_at),connectionEpoch:String(node.connection_epoch)})),pending:rows.get('pairings')!.filter(row=>row.state==='pending'&&Number(row.expires_at)>time).map(row=>({pairingId:row.id,keyThumbprint:String(row.key_thumbprint),os:String(row.os),arch:String(row.arch),expiresAt:Number(row.expires_at)}))},writes:[]})});
  });}
  async close(){return this.closing??=(async()=>{this.disposed=true;await this.boundedOwnerTest?.close();await this.schedules.close();await Promise.allSettled([...this.pending]);await this.hosts.close();this.recovery.close();this.keys.close();await this.database.close();this.writer.close();this.lifecycle.close();})();}
}
