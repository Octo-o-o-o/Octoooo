import {randomUUID} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {prepareHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {validOwnerHttpContract} from '@anyvia/contracts/owner';
import {PersonalBoundedOwnerTestDriver} from '../apps/gateway/src/gateway/personal-bounded-owner-test-driver.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {boundedOwnerTestFixture} from './integration-bounded-owner-test-fixture.js';
import {approvedIncompleteFixture} from './integration-approved-incomplete-renewal-fixture.js';

function driverFor(f:Pick<Awaited<ReturnType<typeof boundedOwnerTestFixture>>,'vault'|'authority'|'setups'|'completion'|'identities'|'application'|'ex'|'actor'>){return new PersonalBoundedOwnerTestDriver({personal:f.vault,authority:f.authority,pairings:f.setups,completion:f.completion(),identities:f.identities,commands:f.application.commands,assertRuntime:()=>{},hostReady:(setup,bootId)=>f.ex.database.transact(f.actor.scope,{readOnly:true,reads:[{name:'node',table:'nodes',where:{id:setup.host.hostId}}],apply:rows=>{const node=rows.get('node')![0]!,transport=node.integration_transport as {bootId?:string};return{result:node.boot_id===bootId&&transport.bootId===bootId,writes:[]};}}),publicSetup:v=>prepareHostIntegrationPairingFile(v.proposal!,{connectionId:v.scope.connectionId,checkoutId:v.selection.checkoutId,profileId:v.profileId,spaceId:v.selection.spaceId,connectorRevision:v.selection.connectorRevision,nodeGeneration:v.host.nodeGeneration,resourceFence:v.host.resourceFence,authorityId:v.host.authorityId},'fixture-gateway',f.ex.signing.privateKey)});}
async function eventually<T>(read:()=>T|null){const deadline=performance.now()+10000;for(;;){const value=read();if(value!==null)return value;if(performance.now()>deadline)throw Error('isolated public exchange timed out');await new Promise(resolve=>setTimeout(resolve,50));}}

it.each(['probe_requested','approval_requested']as const)('uses retained %s C only as history, then fresh parent C context and one new D Task through submit, offer and original query',async phase=>{
  const f=await approvedIncompleteFixture({phase}),driver=driverFor(f);try{
    const actor=await f.activate(),exchange=driver.exchange,old=f.parent.scope.boundedTestAuthorization!;exchange.writePublic('predecessor-invite',f.predecessorFile.invite);exchange.writePublic('native-retained-approval',{format:'anyvia.native-retained-renewal/1',approval:f.parent.completion!.file.approval,approvalDigest:f.spec.boundedTestAuthorization.previousApprovalDigest,historicalOnly:true,previousWindowId:old.windowId,previousWindowSha256:old.windowSha256});driver.start();
    const checked=<T>(read:()=>T|null)=>eventually(()=>{if(driver.status().error)throw Error(JSON.stringify(driver.status()));return read();});
    await checked(()=>existsSync(join(exchange.directory,'owner-ready.request.json'))?true:null);exchange.writePublic('native-context',f.request().context);
    const owner=await checked(()=>exchange.readPublic('owner-renewal-public'))as {proposal:{body:{inviteId:string}}},d=await f.setups.get(actor,owner.proposal.body.inviteId);expect(d.approvedIncompleteOf?.setupId).toBe(f.parent.id);expect(f.application.intents.connectionMetadata(d.scope.connectionId).originalScopeRef).toBe(f.anchor.grantId);
    exchange.writePublic('host-renewal-approval',f.signed(d));await checked(()=>exchange.readPublic('owner-probe-ready'));await f.record(d);exchange.writePublic('host-probe-result',{format:'anyvia.owner-test-host-probe/1',setupId:d.id,connectionId:d.scope.connectionId,manifestDigest:integrationDigest({selection:d.selection,manifest:d.input.manifest})});await checked(()=>exchange.readPublic('owner-state-renewal-active'));
    const{session:_session,...scope}=actor.scope;void _session;const hostScope={...scope,actor:f.refs.nodeId,device:null,service:true};await new HostDirectory(f.ex.database).heartbeat(hostScope,f.refs.nodeId,'1');await f.directory.hello(hostScope,f.directoryIdentity,{protocol:'anyvia.host/2',encoding:'anyvia-json/1',connectionEpoch:'1',stream:{id:'PUBLIC-approved-incomplete-stream',epoch:'1',sequence:'0'},effectId:'PUBLIC-approved-incomplete-hello',ticket:null,kind:'hello',body:{tenantId:actor.scope.tenant,hostId:f.refs.nodeId,bootId:'PUBLIC-domain-fixture-boot',contractVersion:d.input.manifest.contractVersion,schemaDigest:d.input.manifest.schemaDigest,manifestDigest:integrationDigest('manifest-a'),protocols:['anyvia.host/1','anyvia.host/2']}});
    exchange.writePublic('host-run-ready',{format:'anyvia.owner-test-host-running/1',connectionId:d.scope.connectionId,inviteId:d.id,configSha256:'0'.repeat(64),bootId:'PUBLIC-domain-fixture-boot'});
    const submitted=await checked(()=>exchange.readPublic('owner-sole-task-submitted'))as {operationId:string},delegated=await f.identities.delegatedActor(d.grantId!,'PUBLIC-approved-incomplete-query');await f.application.commands.operation(delegated,d.scope.connectionId,submitted.operationId);expect(f.authority.status().claimedTaskOperationId).toBe(submitted.operationId);expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:1});expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});expect(driver.status().error).toBeNull();
  }finally{await driver.close();await f.cleanup();}
});

it('uses one fresh context, one renewal and one Original Task across the fixed file steps without manufacturing a human session',async()=>{
  const f=await boundedOwnerTestFixture(),driver=driverFor(f);try{
    const exchange=driver.exchange;exchange.writePublic('predecessor-invite',f.predecessorFile.invite);exchange.writePublic('host-predecessor-disposition',f.fence);
    const retained=f.setups.boundedTestOriginalConnection(f.anchor.scope.connectionId,f.spec.boundedTestAuthorization.previousApprovalDigest,f.predecessorFile.invite.inviteId);expect(retained.anchor).toEqual(f.anchor);
    await f.identities.boundedTestActor(retained.anchor,f.approved.approval,f.predecessorFile.invite);driver.start();
    await eventually(()=>{if(driver.status().error)throw Error(JSON.stringify(driver.status()));return existsSync(join(exchange.directory,'owner-ready.request.json'))?true:null;});
    const request=JSON.parse(readFileSync(join(exchange.directory,'owner-ready.request.json'),'utf8'));expect(request).toEqual({format:'anyvia.native-test-step/1',windowId:f.spec.windowId,windowSha256:f.sha,step:'export_context'});
    exchange.writePublic('native-context',{...f.request().context,previousApprovalDigest:f.spec.boundedTestAuthorization.previousApprovalDigest});
    const owner=await eventually(()=>exchange.readPublic('owner-renewal-public'))as {proposal:{body:{inviteId:string}}},setup=await f.setups.get(f.actor,owner.proposal.body.inviteId);expect(setup.scope.boundedTestAuthorization).toEqual(f.authority.reference);
    exchange.writePublic('host-renewal-approval',f.signed(setup));await eventually(()=>exchange.readPublic('owner-probe-ready'));await f.record(setup);
    exchange.writePublic('host-probe-result',{format:'anyvia.owner-test-host-probe/1',setupId:setup.id,connectionId:setup.scope.connectionId,manifestDigest:integrationDigest({selection:setup.selection,manifest:setup.input.manifest})});await eventually(()=>exchange.readPublic('owner-state-renewal-active'));
    const{session:_session,...scope}=f.actor.scope;void _session;const hostScope={...scope,actor:f.refs.nodeId,device:null,service:true};await new HostDirectory(f.ex.database).heartbeat(hostScope,f.refs.nodeId,'1');await f.directory.hello(hostScope,f.directoryIdentity,{protocol:'anyvia.host/2',encoding:'anyvia-json/1',connectionEpoch:'1',stream:{id:'PUBLIC-bounded-driver-stream',epoch:'1',sequence:'0'},effectId:'PUBLIC-bounded-driver-hello',ticket:null,kind:'hello',body:{tenantId:f.actor.scope.tenant,hostId:f.refs.nodeId,bootId:'PUBLIC-domain-fixture-boot',contractVersion:setup.input.manifest.contractVersion,schemaDigest:setup.input.manifest.schemaDigest,manifestDigest:integrationDigest('manifest-a'),protocols:['anyvia.host/1','anyvia.host/2']}});
    exchange.writePublic('host-run-ready',{format:'anyvia.owner-test-host-running/1',connectionId:setup.scope.connectionId,inviteId:setup.id,configSha256:'0'.repeat(64),bootId:'PUBLIC-domain-fixture-boot'});
    const submitted=await eventually(()=>exchange.readPublic('owner-sole-task-submitted'))as {operationId:string};expect(f.authority.status().claimedTaskOperationId).toBe(submitted.operationId);expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:1});expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});expect(driver.status().error).toBeNull();
    // No Host worker/Native/provider exists in this isolated fixture. The
    // command stays pending until an explicit ordinary stop; no model claim.
  }finally{await driver.close();await f.cleanup();}
});

it('the ordinary Owner stop preserves authentication and checks the exact window and Original boundary without issuing an execution grant',async()=>{
  const f=await boundedOwnerTestFixture(),driver=driverFor(f);try{
    const before=f.grantCount().n,sessions=f.ex.raw.prepare('SELECT * FROM collaboration_auth_sessions ORDER BY id').all(),stop=Reflect.get(PersonalExecutionRuntime.prototype,'stopBoundedOwnerTest')as (...args:unknown[])=>Promise<unknown>,runtime={boundedOwnerTest:driver,personal:f.vault,personalDb:f.db,ownerFence:()=>()=>{},run:async(action:()=>Promise<unknown>)=>action()};
    await expect(Reflect.apply(stop,runtime,[f.actor.ownerBoundary,randomUUID()])).rejects.toThrow('TARGET_CHANGED');await expect(Reflect.apply(stop,runtime,[{...f.actor.ownerBoundary,restrictionSequence:f.actor.ownerBoundary.restrictionSequence+1},f.spec.windowId])).rejects.toThrow();expect(driver.publicStatus().active).toBe(true);
    const result=await Reflect.apply(stop,runtime,[f.actor.ownerBoundary,f.spec.windowId]);expect(result).toEqual({kind:'bounded_owner_test_stopped',windowId:f.spec.windowId,executionAuthorized:false});expect(validOwnerHttpContract('personal-execution',result)).toBe(true);expect(driver.publicStatus().active).toBe(false);expect(f.grantCount().n).toBe(before);expect(f.ex.raw.prepare('SELECT * FROM collaboration_auth_sessions ORDER BY id').all()).toEqual(sessions);expect(existsSync(join(driver.exchange.directory,'owner-stop.request.json'))).toBe(true);
    const again=await Reflect.apply(stop,runtime,[f.actor.ownerBoundary,f.spec.windowId]);expect(again).toEqual(result);
  }finally{await driver.close();await f.cleanup();}
});
