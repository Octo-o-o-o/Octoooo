import {expect,it,vi} from 'vitest';
import {PersonalAuthMaintenance} from '../apps/gateway/src/adapters/sqlite/personal-auth-maintenance.js';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

it('retains a pending Original credential-enrollment ceremony and collects it after the original grace without deleting its credential or eligibility fence',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const ceremony=await f.asOwner(()=>f.auth.beginIntegrationEnrollment(f.credential.id,f.expected));
    const archive=new URL('./fixtures/migrations/original-auth-enrollment-gc-v1/',import.meta.url),manifest=JSON.parse(readFileSync(new URL('manifest.json',archive),'utf8'));
    for(const file of manifest.files)expect(createHash('sha256').update(readFileSync(new URL(file.path,archive))).digest('hex')).toBe(file.sha256);
    const {PersonalAuthMaintenance:Previous}=await import(new URL('original.mjs',archive).href)as {PersonalAuthMaintenance:typeof PersonalAuthMaintenance},previous=new Previous(f.db,f.vault);
    for(let batch=0;batch<512;batch++){if(previous.step().phase==='failed')break;}expect(previous.status().phase).toBe('failed');previous.dispose();
    const gc=new PersonalAuthMaintenance(f.db,f.vault);
    const complete=()=>{for(let batch=0;batch<512;batch++){const state=gc.step();if(state.phase==='idle'||state.phase==='failed')return state;}throw Error('PUBLIC bounded retention did not converge');};
    expect(complete().phase).toBe('idle');expect(f.db.prepare('SELECT state FROM personal_auth_ceremonies WHERE id=?').get(ceremony.ceremonyId)).toEqual({state:'pending'});
    const original=f.auth.list().credentials.find(c=>c.id===f.credential.id);f.advance(7*86400000+120001);clock.mockImplementation(f.now);
    expect(complete().phase).toBe('idle');expect(f.db.prepare('SELECT state FROM personal_auth_ceremonies WHERE id=?').get(ceremony.ceremonyId)).toEqual({state:'quarantined'});
    expect(f.auth.list().credentials.find(c=>c.id===f.credential.id)).toEqual(original);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});gc.dispose();
  }finally{await f.close();clock.mockRestore();}
});

it.each(['unknown-kind','invalid-enrollment-target']as const)('continues to fail closed for %s after a fresh reader rebuild',async mode=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const ceremony=await f.asOwner(()=>f.auth.beginIntegrationEnrollment(f.credential.id,f.expected)),id='human-auth:'+ceremony.ceremonyId,item=f.vault.readCaseObject<Record<string,unknown>>('unified',id)!;
    if(mode==='unknown-kind')item.value.kind='PUBLIC-future-unknown-kind';else item.value.response={credentialId:f.credential.id};
    f.vault.withObservedTime(()=>f.db.transaction(()=>{f.vault.writeCaseObject('unified',id,item.revision+1,item.value);f.db.prepare('UPDATE personal_auth_ceremonies SET revision=revision+1 WHERE id=?').run(ceremony.ceremonyId);}).immediate());
    for(let start=0;start<2;start++){const gc=new PersonalAuthMaintenance(f.db,f.vault);for(let batch=0;batch<512;batch++){if(gc.step().phase==='failed')break;}expect(gc.status().phase).toBe('failed');gc.dispose();}
    expect(f.db.prepare('SELECT state FROM personal_auth_ceremonies WHERE id=?').get(ceremony.ceremonyId)).toEqual({state:'pending'});expect(f.vault.readCaseObject('unified',id)).not.toBeNull();
  }finally{await f.close();clock.mockRestore();}
});
