import {expect,it,vi} from 'vitest';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

it('Original scope creation rejects an actual Execution role downgrade after its asynchronous mutation check',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();
  try{
    const current=f.identities.assert.bind(f.identities);
    vi.spyOn(f.identities,'assert').mockImplementation(async(actor,mutation)=>{
      await current(actor,mutation);
      if(mutation)await f.ex.database.transact({...f.scope,service:true},{reads:[{name:'member',table:'memberships',where:{id:f.scope.actor}}],apply:rows=>{
        const member=rows.get('member')![0]!;return{result:null,writes:[{table:'memberships',expectedRevision:member.revision,value:{...member,revision:String(BigInt(member.revision)+1n),role:'viewer'}}]};
      }});
    });
    const before=f.db.prepare("SELECT count(*) n FROM personal_audit WHERE operation='dispatch.grant_created'").get();
    await expect(f.application.permissions.createScope(f.actor,f.grant.integrationScope!,{maxCalls:1,maxCostMicros:100})).rejects.toThrow('AUTH_REVOKED');
    expect(f.db.prepare("SELECT count(*) n FROM personal_audit WHERE operation='dispatch.grant_created'").get()).toEqual(before);
    expect(()=>f.identities.assertCurrent(f.actor,false)).not.toThrow();
    expect(()=>f.identities.assertCurrent(f.actor,true)).toThrow('AUTH_REVOKED');
  }finally{vi.restoreAllMocks();await f.close();clock.mockRestore();}
});
