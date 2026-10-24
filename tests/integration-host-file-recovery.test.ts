import {expect,it} from 'vitest';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,existsSync,readdirSync,fstatSync,openSync,closeSync,linkSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {initializeHostSetup} from '../apps/agent-host/src/host-setup.js';
import {startHostSetupPairing,pollHostSetupPairing,assertHostSetupConfiguration} from '../apps/agent-host/src/host-enrollment.js';
import {readHostFile,writeHostFileExclusive} from '../apps/agent-host/src/private-file.js';
import {hostPrivatePublisher} from '../apps/agent-host/src/private-publisher.js';
import {PersonalExecutionHostControl} from '../apps/gateway/src/gateway/personal-execution-host-control.js';
import {PasskeySessions} from '../apps/gateway/src/adapters/host-transport/passkey.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import {ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';

async function partialWrite(home:string,mode:'receipt'|'certificate'){
  await new Promise<void>((resolve,reject)=>{
    const child=spawn(process.execPath,['--import','tsx','tests/fixtures/integration-host-partial-write.mts',home,mode],{stdio:['ignore','ignore','pipe'],env:process.env});
    let stderr='';child.stderr.on('data',(bytes:Buffer)=>{if(stderr.length<8192)stderr+=bytes.toString();});
    const timer=setTimeout(()=>{child.kill();reject(Error('Partial-write child timed out'));},30000);
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('close',code=>{clearTimeout(timer);if(code===77)resolve();else reject(Error('Expected controlled exit 77, got '+code+': '+stderr));});
  });
}
it('recovers actual process exits inside accepted receipt and certificate staging writes with one original operation and certificate',async()=>{
  const root=mkdtempSync(join(tmpdir(),'host-file-recovery-'));ensurePrivateDirectory(root);const f=await originalExecutionFixture(Date.now());
  const resources={home:root,installationId:'PUBLIC-file-recovery',tenant:f.scope.tenant,database:f.ex.database,encryption:f.encryption,signing:f.ex.signing.privateKey,sessions:new PasskeySessions(f.ex.database,{origin:'http://localhost:18787',rp_id:'localhost'}),integration:f.execution,commands:f.commands,recovery:{assertFresh:async()=>{},append:async()=>({sequence:'0',digest:'PUBLIC-component-only'}),read:async()=>({complete:true,sequence:'0',records:[]})}};
  let control=new PersonalExecutionHostControl(resources);
  try{
    const identity=await control.start({bind:'127.0.0.1',port:0},async()=>{}),home=join(root,'host'),bootstrap=control.current().bootstrap({tenantId:f.scope.tenant,actorId:f.scope.actor,deviceId:f.scope.device!,authorityId:'authority-a',authorityEpoch:'1'});
    initializeHostSetup({home,bootstrap:bootstrap.bootstrap,expectedCaFingerprint:identity.fingerprint});
    await partialWrite(home,'receipt');
    expect(existsSync(join(home,'host-pairing-receipt.json'))).toBe(false);
    const original=readHostFile(join(home,'host-pairing-intent.json')),intent=JSON.parse(original.toString('utf8'));
    const count=()=>f.ex.raw.prepare("SELECT count(*) n FROM collaboration_pairings WHERE json_extract(data,'$.operation_id')=?").get(intent.input.operationId);
    expect(count()).toEqual({n:1});
    const abandoned=readdirSync(home).filter(name=>name.startsWith('.host-pairing-receipt.json.pending-'));
    expect(abandoned).toHaveLength(1);expect(readHostFile(join(home,abandoned[0]!))).toHaveLength(13);
    await control.close();control=new PersonalExecutionHostControl(resources);await control.restore();
    const recovered=await startHostSetupPairing(home);expect(recovered.operationId).toBe(intent.input.operationId);expect(readHostFile(join(home,'host-pairing-intent.json')).equals(original)).toBe(true);expect(count()).toEqual({n:1});
    expect(readHostFile(join(home,abandoned[0]!))).toHaveLength(13);
    const at=Date.now(),node=await new HostDirectory(f.ex.database).approvePairing({...f.scope,observedAt:at},recovered.userCode,recovered.keyThumbprint,{cpu_millis:'1000',memory_bytes:'1073741824',gpu_slots:'0',processes:'2',disk_bytes:'1048576',bandwidth_bytes:'1024'},at);
    await partialWrite(home,'certificate');expect(existsSync(join(home,'host-client.pem'))).toBe(false);
    const committed=f.ex.raw.prepare("SELECT data FROM collaboration_pairings WHERE json_extract(data,'$.operation_id')=?").get(intent.input.operationId) as {data:string};
    const certificate=JSON.parse(committed.data).certificate;expect(certificate).toMatch(/^-----BEGIN CERTIFICATE-----/);
    await control.close();control=new PersonalExecutionHostControl(resources);await control.restore();
    const paired=await pollHostSetupPairing(home);expect(paired).toMatchObject({state:'paired',operationId:intent.input.operationId,nodeId:node.node_id,nativeState:'not_paired'});
    expect(readHostFile(join(home,'host-client.pem')).toString('utf8')).toBe(certificate);expect(count()).toEqual({n:1});
    expect(()=>assertHostSetupConfiguration(JSON.parse(readHostFile(join(home,'host-config.json')).toString('utf8')))).not.toThrow();
    expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
  }finally{await control.close();await f.close();rmSync(root,{recursive:true,force:true});}
},60000);

it('publishes one complete file without replacing a candidate, accepting a changed identity, hardlink or another parent',()=>{
  const root=mkdtempSync(join(tmpdir(),'host-file-publication-'));ensurePrivateDirectory(root);
  try{
    const source=join(root,'stage'),target=join(root,'receipt');writeHostFileExclusive(source,'PUBLIC complete bytes');
    const fd=openSync(source,'r');let identity;try{identity=fstatSync(fd,{bigint:true});}finally{closeSync(fd);}
    const publisher=hostPrivatePublisher(),publish=(destination=target,inode=identity.ino.toString())=>publisher.publish(source,destination,inode,Number(identity.dev));
    expect(()=>publish(target,(identity.ino+1n).toString())).toThrow();expect(existsSync(target)).toBe(false);
    const alias=join(root,'alias');linkSync(source,alias);expect(()=>publish()).toThrow();unlinkSync(alias);
    expect(()=>publish(join(tmpdir(),'PUBLIC-wrong-parent-receipt'))).toThrow();
    writeHostFileExclusive(target,'PUBLIC retained candidate');expect(()=>publish()).toThrow();expect(readHostFile(target).toString()).toBe('PUBLIC retained candidate');expect(readHostFile(source).toString()).toBe('PUBLIC complete bytes');
    const unique=join(root,'new-receipt');publish(unique);expect(existsSync(source)).toBe(false);expect(readHostFile(unique).toString()).toBe('PUBLIC complete bytes');
  }finally{rmSync(root,{recursive:true,force:true});}
});

it('publishes a long formal basename with private staging and still refuses replacement',()=>{
  const root=mkdtempSync(join(tmpdir(),'host-long-publication-'));ensurePrivateDirectory(root);
  try{
    const leaf='p'.repeat(Math.max(1,Math.min(180,240-root.length))),target=join(root,leaf);
    writeHostFileExclusive(target,'PUBLIC complete long-name evidence');expect(readHostFile(target).toString()).toBe('PUBLIC complete long-name evidence');
    expect(()=>writeHostFileExclusive(target,'PUBLIC cannot replace')).toThrow();expect(readHostFile(target).toString()).toBe('PUBLIC complete long-name evidence');
  }finally{rmSync(root,{recursive:true,force:true});}
});
