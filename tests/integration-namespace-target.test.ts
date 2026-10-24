import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {randomUUID,createPublicKey} from 'node:crypto';
import {decodeIntegrationCommand,decodeHost2Ticket,type MemoryNamespace} from '../protocol/src/integration.js';
import type {IntegrationDraft} from '../apps/gateway/src/modules/personal/ports/integration.js';
import type {IntegrationProfileSelection} from '../apps/gateway/src/modules/execution/application/integration-host-directory.js';
import {integrationDigest,integrationNamespaceIdentities,integrationNamespaceSetDigest,verifyHost2Ticket,assertIntegrationNamespaceTicket} from '../protocol/src/integration-digest.js';
import {PersonalIntegrationIdentities} from '../apps/gateway/src/adapters/sqlite/personal-integration-identities.js';
import {composePersonalIntegrationCommands} from '../apps/gateway/src/gateway/personal-integration-runtime.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

const namespace:MemoryNamespace={ownerSystem:'octodesk',namespaceId:'PUBLIC-original-Namespace-fixture',ownerKind:'local_user',scopeLabel:'local'};
/** Actual Original Vault/Dispatch/link + sole SQLite Execution and signatures.
 * Seeded login and Native directory/ACL/Recovery facts are SYNTHETIC. No Native
 * process, actual Memory body or model/joint acceptance is exercised. */
async function fixture(){
  const f=await originalExecutionFixture(fixtureTime,['memory.get'],()=>fixtureTime,[namespace]);
  try{
    await f.ex.database.transact(f.scope,{reads:[{name:'session',table:'auth_sessions',where:{id:'fixture-session'}}],apply:rows=>{const s=rows.get('session')![0]!;return{result:null,writes:[{table:'auth_sessions',expectedRevision:s.revision,value:{...s,revision:String(BigInt(s.revision)+1n),strong_auth_at:fixtureTime}}]};}});
    const identities=new PersonalIntegrationIdentities(f.db,f.vault,f.ex.database,()=> 'PUBLIC Namespace Owner',()=>fixtureTime,f.dispatch),session={tenant:f.scope.tenant,actor:f.scope.actor,device:f.scope.device!,csrf:'PUBLIC seeded authentication',sessionId:'fixture-session',sessionGeneration:'1',strongAuthAt:fixtureTime};
    await identities.link(session,f.expected,{tenantId:session.tenant,actorId:session.actor,deviceId:session.device,expectedRevision:0});
    const actor=await identities.actor(session,f.expected,'PUBLIC-Namespace-control'),application=composePersonalIntegrationCommands({personalDb:f.db,personal:f.vault,dispatch:f.dispatch,database:f.ex.database,encryption:f.encryption,identities,installationId:'fixture-gateway',signing:f.ex.signing.privateKey});
    return{...f,actor,application,identities};
  }catch(error){await f.close();throw error;}
}

it('has full-tuple deterministic Namespace golden vectors and rejects wrong domains and old workspace tickets',()=>{
  const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')),n=f.namespaceTarget;
  expect(integrationNamespaceIdentities(n.namespaces)).toEqual(n.identities);expect(integrationNamespaceIdentities([...n.namespaces].reverse())).toEqual(n.identities);
  expect(integrationNamespaceSetDigest(n.namespaces)).toBe(n.namespaceSetDigest);expect(n.changedOwnerKindDigest).not.toBe(n.namespaceSetDigest);
  expect(()=>integrationNamespaceIdentities([...n.namespaces,n.sourceNamespace])).toThrow();expect(()=>integrationNamespaceIdentities([...n.namespaces,n.namespaces[0]])).toThrow();
  for(const c of n.commands)expect(decodeIntegrationCommand(c).workspaceId).toBeNull();
  for(const negative of n.negativeCommands)expect(()=>decodeIntegrationCommand(negative.command)).toThrow();
  for(const negative of n.negativeTickets)expect(()=>assertIntegrationNamespaceTicket(negative.ticket,n.invite)).toThrow();
  const ticket=verifyHost2Ticket(n.signedTicket,new Map([['golden-gateway',createPublicKey(f.pairing.pinnedGatewayKey)]]));expect(()=>assertIntegrationNamespaceTicket(ticket,n.invite)).not.toThrow();expect(()=>decodeHost2Ticket({...ticket,workspaceId:'PUBLIC-workspace'})).toThrow();
});

it('persists an actual typed resource with no Native workspace, then retains one original intent/effect and matching signed target',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();
  try{
    const row=JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_checkouts WHERE id=?').get(f.refs.checkoutId) as {data:string}).data);
    expect(row).toMatchObject({id:f.refs.checkoutId,mode:'native_memory_namespace_set',native_workspace_id:null,canonical_identity:integrationNamespaceSetDigest([namespace]),namespace_identities:integrationNamespaceIdentities([namespace])});expect(row.repository_id).toBeUndefined();
    expect(f.ex.raw.prepare("SELECT count(*) n FROM collaboration_checkouts WHERE json_extract(data,'$.mode')='native_workspace'").get()).toEqual({n:0});
    const draft=f.draft('PUBLIC-original-namespace-read'),first=await f.application.commands.submit(f.actor,draft);expect(await f.application.commands.submit(f.actor,draft)).toEqual(first);
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_grants').get()).toEqual({n:0});expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    const offer=(await f.application.integration.offer(f.host,f.host.actor))[0]!;expect(offer.command.workspaceId).toBeNull();
    const ticket=verifyHost2Ticket(offer.signedTicket,new Map([['fixture-gateway',f.ex.signing.publicKey]]));expect(ticket.namespaceTarget).toEqual(f.connection.namespaceTarget);expect(()=>assertIntegrationNamespaceTicket(ticket,f.invite)).not.toThrow();
  }finally{await f.close();clock.mockRestore();}
});

it.each(['target_id','namespace_set'] as const)('rejects same-epoch %s replacement through the actual directory CAS',async change=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();
  try{
    const selection:IntegrationProfileSelection=structuredClone(f.selection),manifest=structuredClone(f.connection.manifest);if(!selection.binding.namespaceTarget)throw Error('Expected Namespace fixture');
    if(change==='target_id'){selection.checkoutId=randomUUID();selection.binding.namespaceTarget.targetId=selection.checkoutId;}
    else{manifest.namespaces=[{...namespace,namespaceId:'PUBLIC-different-Namespace'}];selection.binding.namespaceIdentities=integrationNamespaceIdentities(manifest.namespaces);selection.binding.namespaceTarget.namespaceSetDigest=integrationNamespaceSetDigest(manifest.namespaces);}
    const challenge=await f.directory.begin(f.scope,f.host.actor,selection,fixtureTime),digest=integrationDigest({selection,manifest});await f.directory.record(f.host,f.directoryIdentity,{nonce:challenge.nonce,selection,manifest,digest});
    await expect(f.directory.approve(f.scope,f.host.actor,{digest,expectedInstanceRevision:'1',expectedCheckoutRevision:change==='target_id'?null:'1'},fixtureTime)).rejects.toThrow('FENCE_STALE');
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
  }finally{await f.close();clock.mockRestore();}
});

it('cannot turn a Namespace grant/resource into a task or real-workspace Memory command',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();
  try{
    const drafts=[{...f.draft('PUBLIC-wrong-workspace'),workspaceId:f.refs.checkoutId},{...f.draft('PUBLIC-wrong-task'),operation:'task.create'}];
    for(const draft of drafts)await expect(f.application.commands.submit(f.actor,draft as IntegrationDraft)).rejects.toThrow();
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});expect(f.dispatch.inspectBudget(f.grant.id)).toMatchObject({callsReserved:0,costReservedMicros:0});
  }finally{await f.close();clock.mockRestore();}
});

it('does not offer an accepted effect after its actual resource changes kind',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();
  try{
    const accepted=await f.application.commands.submit(f.actor,f.draft('PUBLIC-target-kind-changed'));
    await f.ex.database.transact({...f.scope,service:true},{reads:[{name:'target',table:'checkouts',where:{id:f.refs.checkoutId}}],apply:rows=>{const row=rows.get('target')![0]!;return{result:null,writes:[{table:'checkouts',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),mode:'native_workspace'}}]};}});
    expect(await f.application.integration.offer(f.host,f.host.actor)).toEqual([]);
    const row=JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_effects WHERE id=?').get(accepted.effectId) as {data:string}).data);expect(row).toMatchObject({state:'integration_unknown',reason:'final_target_changed'});expect(row.integration_signed_ticket).toBeUndefined();
  }finally{await f.close();clock.mockRestore();}
});
