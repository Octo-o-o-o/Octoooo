import {it,expect,vi} from 'vitest';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import {IntegrationCommands} from '../apps/gateway/src/modules/personal/application/integration-commands.js';

/** Actual Original Vault/Dispatch/link and Execution saga/offer, with a
 * synthetic authenticated fixture session and signed Native policy. No real
 * passkey UV, independent RA, Native execution or joint acceptance. */
async function fixture(){
  const f=await originalExecutionFixture();let fingerprint='PUBLIC-original-task-Owner';
  await f.ex.database.transact(f.scope,{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>{const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),strong_auth_at:fixtureTime}}]};}});
  const identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=>fingerprint,()=>fixtureTime,f.dispatch),session={tenant:f.scope.tenant,actor:f.scope.actor,device:f.scope.device!,csrf:'PUBLIC task identity fixture',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
  await identities.link(session,f.expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:0});
  const actor=await identities.actor(session,f.expected,'PUBLIC-original-task-identity'),application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch:f.dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey});
  return{...f,actor,application,identities,rotateOwner:()=>{fingerprint='PUBLIC-rotated-task-Owner';}};
}
it.each(['link-revoked','owner-rotated'] as const)('blocks ordinary task finalOffer after Original %s without another effect or Native write',async kind=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
    await f.application.commands.submit(f.actor,f.draft('PUBLIC-original-task-'+kind));const offers=await f.application.integration.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);
    if(kind==='link-revoked')await f.identities.revoke(f.actor,1);else f.rotateOwner();
    let writes=0;expect(()=>f.application.commands.finalOffer(offers[0]!,()=>{writes++;})).toThrow();expect(writes).toBe(0);
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
  }finally{await f.close();clock.mockRestore();}
});
it('rechecks the Original link inside the consumed Dispatch final writer after earlier admission',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
    await f.application.commands.submit(f.actor,f.draft('PUBLIC-already-admitted-task'));const offer=(await f.application.integration.offer(f.host,f.host.actor))[0]!;f.application.intents.beforeOffer(offer);
    await f.identities.revoke(f.actor,1);let writes=0;
    expect(()=>f.application.intents.withFinalDelivery(offer,()=>{writes++;})).toThrow();expect(writes).toBe(0);
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:1,costReservedMicros:100});
  }finally{await f.close();clock.mockRestore();}
});
it.each(['link-revoked','owner-rotated']as const)('does not stage or create an effect if Original %s during the authentication await',async kind=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
    const commands=new IntegrationCommands(f.application.intents,f.application.integration,{assertCurrent:actor=>f.identities.assertCurrent(actor),assert:async(actor,mutation)=>{
      await f.identities.assert(actor,mutation);if(kind==='link-revoked')await f.identities.revoke(actor,1);else f.rotateOwner();
    }});
    await expect(commands.submit(f.actor,f.draft('PUBLIC-after-authentication-'+kind))).rejects.toThrow('AUTH_REVOKED');
    expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:0});
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:0,costReservedMicros:0});
  }finally{await f.close();clock.mockRestore();}
});
it('keeps independently authorized work deliverable after the observing login is revoked',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
    await f.application.commands.submit(f.actor,f.draft('PUBLIC-independent-after-observer-logout'));
    await f.ex.database.transact(f.scope,{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>{
      const row=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:row.revision,value:{...row,state:'revoked',revision:String(BigInt(row.revision)+1n)}}]};
    }});
    await expect(f.identities.assert(f.actor,false)).rejects.toThrow('AUTH_REVOKED');
    const offers=await f.application.integration.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);
    let writes=0;f.application.commands.finalOffer(offers[0]!,()=>{writes++;});expect(writes).toBe(1);
    expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:1,costReservedMicros:100});
  }finally{await f.close();clock.mockRestore();}
});
it('rechecks actual Execution device revocation after offer returns and before the Original final byte writer',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
    await f.application.commands.submit(f.actor,f.draft('PUBLIC-final-device-revoke'));const offers=await f.application.integration.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);
    await f.ex.database.transact(f.scope,{reads:[{name:'device',table:'devices',where:{id:f.scope.device!}}],apply:rows=>{const row=rows.get('device')![0]!;return{result:null,writes:[{table:'devices',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),revoked_at:fixtureTime}}]};}});
    let writes=0;expect(()=>f.application.commands.finalOffer(offers[0]!,()=>{writes++;})).toThrow('AUTH_REVOKED');expect(writes).toBe(0);
  }finally{await f.close();clock.mockRestore();}
});
