import {it,expect} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Gateway} from '../apps/gateway/src/gateway.js';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';

it('ordinary Gateway BFF requires Owner plus exact origin/host and an independent execution cookie; Owner cannot link or enroll recovery',async()=>{
  const allowedOrigins:string[]=[];const root=mkdtempSync(join(tmpdir(),'integration-execution-http-')),owner='PUBLIC-fixture-owner-token-0123456789012345',gateway=new Gateway({host:'127.0.0.1',port:0,allowedOrigins,databasePath:join(root,'personal.sqlite'),personalExecutionHome:join(root,'execution'),eventLogPath:join(root,'events.jsonl'),providerInventoryPath:resolve('devices.yaml'),sourceToken:'PUBLIC-fixture-source-token-012345678901234',ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:262144,callback:null,ntfy:null});
  try{
    const address=await gateway.start(),origin='http://localhost:'+address.port,path=origin+'/v3/owner/personal/execution',headers={authorization:'Bearer '+owner,'content-type':'application/json',origin,host:'localhost:'+address.port};
    expect((await fetch(path)).status).toBe(401);const initialized=await fetch(address.url+'/v3/owner/personal/vault',{method:'POST',headers:{authorization:headers.authorization,'content-type':'application/json'},body:JSON.stringify({action:'initialize',passphrase:'PUBLIC fixture recovery phrase'})});expect(initialized.status).toBe(200);
    allowedOrigins.push(origin);const vault=await initialized.json(),expected={nodeId:vault.nodeId,authorityEpoch:vault.authorityEpoch,vaultGeneration:vault.vaultGeneration,restrictionSequence:vault.restrictionSequence};
    const status=await(await fetch(path,{headers})).json();expect(validOwnerHttpContract('personal-execution',status)).toBe(true);expect(status.executionAuthorized).toBe(false);
    const authentication=await(await fetch(origin+'/v3/owner/personal/decision-auth',{headers})).json();expect(authentication).toMatchObject({available:true,origin,rpId:'localhost',verification:'webauthn_uv',hardwareAttestation:false,credentials:[]});
    expect(validOwnerHttpContract('personal-decision-auth-status',authentication)).toBe(true);
    const post=(body:object,extra:Record<string,string>={})=>fetch(extra.host?.startsWith('127.')?address.url+'/v3/owner/personal/execution':path,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)});
    expect((await post({action:'registration.options',expected},{origin:'https://foreign.test'})).status).toBe(403);expect((await post({action:'registration.options',expected},{host:'127.0.0.1:'+address.port})).status).toBe(401);
    expect((await post({action:'session'})).status).toBe(401);expect((await post({action:'recovery.request',expected,csrf:'owner-is-not-execution'})).status).toBe(401);
    for(const action of ['integration.auth.prepare','integration.auth.confirm','integration.command.submit','integration.operation.get'])expect((await post({action,expected,csrf:'Owner-is-not-a-per-command-proof'})).status).toBe(401);
    expect((await post({action:'identity.link',expected,csrf:'owner-is-not-execution',confirmed:{tenantId:status.tenantId,actorId:status.actorId,deviceId:status.deviceId,expectedRevision:0}})).status).toBe(401);
    expect((await post({action:'hosts.certificate.recover',expected,csrf:'owner-is-not-execution',request:{}})).status).toBe(401);
    for(const body of [{action:'hosts.status'},{action:'hosts.list'},{action:'hosts.restore'},{action:'hosts.bootstrap'},{action:'hosts.start',network:{bind:'127.0.0.1',port:0}},{action:'hosts.manage',nodeId:'PUBLIC-forbidden-node',operation:'drain',expectedRevision:'1'},{action:'hosts.pairing.approve',userCode:'ABCDEF012345',keyThumbprint:'PUBLIC-other-key',capacity:{cpu_millis:'2000',memory_bytes:'2147483648',gpu_slots:'0',processes:'8',disk_bytes:'1073741824',bandwidth_bytes:'1048576'}}])expect((await post({...body,expected,csrf:'owner-is-not-execution'})).status).toBe(401);
    const options=await post({action:'registration.options',expected});expect(options.status).toBe(200);const ceremony=await options.json();expect(validOwnerHttpContract('personal-execution',ceremony)).toBe(true);expect(ceremony.options.authenticatorSelection.userVerification).toBe('required');expect(JSON.stringify(ceremony)).not.toContain('bootstrap_token');expect(options.headers.get('set-cookie')).toBe(null);
  }finally{await gateway.stop();rmSync(root,{recursive:true,force:true});}
},30000);
