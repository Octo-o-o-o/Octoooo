import {createPrivateKey,createPublicKey} from 'node:crypto';
import {createServer} from 'node:net';
import {existsSync,readFileSync,chmodSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {prepareHostIntegrationInvitation,acceptHostIntegrationApproval,configureHostIntegrationProfile,retainedHostIntegrationInvitations} from '../apps/agent-host/src/integration-pairing-files.js';
import {readHostFile,createHostDirectory,writeHostFileExclusive} from '../apps/agent-host/src/private-file.js';
import {discoverOctodeskIntegrationEndpoint} from '../apps/agent-host/src/octodesk-endpoint-discovery.js';
import {enrolledIntegrationHostFixture} from './helpers/integration-host-pairing-fixture.js';

it('retains the actual enrolled Host key, original invite and Native IDs, and generates private profiles without a handwritten credential',async()=>{
  const f=await enrolledIntegrationHostFixture(),socket=createServer(),endpoint=process.platform==='win32'?'\\\\.\\pipe\\anyvia-PUBLIC-pairing-files-'+process.pid:join(f.root,'native.sock');
  try{
    await new Promise<void>((resolve,reject)=>{socket.once('error',reject);socket.listen(endpoint,resolve);});if(process.platform!=='win32')chmodSync(endpoint,0o600);
    const before=readHostFile(join(f.home,'enrollment.key')),prepared=prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now);expect(prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now)).toEqual(prepared);
    unlinkSync(prepared.invitePath);expect(retainedHostIntegrationInvitations(f.home)).toMatchObject([{inviteId:prepared.invite.inviteId,state:'preparing',invitePath:null,approved:false}]);expect(prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now)).toEqual(prepared);
    const approval=f.approve(prepared.invite),accepted=acceptHostIntegrationApproval(f.home,prepared.invite.inviteId,approval,endpoint,f.now+600001),configured=configureHostIntegrationProfile(f.home,prepared.invite.inviteId,f.now+600001);
    expect(accepted.approval.credentialId).toBe(approval.credentialId);expect(configured.config.setup_only).toBe(false);expect(configured.requiresActualProbe).toBe(true);expect(configureHostIntegrationProfile(f.home,prepared.invite.inviteId,f.now+600001)).toEqual(configured);
    const profile=configured.config.integrations[0]!,credential=JSON.parse(readHostFile(profile.credentialFile).toString('utf8'));expect(credential.credentialId).toBe(approval.credentialId);expect(integrationKeyFingerprint(createPublicKey(createPrivateKey(credential.privateKey)))).toBe(prepared.invite.hostFingerprint);expect(readHostFile(join(f.home,'enrollment.key')).equals(before)).toBe(true);
    expect(profile.checkout_id).toBe(f.file.placement.checkoutId);expect(profile.binding.connectionId).toBe(prepared.invite.connectionId);expect(readHostFile(profile.instancePublicKeyFile).toString('utf8')).toBe(f.health.publicKey);expect(retainedHostIntegrationInvitations(f.home)).toMatchObject([{inviteId:prepared.invite.inviteId,approved:true}]);
    expect(JSON.stringify(configured.config)).not.toContain('PRIVATE KEY');expect(readFileSync(configured.configPath,'utf8')).not.toContain('PRIVATE KEY');expect(existsSync(join(f.home,'host-config.json'))).toBe(true);
    const profilePath=join(accepted.path,'profile.json');writeFileSync(profilePath,JSON.stringify({...profile,checkout_id:'PUBLIC-tampered-target'}));expect(()=>configureHostIntegrationProfile(f.home,prepared.invite.inviteId,f.now+600001)).toThrow('IDEMPOTENCY_CONFLICT');expect(readHostFile(join(f.home,'enrollment.key')).equals(before)).toBe(true);
  }finally{await new Promise<void>(resolve=>socket.close(()=>resolve()));await f.close();}
});

it('refuses imported placement tampering and foreign Native fingerprints before publishing an invitation',async()=>{
  const f=await enrolledIntegrationHostFixture();try{
    expect(()=>prepareHostIntegrationInvitation(f.home,{...f.file,placement:{...f.file.placement,checkoutId:'PUBLIC-forged-checkout'}},f.health,f.health.fingerprint,f.now)).toThrow('AUTH_REVOKED');
    expect(()=>prepareHostIntegrationInvitation(f.home,f.file,f.health,'sha256:'+'a'.repeat(64),f.now)).toThrow('TARGET_CHANGED');expect(existsSync(join(f.home,'integration-pairings'))).toBe(false);
    expect(()=>prepareHostIntegrationInvitation(f.home,f.file,{...f.health,publicKey:f.file.proposal.body.hostPublicKey},f.health.fingerprint,f.now)).toThrow('TARGET_CHANGED');
  }finally{await f.close();}
});

it('reads only the Native public locator and never repairs it or treats it as scoped authentication',async()=>{
  const f=await enrolledIntegrationHostFixture(),socket=createServer(),endpoint=process.platform==='win32'?'\\\\.\\pipe\\anyvia-PUBLIC-discovery-'+process.pid:join(f.root,'discovery.sock');
  try{
    await new Promise<void>((resolve,reject)=>{socket.once('error',reject);socket.listen(endpoint,resolve);});if(process.platform!=='win32')chmodSync(endpoint,0o600);
    const home=join(f.root,'native-selected-home');createHostDirectory(home);const locator={socket:endpoint,version:1,pid:process.pid,brandId:'octodesk',startedAt:new Date().toISOString()},path=join(home,'cli-control.handshake.json');writeHostFileExclusive(path,JSON.stringify(locator));createHostDirectory(join(home,'cli-control.token'));
    expect(discoverOctodeskIntegrationEndpoint(home)).toEqual({endpoint,brandId:'octodesk',pid:process.pid,startedAt:locator.startedAt});expect(readHostFile(path).toString('utf8')).toBe(JSON.stringify(locator));expect(existsSync(join(f.home,'integration-pairings'))).toBe(false);
    const future=join(f.root,'future-native-home');createHostDirectory(future);writeHostFileExclusive(join(future,'cli-control.handshake.json'),JSON.stringify({...locator,version:2}));expect(()=>discoverOctodeskIntegrationEndpoint(future)).toThrow('INVALID_REQUEST');expect(readHostFile(join(future,'cli-control.handshake.json')).toString('utf8')).toContain('"version":2');
  }finally{await new Promise<void>(resolve=>socket.close(()=>resolve()));await f.close();}
});
