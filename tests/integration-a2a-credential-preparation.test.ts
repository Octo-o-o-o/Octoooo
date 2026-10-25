import {it,expect,vi} from 'vitest';
import {createHash,generateKeyPairSync} from 'node:crypto';
import type {IntegrationBudget} from '@anyvia/contracts/integration';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {PersonalIntegrationA2ACredentials} from '../apps/gateway/src/adapters/sqlite/personal-integration-a2a-credentials.js';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';
import {validOwnerResponse} from '../apps/web/src/owner/responses.js';

// Actual Original encrypted SQLite/grant/connection. Identity/Native pairing
// ports remain synthetic. No receiver approval, model, or production activation.
async function fixture(){
 const f=await originalExecutionFixture(),a={...f.actor,scope:{...f.actor.scope,session:{id:'PUBLIC-owner-session',generation:'1'}}};
 const identity={assert:async()=>{},assertCurrent:()=>{},delegatedActor:vi.fn(async()=>a)};
 const service=()=>new PersonalIntegrationA2ACredentials(f.db,f.vault,f.dispatch,identity,f.intents,'http://127.0.0.1:18790/v3/a2a',()=>a.strongAuthAt);
 const jwk=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey.export({format:'jwk'});
 const input={id:'PUBLIC-credential-prepare',clientId:'PUBLIC-client',name:'PUBLIC fixture',connectionId:f.connection.connectionId,workspaceId:f.connection.manifest.workspaces[0]!.id,publicKey:{kty:'EC' as const,crv:'P-256' as const,x:jwk.x!,y:jwk.y!},operations:['task.create','task.get']as const,budget:(f.draft('PUBLIC-policy').payload as {budget:IntegrationBudget}).budget,commandTtlMs:30000,expiresAt:a.strongAuthAt+60000};
 return{...f,a,identity,service,input:()=>({...input,operations:[...input.operations]})};
}
it('persists preparation without activating its secret, and never regenerates a lost secret on retry',async()=>{
 const f=await fixture();try{
  const first=await f.service().prepare(f.a,f.input());expect(first.credential.state).toBe('prepared');expect(first.token).toMatch(/^ava2a_/);
  const response={kind:'a2a_credential_prepared',...first},request=JSON.stringify({action:'integration.a2a.prepare',input:f.input()}),path='/v3/owner/personal/execution';
  expect(validOwnerHttpContract('personal-execution',response)).toBe(true);expect(await validOwnerResponse('personal-execution',path,response,request)).toBe(true);
  expect(await validOwnerResponse('personal-execution',path,{...response,credential:{...first.credential,state:'active'}},request)).toBe(false);
  expect(await validOwnerResponse('personal-execution',path,{...response,credential:{...first.credential,connectionId:'PUBLIC-other-connection'}},request)).toBe(false);
  expect(await validOwnerResponse('personal-execution',path,{...response,token:'ava2a_PUBLIC-other-credential.'+'a'.repeat(43)},request)).toBe(false);
  const other=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey.export({format:'jwk'});
  const otherJkt=createHash('sha256').update(JSON.stringify({crv:other.crv,kty:other.kty,x:other.x,y:other.y})).digest('base64url');
  const wrongKey={...response,credential:{...first.credential,jkt:otherJkt}};
  expect(validOwnerHttpContract('personal-execution',wrongKey)).toBe(true);
  expect(await validOwnerResponse('personal-execution',path,wrongKey,request)).toBe(false);
  const repeated=await f.service().prepare(f.a,f.input());expect(repeated).toEqual({credential:first.credential,token:null});
  expect(await validOwnerResponse('personal-execution',path,{kind:'a2a_credential_prepared',...repeated},request)).toBe(true);
  await expect(f.service().authenticate('DPoP '+first.token,'PUBLIC-request','PUBLIC-not-a-proof','POST',first.credential.endpoint)).rejects.toThrow('AUTH_REVOKED');expect(f.identity.delegatedActor).not.toHaveBeenCalled();
  expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:0});
  expect(await f.service().list(f.a,f.connection.connectionId)).toEqual([first.credential]);
  const row=f.db.prepare("SELECT envelope FROM personal_objects WHERE id GLOB 'integration-a2a-credential:*'").get()as {envelope:unknown};expect(JSON.stringify(row)).not.toContain(first.token);
 }finally{await f.close();}
});
it('keeps the original public key, epoch and scope after an idempotency conflict and explicit revocation',async()=>{
 const f=await fixture();try{
  const first=await f.service().prepare(f.a,f.input());await expect(f.service().prepare(f.a,{...f.input(),clientId:'PUBLIC-other-client'})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
  const revoked=await f.service().revoke(f.a,first.credential.connectionId,first.credential.id,first.credential.revision);expect(revoked).toMatchObject({state:'revoked',revision:2,policyRevision:'1',credentialEpoch:first.credential.credentialEpoch,jkt:first.credential.jkt});
  const response={kind:'a2a_credentials',connectionId:first.credential.connectionId,items:[revoked]},request=JSON.stringify({action:'integration.a2a.revoke',connectionId:revoked.connectionId,id:revoked.id,expectedRevision:1}),path='/v3/owner/personal/execution';expect(await validOwnerResponse('personal-execution',path,response,request)).toBe(true);expect(await validOwnerResponse('personal-execution',path,{...response,items:[{...revoked,state:'prepared'}]},request)).toBe(false);expect(validOwnerHttpContract('personal-execution',{...response,token:'PUBLIC-disallowed-secret'})).toBe(false);
  await expect(f.service().prepare(f.a,f.input())).rejects.toThrow('AUTH_REVOKED');expect(await f.service().list(f.a,f.connection.connectionId)).toEqual([revoked]);
 }finally{await f.close();}
});
it('does not issue a replacement when an encrypted preparation is missing but its original Recovery metadata survives',async()=>{
 const f=await fixture();try{
  await f.service().prepare(f.a,f.input());
  // Deliberate fixture corruption, never a production repair/deletion path.
  f.db.prepare("DELETE FROM personal_objects WHERE id GLOB 'integration-a2a-credential:*'").run();
  await expect(f.service().prepare(f.a,f.input())).rejects.toThrow('RESTORE_QUARANTINED');
  expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id GLOB 'integration-a2a-credential:*'").get()).toEqual({n:0});
 }finally{await f.close();}
});
it('rechecks preparation at the final Owner secret writer after revocation or scope loss',async()=>{
 const f=await fixture();try{
  const service=f.service(),first=await service.prepare(f.a,f.input()),write=vi.fn();
  expect(()=>service.assertPreparation(f.a,first.credential)).toThrow('CAPABILITY_UNVERIFIED');
  f.vault.withObservedTime(()=>f.db.transaction(()=>{service.assertPreparation(f.a,first.credential);write();}).immediate());expect(write).toHaveBeenCalledOnce();
  await service.revoke(f.a,first.credential.connectionId,first.credential.id,first.credential.revision);
  expect(()=>f.vault.withObservedTime(()=>f.db.transaction(()=>{service.assertPreparation(f.a,first.credential);write();}).immediate())).toThrow('FENCE_STALE');expect(write).toHaveBeenCalledOnce();
  const second=await service.prepare(f.a,{...f.input(),id:'PUBLIC-second-credential'});
  f.dispatch.revokeOwnerGrant(f.grant.id,f.grant.revision,f.expected);const status=f.vault.status(),current={...f.a,ownerBoundary:{nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}};
  expect(()=>f.vault.withObservedTime(()=>f.db.transaction(()=>{service.assertPreparation(current,second.credential);write();}).immediate())).toThrow('AUTH_REVOKED');expect(write).toHaveBeenCalledOnce();
 }finally{await f.close();}
});

it('reopened preparations reject new IDs for the same live client or public key until explicit revocation',async()=>{
 const f=await fixture();try{
  const first=await f.service().prepare(f.a,f.input());
  await expect(f.service().prepare(f.a,{...f.input(),id:'PUBLIC-replacement-id'})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
  await expect(f.service().prepare(f.a,{...f.input(),id:'PUBLIC-replacement-id',clientId:'PUBLIC-other-client'})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
  const other=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey.export({format:'jwk'}),publicKey={kty:'EC' as const,crv:'P-256' as const,x:other.x!,y:other.y!};
  await expect(f.service().prepare(f.a,{...f.input(),id:'PUBLIC-replacement-id',publicKey})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
  const distinct=await f.service().prepare(f.a,{...f.input(),id:'PUBLIC-distinct-client-id',clientId:'PUBLIC-other-client',publicKey});expect(distinct.credential.state).toBe('prepared');
  expect((await f.service().list(f.a,f.connection.connectionId)).map(v=>v.id)).toHaveLength(2);
  await f.service().revoke(f.a,first.credential.connectionId,first.credential.id,first.credential.revision);
  const replacement=await f.service().prepare(f.a,{...f.input(),id:'PUBLIC-replacement-id'});expect(replacement.credential.state).toBe('prepared');expect(replacement.credential.credentialEpoch).not.toBe(first.credential.credentialEpoch);
 }finally{await f.close();}
});
