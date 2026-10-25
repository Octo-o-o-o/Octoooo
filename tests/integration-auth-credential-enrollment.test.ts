import {createHash,randomUUID} from 'node:crypto';
import {verifyRegistrationResponse} from '@simplewebauthn/server';
import {expect,it,vi} from 'vitest';
import {operationAuthFixture} from './integration-operation-auth-fixture.js';
import {syntheticAuthenticator} from './helpers/webauthn-authenticator-fixture.js';
import {fixtureTime} from './multi-device-fixture.js';

/** Construct a retained pre-Source9 credential from a real software-fixture
 * registration signature, without a new integration eligibility fence. No
 * existing credential, journal, metadata or replay record is deleted. */
async function legacy(f:Awaited<ReturnType<typeof operationAuthFixture>>){
  const device=syntheticAuthenticator(),challenge='PUBLIC-legacy-credential-construction',response=device.registration(challenge,f.origin,f.rpId),registration=await verifyRegistrationResponse({response,expectedChallenge:challenge,expectedOrigin:f.origin,expectedRPID:f.rpId,requireUserVerification:true}),info=registration.registrationInfo!;
  expect(registration.verified).toBe(true);const id=randomUUID(),value={id,nodeId:f.expected.nodeId,ownerId:f.vault.status().ownerId!,label:'PUBLIC retained original credential',credentialId:info.credential.id,publicKey:Buffer.from(info.credential.publicKey).toString('base64url'),counter:info.credential.counter,deviceType:info.credentialDeviceType,backedUp:info.credentialBackedUp,active:true,createdAt:fixtureTime};
  f.vault.withObservedTime(()=>f.db.transaction(()=>{f.vault.writeCaseObject('unified','human-credential:'+id,1,value);f.db.prepare('INSERT INTO personal_auth_credentials VALUES(?,?,?,1,1)').run(id,createHash('sha256').update(value.credentialId).digest('hex'),'human-credential:'+id);}).immediate());return{id,device};
}

it('requires a new exact-key UV ceremony and Recovery confirmation to enroll a retained Original credential',async()=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const old=await legacy(f);f.advance(1001);clock.mockImplementation(f.now);f.actor.scope.observedAt=f.now();expect(f.auth.list().credentials.find(c=>c.id===old.id)).toMatchObject({integrationEligible:false});
    const command=await f.prepare('PUBLIC-old-key-is-not-auto-eligible');await expect(f.asOwner(async()=>{const c=await f.auth.beginOperation('integration_command',command.target.spaceId,command.challengeId,f.expected);return f.auth.finishOperation(c.ceremonyId,old.device.assertion(c.options.challenge,f.origin,f.rpId),f.expected);})).rejects.toThrow('AUTH_REVOKED');
    await f.asOwner(async()=>{const c=await f.auth.beginIntegrationEnrollment(old.id,f.expected),signed=old.device.assertion(c.options.challenge,f.origin,f.rpId);
      await expect(f.auth.finishIntegrationEnrollment(c.ceremonyId,f.device.assertion(c.options.challenge,f.origin,f.rpId),'PUBLIC original Execution bridge fixture',f.expected)).rejects.toThrow('原始认证器');
      expect(await f.auth.finishIntegrationEnrollment(c.ceremonyId,signed,'PUBLIC original Execution bridge fixture',f.expected)).toEqual({integrationEnrolled:true,id:old.id});
      expect(await f.auth.finishIntegrationEnrollment(c.ceremonyId,signed,'PUBLIC retry does not re-enroll',f.expected)).toEqual({integrationEnrolled:true,id:old.id});
    });
    expect(f.auth.list().credentials.find(c=>c.id===old.id)).toMatchObject({integrationEligible:true});
    await f.asOwner(async()=>{const c=await f.auth.beginOperation('integration_command',command.target.spaceId,command.challengeId,f.expected),proof=await f.auth.finishOperation(c.ceremonyId,old.device.assertion(c.options.challenge,f.origin,f.rpId),f.expected);await f.domain.confirm(f.actor,command.challengeId,proof.proofRef);});
    const result=await f.application.commands.submit(f.actor,command.draft);expect(result.operationId).toBe(command.draft.operationId);
  }finally{await f.close();clock.mockRestore();}
});

it.each(['no-uv','revoked','recovery-failure']as const)('keeps retained credential ineligible after %s and never revives a revoked key',async mode=>{
  const clock=vi.spyOn(Date,'now').mockReturnValue(fixtureTime),f=await operationAuthFixture();try{
    const old=await legacy(f);f.advance(1001);clock.mockImplementation(f.now);await f.asOwner(async()=>{const c=await f.auth.beginIntegrationEnrollment(old.id,f.expected),signed=old.device.assertion(c.options.challenge,f.origin,f.rpId,{uv:mode!=='no-uv'});if(mode==='revoked')f.auth.revoke(old.id,f.expected);
      await expect(f.auth.finishIntegrationEnrollment(c.ceremonyId,signed,mode==='recovery-failure'?'PUBLIC wrong Recovery':'PUBLIC original Execution bridge fixture',f.expected)).rejects.toThrow(mode==='recovery-failure'?'恢复口令错误':mode==='revoked'?'原始认证器':'升级签名');
      if(mode==='revoked')await expect(f.auth.beginIntegrationEnrollment(old.id,f.expected)).rejects.toThrow('撤销');
    });expect(f.auth.list().credentials.find(c=>c.id===old.id)?.integrationEligible??false).toBe(false);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
  }finally{await f.close();clock.mockRestore();}
});
