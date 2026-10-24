import {expect,it,vi} from 'vitest';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';
import {decodeIntegrationCommand,INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {signIntegrationOwnerMapping,signIntegrationStrongRequest,verifyIntegrationStrongResponse,integrationStrongCommandInputDigest} from '@anyvia/contracts/integration-strong-auth';
import type {OriginalMemoryRecoveryAuthority} from '../apps/gateway/src/modules/personal/ports/integration-memory-source.js';

async function fixture(){
 const f=await operationAuthFixture(),p=await f.prepare('PUBLIC-wire-original-command'),proof=await f.prove(p);await f.confirm(p,proof.proofRef);await f.application.commands.submit(f.actor,p.draft);
 const command=decodeIntegrationCommand(f.application.intents.inspect(f.actor,p.draft.connectionId,p.draft.operationId)!.command),a=f.connection.approval;
 const mapping=signIntegrationOwnerMapping({format:'octodesk.native.owner-mapping/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:a.schemaDigest,mappingId:'PUBLIC-original-native-pairing',mappingRevision:a.connectionEpoch,native:{instanceId:a.octodeskInstanceId,fingerprint:a.instanceFingerprint,principalKey:'local/原用户',actorId:'PUBLIC-native-owner',tenantId:null},remote:{actorId:a.actorId,tenantId:a.tenantId,deviceId:a.deviceId,hostId:a.hostId},connectionId:a.connectionId,connectionEpoch:a.connectionEpoch,credentialId:a.credentialId,grantRef:a.grantRef,inviteDigest:a.inviteDigest,approval:{bindingDigest:a.bindingDigest,scopeDigest:a.scopeDigest,approvedAt:a.approvedAt,confirmationId:'PUBLIC-original-native-confirmation'},issuedAt:fixtureTime,expiresAt:a.grantExpiresAt},f.nativeKeys.privateKey);
 const request=signIntegrationStrongRequest({format:'octodesk.native.strong-request/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest:a.schemaDigest,nativeChallengeId:'PUBLIC-durable-native-UV-request',nativeChallengeNonce:Buffer.alloc(32,11).toString('base64url'),nativeBootId:f.connection.manifest.bootId,phase:'admission',strongAuthRef:p.challengeId,proofId:null,proofDigest:null,connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,operationId:command.operationId,payloadDigest:command.payloadDigest,commandInputDigest:integrationStrongCommandInputDigest(command),commandDigest:integrationDigest(command),ownerMapping:mapping,issuedAt:fixtureTime,expiresAt:command.deadline},f.nativeKeys.privateKey);
 let reads=0,hook=()=>{};
 // Explicit component Recovery observation, not a real independent service.
 const recovery:OriginalMemoryRecoveryAuthority={memorySourceHead:async()=>{reads++;hook();const head={authorityFingerprint:integrationDigest('PUBLIC-fixture-recovery'),sequence:String(reads),recordsDigest:integrationDigest('PUBLIC-head-'+reads),observedAt:f.now(),complete:true as const};return{head,assertCurrent:()=>{if(f.now()-head.observedAt>=30000)throw Error('PUBLIC stale Recovery');}};}};
 const issuer={kid:'fixture-gateway',key:f.ex.signing.privateKey,assertCurrent:()=>{}};
 return{...f,request,issuer,recovery,onHead:(fn:()=>void)=>{hook=fn;},headReads:()=>reads};
}
it('produces wire UV only from real Original WebAuthn verification and the sole consumed Dispatch; exact retries retain bytes',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  const first=await f.domain.authorizeWire(f.request,f.issuer,f.recovery),second=await f.domain.authorizeWire(f.request,f.issuer,f.recovery);expect(second.response).toEqual(first.response);expect(first.response.authorized).toBe(true);
  if(!first.response.authorized)throw Error();
  const verified=verifyIntegrationStrongResponse(first.response,{request:f.request,binding:first.response.proof.binding,issuer:{kid:f.issuer.kid,key:f.ex.signing.publicKey,enabled:true,revokedAt:null}},{nativeBootId:f.request.nativeBootId,requestStartedAt:fixtureTime,responseReceivedAt:fixtureTime,monotonicElapsedMs:1});expect(verified).toEqual(first.response);
  expect(first.response.proof.binding.executionGrantRef).not.toBe(first.response.proof.binding.scopeGrantId);expect(first.response.proof.proofId).not.toBe(f.request.strongAuthRef);
  expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});first.assertCurrent();
 }finally{await f.close();clock.mockRestore();}
});
it('retains the frozen response after unknown Recovery confirmation and forbids a replacement admission nonce',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  f.onHead(()=>{if(f.headReads()===2)throw Error('PUBLIC response anchor unknown');});await expect(f.domain.authorizeWire(f.request,f.issuer,f.recovery)).rejects.toThrow('PUBLIC response anchor unknown');
  f.onHead(()=>{});const result=await f.domain.authorizeWire(f.request,f.issuer,f.recovery);expect(result.response.authorized).toBe(true);
  const {signature,...original}=f.request;void signature;
  const other=signIntegrationStrongRequest({...original,nativeChallengeId:'PUBLIC-forbidden-replacement'},f.nativeKeys.privateKey);await expect(f.domain.authorizeWire(other,f.issuer,f.recovery)).rejects.toThrow('DELIVERY_UNKNOWN');
  expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
 }finally{await f.close();clock.mockRestore();}
});
it('rechecks credential revocation and expiry at the actual response writer after asynchronous checks',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  const result=await f.domain.authorizeWire(f.request,f.issuer,f.recovery);f.asOwner(()=>f.auth.revoke(f.credential.id,f.expected));expect(()=>result.assertCurrent()).toThrow();await expect(f.domain.authorizeWire(f.request,f.issuer,f.recovery)).rejects.toThrow();
 }finally{await f.close();clock.mockRestore();}
});
it('will not re-sign a retained response to extend the original UV or request expiry',async()=>{
 const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await fixture();try{
  const result=await f.domain.authorizeWire(f.request,f.issuer,f.recovery);f.advance(25001);clock.mockImplementation(f.now);expect(()=>result.assertCurrent()).toThrow();await expect(f.domain.authorizeWire(f.request,f.issuer,f.recovery)).rejects.toThrow();
 }finally{await f.close();clock.mockRestore();}
});
