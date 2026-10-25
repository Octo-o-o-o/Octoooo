import {expect,it,vi} from 'vitest';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

it('commits an Original setup scope with its encrypted saga reference, and rolls both back on a local metadata fault',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const input={scope:{...structuredClone(f.grant.integrationScope!),connectionId:'PUBLIC-new-atomic-pairing'},limits:{maxCalls:2,maxCostMicros:100}},id='integration-pairing-fixture:PUBLIC-atomic';
    const count=()=>f.db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='dispatch_grant'").get(),before=count();
    await expect(f.application.permissions.createScopeAtomic(f.actor,()=>input,grant=>{f.vault.writeServiceObject('integration',id,1,{grantId:grant.id});throw Error('PUBLIC pairing metadata fault');})).rejects.toThrow('PUBLIC pairing metadata fault');
    expect(count()).toEqual(before);expect(f.vault.readServiceObject('integration',id)).toBeNull();
    const grant=await f.application.permissions.createScopeAtomic(f.actor,()=>input,grant=>{f.vault.writeServiceObject('integration',id,1,{grantId:grant.id});});expect(f.vault.readServiceObject('integration',id)?.value).toEqual({grantId:grant.id});expect(f.dispatch.inspectGrant(grant.id).integrationScope?.connectionId).toBe(input.scope.connectionId);
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
  }finally{await f.close();clock.mockRestore();}
});

it('does not commit a scope when final strong authentication expires inside the Original metadata writer',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const input={scope:{...structuredClone(f.grant.integrationScope!),connectionId:'PUBLIC-final-atomic-expiry'},limits:{maxCalls:2,maxCostMicros:100}},before=f.db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='dispatch_grant'").get();
    await expect(f.application.permissions.createScopeAtomic(f.actor,()=>input,()=>{f.advance(300001);clock.mockImplementation(f.now);})).rejects.toThrow('AUTH_REVOKED');
    expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='dispatch_grant'").get()).toEqual(before);
  }finally{await f.close();clock.mockRestore();}
});

it('rejects asynchronous technical callbacks before committing any new Original permission',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const input={scope:{...structuredClone(f.grant.integrationScope!),connectionId:'PUBLIC-no-async-setup'},limits:{maxCalls:2,maxCostMicros:100}},before=f.db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='dispatch_grant'").get();
    await expect(f.application.permissions.createScopeAtomic(f.actor,()=>input,async()=>{})).rejects.toThrow('INVALID_REQUEST');
    await expect(f.application.permissions.createScopeAtomic(f.actor,()=>input,()=>Promise.resolve())).rejects.toThrow('INVALID_REQUEST');
    expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='dispatch_grant'").get()).toEqual(before);
  }finally{await f.close();clock.mockRestore();}
});
