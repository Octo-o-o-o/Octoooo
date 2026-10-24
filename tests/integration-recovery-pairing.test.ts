import {it,expect,vi} from 'vitest';
import {createPrivateKey,X509Certificate,randomUUID,generateKeyPairSync} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import Database from 'better-sqlite3';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {installRecoveryAuthority} from '../apps/gateway/src/recovery-authority/install.js';
import {issueRecoveryPairBundle} from '../apps/gateway/src/recovery-authority/pair-install.js';
import {composeRecoveryAuthority} from '../apps/gateway/src/recovery-authority/main.js';
import {RecoveryAuthorityStore} from '../apps/gateway/src/recovery-authority/store.js';
import {RemoteRecoveryAnchor} from '../apps/gateway/src/adapters/host-transport/remote-recovery.js';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {parseRecoveryBundle,parseRecoveryRequest,recoveryDigest,signRecoveryRequest} from '../apps/gateway/src/recovery-authority/pairing.js';

it('pairs a public file through real CSR/mTLS, resumes the same intent after an activation crash, rotates and permanently fences old credentials',async()=>{
  const root=mkdtempSync(join(tmpdir(),'integration-recovery-pair-'));ensurePrivateDirectory(root);
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC recovery pairing fixture');const dispatch=new PersonalDispatch(db,vault),execution=await PersonalExecutionRuntime.open(join(root,'gateway'),'http://localhost:18787',db,vault,dispatch,()=> 'fixture-owner');
  const openssl=execFileSync(process.platform==='win32'?'where.exe':'/usr/bin/which',['openssl'],{encoding:'utf8'}).trim().split(/\r?\n/)[0]!;
  const listener=createServer();await new Promise<void>(resolve=>listener.listen(0,'127.0.0.1',resolve));const port=(listener.address() as {port:number}).port;await new Promise<void>(resolve=>listener.close(()=>resolve()));
  let authority:ReturnType<typeof composeRecoveryAuthority>|undefined,authorityNow=Date.now();const anchors:RemoteRecoveryAnchor[]=[];
  try{
    const first=await execution.recovery.request(),request=parseRecoveryRequest(JSON.parse(first.content));expect(first.content).not.toContain('PRIVATE KEY');const requestPath=join(root,'request.anyvia-pair');writePrivateFileExclusive(requestPath,first.content);
    const csr=join(root,'bootstrap.csr');writePrivateFileExclusive(csr,request.clientCsr);
    const installed=installRecoveryAuthority({home:join(root,'authority'),openssl,bind:'127.0.0.1',port,sans:['127.0.0.1'],tenant:'bootstrap-owner',clientCsr:csr,clientCertificateOutput:join(root,'bootstrap.pem'),businessBackupRoots:[join(root,'gateway')]});
    authority=composeRecoveryAuthority(installed.config,()=>authorityNow);await authority.start();
    const output=join(root,'approved.anyvia-pair'),issued=issueRecoveryPairBundle(installed.home,requestPath,output,installed.endpoint,openssl),bundle=parseRecoveryBundle(JSON.parse(readFileSync(output,'utf8')),issued.authorityFingerprint);
    expect(issueRecoveryPairBundle(installed.home,requestPath,output,installed.endpoint,openssl)).toEqual(issued);expect(issued.activated).toBe(false);
    expect(()=>parseRecoveryBundle({...bundle,endpoint:'https://other.test/'},issued.authorityFingerprint)).toThrow('AUTH_REVOKED');expect(()=>parseRecoveryBundle(bundle,'0'.repeat(64))).toThrow('AUTH_REVOKED');
    const connect=(b:typeof bundle)=>{const directory=join(root,'gateway','recovery','requests',b.request.requestId);ensurePrivateDirectory(directory);const key=join(directory,'client.key');if(!existsSync(key))writePrivateFileExclusive(key,readFileSync(join(root,'gateway','recovery','requests',request.requestId,'client.key'),'utf8'));const cert=join(directory,'issued.pem');writePrivateFileExclusive(cert,b.certificate);const ca=join(directory,'issued-ca.pem'),publicKey=join(directory,'authority.pub');writePrivateFileExclusive(ca,b.ca);writePrivateFileExclusive(publicKey,b.authorityPublicKey);const a=new RemoteRecoveryAnchor({kind:'https_authority',endpoint:b.endpoint,key,cert,ca,authority_key:publicKey},()=>authorityNow);anchors.push(a);return a;};
    authorityNow=Date.now();const firstAnchor=connect(bundle);await expect(firstAnchor.read(request.tenantId)).rejects.toThrow('AUTH_REVOKED');
    // Expiry blocks a new intent, but must not strand that exact already-durable key after a crash.
    authorityNow+=16*60000;await expect(firstAnchor.enroll(request.tenantId,bundle)).rejects.toThrow('AUTH_REVOKED');authorityNow-=16*60000;
    const exchange=RecoveryAuthorityStore.prototype.exchange;let beforeBinding:(()=>ReturnType<RecoveryAuthorityStore['head']>)|undefined;const partial=vi.spyOn(RecoveryAuthorityStore.prototype,'exchange').mockImplementation(function(this:RecoveryAuthorityStore,input:unknown){const value=input as {operation?:string;input?:{id?:string}};if(!beforeBinding&&value.operation==='append'&&value.input?.id==='installation-binding'){beforeBinding=()=>this.head(request.tenantId);throw Error('fixture crash before installation binding');}return exchange.call(this,input);});
    try{await expect(firstAnchor.enroll(request.tenantId,bundle)).rejects.toThrow('RESTORE_QUARANTINED');expect(beforeBinding!().sequence).toBe('1');}finally{partial.mockRestore();}
    const otherKeys=generateKeyPairSync('ed25519'),otherInput=JSON.parse(first.content);delete otherInput.signature;const other=signRecoveryRequest({...otherInput,requestId:randomUUID(),installationId:randomUUID(),actorId:'PUBLIC-different-actor',deviceId:'PUBLIC-different-device',businessAuthorityId:randomUUID(),installationPublicKey:otherKeys.publicKey.export({type:'spki',format:'pem'}).toString(),previousClientFingerprint:new X509Certificate(bundle.certificate).fingerprint256},otherKeys.privateKey),otherPath=join(root,'other-installation.anyvia-pair'),otherOutput=join(root,'other-approved.anyvia-pair');writePrivateFileExclusive(otherPath,JSON.stringify(other));const otherIssued=issueRecoveryPairBundle(installed.home,otherPath,otherOutput,installed.endpoint,openssl,authorityNow),otherBundle=parseRecoveryBundle(JSON.parse(readFileSync(otherOutput,'utf8')),otherIssued.authorityFingerprint),otherAnchor=connect(otherBundle);
    await expect(otherAnchor.enroll(request.tenantId,otherBundle)).rejects.toThrow('AUTH_REVOKED');expect(beforeBinding!().sequence).toBe('1');
    const original=RecoveryAuthorityStore.prototype.client;let failed=false;const fault=vi.spyOn(RecoveryAuthorityStore.prototype,'client').mockImplementation(function(this:RecoveryAuthorityStore,...args:Parameters<typeof original>){if(!failed){failed=true;throw Error('fixture crash after enrollment intent');}return original.apply(this,args);});
    try{await expect(firstAnchor.enroll(request.tenantId,bundle)).rejects.toThrow('RESTORE_QUARANTINED');expect(failed).toBe(true);}finally{fault.mockRestore();}
    authorityNow+=16*60000;await firstAnchor.enroll(request.tenantId,bundle);await firstAnchor.enroll(request.tenantId,bundle);const page=await firstAnchor.read(request.tenantId);expect(page.sequence).toBe('2');expect(page.records.filter(record=>record.id==='installation-binding')).toHaveLength(1);
    await expect(execution.recovery.connect(bundle,issued.authorityFingerprint)).rejects.toThrow('RESTORE_QUARANTINED');expect(existsSync(join(root,'gateway','recovery','authority.pin'))).toBe(false);expect((await execution.status()).recoveryState).toBe('required');
    const second=await execution.recovery.request(),unsigned=JSON.parse(second.content);delete unsigned.signature;const rotated=signRecoveryRequest({...unsigned,previousClientFingerprint:new X509Certificate(bundle.certificate).fingerprint256},createPrivateKey(readFileSync(join(root,'gateway','ticket.key'))));
    const secondPath=join(root,'rotate.anyvia-pair');writePrivateFileExclusive(secondPath,JSON.stringify(rotated));const approved2=join(root,'approved-rotate.anyvia-pair'),issued2=issueRecoveryPairBundle(installed.home,secondPath,approved2,installed.endpoint,openssl,authorityNow),bundle2=parseRecoveryBundle(JSON.parse(readFileSync(approved2,'utf8')),issued2.authorityFingerprint),secondAnchor=connect(bundle2);
    await secondAnchor.enroll(request.tenantId,bundle2);expect((await secondAnchor.read(request.tenantId)).sequence).toBe('3');await secondAnchor.retirePrevious(request.tenantId,bundle2);await secondAnchor.retirePrevious(request.tenantId,bundle2);
    await expect(firstAnchor.read(request.tenantId)).rejects.toThrow('AUTH_REVOKED');await expect(firstAnchor.enroll(request.tenantId,bundle)).rejects.toThrow('AUTH_REVOKED');
    for(const anchor of anchors)anchor.close();await authority.stop();authority=composeRecoveryAuthority(installed.config,()=>authorityNow);await authority.start();
    expect((await secondAnchor.read(request.tenantId)).records.at(-1)).toMatchObject({value:{requestId:rotated.requestId,requestDigest:recoveryDigest(rotated)}});await expect(firstAnchor.read(request.tenantId)).rejects.toThrow('AUTH_REVOKED');
  }finally{for(const anchor of anchors)anchor.close();await authority?.stop();await execution.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
},60000);
