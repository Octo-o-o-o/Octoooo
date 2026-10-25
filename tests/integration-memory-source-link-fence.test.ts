import {it,expect,vi} from 'vitest';
import Database from 'better-sqlite3';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import type {ExecutionDatabase,StoredEntity} from '../apps/gateway/src/modules/execution/ports/database.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {PersonalIntegrationMemorySourceAuthorizer} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-source-authorizer.js';
import {memorySourceAuthorizerFixture} from './integration-memory-source-authorizer-fixture.js';

/** Actual Original Vault link writes/revoke, Source grants/contexts, signer,
 * accounting and final Source helper. Execution session rows, Native policy
 * and remote Recovery are explicit synthetic ports; no physical UV/joint. */
async function linkedFixture(freshRecovery?:()=>Promise<void>){
  const x=await memorySourceAuthorizerFixture();let fingerprint='PUBLIC-original-Owner-fingerprint';
  const scope=x.actor.scope,session={tenant:scope.tenant,actor:scope.actor,device:scope.device!,csrf:'PUBLIC-fixture-csrf',sessionId:'PUBLIC-source-link-session',sessionGeneration:'1',strongAuthAt:x.actor.strongAuthAt};
  const rows=new Map<string,StoredEntity[]>([
    ['tenant',[{id:scope.tenant,revision:'1',authority_id:'PUBLIC-original-Execution-authority',authority_epoch:'1',status:'active',quarantined:false}]],
    ['member',[{id:scope.actor,revision:'1',user_id:scope.actor,status:'active',role:'owner'}]],
    ['device',[{id:scope.device!,revision:'1',user_id:scope.actor,revoked_at:null,credential_generation:'1'}]],
    ['session',[{id:session.sessionId,revision:'1',user_id:scope.actor,device_id:scope.device,refresh_generation:'1',device_generation:'1',state:'active',expires_at:x.now()+900000,strong_auth_at:session.strongAuthAt}]],
  ]);
  const execution:ExecutionDatabase={engine:'sqlite',readCurrent:(_scope,plan)=>{if(!plan.readOnly)throw Error('PUBLIC synthetic Execution identity port never writes');const result=plan.apply(rows,x.now());expect(result.writes).toEqual([]);return result.result;},transact:async(_scope,plan)=>{if(!plan.readOnly)throw Error('PUBLIC synthetic Execution identity port never writes');const result=plan.apply(rows,x.now());expect(result.writes).toEqual([]);return result.result;},close:async()=>{}};
  const identities=new PersonalIntegrationIdentities(x.db,x.vault,execution,()=>fingerprint,x.now,x.dispatch,freshRecovery);
  await identities.link(session,x.actor.ownerBoundary,{tenantId:scope.tenant,actorId:scope.actor,deviceId:scope.device!,expectedRevision:0});
  const service=new PersonalIntegrationMemorySourceAuthorizer(x.db,x.vault,x.data,x.sources,x.signing,x.uses,x.policies,identities,x.recovery,x.now);
  return{...x,service,identities,session,rows,rotateOwner:()=>{fingerprint='PUBLIC-rotated-Owner-fingerprint';}};
}
it.each(['revoke-link','replace-link','rotate-owner'] as const)('rejects committed %s in the returned synchronous final Source guard, without another await',async kind=>{
  const x=await linkedFixture();try{
    const result=await x.service.authorize(x.request);result.assertCurrent();const recovery=await x.recovery.memorySourceHead();recovery.assertCurrent();
    if(kind==='revoke-link')await x.identities.revoke(x.actor,1);
    else if(kind==='replace-link')await x.identities.link(x.session,x.actor.ownerBoundary,{tenantId:x.session.tenant,actorId:x.session.actor,deviceId:x.session.device,expectedRevision:1});
    else x.rotateOwner();
    // Source8 records actual link mutations in the independent Recovery
    // graph. Owner configuration changes also have their own live fence.
    if(kind==='rotate-owner')expect(()=>recovery.assertCurrent()).not.toThrow();
    else expect(()=>recovery.assertCurrent()).toThrow('FENCE_STALE');
    expect(()=>result.assertCurrent()).toThrow('AUTH_REVOKED');
  }finally{x.close();}
});
it('rolls the Original link mutation and its Recovery watermark back together on an interrupted metadata commit',async()=>{
  const x=await linkedFixture();try{
    const tables=['personal_objects','personal_recovery_metadata_events','personal_recovery_metadata_state'],snapshot=()=>tables.map(table=>x.db.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()),before=snapshot(),record=x.vault.recordIntegrationMemoryMetadata.bind(x.vault),fault=vi.spyOn(x.vault,'recordIntegrationMemoryMetadata').mockImplementation((...args)=>{record(...args);throw Error('PUBLIC identity metadata commit interrupted');});
    await expect(x.identities.revoke(x.actor,1)).rejects.toThrow('PUBLIC identity metadata commit interrupted');fault.mockRestore();expect(snapshot()).toEqual(before);
    expect(x.identities.describe(x.actor.scope)).toEqual({state:'active',revision:1});
  }finally{vi.restoreAllMocks();x.close();}
});
it('retains the original revoked revision and pending Recovery watermark when its independent append or ACK is unknown',async()=>{
  let offline=false;const x=await linkedFixture(async()=>{if(offline)throw Error('PUBLIC independent Recovery offline');});try{
    const source=new SqlitePersonalRecoverySource(x.db,x.vault),target={tenantId:x.session.tenant,installationId:'PUBLIC identity unknown',authorityFingerprint:'sha256:'+'b'.repeat(64)},before=source.prepare(target);offline=true;
    await expect(x.identities.revoke(x.actor,1)).rejects.toThrow('PUBLIC independent Recovery offline');expect(x.identities.describe(x.actor.scope)).toEqual({state:'revoked',revision:2});
    const current=source.prepare(target);expect(current.records.length).toBe(before.records.length+1);expect(current.records.at(-1)?.confirmed).toBe(false);expect(()=>source.assertGuard(before.guard)).toThrow('FENCE_STALE');
    await expect(x.identities.revoke(x.actor,1)).rejects.toThrow('FENCE_STALE');expect(source.prepare(target)).toEqual(current);
  }finally{x.close();}
});
it('keeps explicitly independent Source work authorized when only the observing login expires or logs out',async()=>{
  const x=await linkedFixture();try{
    const old=x.rows.get('session')![0]!;x.rows.set('session',[{...old,state:'revoked',expires_at:x.now()-1}]);
    const result=await x.service.authorize(x.request);await result.revalidate();expect(()=>result.assertCurrent()).not.toThrow();
  }finally{x.close();}
});
it('rejects an Original backup predating link revocation against the independent retained Recovery history',async()=>{
  const x=await linkedFixture();let restored:Database.Database|undefined;
  try{
    const target={tenantId:x.session.tenant,installationId:'PUBLIC-identity-rollback-installation',authorityFingerprint:'sha256:'+'a'.repeat(64)},source=new SqlitePersonalRecoverySource(x.db,x.vault);
    source.prepare(target);const backup=x.db.serialize();await x.identities.revoke(x.actor,1);
    const remote=source.prepare(target).records;restored=new Database(backup);
    // Actual Original SQLite backup and complete source history. This port
    // stands for an independent retained RA, not a physical remote test.
    expect(()=>new SqlitePersonalRecoverySource(restored!).assertRemote(remote,true)).toThrow();
  }finally{restored?.close();x.close();}
});
