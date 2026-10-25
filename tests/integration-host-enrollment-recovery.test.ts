import {generateKeyPairSync,randomBytes,randomUUID} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import {signHostEnrollmentStart,decodeHostEnrollmentStatus} from '@anyvia/contracts/host-enrollment';
import {EnrollmentService} from '../apps/gateway/src/adapters/host-transport/enrollment.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import {executionFixture,fixtureTime} from './multi-device-fixture.js';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PersonalExecutionHostControl} from '../apps/gateway/src/gateway/personal-execution-host-control.js';
import {PasskeySessions} from '../apps/gateway/src/adapters/host-transport/passkey.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {initializeHostSetup} from '../apps/agent-host/src/host-setup.js';
import {startHostSetupPairing,renewHostSetupPairing,queryHostSetupPairing,pollHostSetupPairing,assertHostSetupConfiguration} from '../apps/agent-host/src/host-enrollment.js';

it('inquires original expiry without creating work and renews only the same never-approved key, once across lost ACK and concurrent retries',async()=>{
 let now=fixtureTime;const clock=vi.spyOn(Date,'now').mockImplementation(()=>now),f=await executionFixture(),directory=new HostDirectory(f.database),key=generateKeyPairSync('ed25519');
 const issuer={issue:vi.fn(),issuePublic:vi.fn()},service=new EnrollmentService(f.database,directory,issuer,()=>now,{installationId:'PUBLIC-renewal-installation',tenant:'tenant-a',assertFresh:async()=>{}});
 const make=()=>signHostEnrollmentStart({installationId:'PUBLIC-renewal-installation',tenant:'tenant-a',actorId:'alice',deviceId:'device-a',authorityId:'authority-a',authorityEpoch:'1',os:process.platform,arch:process.arch,operationId:randomUUID(),deviceCode:randomBytes(32).toString('base64url'),userCode:randomBytes(6).toString('hex').toUpperCase(),issuedAt:now,expiresAt:now+600000},key.privateKey);
 try{
  const previous=make();await expect(service.statusDurable(previous)).rejects.toThrow('DELIVERY_UNKNOWN');expect(f.raw.prepare('SELECT count(*) n FROM collaboration_pairings').get()).toEqual({n:0});
  await service.startDurable(previous);expect(decodeHostEnrollmentStatus(await service.statusDurable(previous))).toMatchObject({state:'pending',nodeId:null,nextOperationId:null});
  await expect(service.renewDurable({previous,next:make()})).rejects.toThrow('AUTH_REVOKED');
  now+=600001;expect(await service.statusDurable(previous)).toMatchObject({state:'expired_unapproved',nodeId:null,nextOperationId:null});
  const next=make();
  await expect(service.renewDurable({previous,next:signHostEnrollmentStart({...next.input,actorId:'bob'},key.privateKey)})).rejects.toThrow('TARGET_CHANGED');
  await expect(service.renewDurable({previous,next:signHostEnrollmentStart(next.input,generateKeyPairSync('ed25519').privateKey)})).rejects.toThrow('TARGET_CHANGED');
  const [a,b]=await Promise.all([service.renewDurable({previous,next}),service.renewDurable({previous,next})]);expect(a).toEqual(b);
  expect(await service.statusDurable(previous)).toMatchObject({state:'superseded',nextOperationId:next.input.operationId});expect(await service.statusDurable(next)).toMatchObject({state:'pending'});
  expect(await service.renewDurable({previous,next})).toEqual(a);await expect(service.renewDurable({previous,next:make()})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
  expect(f.raw.prepare('SELECT count(*) n FROM collaboration_pairings').get()).toEqual({n:2});expect(f.raw.prepare('SELECT count(*) n FROM collaboration_nodes').get()).toEqual({n:1});expect(issuer.issuePublic).not.toHaveBeenCalled();
  const scope={tenant:'tenant-a',actor:'alice',device:'device-a',service:false,requestId:'PUBLIC-renewal-approve',observedAt:now};
  await expect(directory.approvePairing(scope,previous.input.userCode,a.keyThumbprint,{cpu_millis:'1000',memory_bytes:'1073741824',gpu_slots:'0',processes:'1',disk_bytes:'1048576',bandwidth_bytes:'1024'},now)).rejects.toThrow('AUTH_REVOKED');
  await directory.approvePairing(scope,next.input.userCode,a.keyThumbprint,{cpu_millis:'1000',memory_bytes:'1073741824',gpu_slots:'0',processes:'1',disk_bytes:'1048576',bandwidth_bytes:'1024'},now);
  now+=600001;expect(await service.statusDurable(next)).toMatchObject({state:'approved'});await expect(service.renewDurable({previous:next,next:make()})).rejects.toThrow('AUTH_REVOKED');
 }finally{await f.close();clock.mockRestore();}
});

it('retains old local intent/bootstrap/key over real TLS renewal and verifies the paired configuration against the current bootstrap',async()=>{
 let now=Date.now();const clock=vi.spyOn(Date,'now').mockImplementation(()=>now),root=mkdtempSync(join(tmpdir(),'host-renewal-tls-'));ensurePrivateDirectory(root);const f=await originalExecutionFixture(now);
 const control=new PersonalExecutionHostControl({home:root,installationId:'PUBLIC-renewal-tls',tenant:f.scope.tenant,database:f.ex.database,encryption:f.encryption,signing:f.ex.signing.privateKey,sessions:new PasskeySessions(f.ex.database,{origin:'http://localhost:18787',rp_id:'localhost'}),integration:f.execution,commands:f.commands,recovery:{assertFresh:async()=>{},append:async()=>({sequence:'0',digest:'PUBLIC-component-only'}),read:async()=>({complete:true,sequence:'0',records:[]})}});
 try{
  const identity=await control.start({bind:'127.0.0.1',port:0},async()=>{}),binding={tenantId:f.scope.tenant,actorId:f.scope.actor,deviceId:f.scope.device!,authorityId:'authority-a',authorityEpoch:'1'},home=join(root,'host');
  initializeHostSetup({home,bootstrap:control.current().bootstrap(binding).bootstrap,expectedCaFingerprint:identity.fingerprint});const first=await startHostSetupPairing(home);
  const retained=Object.fromEntries(['bootstrap.json','host-pairing-intent.json','host-pairing-receipt.json','enrollment.key'].map(name=>[name,readFileSync(join(home,name))]));
  now+=600001;expect(await queryHostSetupPairing(home)).toMatchObject({state:'expired_unapproved',operationId:first.operationId});
  const next=await renewHostSetupPairing(home,control.current().bootstrap(binding).bootstrap);expect(next.operationId).not.toBe(first.operationId);expect(next.keyThumbprint).toBe(first.keyThumbprint);
  expect(await startHostSetupPairing(home)).toEqual(next);for(const[name,bytes]of Object.entries(retained))expect(readFileSync(join(home,name))).toEqual(bytes);
  await new HostDirectory(f.ex.database).approvePairing({...f.scope,observedAt:now},next.userCode,next.keyThumbprint,{cpu_millis:'1000',memory_bytes:'1073741824',gpu_slots:'0',processes:'1',disk_bytes:'1048576',bandwidth_bytes:'1024'},now);
  const paired=await pollHostSetupPairing(home);expect(paired.state).toBe('paired');if(paired.state!=='paired')throw Error('PUBLIC expected paired fixture');
  expect(()=>assertHostSetupConfiguration(JSON.parse(readFileSync(paired.configPath,'utf8')))).not.toThrow();expect((await queryHostSetupPairing(home)).state).toBe('consumed');
  await expect(renewHostSetupPairing(home,control.current().bootstrap(binding).bootstrap)).rejects.toThrow('AUTH_REVOKED');
 }finally{await control.close();await f.close();clock.mockRestore();rmSync(root,{recursive:true,force:true});}
},30000);
