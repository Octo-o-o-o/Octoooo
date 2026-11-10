import {createPrivateKey,randomUUID,sign,X509Certificate} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {request as httpsRequest} from 'node:https';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import Database from 'better-sqlite3';
import {expect,it,vi} from 'vitest';
import {canonicalHost,HostError} from '@anyvia/contracts/host';
import {PersonalExecutionHostControl} from '../apps/gateway/src/gateway/personal-execution-host-control.js';
import {personalOwnerExecutionDatabase} from '../apps/gateway/src/gateway/personal-execution-owner-database.js';
import {PasskeySessions} from '../apps/gateway/src/adapters/host-transport/passkey.js';
import type {ExecutionDatabase,ExecutionTable} from '../apps/gateway/src/modules/execution/ports/database.js';
import {CommitUnknown} from '../apps/gateway/src/modules/execution/ports/database.js';
import {ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {initializeHostSetup} from '../apps/agent-host/src/host-setup.js';
import {assertHostSetupConfiguration,currentHostSetupCertificate,pollHostSetupPairing,queryHostCertificateRecovery,recoverHostSetupCertificate,resolveHostTransportCertificate,startHostSetupPairing,verifyRetainedHostSetupConfiguration} from '../apps/agent-host/src/host-enrollment.js';
import {serveHostControl} from '../apps/agent-host/src/control.js';
import type {HostSupervisor} from '../apps/agent-host/src/supervisor.js';
import {writeHostFileExclusive} from '../apps/agent-host/src/private-file.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';

async function fixture(){
  const present=Date.now();let now=present-86402000,originalCurrent=true;
  const clock=vi.spyOn(Date,'now').mockImplementation(()=>now),root=mkdtempSync(join(tmpdir(),'host-cert-recovery-'));ensurePrivateDirectory(root);
  const f=await originalExecutionFixture(now),control=new PersonalExecutionHostControl({home:root,installationId:'PUBLIC-certificate-recovery',tenant:f.scope.tenant,database:f.ex.database,encryption:f.encryption,signing:f.ex.signing.privateKey,sessions:new PasskeySessions(f.ex.database,{origin:'http://localhost:18787',rp_id:'localhost'}),integration:f.execution,commands:f.commands,recovery:{assertFresh:async()=>{},append:async()=>({sequence:'0',digest:'PUBLIC-component-only'}),read:async()=>({complete:true,sequence:'0',records:[]})}});
  const edit=async(table:ExecutionTable,id:string,patch:Record<string,unknown>)=>f.ex.database.transact({...f.scope,service:true,observedAt:now},{reads:[{name:'row',table,where:{id}}],apply:rows=>{const row=rows.get('row')![0]!;return{result:null,writes:[{table,expectedRevision:row.revision,value:{...row,...patch,revision:(BigInt(row.revision)+1n).toString()}}]};}});
  try{
    const identity=await control.start({bind:'127.0.0.1',port:0},async()=>{}),home=join(root,'host');
    initializeHostSetup({home,bootstrap:control.current().bootstrap({tenantId:f.scope.tenant,actorId:f.scope.actor,deviceId:f.scope.device!,authorityId:'authority-a',authorityEpoch:'1'}).bootstrap,expectedCaFingerprint:identity.fingerprint});
    const pending=await startHostSetupPairing(home);await control.current().directory.approvePairing(f.scope,pending.userCode,pending.keyThumbprint,{cpu_millis:'1000',memory_bytes:'1073741824',gpu_slots:'0',processes:'1',disk_bytes:'1048576',bandwidth_bytes:'1024'},now);
    const paired=await pollHostSetupPairing(home);if(paired.state!=='paired')throw Error('Expected enrolled fixture');
    const config=JSON.parse(readFileSync(paired.configPath,'utf8'));
    now=present;const actor=structuredClone(f.actor);actor.strongAuthAt=now;actor.scope.session={id:'fixture-session',generation:'1'};actor.scope.observedAt=now;
    await edit('auth_sessions','fixture-session',{strong_auth_at:now,expires_at:now+900000});
    const database=(raw:ExecutionDatabase=f.ex.database)=>personalOwnerExecutionDatabase(raw,actor,{authorityId:'authority-a',authorityEpoch:'1',assertCurrent:()=>{if(!originalCurrent)throw new HostError('AUTH_REVOKED');}});
    const retained=Object.fromEntries(['host-client.pem','host-enrollment.json','host-config.json','enrollment.key','bootstrap.json','host-pairing-intent.json','host-pairing-receipt.json'].map(name=>[name,readFileSync(join(home,name))]));
    const prepare=async()=>{const result=await recoverHostSetupCertificate(home);if(result.state!=='owner_authorization_required')throw Error('Expected Owner authorization');return{result,request:JSON.parse(readFileSync(result.requestPath,'utf8'))};};
    const node=()=>JSON.parse((f.ex.raw.prepare('SELECT data FROM collaboration_nodes WHERE id=?').get(paired.nodeId) as {data:string}).data);
    const recovery=(input:unknown,db=database())=>control.current().enrollment.recoverCertificate(input,db,actor.scope);
    return{...f,control,home,config,actor,database,edit,prepare,node,recovery,retained,now:()=>now,advance:(ms:number)=>{now+=ms;},invalidateOriginal:()=>{originalCurrent=false;},sign:(value:Record<string,unknown>)=>{const {proof:_proof,...body}=value;void _proof;return{...body,proof:sign(null,Buffer.from(canonicalHost(body)),createPrivateKey(retained['enrollment.key']!)).toString('base64url')};},close:async()=>{await control.close();await f.close();clock.mockRestore();rmSync(root,{recursive:true,force:true});}};
  }catch(error){await control.close();await f.close();clock.mockRestore();rmSync(root,{recursive:true,force:true});throw error;}
}

it('recovers the same expired Host only through the Owner fence, preserves old files, and uses the new certificate over real TLS',async()=>{
  const f=await fixture();try{
    expect(()=>assertHostSetupConfiguration(f.config)).toThrow('AUTH_REVOKED');expect(()=>verifyRetainedHostSetupConfiguration(f.config)).not.toThrow();const old=f.node(),prepared=await f.prepare();
    expect(await queryHostCertificateRecovery(f.home)).toMatchObject({state:'not_recorded',operationId:prepared.request.input.operationId});expect(f.node()).toEqual(old);
    const [a,b]=await Promise.all([f.recovery(prepared.request),f.recovery(prepared.request)]);expect(a).toEqual(b);expect(a.node_id).toBe(old.id);
    // Lost Owner reply is recovered by the Host's original signed read only.
    const result=await recoverHostSetupCertificate(f.home);expect(result.state).toBe('recovered');expect(()=>assertHostSetupConfiguration(f.config)).not.toThrow();
    for(const [name,bytes]of Object.entries(f.retained))expect(readFileSync(join(f.home,name))).toEqual(bytes);
    const next=f.node();for(const name of ['id','owner_id','generation','enrollment_key','approved_capacity','used','resource_fence','trust_profile','draining'])expect(next[name]).toEqual(old[name]);
    expect(next.connection_epoch).toBe(String(BigInt(old.connection_epoch)+1n));expect(next.certificate_thumbprint).toBe(new X509Certificate(a.certificate).fingerprint256);
    const current=currentHostSetupCertificate(f.config);expect(current.certificatePath).not.toBe(f.config.transport.cert);
    const challenge=await f.control.current().directory.beginCapabilityProbe(f.actor.scope,old.id);
    const get=(cert:string)=>new Promise<{status:number|undefined;body:string}>((resolve,reject)=>{const req=httpsRequest(new URL('/v1/execution/host/probe/challenge',f.config.transport.gateway),{ca:readFileSync(f.config.transport.ca),key:f.retained['enrollment.key'],cert,agent:false,rejectUnauthorized:true,headers:{'x-anyvia-tenant':f.scope.tenant,'x-anyvia-node':old.id}},res=>{let body='';res.on('data',part=>body+=part);res.on('end',()=>resolve({status:res.statusCode,body}));});req.once('error',reject);req.end();});
    const response=await get(a.certificate);expect(response.status).toBe(200);expect(JSON.parse(response.body)).toEqual(challenge);await expect(get(f.retained['host-client.pem']!.toString())).resolves.toMatchObject({status:403});
    // Publication loss resumes the same receipt; no new certificate issuance.
    const path=current.certificatePath.replace(/\.pem$/,'.result.json');unlinkSync(path);expect((await queryHostCertificateRecovery(f.home)).state).toBe('recovered');expect(f.node()).toMatchObject({certificate_thumbprint:next.certificate_thumbprint});
    expect(await f.recovery(prepared.request)).toEqual(a);
  }finally{await f.close();}
},30000);

it.each(['owner','session','device','node','authority','uv'] as const)('rejects %s invalidation between CA issuance and the original certificate commit',async mode=>{
  const f=await fixture();try{
    const {request}=await f.prepare(),old=f.node();let commits=0;
    const queued:ExecutionDatabase={engine:'sqlite',close:async()=>{},transact:async(scope,plan)=>{
      if(!plan.readOnly){commits++;if(mode==='owner')f.invalidateOriginal();else if(mode==='session')await f.edit('auth_sessions','fixture-session',{refresh_generation:'2'});else if(mode==='device')await f.edit('devices',f.scope.device!,{revoked_at:f.now()});else if(mode==='node')await f.edit('nodes',old.id,{revoked_at:f.now()});else if(mode==='authority')await f.edit('tenants',f.scope.tenant,{authority_epoch:'2'});else f.advance(300001);}
      return f.ex.database.transact(scope,plan);
    }};
    await expect(f.recovery(request,f.database(queued))).rejects.toThrow('AUTH_REVOKED');expect(commits).toBe(1);expect(f.node().certificate_thumbprint).toBe(old.certificate_thumbprint);expect(()=>assertHostSetupConfiguration(f.config)).toThrow('AUTH_REVOKED');
  }finally{await f.close();}
},30000);

it('rejects foreign signatures, changed targets, live certificates and alternate requests against the original consumed certificate',async()=>{
  const f=await fixture();try{
    const {request}=await f.prepare();
    await expect(f.recovery({...request,proof:'PUBLIC-invalid-signature'})).rejects.toThrow('AUTH_REVOKED');
    await expect(f.recovery(f.sign({...request,input:{...request.input,nodeId:'PUBLIC-foreign-node'}}))).rejects.toThrow('AUTH_REVOKED');
    await expect(f.recovery(f.sign({...request,input:{...request.input,nodeGeneration:'2'}}))).rejects.toThrow('AUTH_REVOKED');
    const first=await f.recovery(request);
    await expect(f.recovery(f.sign({...request,input:{...request.input,issuedAt:request.input.issuedAt-1}}))).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    await expect(f.recovery(f.sign({...request,input:{...request.input,operationId:randomUUID()}}))).rejects.toThrow('FENCE_STALE');
    expect(await f.control.current().enrollment.certificateRecoveryStatus(request)).toMatchObject({state:'recovered',certificate:first.certificate});
    const current=new X509Certificate(first.certificate);
    await expect(f.recovery(f.sign({...request,input:{...request.input,operationId:randomUUID(),previousCertificateThumbprint:current.fingerprint256}}))).rejects.toThrow('FENCE_STALE');
  }finally{await f.close();}
},30000);

it('keeps a durable request across preparation time but requires fresh Owner verification at the eventual commit',async()=>{
  const f=await fixture();try{
    const {request,result}=await f.prepare(),bytes=readFileSync(result.requestPath);f.advance(600001);
    await expect(f.recovery(request)).rejects.toThrow('AUTH_REVOKED');
    f.actor.strongAuthAt=f.now();await f.edit('auth_sessions','fixture-session',{strong_auth_at:f.now(),expires_at:f.now()+900000});
    expect((await f.recovery(request)).node_id).toBe(request.input.nodeId);expect(readFileSync(result.requestPath)).toEqual(bytes);
    expect((await queryHostCertificateRecovery(f.home)).state).toBe('recovered');
  }finally{await f.close();}
},30000);

it('recovers an unknown original commit by signed read only, without another certificate mutation',async()=>{
  const f=await fixture();try{
    const {request}=await f.prepare();let writes=0;
    const lost:ExecutionDatabase={engine:'sqlite',close:async()=>{},transact:async(scope,plan)=>{const result=await f.ex.database.transact(scope,plan);if(!plan.readOnly){writes++;throw new CommitUnknown(scope.requestId);}return result;}};
    await expect(f.recovery(request,f.database(lost))).rejects.toThrow('COMMIT_UNKNOWN');
    expect((await recoverHostSetupCertificate(f.home)).state).toBe('recovered');expect(writes).toBe(1);
    expect((await recoverHostSetupCertificate(f.home)).state).toBe('current');expect(writes).toBe(1);
  }finally{await f.close();}
},30000);

it('keeps legacy enrollment transport usable while damaged setup-v2 cannot downgrade to the legacy reader',async()=>{
  const root=mkdtempSync(join(tmpdir(),'legacy-host-certificate-'));ensurePrivateDirectory(root);
  try{
    const transport={gateway:'https://localhost:1234',key:join(root,'enrollment.key'),cert:join(root,'host-client.pem'),ca:join(root,'gateway-ca.pem'),hello:{node_id:'PUBLIC-legacy-node',tenant_id:'PUBLIC-legacy-tenant'}};
    writeHostFileExclusive(join(root,'host-enrollment.json'),JSON.stringify({node_id:transport.hello.node_id,tenant_id:transport.hello.tenant_id,certificate:transport.cert,key:transport.key,ca:transport.ca,gateway:transport.gateway,expires_at:Date.now()+60000}));
    expect(resolveHostTransportCertificate({home:root,transport})).toBe(transport.cert);
    writeHostFileExclusive(join(root,'host-setup.json'),'{}');expect(()=>resolveHostTransportCertificate({home:root,transport})).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
});

it('keeps local journal status, drain and stop available after setup certificate expiry',async()=>{
  const f=await fixture();let close:undefined|(()=>Promise<void>);try{
    const db=new Database(join(f.home,'journal.sqlite'));db.exec('CREATE TABLE inbox(terminal TEXT); CREATE TABLE journal(acknowledged INTEGER);');db.close();
    let drained=0,stopped=0;
    close=await serveHostControl(f.home,f.config.transport.hello.node_id,{drain:()=>{drained++;},resumeAdmission:()=>{},status:()=>({unresolved:0,inflight:0})} as unknown as HostSupervisor,async()=>{stopped++;});
    const run=async(command:string)=>JSON.parse((await promisify(execFile)(process.execPath,['--import','tsx','apps/agent-host/src/main.ts',command,join(f.home,'host-config.json')],{cwd:process.cwd(),timeout:15000})).stdout);
    expect(await run('status')).toEqual({unresolved:0,journal_receipts:0});expect(await run('drain')).toMatchObject({recorded:true});expect(await run('stop')).toMatchObject({recorded:true});expect(drained).toBe(2);expect(stopped).toBe(1);
    expect(()=>resolveHostTransportCertificate(f.config)).toThrow('AUTH_REVOKED');
  }finally{await close?.();await f.close();}
},60000);
