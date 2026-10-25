import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {counterSignHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {PersonalIntegrationPairingSetups,type IntegrationPairingPlacement} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing.js';
import {PersonalIntegrationPairingPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-placement.js';
import type {IntegrationPairingInput} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

/** Real isolated Original/Execution stores and link/permission/metadata path.
 * Host key, Native manifest and Recovery hook are fixtures. No Native calls,
 * physical UV, real Recovery or product/joint acceptance is asserted. */
async function setupFixture(){
  const f=await operationAuthFixture();try{
    const host=generateKeyPairSync('ed25519');
    await f.ex.database.transact(f.actor.scope,{reads:[{name:'node',table:'nodes',where:{id:f.refs.nodeId}}],apply:rows=>{const node=rows.get('node')![0]!;return{result:null,writes:[{table:'nodes',expectedRevision:node.revision,value:{...node,revision:String(BigInt(node.revision)+1n),enrollment_public_key:host.publicKey.export({type:'spki',format:'pem'}).toString(),enrollment_key:integrationKeyFingerprint(host.publicKey)}}]};}});
    const placement=new PersonalIntegrationPairingPlacement(f.ex.database,f.identities,'default',f.now),make=(port:IntegrationPairingPlacement=placement)=>new PersonalIntegrationPairingSetups(f.db,f.vault,f.dispatch,f.application.permissions,f.identities,port,{kid:'fixture-gateway',key:f.ex.signing.privateKey},f.now);
    const input:IntegrationPairingInput={operationId:randomUUID(),hostId:f.refs.nodeId,manifest:structuredClone(f.connection.manifest),instancePublicKey:f.nativeKeys.publicKey.export({type:'spki',format:'pem'}).toString(),confirmedInstanceFingerprint:f.connection.manifest.instanceFingerprint,workspaceId:f.connection.manifest.workspaces[0]!.id,namespaceIds:[],operations:['task.get'],receivers:[],purposes:['user-request'],grantExpiresAt:fixtureTime+3600000,maxCalls:2,maxCostMicros:0};
    const grantCount=()=>f.db.prepare("SELECT count(*) n FROM personal_objects WHERE kind='dispatch_grant'").get()as {n:number};
    return{...f,host,placement,make,input,grantCount};
  }catch(error){await f.close();throw error;}
}

it('fixes setup IDs before placement and atomically publishes one Original grant/proposal on exact concurrent retry',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();try{
    const before=f.grantCount().n,domain=f.make(),[a,b]=await Promise.all([domain.prepare(f.actor,f.input),domain.prepare(f.actor,f.input)]);
    expect(a).toEqual(b);expect(a.state).toBe('proposed');expect(f.grantCount().n).toBe(before+1);expect(f.db.prepare('SELECT count(*) n FROM personal_integration_pairing_setups').get()).toEqual({n:1});
    expect(f.dispatch.inspectGrant(a.grantId!).integrationScope).toEqual(a.scope);
    const target=JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_checkouts WHERE id=?').get(a.selection.checkoutId)as {data:string}).data),profile=JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_profiles WHERE id=?').get(a.profileId)as {data:string}).data);
    expect(target).toMatchObject({provisioned:false,mode:'native_workspace',native_workspace_id:f.input.workspaceId,integration_setup_id:a.id});expect(profile.providers).toEqual([]);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    const invite=counterSignHostIntegrationPairingProposal(a.proposal!,{tenantId:a.scope.tenantId,actorId:a.scope.actorId,deviceId:a.scope.deviceId,hostId:a.host.hostId,authorityEpoch:a.host.authorityEpoch,instanceId:a.scope.instanceId,instanceFingerprint:a.scope.instanceFingerprint,gatewayKeys:new Map([['fixture-gateway',f.ex.signing.publicKey]])},f.host.privateKey,f.now());
    expect(invite.connectionId).toBe(a.selection.binding.connectionId);expect(invite.grantRef).toBe(a.grantId);
    await expect(domain.prepare(f.actor,{...f.input,maxCalls:3})).rejects.toThrow('IDEMPOTENCY_CONFLICT');expect(f.grantCount().n).toBe(before+1);
  }finally{await f.close();clock.mockRestore();}
});

it('reconciles a committed placement whose ACK was lost without allocating new target IDs or an extra grant',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();try{
    let lose=true;const domain=f.make({host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(actor,setup,assertOriginal,predecessor)=>{await f.placement.reserve(actor,setup,assertOriginal,predecessor);if(lose){lose=false;throw Error('PUBLIC placement ACK unknown');}}}),before=f.grantCount().n;
    await expect(domain.prepare(f.actor,f.input)).rejects.toThrow('PUBLIC placement ACK unknown');expect(f.grantCount().n).toBe(before);
    const rows=f.db.prepare('SELECT id FROM personal_integration_pairing_setups').all();expect(rows).toHaveLength(1);
    const value=await domain.prepare(f.actor,f.input);expect(value.id).toBe((rows[0]as {id:string}).id);expect(f.grantCount().n).toBe(before+1);expect(await domain.prepare(f.actor,f.input)).toEqual(value);
  }finally{await f.close();clock.mockRestore();}
});

it('withholds a committed proposal until its Original Recovery watermark is confirmed, then returns the same receipt',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();try{
    let lose=true;f.freshHook(async()=>{if(lose&&f.db.prepare('SELECT count(*) n FROM personal_integration_pairing_setups WHERE revision=2').get()&&Number((f.db.prepare('SELECT count(*) n FROM personal_integration_pairing_setups WHERE revision=2').get()as {n:number}).n)>0){lose=false;throw Error('PUBLIC latest setup anchor unknown');}});
    const domain=f.make(),before=f.grantCount().n;await expect(domain.prepare(f.actor,f.input)).rejects.toThrow('PUBLIC latest setup anchor unknown');expect(f.grantCount().n).toBe(before+1);
    const v=await domain.prepare(f.actor,f.input);expect(v.revision).toBe(2);expect(await domain.prepare(f.actor,f.input)).toEqual(v);expect(f.grantCount().n).toBe(before+1);
  }finally{await f.close();clock.mockRestore();}
});

it('rejects changed Host security facts at the final Original grant boundary and retains the inert intent for diagnosis',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();try{
    const before=f.grantCount().n,domain=f.make({host:f.placement.host.bind(f.placement),assertReserved:f.placement.assertReserved.bind(f.placement),reserve:async(actor,setup,assertOriginal,predecessor)=>{await f.placement.reserve(actor,setup,assertOriginal,predecessor);await f.ex.database.transact(actor.scope,{reads:[{name:'node',table:'nodes',where:{id:f.refs.nodeId}}],apply:rows=>{const node=rows.get('node')![0]!;return{result:null,writes:[{table:'nodes',expectedRevision:node.revision,value:{...node,revision:String(BigInt(node.revision)+1n),resource_fence:String(BigInt(String(node.resource_fence))+1n)}}]};}});}});
    await expect(domain.prepare(f.actor,f.input)).rejects.toThrow('TARGET_CHANGED');expect(f.grantCount().n).toBe(before);expect(f.db.prepare('SELECT revision FROM personal_integration_pairing_setups').get()).toEqual({revision:1});
    await expect(f.make().prepare(f.actor,f.input)).rejects.toThrow('TARGET_CHANGED');
  }finally{await f.close();clock.mockRestore();}
});

it('fails closed on a missing pending profile and cannot silently backfill a partial reservation',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();try{
    const v=await f.make().prepare(f.actor,f.input);f.ex.raw.prepare('DELETE FROM collaboration_profiles WHERE id=?').run(v.profileId);
    await expect(f.placement.reserve(f.actor,v,()=>f.make().assertOriginalCurrent(f.actor,v))).rejects.toThrow('FENCE_STALE');expect(f.ex.raw.prepare('SELECT id FROM collaboration_profiles WHERE id=?').get(v.profileId)).toBeUndefined();
  }finally{await f.close();clock.mockRestore();}
});

it('rejects an unknown schema and a false Native fingerprint before creating a setup or Original grant',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();try{
    const before=f.grantCount().n,domain=f.make();await expect(domain.prepare(f.actor,{...f.input,manifest:{...f.input.manifest,schemaDigest:'sha256:'+'f'.repeat(64)}})).rejects.toThrow('PROTOCOL_INCOMPATIBLE');
    await expect(domain.prepare(f.actor,{...f.input,confirmedInstanceFingerprint:'sha256:'+'f'.repeat(64)})).rejects.toThrow('TARGET_CHANGED');expect(f.db.prepare('SELECT count(*) n FROM personal_integration_pairing_setups').get()).toEqual({n:0});expect(f.grantCount().n).toBe(before);
  }finally{await f.close();clock.mockRestore();}
});

it('preserves protocol-valid opaque Native namespace IDs and purpose labels in the actual Original setup saga',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await setupFixture();try{
    const namespace={ownerSystem:'octodesk' as const,namespaceId:'opaque:PUBLIC/local/namespace',ownerKind:'local_user' as const,scopeLabel:'local' as const},input:IntegrationPairingInput={...f.input,workspaceId:null,namespaceIds:[namespace.namespaceId],operations:['memory.query'],purposes:['user/request'],manifest:{...f.input.manifest,workspaces:[],namespaces:[namespace],capabilities:{...f.input.manifest.capabilities,observe:['memory.query'],execute:[]}}};
    const value=await f.make().prepare(f.actor,input);expect(value.scope.namespaces).toEqual([namespace]);expect(value.scope.purposes).toEqual(['user/request']);expect(value.proposal?.body.namespaces[0]?.namespaceId).toBe(namespace.namespaceId);expect(value.selection.workspaceId).toBeNull();
    const target=JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_checkouts WHERE id=?').get(value.selection.checkoutId)as {data:string}).data);expect(target).toMatchObject({mode:'native_memory_namespace_set',native_workspace_id:null,provisioned:false});expect(f.dispatch.inspectGrant(value.grantId!).integrationScope?.namespaces).toEqual([namespace]);
  }finally{await f.close();clock.mockRestore();}
});
