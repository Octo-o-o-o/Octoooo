import {expect,it,vi} from 'vitest';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

it('renews only the Original unattempted staged command with its unchanged ID, digest, scope and deadline',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.asOwner(()=>f.domain.prepare(f.actor,{...f.draft('PUBLIC-safe-staged-renewal'),deadline:fixtureTime+600000})),proof=await f.prove(p);await f.confirm(p,proof.proofRef);
    f.freshHook(async()=>{if((f.db.prepare('SELECT revision FROM personal_integration_auth_challenges WHERE id=?').get(p.challengeId)as {revision:number}).revision===3)throw Error('PUBLIC Recovery ACK unknown');});
    await expect(f.application.commands.submit(f.actor,p.draft)).rejects.toThrow('PUBLIC Recovery ACK unknown');f.freshHook(async()=>{});
    const original=f.application.intents.inspect(f.actor,p.draft.connectionId,p.draft.operationId);expect(original).toMatchObject({state:'staged',effectId:null});
    f.advance(120001);clock.mockImplementation(f.now);f.actor.scope.observedAt=f.now();await expect(f.application.commands.submit(f.actor,p.draft)).rejects.toThrow('AUTH_REVOKED');
    const renewed=await f.asOwner(()=>f.domain.renew(f.actor,p.draft));expect(renewed.challengeId).toBe(p.challengeId);expect(renewed.draft).toEqual(p.draft);expect(renewed.target.challengeRevision).toBe(2);expect(renewed.target.expiresAt).toBe(fixtureTime+240001);
    await expect(f.confirm(renewed,proof.proofRef)).rejects.toThrow();await expect(f.application.commands.submit(f.actor,p.draft)).rejects.toThrow('AUTH_REVOKED');
    const fresh=await f.prove(renewed);await f.confirm(renewed,fresh.proofRef);
    // A live Host would have sent heartbeats while the Owner reauthenticates.
    // Refresh this explicit fixture fact; expiry checks remain unchanged.
    await f.ex.database.transact(f.actor.scope,{reads:[{name:'node',table:'nodes',where:{id:f.host.actor}}],apply:rows=>{const node=rows.get('node')![0]!;return{result:null,writes:[{table:'nodes',expectedRevision:node.revision,value:{...node,revision:String(BigInt(node.revision)+1n),last_seen_at:f.now()}}]};}});
    const result=await f.application.commands.submit(f.actor,p.draft);expect(result.operationId).toBe(p.draft.operationId);
    expect(f.application.intents.inspect(f.actor,p.draft.connectionId,p.draft.operationId)?.command).toEqual(original!.command);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    await expect(f.asOwner(()=>f.domain.renew(f.actor,p.draft))).rejects.toThrow('DELIVERY_UNKNOWN');expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
  }finally{await f.close();clock.mockRestore();}
});

it('does not renew attempted or unknown delivery even when no Execution effect was recorded',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.asOwner(()=>f.domain.prepare(f.actor,{...f.draft('PUBLIC-no-replay-after-attempt'),deadline:fixtureTime+600000})),proof=await f.prove(p);await f.confirm(p,proof.proofRef);
    const staged=f.application.intents.stage(f.actor,p.draft);expect(f.application.intents.beginExecution(f.actor,staged.key)).toBe(true);
    f.advance(120001);clock.mockImplementation(f.now);await expect(f.asOwner(()=>f.domain.renew(f.actor,p.draft))).rejects.toThrow('DELIVERY_UNKNOWN');
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});expect(f.application.intents.inspect(f.actor,p.draft.connectionId,p.draft.operationId)).toMatchObject({state:'execution_attempted',effectId:null});
  }finally{await f.close();clock.mockRestore();}
});

it('never extends an Original deadline or changes the bound command during renewal',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const p=await f.asOwner(()=>f.domain.prepare(f.actor,{...f.draft('PUBLIC-renewal-immutable-input'),deadline:fixtureTime+600000}));
    for(const changed of [{...p.draft,deadline:p.draft.deadline+1},{...p.draft,objectId:'PUBLIC-other-native-object'},{...p.draft,operationId:'PUBLIC-new-operation'}])await expect(f.asOwner(()=>f.domain.renew(f.actor,changed))).rejects.toThrow();
    f.advance(600001);clock.mockImplementation(f.now);await expect(f.asOwner(()=>f.domain.renew(f.actor,p.draft))).rejects.toThrow('AUTH_REVOKED');
    expect(f.db.prepare('SELECT revision FROM personal_integration_auth_challenges WHERE id=?').get(p.challengeId)).toEqual({revision:1});expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:0});
  }finally{await f.close();clock.mockRestore();}
});
