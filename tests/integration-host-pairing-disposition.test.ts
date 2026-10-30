import {createPublicKey,sign,X509Certificate} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {expect,it,vi} from 'vitest';
import {canonicalHost} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {signIntegrationPairingDisposition} from '@anyvia/contracts/integration-pairing-disposition';
import {verifyHostIntegrationPairingDispositionFile,verifyRetainedHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-disposition';
import {prepareHostIntegrationInvitation,acceptHostIntegrationDisposition,acceptHostIntegrationApproval,configureHostIntegrationProfile,retainedHostIntegrationInvitations} from '../apps/agent-host/src/integration-pairing-files.js';
import {assertHostSetupConfiguration} from '../apps/agent-host/src/host-enrollment.js';
import {createHostDirectory,writeHostFileExclusive,readHostFile} from '../apps/agent-host/src/private-file.js';
import {enrolledIntegrationHostFixture} from './helpers/integration-host-pairing-fixture.js';

// Real isolated Host enrollment/files, synthetic Native signatures and public
// directory. These are not real Native fences, GUI approval or joint acceptance.
it('recovers only retained evidence after Host certificate expiry and keeps every live admission closed',async()=>{
 const f=await enrolledIntegrationHostFixture();try{
  const prepared=prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now),cert=readHostFile(join(f.home,'host-client.pem')),key=readHostFile(join(f.home,'enrollment.key')),config=JSON.parse(readHostFile(join(f.home,'host-config.json')).toString('utf8'));
  const now=Date.parse(new X509Certificate(cert).validTo)+1,disposition=signIntegrationPairingDisposition(prepared.invite,{fenceId:'PUBLIC/expired-cert/negative',fenceRevision:'1',fencedAt:now,reason:'invite_expired',nativeManifestDigest:integrationDigest(f.manifest)},f.nativeKeys.privateKey);
  vi.spyOn(Date,'now').mockReturnValue(now);
  expect(retainedHostIntegrationInvitations(f.home)).toMatchObject([{inviteId:prepared.invite.inviteId,state:'invited',approved:false}]);
  expect(()=>assertHostSetupConfiguration(config)).toThrow('AUTH_REVOKED');
  expect(()=>prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now)).toThrow('AUTH_REVOKED');
  expect(()=>acceptHostIntegrationApproval(f.home,prepared.invite.inviteId,f.approve(prepared.invite),'PUBLIC-no-socket',f.now)).toThrow('AUTH_REVOKED');
  expect(()=>configureHostIntegrationProfile(f.home,prepared.invite.inviteId,f.now)).toThrow('AUTH_REVOKED');
  expect(()=>acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,{...disposition,proof:'A'.repeat(86)},f.manifest,now)).toThrow('AUTH_REVOKED');
  expect(()=>acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,disposition,{...f.manifest,providerBuild:'PUBLIC-foreign-manifest'},now)).toThrow('TARGET_CHANGED');
  const configPath=join(f.home,'host-config.json'),configBytes=readHostFile(configPath);writeFileSync(configPath,canonicalHost({...config,authority_epoch:'PUBLIC-tampered-authority'}));
  expect(()=>retainedHostIntegrationInvitations(f.home)).toThrow('TARGET_CHANGED');expect(()=>acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,disposition,f.manifest,now)).toThrow('TARGET_CHANGED');writeFileSync(configPath,configBytes);
  const imported=acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,disposition,f.manifest,now),bytes=readHostFile(imported.completionPath),directory=join(f.home,'integration-pairings',integrationDigest(prepared.invite.inviteId).slice(7));
  expect(retainedHostIntegrationInvitations(f.home)).toMatchObject([{state:'fenced',approved:false}]);
  unlinkSync(imported.completionPath);expect(retainedHostIntegrationInvitations(f.home)).toMatchObject([{state:'fencing'}]);
  expect(acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,disposition,f.manifest,now)).toEqual(imported);expect(readHostFile(imported.completionPath).equals(bytes)).toBe(true);
  expect(['approval.json','credential.json','profile.json','endpoint.json'].some(name=>existsSync(join(directory,name)))).toBe(false);
  expect(readHostFile(join(f.home,'host-client.pem')).equals(cert)).toBe(true);expect(readHostFile(join(f.home,'enrollment.key')).equals(key)).toBe(true);
 }finally{vi.restoreAllMocks();await f.close();}
});
it('retains a negative intent and exact public completion across local publication loss without a credential/profile',async()=>{
 const f=await enrolledIntegrationHostFixture();try{
  const prepared=prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now),now=f.now+600001,disposition=signIntegrationPairingDisposition(prepared.invite,{fenceId:'PUBLIC/original/Native/fence',fenceRevision:'1',fencedAt:now,reason:'invite_expired',nativeManifestDigest:integrationDigest(f.manifest)},f.nativeKeys.privateKey),key=readHostFile(join(f.home,'enrollment.key'));
  vi.spyOn(Date,'now').mockReturnValue(now);
  const imported=acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,disposition,f.manifest,now),bytes=readHostFile(imported.completionPath),directory=join(f.home,'integration-pairings',integrationDigest(prepared.invite.inviteId).slice(7));
  expect(imported.connectionId).toBe(prepared.invite.connectionId);expect(retainedHostIntegrationInvitations(f.home)).toMatchObject([{inviteId:prepared.invite.inviteId,state:'fenced',approved:false}]);
  expect(['approval.json','credential.json','profile.json','endpoint.json'].some(name=>existsSync(join(directory,name)))).toBe(false);expect(readHostFile(join(f.home,'enrollment.key')).equals(key)).toBe(true);
  expect(()=>acceptHostIntegrationApproval(f.home,prepared.invite.inviteId,f.approve(prepared.invite),'PUBLIC-no-socket-ever-needed',now)).toThrow('AUTH_REVOKED');
  unlinkSync(imported.completionPath);expect(retainedHostIntegrationInvitations(f.home)).toMatchObject([{state:'fencing'}]);
  expect(acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,disposition,f.manifest,now)).toEqual(imported);expect(readHostFile(imported.completionPath).equals(bytes)).toBe(true);
  expect(readdirSync(directory).filter(name=>name.startsWith('d-intent-'))).toHaveLength(1);
 }finally{vi.restoreAllMocks();await f.close();}
});
it('reads an actual frozen SDK42 shape after upgrade and imports its fence without changing original pins or bytes',async()=>{
 const f=await enrolledIntegrationHostFixture();try{
  const old=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.23.0/golden.json',import.meta.url),'utf8')).pairing.invite,{gatewayProof:_gateway,...current}=f.file.proposal;void _gateway;
  const body={...current.body,contractVersion:old.contractVersion,schemaDigest:old.schemaDigest,fixturesDigest:old.fixturesDigest},gatewayProof=sign(null,Buffer.from(canonicalHost(body)),f.gatewayKeys.privateKey).toString('base64url'),invite={...body,gatewayProof,hostProof:sign(null,Buffer.from(canonicalHost(body)),f.hostKey).toString('base64url')},proposal={format:f.file.proposal.format,body,gatewayProof},unsigned={format:f.file.format,proposal,placement:f.file.placement,issuerKid:f.file.issuerKid},file={...unsigned,proof:sign(null,Buffer.from(canonicalHost(unsigned)),f.gatewayKeys.privateKey).toString('base64url')};
  const parent=join(f.home,'integration-pairings'),bucket=join(parent,integrationDigest(body.inviteId).slice(7));createHostDirectory(parent);createHostDirectory(bucket);
  const entries={'pairing-file.json':file,'proposal.json':proposal,'invite.json':invite,'native-health.json':{...f.health,contractVersion:body.contractVersion,schemaDigest:body.schemaDigest,fixturesDigest:body.fixturesDigest}};
  for(const[name,value]of Object.entries(entries))writeHostFileExclusive(join(bucket,name),canonicalHost(value)+'\n');
  const trust={gatewayKeys:new Map([[f.file.issuerKid,f.gatewayKeys.publicKey]]),hostPublicKey:createPublicKey(f.hostKey),instancePublicKey:f.nativeKeys.publicKey},saved=readHostFile(join(bucket,'invite.json'));
  expect(verifyRetainedHostIntegrationPairingFile(file,invite,trust)).toEqual(file);expect(retainedHostIntegrationInvitations(f.home)).toMatchObject([{inviteId:invite.inviteId,state:'invited',connectionId:invite.connectionId}]);
  const now=f.now+600001;vi.spyOn(Date,'now').mockReturnValue(now);const disposition=signIntegrationPairingDisposition(invite,{fenceId:'PUBLIC/native/SDK42/original-fence',fenceRevision:'1',fencedAt:now,reason:'invite_expired',nativeManifestDigest:integrationDigest(f.manifest)},f.nativeKeys.privateKey),result=acceptHostIntegrationDisposition(f.home,invite.inviteId,disposition,f.manifest,now),parsed=JSON.parse(readHostFile(result.completionPath).toString('utf8'));
  expect(verifyHostIntegrationPairingDispositionFile(parsed,trust,now).invite.contractVersion).toBe('1.23.0');expect(parsed.invite.schemaDigest).toBe(old.schemaDigest);expect(parsed.invite.fixturesDigest).toBe(old.fixturesDigest);expect(readHostFile(join(bucket,'invite.json')).equals(saved)).toBe(true);
  expect(retainedHostIntegrationInvitations(f.home)[0]?.state).toBe('fenced');
 }finally{vi.restoreAllMocks();await f.close();}
});
it('rejects forged facts/foreign directory and quarantines lost negative intent evidence',async()=>{
 const f=await enrolledIntegrationHostFixture();try{
  const prepared=prepareHostIntegrationInvitation(f.home,f.file,f.health,f.health.fingerprint,f.now),disposition=signIntegrationPairingDisposition(prepared.invite,{fenceId:'PUBLIC/native/negative',fenceRevision:'1',fencedAt:f.now,reason:'precondition_rejected',nativeManifestDigest:integrationDigest(f.manifest)},f.nativeKeys.privateKey),directory=join(f.home,'integration-pairings',integrationDigest(prepared.invite.inviteId).slice(7));
  expect(()=>acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,{...disposition,proof:'A'.repeat(86)},f.manifest,f.now)).toThrow('AUTH_REVOKED');
  expect(()=>acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,disposition,{...f.manifest,providerBuild:'PUBLIC-foreign-manifest'},f.now)).toThrow('TARGET_CHANGED');expect(readdirSync(directory).filter(name=>name.startsWith('d-'))).toHaveLength(0);
  acceptHostIntegrationDisposition(f.home,prepared.invite.inviteId,disposition,f.manifest,f.now);const intent=readdirSync(directory).find(name=>name.startsWith('d-intent-'))!;unlinkSync(join(directory,intent));expect(()=>retainedHostIntegrationInvitations(f.home)).toThrow('RESTORE_QUARANTINED');
 }finally{vi.restoreAllMocks();await f.close();}
});
