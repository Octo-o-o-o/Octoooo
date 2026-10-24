import {expect,it,vi} from 'vitest';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import type {IntegrationPayloads} from '@anyvia/contracts/integration';

it('binds actual Original UV to one exact command and consumes it with the Original intent before the sole effect',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.prepare('PUBLIC-exact-UV'),proof=await f.prove(p);expect(p.target.caseId).toBeNull();
    await expect(f.application.commands.submit(f.actor,p.draft)).rejects.toThrow('AUTH_REVOKED');
    await f.confirm(p,proof.proofRef);const first=await f.application.commands.submit(f.actor,p.draft),second=await f.application.commands.submit(f.actor,p.draft);expect(second).toEqual(first);
    expect(f.db.prepare('SELECT revision FROM personal_integration_auth_challenges WHERE id=?').get(p.challengeId)).toEqual({revision:3});expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    const offers=await f.application.integration.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);let writes=0;f.application.commands.finalOffer(offers[0]!,()=>{writes++;});expect(writes).toBe(1);
  }finally{await f.close();clock.mockRestore();}
});
it('never turns a valid proof into authority for another operation, body or original scope',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.prepare('PUBLIC-bound-UV'),proof=await f.prove(p);await f.confirm(p,proof.proofRef);
    for(const draft of [{...p.draft,operationId:'PUBLIC-other-operation'},{...p.draft,payload:{...p.draft.payload as IntegrationPayloads['session.bind'],nativeSessionId:'PUBLIC-other-session'}}])await expect(f.application.commands.submit(f.actor,draft)).rejects.toThrow('AUTH_REVOKED');
    const other=await f.prepare('PUBLIC-another-UV');await expect(f.confirm(other,proof.proofRef)).rejects.toThrow();
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:0});
  }finally{await f.close();clock.mockRestore();}
});
it('keeps the once-consumption uncommitted if Original Dispatch/intent insertion fails',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.prepare('PUBLIC-UV-original-TX'),proof=await f.prove(p);await f.confirm(p,proof.proofRef);
    f.db.exec("CREATE TRIGGER public_auth_original_insert_failure BEFORE INSERT ON personal_integration_operations BEGIN SELECT RAISE(ABORT,'PUBLIC Original intent insertion failure');END");
    await expect(f.application.commands.submit(f.actor,p.draft)).rejects.toThrow('PUBLIC Original intent insertion failure');expect(f.db.prepare('SELECT revision FROM personal_integration_auth_challenges WHERE id=?').get(p.challengeId)).toEqual({revision:2});expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    f.db.exec('DROP TRIGGER public_auth_original_insert_failure');await f.application.commands.submit(f.actor,p.draft);expect(f.db.prepare('SELECT revision FROM personal_integration_auth_challenges WHERE id=?').get(p.challengeId)).toEqual({revision:3});
  }finally{await f.close();clock.mockRestore();}
});
it.each(['before-staging','after-effect']as const)('rechecks the original credential revocation %s without granting another effect or writing Native bytes',async phase=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.prepare('PUBLIC-UV-revoked-'+phase),proof=await f.prove(p);await f.confirm(p,proof.proofRef);
    if(phase==='after-effect')await f.application.commands.submit(f.actor,p.draft);
    f.asOwner(()=>f.auth.revoke(f.credential.id,f.expected));
    if(phase==='before-staging'){await expect(f.application.commands.submit(f.actor,p.draft)).rejects.toThrow('AUTH_REVOKED');expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});}
    else{const offers=await f.application.integration.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);let writes=0;expect(()=>f.application.commands.finalOffer(offers[0]!,()=>{writes++;})).toThrow('AUTH_REVOKED');expect(writes).toBe(0);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});}
  }finally{await f.close();clock.mockRestore();}
});
it('anchors the consumed Original proof before the first external attempt, and queries/retries the same staged ID after unknown Recovery ACK',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.prepare('PUBLIC-UV-Recovery-unknown'),proof=await f.prove(p);await f.confirm(p,proof.proofRef);
    f.freshHook(async()=>{if((f.db.prepare('SELECT revision FROM personal_integration_auth_challenges WHERE id=?').get(p.challengeId)as {revision:number}).revision===3)throw Error('PUBLIC Recovery ACK unknown');});
    await expect(f.application.commands.submit(f.actor,p.draft)).rejects.toThrow('PUBLIC Recovery ACK unknown');
    expect(f.application.intents.inspect(f.actor,p.draft.connectionId,p.draft.operationId)).toMatchObject({state:'staged',effectId:null});expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    f.freshHook(async()=>{});const result=await f.application.commands.submit(f.actor,p.draft);expect(result.operationId).toBe(p.draft.operationId);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});expect(f.db.prepare('SELECT revision FROM personal_integration_auth_challenges WHERE id=?').get(p.challengeId)).toEqual({revision:3});
  }finally{await f.close();clock.mockRestore();}
});
it('does not renew the observing login and cannot use an outer cached TX clock to extend independent authorization',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.prepare('PUBLIC-UV-observer-logout'),proof=await f.prove(p);await f.confirm(p,proof.proofRef);await f.application.commands.submit(f.actor,p.draft);
    f.asOwner(()=>f.sessions.revokeCurrent(f.expected));const offers=await f.application.integration.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);let writes=0;f.application.commands.finalOffer(offers[0]!,()=>{writes++;});expect(writes).toBe(1);
    f.advance(120001);clock.mockImplementation(f.now);expect(()=>f.application.intents.withFinalDelivery(offers[0]!,()=>{writes++;})).toThrow();expect(writes).toBe(1);
  }finally{await f.close();clock.mockRestore();}
});
it('expires the original UV proof while the exact command deadline and original scope are still valid',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.asOwner(()=>f.domain.prepare(f.actor,{...f.draft('PUBLIC-independent-UV-expiry'),deadline:fixtureTime+600000})),proof=await f.prove(p);await f.confirm(p,proof.proofRef);expect(p.target.expiresAt).toBe(fixtureTime+120000);
    p.target.expiresAt+=3600000;f.advance(120001);clock.mockImplementation(f.now);
    await expect(f.application.commands.submit(f.actor,p.draft)).rejects.toThrow('AUTH_REVOKED');expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:0});expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
  }finally{await f.close();clock.mockRestore();}
});
