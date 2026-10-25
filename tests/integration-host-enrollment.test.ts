import {expect,it} from 'vitest';
import {generateKeyPairSync,randomBytes,createPrivateKey,sign,createHash} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {request} from 'node:https';
import {signHostEnrollmentStart,verifyHostEnrollmentStart,decodeHostEnrollmentReceipt} from '../protocol/src/host-enrollment.js';
import {PersonalExecutionHostControl} from '../apps/gateway/src/gateway/personal-execution-host-control.js';
import {PasskeySessions} from '../apps/gateway/src/adapters/host-transport/passkey.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {initializeHostSetup} from '../apps/agent-host/src/host-setup.js';
import {startHostSetupPairing,pollHostSetupPairing,hostSetupPairingStatus,assertHostSetupConfiguration} from '../apps/agent-host/src/host-enrollment.js';
import {readHostFile} from '../apps/agent-host/src/private-file.js';
import {EnrollmentService} from '../apps/gateway/src/adapters/host-transport/enrollment.js';
import {PersonalExecutionPki} from '../apps/gateway/src/gateway/personal-execution-pki.js';
import {HostError,canonicalHost} from '@anyvia/contracts/host';
import {executionFixture} from './multi-device-fixture.js';
it('uses one strict signed enrollment intent without accepting another major or a changed scope',()=>{
  const key=generateKeyPairSync('ed25519'),now=Date.now(),value=signHostEnrollmentStart({installationId:'PUBLIC-installation',tenant:'PUBLIC-tenant',actorId:'PUBLIC-actor',deviceId:'PUBLIC-device',authorityId:'PUBLIC-authority',authorityEpoch:'1',os:'PUBLIC-os',arch:'PUBLIC-arch',operationId:'PUBLIC-operation',deviceCode:randomBytes(32).toString('base64url'),userCode:'ABCDEF012345',issuedAt:now,expiresAt:now+600000},key.privateKey);
  const verified=verifyHostEnrollmentStart(value);expect(verified.value).toEqual(value);expect(verified.keyThumbprint).toMatch(/^sha256:[0-9a-f]{64}$/);
  for(const changed of [{...value,format:'anyvia.host.enrollment/3'},{...value,input:{...value.input,tenant:'PUBLIC-other'}},{...value,input:{...value.input,operationId:'PUBLIC-other'}},{...value,input:{...value.input,userCode:'000000000000'}},{...value,ownerToken:'PUBLIC forbidden'}])expect(()=>verifyHostEnrollmentStart(changed)).toThrow();
  expect(()=>signHostEnrollmentStart({...value.input,expiresAt:now+600001},key.privateKey)).toThrow('AUTH_REVOKED');
  expect(()=>decodeHostEnrollmentReceipt(value)).toThrow('INVALID_REQUEST');
});

it('retains one original enrollment across a lost local receipt and Gateway restart, then issues only the Owner-approved Host certificate over actual TLS',async()=>{
  const root=mkdtempSync(join(tmpdir(),'host-enrollment-'));ensurePrivateDirectory(root);const f=await originalExecutionFixture(Date.now());
  const resources={home:root,installationId:'PUBLIC-live-enrollment',tenant:f.scope.tenant,database:f.ex.database,encryption:f.encryption,signing:f.ex.signing.privateKey,sessions:new PasskeySessions(f.ex.database,{origin:'http://localhost:18787',rp_id:'localhost'}),integration:f.execution,commands:f.commands,recovery:{assertFresh:async()=>{},append:async()=>({sequence:'0',digest:'PUBLIC-component-only'}),read:async()=>({complete:true,sequence:'0',records:[]})}};
  let control=new PersonalExecutionHostControl(resources);
  try{
    const identity=await control.start({bind:'127.0.0.1',port:0},async()=>{}),exported=control.current().bootstrap({tenantId:f.scope.tenant,actorId:f.scope.actor,deviceId:f.scope.device!,authorityId:'authority-a',authorityEpoch:'1'}),home=join(root,'host');
    const cookie=randomBytes(32).toString('base64url'),atSession=Date.now();
    await f.ex.database.transact({...f.scope,service:true,observedAt:atSession},{reads:[],apply:()=>({result:null,writes:[{table:'auth_sessions',expectedRevision:null,value:{id:'PUBLIC-strong-fixture-session',revision:'1',user_id:f.scope.actor,device_id:f.scope.device,token_digest:createHash('sha256').update(cookie).digest('hex'),state:'active',csrf:'PUBLIC-fixture-csrf',strong_auth_at:atSession,expires_at:atSession+900000,refresh_generation:'1',device_generation:'1'}}]})});
    expect((await resources.sessions.authenticate(f.scope.tenant,cookie)).actor).toBe(f.scope.actor);
    const humanStatus=await new Promise<number>((resolve,reject)=>{const req=request({hostname:identity.address!.host,port:identity.address!.port,path:'/v1/execution/manage/budgets',method:'GET',ca:identity.certificate,agent:false,headers:{'x-anyvia-tenant':f.scope.tenant,cookie:'__Host-anyvia-session='+cookie}},res=>{res.resume();res.once('end',()=>resolve(res.statusCode!));});req.setTimeout(3000,()=>req.destroy(Error('fixture request timeout')));req.once('error',reject);req.end();});
    expect(humanStatus).toBe(403);
    initializeHostSetup({home,bootstrap:exported.bootstrap,expectedCaFingerprint:identity.fingerprint});expect(hostSetupPairingStatus(home).state).toBe('not_requested');
    const first=await startHostSetupPairing(home),bytes=readHostFile(join(home,'host-pairing-intent.json')),proof=JSON.parse(bytes.toString('utf8'));
    expect(first.state).toBe('pending');expect(first.keyThumbprint).toMatch(/^sha256:/);
    const count=()=>f.ex.raw.prepare("SELECT count(*) n FROM collaboration_pairings WHERE json_extract(data,'$.operation_id')=?").get(first.operationId);
    expect(count()).toEqual({n:1});
    // Simulated local crash boundary: the authoritative result exists, while
    // the local receipt was not retained. This is not a physical-crash claim.
    unlinkSync(join(home,'host-pairing-receipt.json'));await control.close();control=new PersonalExecutionHostControl(resources);await control.restore();
    expect(await startHostSetupPairing(home)).toEqual(first);expect(readHostFile(join(home,'host-pairing-intent.json')).equals(bytes)).toBe(true);expect(count()).toEqual({n:1});
    const key=createPrivateKey(readHostFile(join(home,'enrollment.key'))),changed=signHostEnrollmentStart({...proof.input,userCode:(first.userCode[0]==='0'?'1':'0')+first.userCode.slice(1)},key);
    await expect(control.current().enrollment.startDurable(changed)).rejects.toThrow('IDEMPOTENCY_CONFLICT');expect(count()).toEqual({n:1});
    const at=Date.now(),approved=await new HostDirectory(f.ex.database).approvePairing({...f.scope,observedAt:at},first.userCode,first.keyThumbprint,{cpu_millis:'1000',memory_bytes:'1073741824',gpu_slots:'0',processes:'2',disk_bytes:'1048576',bandwidth_bytes:'1024'},at);
    const paired=await pollHostSetupPairing(home);expect(paired).toMatchObject({state:'paired',operationId:first.operationId,nodeId:approved.node_id,nativeState:'not_paired'});expect(hostSetupPairingStatus(home)).toMatchObject({state:'paired',operationId:first.operationId,nativeState:'not_paired'});
    if(paired.state!=='paired')throw Error('Host certificate was not issued');
    const config=JSON.parse(readFileSync(paired.configPath,'utf8'));expect(()=>assertHostSetupConfiguration(config)).not.toThrow();expect(()=>assertHostSetupConfiguration({...config,authority_epoch:'2'})).toThrow('TARGET_CHANGED');
    const node=JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_nodes WHERE id=?').get(approved.node_id) as {data:string}).data);expect(node.enrollment_public_key).toBe(proof.publicKey);expect(node.enrollment_format).toBe('anyvia.host.enrollment/2');expect(node.certificate_thumbprint).toBeTruthy();expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
    const repeated=await pollHostSetupPairing(home);expect(repeated).toEqual(paired);expect(count()).toEqual({n:1});
  }finally{await control.close();await f.close();rmSync(root,{recursive:true,force:true});}
});

it('keeps legacy enrollment strict and rejects an authority change during certificate issuance before storing a usable credential',async()=>{
  const root=mkdtempSync(join(tmpdir(),'host-certificate-fence-')),now=Date.now(),f=await executionFixture(':memory:',now),host=generateKeyPairSync('ed25519'),directory=new HostDirectory(f.database),pki=await PersonalExecutionPki.open(root,'PUBLIC-certificate-fence');let release!:()=>void,entered!:()=>void,available=true;
  const held=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;}),issuer={issue:pki.issue.bind(pki),issuePublic:async(tenant:string,node:string,key:string)=>{const value=await pki.issuePublic(tenant,node,key);entered();await held;return value;}},service=new EnrollmentService(f.database,directory,issuer,Date.now,{installationId:'PUBLIC-certificate-fence',tenant:'tenant-a',assertFresh:async()=>{if(!available)throw new HostError('RESTORE_QUARANTINED');}});
  const legacy=(deviceCode:string|null)=>{const input={tenant:'tenant-a',os:process.platform,arch:process.arch,device_code:deviceCode,csr:null};return{public_key:host.publicKey.export({format:'pem',type:'spki'}).toString(),input,signature:sign(null,Buffer.from(canonicalHost(input)),host.privateKey).toString('base64url')};};
  try{
    const old=await service.start(legacy(null));expect(old).toMatchObject({expires_in:600,interval:5});await expect(service.start(Object.assign(legacy(null),{format:'PUBLIC must reject'}))).rejects.toThrow('INVALID_REQUEST');
    const proof=signHostEnrollmentStart({installationId:'PUBLIC-certificate-fence',tenant:'tenant-a',actorId:'alice',deviceId:'device-a',authorityId:'authority-a',authorityEpoch:'1',os:process.platform,arch:process.arch,operationId:'PUBLIC-durable-certificate',deviceCode:randomBytes(32).toString('base64url'),userCode:randomBytes(6).toString('hex').toUpperCase(),issuedAt:now,expiresAt:now+600000},host.privateKey);
    available=false;await expect(service.startDurable(proof)).rejects.toThrow('RESTORE_QUARANTINED');available=true;
    const receipt=await service.startDurable(proof),at=Date.now(),scope={tenant:'tenant-a',actor:'alice',device:'device-a',service:false,requestId:'PUBLIC-approve',observedAt:at},approved=await directory.approvePairing(scope,receipt.userCode,receipt.keyThumbprint,{cpu_millis:'1000',memory_bytes:'1073741824',gpu_slots:'0',processes:'2',disk_bytes:'1048576',bandwidth_bytes:'1024'},at);
    const polling=service.poll(legacy(receipt.deviceCode));await started;
    await f.database.transact({...scope,service:true},{reads:[{name:'tenant',table:'tenants',where:{id:scope.tenant}}],apply:rows=>{const tenant=rows.get('tenant')![0]!;return{result:null,writes:[{table:'tenants',expectedRevision:tenant.revision,value:{...tenant,revision:String(BigInt(tenant.revision)+1n),authority_epoch:'2'}}]};}});
    release();await expect(polling).rejects.toThrow('AUTH_REVOKED');
    const node=JSON.parse((f.raw.prepare('SELECT data FROM collaboration_nodes WHERE id=?').get(approved.node_id) as {data:string}).data);expect(node.certificate_thumbprint).toBeNull();expect(node.enrollment_public_key).toBeUndefined();
    expect(f.raw.prepare("SELECT count(*) n FROM collaboration_pairings WHERE json_extract(data,'$.certificate') IS NOT NULL").get()).toEqual({n:0});
  }finally{release?.();await f.close();rmSync(root,{recursive:true,force:true});}
});
