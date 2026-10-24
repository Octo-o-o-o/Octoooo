import {it,expect} from 'vitest';
import {createPrivateKey,randomUUID,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {PersonalExecutionRecovery,type PersonalRecoveryAuthorityClient} from '../apps/gateway/src/gateway/personal-execution-recovery.js';
import {installRecoveryAuthority} from '../apps/gateway/src/recovery-authority/install.js';
import {issueRecoveryPairBundle} from '../apps/gateway/src/recovery-authority/pair-install.js';
import {parseRecoveryRequest,parseRecoveryBundle,recoveryDigest,recoveryInstallationBinding,type RecoveryPairBundle} from '../apps/gateway/src/recovery-authority/pairing.js';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';

/** Synthetic signed-authority port for deterministic freshness faults. The
 * original SQLite/source/PKI are real; no remote TLS or Native acceptance. */
class SyntheticAuthority implements PersonalRecoveryAuthorityClient {
  records:Array<{id:string;value:unknown}>=[];offline=false;heads=0;
  private head(){if(this.offline)throw new HostError('RESTORE_QUARANTINED');return{sequence:String(this.records.length),digest:recoveryDigest(this.records)};}
  async read(){return{complete:true,...this.head(),records:structuredClone(this.records)};}
  async currentHead(){this.heads++;return this.head();}
  async enroll(_tenant:string,input:unknown){const bundle=input as RecoveryPairBundle;if(!this.records.length)this.records.push({id:'installation-binding',value:recoveryInstallationBinding(bundle.request)},{id:'credential:'+bundle.request.requestId,value:{kind:'installation_credential',requestId:bundle.request.requestId,clientFingerprint:new X509Certificate(bundle.certificate).fingerprint256,requestDigest:recoveryDigest(bundle.request)}});}
  async retirePrevious(){}
  async append(_tenant:string,id:string,value:unknown){this.head();const previous=this.records.find(r=>r.id===id);if(previous&&recoveryDigest(previous.value)!==recoveryDigest(value))throw new HostError('IDEMPOTENCY_CONFLICT');if(!previous)this.records.push({id,value:structuredClone(value)});return this.head();}
  close(){}
}
it('binds a fresh Recovery observation to original Source changes, known read failure, expiry and service lifetime',async()=>{
  const root=mkdtempSync(join(tmpdir(),'memory-recovery-observation-'));ensurePrivateDirectory(root);let time=Date.now();const now=()=>time,db=new Database(':memory:'),vault=new PersonalVault(db,now);await vault.initialize('PUBLIC Memory recovery observation');
  const home=join(root,'execution'),execution=await PersonalExecutionRuntime.open(home,'http://localhost:18787',db,vault,new PersonalDispatch(db,vault,now),()=> 'PUBLIC-owner'),authority=new SyntheticAuthority(),source=new SqlitePersonalRecoverySource(db,vault),recovery=new PersonalExecutionRecovery(home,execution.identity,execution.database,createPrivateKey(readFileSync(join(home,'ticket.key'))),now,source,()=>authority);
  try{
    await expect(recovery.memorySourceHead()).rejects.toThrow('RESTORE_QUARANTINED');
    const openssl=execFileSync(process.platform==='win32'?'where.exe':'/usr/bin/which',['openssl'],{encoding:'utf8'}).trim().split(/\r?\n/)[0]!,request=await recovery.request(),requestPath=join(root,'request.anyvia-pair'),csr=join(root,'bootstrap.csr');writePrivateFileExclusive(requestPath,request.content);writePrivateFileExclusive(csr,parseRecoveryRequest(JSON.parse(request.content)).clientCsr);
    const installed=installRecoveryAuthority({home:join(root,'authority'),openssl,bind:'127.0.0.1',port:18445,sans:['recovery.fixture.invalid'],tenant:'PUBLIC-bootstrap',clientCsr:csr,clientCertificateOutput:join(root,'bootstrap.pem'),businessBackupRoots:[home]}),output=join(root,'approved.anyvia-pair'),issued=issueRecoveryPairBundle(installed.home,requestPath,output,'https://recovery.fixture.invalid:18445/',openssl),bundle=parseRecoveryBundle(JSON.parse(readFileSync(output,'utf8')),issued.authorityFingerprint);
    time=Date.now();await recovery.connect(bundle,issued.authorityFingerprint);const first=await recovery.memorySourceHead();expect(first.head).toEqual({authorityFingerprint:'sha256:'+issued.authorityFingerprint,sequence:'3',recordsDigest:recoveryDigest(authority.records),observedAt:time,complete:true});first.assertCurrent();expect(authority.heads).toBeGreaterThan(0);
    const record=vault.saveRecord({spaceId:'unified',caseId:null,kind:'fact',semanticKey:'PUBLIC source change',text:'PUBLIC deterministic Memory body',purposes:['delivery'],validUntil:null,source:{namespace:'PUBLIC fixture',eventId:randomUUID(),revision:1,actor:'owner',derivedFrom:[]}});vault.deleteRecord(record.spaceId,record.id,record.revision);
    expect(()=>first.assertCurrent()).toThrow('FENCE_STALE');const afterDelete=await recovery.memorySourceHead();expect(afterDelete.head.sequence).toBe('4');afterDelete.assertCurrent();
    authority.offline=true;await expect(recovery.memorySourceHead()).rejects.toThrow('RESTORE_QUARANTINED');expect(()=>afterDelete.assertCurrent()).toThrow('RESTORE_QUARANTINED');authority.offline=false;
    const fresh=await recovery.memorySourceHead();fresh.assertCurrent();time+=30000;expect(()=>fresh.assertCurrent()).toThrow('RESTORE_QUARANTINED');const next=await recovery.memorySourceHead();next.assertCurrent();expect(next.head.sequence).toBe('4');recovery.close();expect(()=>next.assertCurrent()).toThrow('RESTORE_QUARANTINED');
  }finally{recovery.close();await execution.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
},60000);
