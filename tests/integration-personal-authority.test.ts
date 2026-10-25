// Explicit synthetic identity port for component tests; this synchronous
// fixture check is not real Owner/Execution authentication or joint proof.
import { it, expect,vi } from 'vitest';
import Database from 'better-sqlite3';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PersonalVault } from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import { PersonalDispatch } from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import { PersonalIntegrationIntents } from '../apps/gateway/src/adapters/sqlite/personal-integration.js';
import { PersonalIntegrationPermissions } from '../apps/gateway/src/adapters/sqlite/personal-integration-permissions.js';
import type { PersonalIntegrationScope } from '../apps/gateway/src/modules/shared/personal-integration-scope.js';
import type { IntegrationActor, IntegrationConnectionReference, IntegrationDraft,IntegrationIntentRecord } from '../apps/gateway/src/modules/personal/ports/integration.js';
import { integrationDigest, integrationKeyFingerprint, signIntegrationPairingApproval, signIntegrationPairingInvite,integrationBindingDigest,signHost2Ticket } from '../protocol/src/integration-digest.js';
import { decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION, type IntegrationWorkspace,type IntegrationReceipt } from '../protocol/src/integration.js';
import {HostError} from '@anyvia/contracts/host';
import {IntegrationCommands} from '../apps/gateway/src/modules/personal/application/integration-commands.js';
import {IntegrationExecutionTransactions} from '../apps/gateway/src/modules/execution/application/integration-transactions.js';
import {ScopedPayloadEncryption} from '../apps/gateway/src/adapters/scoped-vault.js';
import {executionFixture} from './multi-device-fixture.js';
const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));

it('binds real pairing proofs to the original Personal grant and shares original quota across commands and unknown outcomes',async()=>{
  const now=Date.now(),db=new Database(':memory:'),vault=new PersonalVault(db,()=>now);await vault.initialize('PUBLIC integration authority fixture');
  const status=vault.status(),expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
  const actor:IntegrationActor={scope:{tenant:'tenant-a',actor:'alice',device:'device-a',requestId:'request-a',observedAt:now,service:false},strongAuthAt:now,ownerBoundary:expected};
  const gateway=generateKeyPairSync('ed25519'),host=generateKeyPairSync('ed25519'),native=generateKeyPairSync('ed25519'),pem=(key:typeof host.publicKey)=>key.export({format:'pem',type:'spki'}).toString();
  const target:IntegrationWorkspace={id:'native-workspace',canonicalIdentity:integrationDigest('actual canonical workspace fixture'),agentId:'native-agent',accountId:'test-account',modelId:'deepseek-fixture'};
  const dispatch=new PersonalDispatch(db,vault,()=>now),permission=new PersonalIntegrationPermissions(vault,dispatch,{assertCurrent:()=>{},assert:async()=>{}},new Map([['gateway-a',gateway.publicKey]]),{grant:()=>({recordIds:[],purpose:'user-request'})},()=>now),intents=new PersonalIntegrationIntents(db,vault,dispatch,permission,()=>now);
  const scope:PersonalIntegrationScope={format:'anyvia.personal.integration-scope/1',tenantId:'tenant-a',actorId:'alice',deviceId:'device-a',deviceGeneration:'1',hostId:'host-a',hostPublicKey:pem(host.publicKey),hostFingerprint:integrationKeyFingerprint(host.publicKey),instanceId:'native-instance',instancePublicKey:pem(native.publicKey),instanceFingerprint:integrationKeyFingerprint(native.publicKey),connectionId:'connection-a',connectionEpoch:'1',authorityEpoch:'1',personalSpaceId:'unified',executionSpaceId:'default',operations:['task.create','task.get'],workspaces:[target],namespaces:[],receivers:['native-engine'],purposes:['user-request'],expected,activatedStrongAuthAt:now,independentWorkExpiresAt:now+3600000};
  try{
    const grant=await permission.createScope(actor,scope,{maxCalls:2,maxCostMicros:300});
    const invite=signIntegrationPairingInvite({format:'anyvia.integration.pairing/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:f.schemaDigest,fixturesDigest:f.capabilities.fixturesDigest,inviteId:'invite-a',connectionId:scope.connectionId,connectionEpoch:'1',tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,hostPublicKey:scope.hostPublicKey,hostFingerprint:scope.hostFingerprint,gatewayIssuers:[{kid:'gateway-a',publicKey:pem(gateway.publicKey),fingerprint:integrationKeyFingerprint(gateway.publicKey)}],grantRef:grant.id,authorityEpoch:'1',octodeskInstanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,workspaces:[target],namespaces:[],operations:scope.operations,receivers:scope.receivers,purposes:scope.purposes,maxGrantExpiresAt:grant.expiresAt,expiresAt:now+60000,nonce:'single-invite-nonce',strongAuthRef:actor.scope.requestId},gateway.privateKey,host.privateKey);
    const approval=signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:f.schemaDigest,fixturesDigest:f.capabilities.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:scope.connectionId,connectionEpoch:'1',tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,octodeskInstanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,hostFingerprint:scope.hostFingerprint,credentialId:'connection-a',publicKey:pem(native.publicKey),grantRef:grant.id,grantExpiresAt:grant.expiresAt,approvedAt:now,operations:scope.operations,workspaces:[target],namespaces:[],receivers:scope.receivers,purposes:scope.purposes},native.privateKey);
    const connection:IntegrationConnectionReference={connectionId:scope.connectionId,connectionEpoch:'1',tenantId:scope.tenantId,actorId:scope.actorId,deviceId:scope.deviceId,hostId:scope.hostId,instanceId:scope.instanceId,authorityEpoch:'1',personalSpaceId:'unified',approval,manifest:{...f.capabilities,instanceId:scope.instanceId,instanceFingerprint:scope.instanceFingerprint,workspaces:[target],capabilities:{...f.capabilities.capabilities,execute:['task.create'],observe:['task.get']}},execution:{nodeId:scope.hostId,instanceId:scope.instanceId,checkoutId:'native-checkout',profileId:'original-profile',spaceId:'default'},state:'active',originalScopeRef:grant.id};
    expect(()=>intents.register(actor,{...connection,approval:{...approval,hostFingerprint:scope.instanceFingerprint}},invite)).toThrow();
    intents.register(actor,connection,invite);intents.register(actor,connection,invite);
    const base=f.requests.find((r:{operation:string})=>r.operation==='task.create').payload;
    const draft=(id:string):IntegrationDraft=>({operationId:id,connectionId:scope.connectionId,workspaceId:target.id,operation:'task.create',objectId:null,expectedRevision:null,payload:{...base,target,budget:{...base.budget,maxCostMicros:'100'}},deadline:now+60000});
    let writes=0;const admitted:IntegrationIntentRecord[]=[];
    for(const id of ['one','two']){const record=intents.stage(actor,draft(id));admitted.push(record);expect(intents.stage(actor,{...draft(id),deadline:now+59000}).command).toEqual(record.command);expect(intents.inspect(actor,scope.connectionId,id)!.command).toEqual(record.command);expect(intents.beginExecution(actor,record.key)).toBe(true);expect(intents.beginExecution(actor,record.key)).toBe(false);const offer={dispatchId:record.key,effectId:'effect-'+id,signedTicket:'test-ticket-unused-by-personal',command:decodeIntegrationCommand(record.command)};intents.beforeOffer(offer);intents.withFinalDelivery(offer,()=>{writes++;});}
    const otherDelegation={...actor,originalScopeGrantId:'different-original-scope'};expect(()=>intents.stage(otherDelegation,draft('cross-scope'))).toThrow('AUTH_REVOKED');expect(()=>intents.inspect(otherDelegation,scope.connectionId,'one')).toThrow('AUTH_REVOKED');
    expect(writes).toBe(2);expect(dispatch.inspectBudget(grant.id)).toMatchObject({callsReserved:2,costReservedMicros:200,costSettledMicros:0});
    const third=intents.stage(actor,draft('three'));expect(()=>intents.beforeOffer({dispatchId:third.key,effectId:'effect-three',signedTicket:'unused',command:decodeIntegrationCommand(third.command)})).toThrow('共享额度不足');
    const missing=await executionFixture();try{
      const execution=new IntegrationExecutionTransactions(missing.database,new ScopedPayloadEncryption(missing.keys),{digest:integrationDigest,binding:integrationBindingDigest,sign:t=>signHost2Ticket(t,'key-a',missing.signing.privateKey)}),enqueue=vi.spyOn(execution,'enqueue'),commands=new IntegrationCommands(intents,execution,{assertCurrent:()=>{},assert:async()=>{}});
      const attempted=intents.stage(actor,draft('attempted-before-crash'));expect(intents.beginExecution(actor,attempted.key)).toBe(true);
      await expect(commands.submit(actor,draft('attempted-before-crash'))).rejects.toThrow('DELIVERY_UNKNOWN');
      expect(await commands.submit(actor,draft('one'))).toEqual({operationId:'one',effectId:'effect-one',receipt:null});
      expect(enqueue).not.toHaveBeenCalled();expect(missing.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
      expect(intents.inspect(actor,scope.connectionId,'attempted-before-crash')?.state).toBe('execution_attempted');
    }finally{await missing.close();}
    dispatch.revokeOwnerGrant(grant.id,grant.revision,expected);
    expect(()=>intents.stage(actor,draft('revoked'))).toThrow('权限代次已变化');
    const next=vault.status(),freshActor={...actor,ownerBoundary:{nodeId:next.nodeId!,authorityEpoch:next.authorityEpoch,vaultGeneration:next.vaultGeneration,restrictionSequence:next.restrictionSequence}};
    expect(()=>intents.stage(freshActor,draft('revoked'))).toThrow('AUTH_REVOKED');
    // Revoked staged records cannot roll back the scan and hide an attempted
    // neighbour. Final admission remains strict; attempted rows only query.
    const batches=Array.from({length:3},()=>intents.pending(freshActor,scope.connectionId,100));
    expect(batches.every(batch=>batch.some(r=>r.command.operationId==='three')&&batch.some(r=>r.command.operationId==='attempted-before-crash'))).toBe(true);
    expect(db.prepare('SELECT last_rowid FROM personal_integration_outbox_cursors').get()).toBeTruthy();
    const recovery=await executionFixture();try{
      const execution=new IntegrationExecutionTransactions(recovery.database,new ScopedPayloadEncryption(recovery.keys),{digest:integrationDigest,binding:integrationBindingDigest,sign:t=>signHost2Ticket(t,'key-a',recovery.signing.privateKey)}),enqueue=vi.spyOn(execution,'enqueue'),queries=vi.spyOn(execution,'existing');
      const commands=new IntegrationCommands(intents,execution,{assertCurrent:()=>{},assert:async(_actor,mutation)=>{if(mutation)throw new HostError('AUTH_REVOKED');}});
      for(let i=0;i<3;i++)expect(await commands.outbox(freshActor,scope.connectionId)).toEqual({confirmedMappings:0,pending:2,failures:[{operationId:'three',code:'AUTH_REVOKED'},{operationId:'attempted-before-crash',code:'DELIVERY_UNKNOWN'}]});
      expect(queries).toHaveBeenCalledTimes(3);expect(queries.mock.calls.every(([,c])=>c.operationId==='attempted-before-crash')).toBe(true);expect(enqueue).not.toHaveBeenCalled();
      const finalCheck=new IntegrationCommands(intents,execution,{assertCurrent:()=>{},assert:async()=>{}});expect((await finalCheck.outbox(freshActor,scope.connectionId)).failures).toContainEqual({operationId:'three',code:'AUTH_REVOKED'});expect(enqueue).not.toHaveBeenCalled();
    }finally{await recovery.close();}
    expect(intents.stage(freshActor,{...draft('one'),deadline:now-1}).command).toEqual(admitted[0]!.command);
    expect(()=>intents.stage(freshActor,{...draft('one'),payload:{...base,target,budget:{...base.budget,maxCostMicros:'101'}}})).toThrow('IDEMPOTENCY_CONFLICT');
    expect(dispatch.inspectBudget(grant.id)).toMatchObject({callsReserved:2,costReservedMicros:200});
    const c=admitted[0]!.command;
    const receipt:IntegrationReceipt={...f.receipt,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,operationId:c.operationId,payloadDigest:c.payloadDigest,operation:c.operation,deliveryState:'unknown',executionState:null,result:null,receivedAt:now,revision:'1'};
    intents.recordReceipt(admitted[0]!.key,'effect-one',receipt);
    intents.recordReceipt(admitted[0]!.key,'effect-one',{...receipt,revision:'2',deliveryState:'accepted',executionState:'succeeded'});
    expect(dispatch.inspectBudget(grant.id)).toMatchObject({callsReserved:2,costReservedMicros:200,costSettledMicros:0});
    const final:IntegrationReceipt={...receipt,revision:'3',deliveryState:'accepted',executionState:'succeeded',result:{kind:'entity',entity:{entityType:'task',id:receipt.nativeIds.taskId!,revision:'3',nativeIds:receipt.nativeIds,updatedAt:now,state:'succeeded',progress:{phase:'done',completed:null,total:null,updatedAt:now,stale:false,summary:'Public fixture'},usage:{costState:'observed',tokens:'100',estimatedCostMicros:null,observedCostMicros:'20',billingFinal:true,evidenceDigest:integrationDigest('trusted billing fixture')},verificationState:'not_checked',continuationOf:null,contextId:'native-fixture-context',operationIds:[c.operationId],artifactRefs:[],approvalRefs:[],memoryPacketRefs:[],checkpoint:null,stopUnconfirmed:false}}};
    final.resultDigest=integrationDigest(final.result);final.operationUsage={costState:'observed',tokens:'100',estimatedCostMicros:null,observedCostMicros:'20',billingFinal:true,evidenceDigest:integrationDigest('original operation billing fixture')};
    intents.recordReceipt(admitted[0]!.key,'effect-one',final);intents.recordReceipt(admitted[0]!.key,'effect-one',final);
    const d=admitted[1]!.command;
    intents.recordReceipt(admitted[1]!.key,'effect-two',{...receipt,operationId:d.operationId,payloadDigest:d.payloadDigest,deliveryState:'rejected',executionState:null,revision:'1',operationUsage:{...final.operationUsage,observedCostMicros:'0',tokens:'0'}});
    expect(dispatch.inspectBudget(grant.id)).toEqual({callsReserved:0,callsSettled:1,costReservedMicros:0,costSettledMicros:20});
  }finally{vault.dispose();db.close();}
});
