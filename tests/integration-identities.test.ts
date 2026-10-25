import Database from 'better-sqlite3';
import { it,expect } from 'vitest';
import { PersonalVault } from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import { PersonalIntegrationIdentities } from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import { executionFixture,fixtureScope,fixtureTime } from './multi-device-fixture.js';
it('links Owner to an explicitly confirmed original strong execution session and rechecks device/session revocation',async()=>{
  const execution=await executionFixture(),db=new Database(':memory:'),vault=new PersonalVault(db,()=>fixtureTime);
  await vault.initialize('PUBLIC identity test fixture');
  const status=vault.status(),expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
  let ownerFingerprint='owner-token-generation-a';
  const links=new PersonalIntegrationIdentities(db,vault,execution.database,()=>ownerFingerprint,()=>fixtureTime);
  const session={tenant:'tenant-a',actor:'alice',device:'device-a',csrf:'fixture-csrf',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
  try{
    await execution.database.transact(fixtureScope(),{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>({result:null,writes:[{table:'auth_sessions',expectedRevision:'1',value:{...rows.get('session')![0]!,revision:'2',strong_auth_at:fixtureTime}}]})});
    await expect(links.actor(session,expected,'unlinked')).rejects.toThrow('AUTH_REVOKED');
    await expect(links.link(session,expected,{tenantId:'tenant-a',actorId:'bob',deviceId:'device-a',expectedRevision:0})).rejects.toThrow('TARGET_CHANGED');
    await expect(links.link({...session,strongAuthAt:fixtureTime+1},expected,{tenantId:'tenant-a',actorId:'alice',deviceId:'device-a',expectedRevision:0})).rejects.toThrow('AUTH_REVOKED');
    await links.link(session,expected,{tenantId:'tenant-a',actorId:'alice',deviceId:'device-a',expectedRevision:0});
    const actor=await links.actor(session,expected,'linked');await links.assert(actor,true);
    const commitFence=links.ownerCommitFence(actor);expect(commitFence).toMatchObject({authorityId:'authority-a',authorityEpoch:'1'});expect(()=>commitFence.assertCurrent()).not.toThrow();
    ownerFingerprint='owner-token-generation-b';await expect(links.assert(actor,true)).rejects.toThrow('AUTH_REVOKED');ownerFingerprint='owner-token-generation-a';
    await links.link(session,expected,{tenantId:'tenant-a',actorId:'alice',deviceId:'device-a',expectedRevision:1});
    expect(()=>commitFence.assertCurrent()).toThrow('AUTH_REVOKED');expect(()=>links.ownerCommitFence(actor).assertCurrent()).not.toThrow();
    await execution.database.transact(fixtureScope(),{reads:[{name:'device',table:'devices',where:{id:'device-a'}}],apply:rows=>({result:null,writes:[{table:'devices',expectedRevision:'1',value:{...rows.get('device')![0]!,revision:'2',revoked_at:fixtureTime}}]})});
    await expect(links.assert(actor,false)).rejects.toThrow('AUTH_REVOKED');
  }finally{vault.dispose();db.close();await execution.close();}
});
