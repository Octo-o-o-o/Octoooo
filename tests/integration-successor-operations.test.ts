import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {prepareHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {PersonalBoundedOwnerTestDriver} from '../apps/gateway/src/gateway/personal-bounded-owner-test-driver.js';
import {readBoundedOwnerSuccessor} from '../apps/gateway/src/adapters/sqlite/personal-bounded-owner-successor.js';
import {successorFixture} from './integration-bounded-successor-fixture.js';

async function preparationFixture(){
  const f=await successorFixture(undefined,{deferActivation:true});
  let hostAvailable=false;
  const driver=new PersonalBoundedOwnerTestDriver({
    personal:f.vault,authority:f.authority,pairings:f.setups,completion:f.completion,
    identities:f.identities,commands:f.application.commands,assertRuntime:()=>{},
    hostReady:async()=>hostAvailable,
    publicSetup:v=>prepareHostIntegrationPairingFile(v.proposal!,{
      connectionId:v.scope.connectionId,checkoutId:v.selection.checkoutId,profileId:v.profileId,
      spaceId:v.selection.spaceId,connectorRevision:v.selection.connectorRevision,
      nodeGeneration:v.host.nodeGeneration,resourceFence:v.host.resourceFence,authorityId:v.host.authorityId,
    },'fixture-gateway',f.ex.signing.privateKey),
  });
  const oldBytes=f.ciphertextSnapshot(),operations=()=>f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get();
  const successorRows=()=>f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id GLOB 'integration-owner-test-successor:*'").get();
  const until=async<T>(read:()=>T|null,allowFailure=false)=>{
    const end=performance.now()+15000;
    for(;;){
      if(!allowFailure&&driver.status().error)throw Error(JSON.stringify(driver.status()));
      const value=read();if(value!==null)return value;
      if(performance.now()>=end)throw Error('Public operations fixture timed out');
      await new Promise(resolve=>setTimeout(resolve,25));
    }
  };
  const settle=()=>new Promise(resolve=>setTimeout(resolve,550));
  const renewal=async()=>{
    await until(()=>existsSync(join(driver.exchange.directory,'owner-ready.request.json'))?true:null);
    const actor=await f.identities.boundedTestActor(f.previous,f.previousFile.approval,f.previousFile.invite);
    driver.exchange.writePublic('native-context',{connectionId:f.permit.connectionId,
      previousApprovalDigest:integrationDigest(f.previousFile.approval),previousInviteId:f.previous.id,
      previousGrantRef:f.previous.grantId,publicManifest:JSON.stringify(f.previous.input.manifest),expiresAt:f.now()+600000});
    const owner=await until(()=>driver.exchange.readPublic('owner-renewal-public')) as {proposal:{body:{inviteId:string}}};
    const setup=await f.setups.get(actor,owner.proposal.body.inviteId);
    driver.exchange.writePublic('host-renewal-approval',f.signed(setup));
    await until(()=>driver.exchange.readPublic('owner-probe-ready'));await f.record(setup);
    driver.exchange.writePublic('host-probe-result',{format:'anyvia.owner-test-host-probe/1',setupId:setup.id,
      connectionId:setup.scope.connectionId,manifestDigest:integrationDigest({selection:setup.selection,manifest:setup.input.manifest})});
    await until(()=>driver.exchange.readPublic('owner-state-renewal-active'));
    return setup;
  };
  const begin=()=>{driver.exchange.writePublic('predecessor-invite',f.previousFile.invite);driver.start();};
  const publishHost=(setup:Awaited<ReturnType<typeof renewal>>)=>driver.exchange.writePublic('host-run-ready',{
    format:'anyvia.owner-test-host-running/1',connectionId:setup.scope.connectionId,inviteId:setup.id,
    configSha256:'0'.repeat(64),bootId:'PUBLIC-domain-fixture-boot',
  });
  return{f,driver,oldBytes,operations,successorRows,until,settle,renewal,begin,publishHost,
    hostAvailable:()=>{hostAvailable=true;},close:async()=>{try{await driver.close();}finally{await f.cleanup();}}};
}

it('keeps the first successor declaration absent while the actual Original vault is locked',async()=>{
  const s=await preparationFixture();
  try{
    expect(s.successorRows()).toEqual({n:0});s.f.vault.lock();s.begin();await s.settle();
    expect(s.driver.status().state).toBe('waiting_for_ordinary_vault_unlock');
    expect(s.successorRows()).toEqual({n:0});expect(s.operations()).toEqual({n:1});
    expect(s.f.ciphertextSnapshot()).toEqual(s.oldBytes);
    // This only proves the Root side of the sequence. Native preparation and
    // its readiness observation are separately exercised in the Native GUI.
    await s.f.vault.unlock('PUBLIC original Execution bridge fixture');
    await s.until(()=>existsSync(join(s.driver.exchange.directory,'owner-ready.request.json'))?true:null);
    expect(s.successorRows()).toEqual({n:1});expect(s.operations()).toEqual({n:1});
  }finally{await s.close();}
});

it('stops without a successor declaration if the vault stays locked until the work cutoff',async()=>{
  const s=await preparationFixture();
  try{
    s.f.vault.lock();s.begin();await s.settle();s.f.advance(s.f.window.workStopAtMs-s.f.now());
    await s.until(()=>s.driver.status().error?true:null,true);
    expect(s.successorRows()).toEqual({n:0});expect(s.operations()).toEqual({n:1});
    expect(s.f.ciphertextSnapshot()).toEqual(s.oldBytes);
    expect(s.driver.status().state).toBe('stopped_query_original');
  }finally{await s.close();}
});

it('does not create a new Task before both Host release and current Host readiness, then submits only once',async()=>{
  const s=await preparationFixture();
  try{
    s.begin();const setup=await s.renewal();await s.settle();
    expect(s.operations()).toEqual({n:1});
    expect(readBoundedOwnerSuccessor(s.f.db,s.f.vault,s.f.permit.connectionId)?.state.claim).toBeNull();
    s.publishHost(setup);await s.settle();expect(s.operations()).toEqual({n:1});
    s.hostAvailable();const submitted=await s.until(()=>s.driver.exchange.readPublic('owner-sole-task-submitted')) as {operationId:string};
    expect(submitted.operationId).toBe(s.f.permit.operationId);await s.settle();
    expect(s.operations()).toEqual({n:2});expect(s.f.ciphertextSnapshot()).toEqual(s.oldBytes);
  }finally{await s.close();}
});

it('preserves the declared slot and old unresolved records when stopped before Host release',async()=>{
  const s=await preparationFixture();
  try{
    s.begin();await s.renewal();s.driver.requestStop();await s.settle();
    const record=readBoundedOwnerSuccessor(s.f.db,s.f.vault,s.f.permit.connectionId)!;
    expect(record.state.claim).toBeNull();expect(record.state.events.at(-1)?.kind).toBe('closed');
    expect(s.successorRows()).toEqual({n:1});expect(s.operations()).toEqual({n:1});
    expect(s.f.ciphertextSnapshot()).toEqual(s.oldBytes);
    expect(()=>s.driver.exchange.writePublic('host-run-ready',{})).toThrow();
  }finally{await s.close();}
});

it('rejects the sole Task when Host readiness arrives with less than eight work minutes left',async()=>{
  const s=await preparationFixture();
  try{
    s.begin();const setup=await s.renewal();s.f.advance(s.f.window.workStopAtMs-s.f.now()-479999);
    s.publishHost(setup);s.hostAvailable();await s.until(()=>s.driver.status().error?true:null,true);
    expect(s.operations()).toEqual({n:1});expect(s.successorRows()).toEqual({n:1});
    expect(s.f.ciphertextSnapshot()).toEqual(s.oldBytes);
    const record=readBoundedOwnerSuccessor(s.f.db,s.f.vault,s.f.permit.connectionId)!;
    expect(record.state.claim).toBeNull();expect(record.state.events.at(-1)?.kind).toBe('closed');
  }finally{await s.close();}
});
