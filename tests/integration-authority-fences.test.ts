// Explicit synthetic identity port for component tests; this synchronous
// fixture check is not real Owner/Execution authentication or joint proof.
import Database from 'better-sqlite3';
import {expect,it} from 'vitest';
import {PersonalIntegrationPermissions} from '../apps/gateway/src/adapters/sqlite/personal-integration-permissions.js';
import {IntegrationCommands,type IntegrationActorAuthority} from '../apps/gateway/src/modules/personal/application/integration-commands.js';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {PersonalDispatch,dispatchEffectDigest} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import type {IntegrationActor,IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';
import {memorySourceFixture} from './integration-memory-source-fixture.js';
import {executionFixture,fixtureScope,fixtureTime} from './multi-device-fixture.js';

it('snapshots the exact Owner scope and limits before asynchronous authentication',async()=>{
  const f=await memorySourceFixture();try{
    const scope=structuredClone(f.dispatch.inspectGrant(f.connection.originalScopeRef).integrationScope!),limits={maxCalls:1,maxCostMicros:2};
    const before=structuredClone(scope),permissions=new PersonalIntegrationPermissions(f.vault,f.dispatch,f.actors,new Map(),{grant:()=>{throw Error('No Memory execution in this fixture');}},f.now);
    f.beforeAssert(async()=>{scope.operations.push('task.create');limits.maxCalls=100;limits.maxCostMicros=200;});
    const grant=await permissions.createScope(f.actor,scope,limits);
    expect(grant.integrationScope).toEqual(before);expect(grant.maxCalls).toBe(1);expect(grant.maxCostMicros).toBe(2);
  }finally{f.close();}
});

it('does not revive an expired original scope or Native approval after the persisted Personal clock observed its expiry',async()=>{
  const f=await memorySourceFixture();try{
    const permissions=new PersonalIntegrationPermissions(f.vault,f.dispatch,f.actors,new Map(),{grant:()=>{throw Error('No Memory execution in this fixture');}},f.now);
    const draft:IntegrationDraft={operationId:'PUBLIC-clock-fence',connectionId:f.connection.connectionId,workspaceId:f.connection.manifest.workspaces[0]!.id,operation:'memory.resolveRecipients',objectId:null,expectedRevision:null,payload:{use:'query',cursor:null,limit:1},deadline:f.now()+60000};
    const assert=()=>f.vault.withObservedTime(()=>f.db.transaction(()=>permissions.assert(f.actor,f.connection,draft)).immediate());
    assert();
    f.advance(3600001);f.vault.withObservedTime(()=>{});f.advance(-3600001);
    expect(assert).toThrow('AUTH_REVOKED');
  }finally{f.close();}
});

it.each(['submit','operation','outbox'] as const)('%s retains the actor and business input checked before the first await',async method=>{
  const actor:IntegrationActor={scope:{tenant:'PUBLIC-tenant',actor:'PUBLIC-owner',device:'PUBLIC-device',requestId:'PUBLIC-request',service:false,observedAt:1},strongAuthAt:1,ownerBoundary:{nodeId:'PUBLIC-node',authorityEpoch:1,vaultGeneration:1,restrictionSequence:0}},draft={operationId:'PUBLIC-original-operation',connectionId:'PUBLIC-connection',workspaceId:'PUBLIC-workspace',operation:'memory.resolveRecipients',objectId:null,expectedRevision:null,payload:{use:'query',cursor:null,limit:1},deadline:2} satisfies IntegrationDraft;
  let checkedActor:IntegrationActor|undefined,observed:unknown;
  // Deliberately stop at the original authority port. There is no execution,
  // Native producer or provider in this asynchronous-boundary unit test.
  const original={stage:(value:IntegrationActor,input:IntegrationDraft)=>{observed={actor:value,draft:input};throw Error('PUBLIC stop at original authority');},inspect:(value:IntegrationActor)=>{observed={actor:value};throw Error('PUBLIC stop at original authority');},pending:(value:IntegrationActor)=>{observed={actor:value};throw Error('PUBLIC stop at original authority');}};
  const service=new IntegrationCommands(original as never,{} as never,{assertCurrent:()=>{},assert:async value=>{checkedActor=structuredClone(value);await Promise.resolve();actor.scope.actor='PUBLIC-other-owner';draft.operationId='PUBLIC-other-operation';draft.payload.limit=2;}});
  const before=structuredClone(draft);
  await expect(method==='submit'?service.submit(actor,draft):method==='operation'?service.operation(actor,'PUBLIC-connection','PUBLIC-original-operation'):service.outbox(actor,'PUBLIC-connection')).rejects.toThrow('PUBLIC stop');
  expect(observed).toMatchObject({actor:checkedActor});if(method==='submit')expect(observed).toHaveProperty('draft',before);
});

for(const method of ['submit','operation','outbox']as const)it.each(['missing','async','thenable']as const)('%s fails closed with '+method+' when the final identity port cannot make a synchronous guarantee',async kind=>{
  const actor:IntegrationActor={scope:{tenant:'PUBLIC-tenant',actor:'PUBLIC-owner',device:'PUBLIC-device',requestId:'PUBLIC-request',service:false,observedAt:1},strongAuthAt:1,ownerBoundary:{nodeId:'PUBLIC-node',authorityEpoch:1,vaultGeneration:1,restrictionSequence:0}};
  const draft:IntegrationDraft={operationId:'PUBLIC-no-stage',connectionId:'PUBLIC-connection',workspaceId:'PUBLIC-workspace',operation:'memory.resolveRecipients',objectId:null,expectedRevision:null,payload:{use:'query',cursor:null,limit:1},deadline:2};
  let originalCalls=0;
  const stop=()=>{originalCalls++;throw Error('PUBLIC original authority must not be reached');};
  const original={stage:stop,inspect:stop,pending:stop};
  const authority={assert:async()=>{},...(kind==='missing'?{}:{assertCurrent:kind==='async'?async()=>{}:()=>Promise.resolve()})}as unknown as IntegrationActorAuthority;
  const service=new IntegrationCommands(original as never,{}as never,authority);
  await expect(method==='submit'?service.submit(actor,draft):method==='operation'?service.operation(actor,draft.connectionId,draft.operationId):service.outbox(actor,draft.connectionId)).rejects.toThrow(kind==='thenable'?'AUTH_REVOKED':'CAPABILITY_UNVERIFIED');
  expect(originalCalls).toBe(0);
});

it('rechecks the original Execution device after remote freshness returns before confirming an Owner link',async()=>{
  const e=await executionFixture(),db=new Database(':memory:'),vault=new PersonalVault(db,()=>fixtureTime);await vault.initialize('PUBLIC identity freshness race');let revoke=false;
  const links=new PersonalIntegrationIdentities(db,vault,e.database,()=> 'PUBLIC-owner-auth',()=>fixtureTime,undefined,async()=>{
    if(revoke)await e.database.transact(fixtureScope(),{reads:[{name:'device',table:'devices',where:{id:'device-a'}}],apply:rows=>{const d=rows.get('device')![0]!;return{result:null,writes:[{table:'devices',expectedRevision:d.revision,value:{...d,revision:String(BigInt(d.revision)+1n),revoked_at:fixtureTime}}]};}});
  });
  const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},session={tenant:'tenant-a',actor:'alice',device:'device-a',csrf:'PUBLIC-csrf',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
  try{
    await e.database.transact(fixtureScope(),{reads:[{name:'session',table:'auth_sessions',where:{id:session.sessionId}}],apply:rows=>({result:null,writes:[{table:'auth_sessions',expectedRevision:'1',value:{...rows.get('session')![0]!,revision:'2',strong_auth_at:fixtureTime}}]})});
    revoke=true;
    await expect(links.link(session,expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:0})).rejects.toThrow('AUTH_REVOKED');
    expect(links.describe({tenant:session.tenant,actor:session.actor,device:session.device})).toEqual({state:'unlinked',revision:0});
  }finally{vault.dispose();db.close();await e.close();}
});

it.each(['grant_expiry','grant_revoke','device_revoke','viewer','authority_epoch'] as const)('a delegated original scope rechecks %s after freshness without prolonging an observing login',async change=>{
  const seed=await memorySourceFixture(),template=structuredClone(seed.dispatch.inspectGrant(seed.connection.originalScopeRef).integrationScope!);seed.close();
  const e=await executionFixture(),db=new Database(':memory:');let time=fixtureTime,armed=false;const vault=new PersonalVault(db,()=>time);await vault.initialize('PUBLIC delegated freshness race');
  const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},scope={...template,tenantId:'tenant-a',actorId:'alice',deviceId:'device-a',expected,activatedStrongAuthAt:time,independentWorkExpiresAt:time+3600000};
  const dispatch=new PersonalDispatch(db,vault,()=>time),grant=dispatch.createOwnerGrant({integrationScope:scope,hostId:scope.hostId,connectionId:scope.connectionId,sessionId:scope.connectionId,nativeRequestId:null,spaceId:scope.personalSpaceId,purpose:'integration-scope',recordIds:[],parameterDigest:dispatchEffectDigest(scope),expiresAt:scope.independentWorkExpiresAt,maxCalls:1,maxCostMicros:0,costUnit:'microusd'},expected);
  const links=new PersonalIntegrationIdentities(db,vault,e.database,()=> 'PUBLIC-owner-auth',()=>time,dispatch,async()=>{
    if(!armed)return;armed=false;
    if(change==='grant_expiry'){time+=3600001;return;}
    if(change==='grant_revoke'){dispatch.revokeOwnerGrant(grant.id,grant.revision,expected);return;}
    const table=change==='device_revoke'?'devices':change==='viewer'?'memberships':'tenants',id=change==='device_revoke'?'device-a':change==='viewer'?'alice':'tenant-a';
    await e.database.transact(fixtureScope(),{reads:[{name:'original',table,where:{id}}],apply:rows=>{const row=rows.get('original')![0]!,update=change==='device_revoke'?{revoked_at:fixtureTime}:change==='viewer'?{role:'viewer'}:{authority_epoch:'2'};return{result:null,writes:[{table,expectedRevision:row.revision,value:{...row,...update,revision:String(BigInt(row.revision)+1n)}}]};}});
  });
  const session={tenant:'tenant-a',actor:'alice',device:'device-a',csrf:'PUBLIC-csrf',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
  try{
    await e.database.transact(fixtureScope(),{reads:[{name:'session',table:'auth_sessions',where:{id:session.sessionId}}],apply:rows=>({result:null,writes:[{table:'auth_sessions',expectedRevision:'1',value:{...rows.get('session')![0]!,revision:'2',strong_auth_at:fixtureTime}}]})});
    await links.link(session,expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:0});
    const actor=await links.delegatedActor(grant.id,'PUBLIC-delegated');expect(actor.scope.session).toBeUndefined();
    armed=true;await expect(links.assert(actor,false)).rejects.toThrow();
    if(change==='grant_expiry'){time=fixtureTime;await expect(links.delegatedActor(grant.id,'PUBLIC-after-rollback')).rejects.toThrow('AUTH_REVOKED');}
  }finally{vault.dispose();db.close();await e.close();}
});

it.each(['initial_link','inflight_actor']as const)('does not adopt a changed Owner authentication fingerprint during %s',async mode=>{
  const e=await executionFixture(),db=new Database(':memory:'),vault=new PersonalVault(db,()=>fixtureTime);await vault.initialize('PUBLIC Owner fingerprint race');let fingerprint='PUBLIC-owner-A',armed=false;
  const session={tenant:'tenant-a',actor:'alice',device:'device-a',csrf:'PUBLIC-csrf',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime},s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},confirmed={tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:0};
  const links=new PersonalIntegrationIdentities(db,vault,e.database,()=>fingerprint,()=>fixtureTime,undefined,async()=>{
    if(!armed)return;armed=false;fingerprint='PUBLIC-owner-B';
    // A separate, explicit B confirmation may establish B's link. It cannot
    // make the already-inflight A request adopt that new authentication.
    if(mode==='inflight_actor')await links.link(session,expected,{...confirmed,expectedRevision:1});
  });
  try{
    await e.database.transact(fixtureScope(),{reads:[{name:'session',table:'auth_sessions',where:{id:session.sessionId}}],apply:rows=>({result:null,writes:[{table:'auth_sessions',expectedRevision:'1',value:{...rows.get('session')![0]!,revision:'2',strong_auth_at:fixtureTime}}]})});
    if(mode==='initial_link'){
      armed=true;await expect(links.link(session,expected,confirmed)).rejects.toThrow('AUTH_REVOKED');expect(links.describe({tenant:session.tenant,actor:session.actor,device:session.device})).toEqual({state:'unlinked',revision:0});
    }else{
      await links.link(session,expected,confirmed);const actor=await links.actor(session,expected,'PUBLIC-inflight-A');armed=true;await expect(links.assert(actor,true)).rejects.toThrow('AUTH_REVOKED');
      expect(links.describe(actor.scope)).toEqual({state:'active',revision:2});
    }
  }finally{vault.dispose();db.close();await e.close();}
});
