import {expect,it,vi} from 'vitest';
import {createPrivateKey,randomUUID,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {PersonalExecutionRecovery,type PersonalRecoveryAuthorityClient} from '../apps/gateway/src/gateway/personal-execution-recovery.js';
import type {ExecutionDatabase,TransactionPlan,TxScope} from '../apps/gateway/src/modules/execution/ports/database.js';
import {installRecoveryAuthority} from '../apps/gateway/src/recovery-authority/install.js';
import {issueRecoveryPairBundle} from '../apps/gateway/src/recovery-authority/pair-install.js';
import {parseRecoveryRequest,parseRecoveryBundle,recoveryDigest,recoveryInstallationBinding,type RecoveryPairBundle} from '../apps/gateway/src/recovery-authority/pairing.js';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';

/** Real isolated Original Vault/Execution/PKI; the Authority port and transient
 * database-read faults are synthetic. This is not remote/joint acceptance. */
class SyntheticAuthority implements PersonalRecoveryAuthorityClient {
  records:Array<{id:string;value:unknown}>=[];offline=false;
  beforeRead:()=>Promise<void>=async()=>{};
  private head(){if(this.offline)throw new HostError('RESTORE_QUARANTINED');return{sequence:String(this.records.length),digest:recoveryDigest(this.records)};}
  async read(){await this.beforeRead();return{complete:true,...this.head(),records:structuredClone(this.records)};}
  async currentHead(){return this.head();}
  async enroll(_tenant:string,input:unknown){const bundle=input as RecoveryPairBundle;if(!this.records.length)this.records.push({id:'installation-binding',value:recoveryInstallationBinding(bundle.request)},{id:'credential:'+bundle.request.requestId,value:{kind:'installation_credential',requestId:bundle.request.requestId,clientFingerprint:new X509Certificate(bundle.certificate).fingerprint256,requestDigest:recoveryDigest(bundle.request)}});}
  async retirePrevious(){}
  async append(_tenant:string,id:string,value:unknown){this.head();const old=this.records.find(r=>r.id===id);if(old&&recoveryDigest(old.value)!==recoveryDigest(value))throw new HostError('IDEMPOTENCY_CONFLICT');if(!old)this.records.push({id,value:structuredClone(value)});return this.head();}
  close(){}
}
async function fixture(){
  const root=mkdtempSync(join(tmpdir(),'memory-recovery-read-fault-'));ensurePrivateDirectory(root);const now=Date.now,db=new Database(':memory:'),vault=new PersonalVault(db,now);await vault.initialize('PUBLIC Recovery read fault');
  const home=join(root,'execution'),execution=await PersonalExecutionRuntime.open(home,'http://localhost:18787',db,vault,new PersonalDispatch(db,vault,now),()=> 'PUBLIC-owner'),authority=new SyntheticAuthority();
  let reads=0,beforeRead:((count:number)=>void|Promise<void>)=()=>{};
  const database:ExecutionDatabase={engine:execution.database.engine,
    transact<T>(scope:TxScope,plan:TransactionPlan<T>):Promise<T>{
      if(plan.readOnly&&plan.reads.length===1&&plan.reads[0]?.table==='tenants')return Promise.resolve().then(()=>beforeRead(++reads)).then(()=>execution.database.transact(scope,plan));
      return execution.database.transact(scope,plan);
    },close:async()=>{},
  };
  const recovery=new PersonalExecutionRecovery(home,execution.identity,database,createPrivateKey(readFileSync(join(home,'ticket.key'))),now,new SqlitePersonalRecoverySource(db,vault),()=>authority);
  const close=async()=>{recovery.close();await execution.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});};
  try{
    const openssl=execFileSync(process.platform==='win32'?'where.exe':'/usr/bin/which',['openssl'],{encoding:'utf8'}).trim().split(/\r?\n/)[0]!,request=await recovery.request(),requestPath=join(root,'request.anyvia-pair'),csr=join(root,'bootstrap.csr');writePrivateFileExclusive(requestPath,request.content);writePrivateFileExclusive(csr,parseRecoveryRequest(JSON.parse(request.content)).clientCsr);
    const installed=installRecoveryAuthority({home:join(root,'authority'),openssl,bind:'127.0.0.1',port:18445,sans:['recovery.fixture.invalid'],tenant:'PUBLIC-bootstrap',clientCsr:csr,clientCertificateOutput:join(root,'bootstrap.pem'),businessBackupRoots:[home]}),output=join(root,'approved.anyvia-pair'),issued=issueRecoveryPairBundle(installed.home,requestPath,output,'https://recovery.fixture.invalid:18445/',openssl),bundle=parseRecoveryBundle(JSON.parse(readFileSync(output,'utf8')),issued.authorityFingerprint);
    await recovery.connect(bundle,issued.authorityFingerprint);const observation=await recovery.memorySourceHead();observation.assertCurrent();
    const changeTenant=async(changes:Record<string,unknown>)=>execution.database.transact({tenant:execution.identity.tenant,actor:'recovery-fault-fixture',device:null,service:true,recoveryAuthorization:true,observedAt:now(),requestId:randomUUID()},{reads:[{name:'tenant',table:'tenants',where:{id:execution.identity.tenant}}],apply:rows=>{const row=rows.get('tenant')![0]!;return{result:null,writes:[{table:'tenants',expectedRevision:row.revision,value:{...row,...changes,revision:String(BigInt(row.revision)+1n)}}]};}});
    return{authority,recovery,observation,tenant:execution.identity.tenant,bundlePath:join(home,'recovery','requests',request.requestId,'bundle.json'),changeTenant,setReadFault:(action:(count:number)=>void|Promise<void>)=>{reads=0;beforeRead=action;},close};
  }catch(error){await close();throw error;}
}
it('invalidates an earlier Memory observation after a failed public Recovery read',async()=>{
  const x=await fixture();try{x.authority.offline=true;await expect(x.recovery.read(x.tenant)).rejects.toThrow('RESTORE_QUARANTINED');expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('invalidates an earlier observation if the first status database read fails',async()=>{
  const x=await fixture();try{x.setReadFault(()=>{throw Error('PUBLIC status database unavailable');});await expect(x.recovery.status()).rejects.toThrow('PUBLIC status database unavailable');expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it.each(['assertFresh','status'] as const)('preserves the original %s error and invalidates Source when a diagnostic cause getter throws',async method=>{
  const x=await fixture(),error=new HostError('RESTORE_QUARANTINED');
  Object.defineProperty(error,'cause',{get(){throw Error('PUBLIC diagnostic getter failure');}});
  try{x.setReadFault(()=>{throw error;});await expect(x.recovery[method]()).rejects.toBe(error);expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it.each(['assertFresh','status'] as const)('preserves %s failure semantics and invalidates Source when stderr cannot write',async method=>{
  const x=await fixture(),error=new HostError('RESTORE_QUARANTINED');let logging:ReturnType<typeof vi.spyOn>|undefined;
  try{
    x.setReadFault(count=>{if(method==='assertFresh'||count===3)throw error;});
    logging=vi.spyOn(process.stderr,'write').mockImplementation(()=>{throw Error('PUBLIC diagnostic output failure');});
    if(method==='assertFresh')await expect(x.recovery.assertFresh()).rejects.toBe(error);
    else expect(await x.recovery.status()).toMatchObject({state:'unavailable',checkedAt:null});
    expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');
  }finally{logging?.mockRestore();await x.close();}
},60000);
it('invalidates an earlier observation when status finds pairing is required',async()=>{
  const x=await fixture();try{await x.changeTenant({recovery_request_id:null});expect(await x.recovery.status()).toMatchObject({state:'required',checkedAt:null});expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('invalidates an earlier observation when status cannot verify its stored bundle',async()=>{
  const x=await fixture();try{writeFileSync(x.bundlePath,'{}');expect(await x.recovery.status()).toMatchObject({state:'reconciliation_required',checkedAt:null});expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('invalidates an earlier observation if status fails after a successful fresh-head check',async()=>{
  const x=await fixture();try{x.setReadFault(count=>{if(count===3)throw Error('PUBLIC read after fresh head unavailable');});expect(await x.recovery.status()).toMatchObject({state:'unavailable',checkedAt:null});expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('invalidates an earlier observation if status observes a concurrent credential change',async()=>{
  const x=await fixture();try{
    const pending=await x.recovery.request();x.setReadFault(async count=>{if(count===3)await x.changeTenant({recovery_request_id:pending.requestId});});
    expect(await x.recovery.status()).toMatchObject({state:'reconciliation_required',checkedAt:null});expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');
  }finally{await x.close();}
},60000);
it('keeps a still-current observation valid across successful read and status polls',async()=>{
  const x=await fixture();try{expect((await x.recovery.read(x.tenant)).complete).toBe(true);expect(await x.recovery.status()).toMatchObject({state:'verified'});x.observation.assertCurrent();}finally{await x.close();}
},60000);
it('invalidates an earlier observation when a successful public read reveals a different remote head',async()=>{
  const x=await fixture();try{x.authority.records.push({id:'PUBLIC-new-unconfirmed-head',value:{kind:'PUBLIC synthetic unknown record'}});expect((await x.recovery.read(x.tenant)).sequence).toBe('4');expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('does not report verified when the post-freshness tenant is concurrently quarantined',async()=>{
  const x=await fixture();try{x.setReadFault(async count=>{if(count===3)await x.changeTenant({quarantined:true});});expect(await x.recovery.status()).toMatchObject({state:'reconciliation_required',checkedAt:null});expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('invalidates an earlier observation on a same-head read when the tenant is already quarantined',async()=>{
  const x=await fixture();try{await x.changeTenant({quarantined:true});expect((await x.recovery.read(x.tenant)).sequence).toBe('3');expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('rechecks quarantine after a public read remote await before returning the recovery evidence',async()=>{
  const x=await fixture();try{x.authority.beforeRead=async()=>{await x.changeTenant({quarantined:true});};expect((await x.recovery.read(x.tenant)).sequence).toBe('3');expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('rechecks a concurrent credential change after a public read remote await',async()=>{
  const x=await fixture();try{const pending=await x.recovery.request();x.authority.beforeRead=async()=>{await x.changeTenant({recovery_request_id:pending.requestId});};expect((await x.recovery.read(x.tenant)).sequence).toBe('3');expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
it('invalidates an earlier observation if the final public read tenant check fails',async()=>{
  const x=await fixture();try{x.setReadFault(count=>{if(count===2)throw Error('PUBLIC final tenant read unavailable');});await expect(x.recovery.read(x.tenant)).rejects.toThrow('PUBLIC final tenant read unavailable');expect(()=>x.observation.assertCurrent()).toThrow('RESTORE_QUARANTINED');}finally{await x.close();}
},60000);
