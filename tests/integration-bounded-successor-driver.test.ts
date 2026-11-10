import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {prepareHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {PersonalBoundedOwnerTestDriver} from '../apps/gateway/src/gateway/personal-bounded-owner-test-driver.js';
import {successorFixture} from './integration-bounded-successor-fixture.js';

it('the actual driver renews the latest active bounded connection and submits only the fixed successor operation',async()=>{
  const f=await successorFixture(),before=f.ciphertextSnapshot();
  // Native public files and the Host hello are synthetic. Pairing, Original
  // permissions, recovery metadata, driver and Execution transactions are real.
  const driver=new PersonalBoundedOwnerTestDriver({personal:f.vault,authority:f.authority,pairings:f.setups,completion:f.completion,identities:f.identities,commands:f.application.commands,assertRuntime:()=>{},hostReady:(setup,bootId)=>f.ex.database.transact(f.actor.scope,{readOnly:true,reads:[{name:'node',table:'nodes',where:{id:setup.host.hostId}}],apply:rows=>{const node=rows.get('node')![0]!,transport=node.integration_transport as {bootId?:string};return{result:node.boot_id===bootId&&transport.bootId===bootId,writes:[]};}}),publicSetup:v=>prepareHostIntegrationPairingFile(v.proposal!,{connectionId:v.scope.connectionId,checkoutId:v.selection.checkoutId,profileId:v.profileId,spaceId:v.selection.spaceId,connectorRevision:v.selection.connectorRevision,nodeGeneration:v.host.nodeGeneration,resourceFence:v.host.resourceFence,authorityId:v.host.authorityId},'fixture-gateway',f.ex.signing.privateKey)});
  const until=async<T>(read:()=>T|null)=>{const deadline=performance.now()+15000;for(;;){if(driver.status().error)throw Error(JSON.stringify(driver.status()));const v=read();if(v!==null)return v;if(performance.now()>=deadline)throw Error('PUBLIC driver fixture timed out');await new Promise(resolve=>setTimeout(resolve,50));}};
  try{
    const exchange=driver.exchange;exchange.writePublic('predecessor-invite',f.previousFile.invite);driver.start();
    await until(()=>existsSync(join(exchange.directory,'owner-ready.request.json'))?true:null);
    exchange.writePublic('native-context',{connectionId:f.permit.connectionId,previousApprovalDigest:integrationDigest(f.previousFile.approval),previousInviteId:f.previous.id,previousGrantRef:f.previous.grantId,publicManifest:JSON.stringify(f.previous.input.manifest),expiresAt:f.now()+600000});
    const owner=await until(()=>exchange.readPublic('owner-renewal-public')) as {proposal:{body:{inviteId:string}}},setup=await f.setups.get(f.actor,owner.proposal.body.inviteId);
    expect(setup.successorOf?.permitId).toBe(f.permit.permitId);expect(setup.recoveryOf).toBeUndefined();
    exchange.writePublic('host-renewal-approval',f.signed(setup));await until(()=>exchange.readPublic('owner-probe-ready'));await f.record(setup);
    exchange.writePublic('host-probe-result',{format:'anyvia.owner-test-host-probe/1',setupId:setup.id,connectionId:setup.scope.connectionId,manifestDigest:integrationDigest({selection:setup.selection,manifest:setup.input.manifest})});await until(()=>exchange.readPublic('owner-state-renewal-active'));
    exchange.writePublic('host-run-ready',{format:'anyvia.owner-test-host-running/1',connectionId:setup.scope.connectionId,inviteId:setup.id,configSha256:'0'.repeat(64),bootId:'PUBLIC-domain-fixture-boot'});
    const submitted=await until(()=>exchange.readPublic('owner-sole-task-submitted')) as {operationId:string};expect(submitted.operationId).toBe(f.permit.operationId);
    expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:2});
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    expect(f.ciphertextSnapshot()).toEqual(before);expect(driver.status().error).toBeNull();
    expect(existsSync(join(exchange.directory,'host-predecessor-disposition.json'))).toBe(false);
  }finally{await driver.close();await f.cleanup();}
});
