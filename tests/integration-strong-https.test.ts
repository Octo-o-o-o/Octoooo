import 'reflect-metadata';
import {it,expect,vi} from 'vitest';
import {webcrypto,createPublicKey,X509Certificate,randomBytes,generateKeyPairSync} from 'node:crypto';
import Database from 'better-sqlite3';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from 'node:https';
import {TLSSocket} from 'node:tls';
import {Pkcs10CertificateRequestGenerator} from '@peculiar/x509';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest,integrationBindingDigest,signHost2Ticket} from '@anyvia/contracts/integration-digest';
import {signIntegrationStrongRequest,signIntegrationStrongResponse,signIntegrationOwnerMapping} from '@anyvia/contracts/integration-strong-auth';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {memoryLifecycleFixtureKey} from '../scripts/integration-memory-lifecycle-fixtures.js';
import {ExecutionServer} from '../apps/gateway/src/adapters/host-transport/server.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import {IntegrationHostDirectory} from '../apps/gateway/src/modules/execution/application/integration-host-directory.js';
import {IntegrationExecutionTransactions} from '../apps/gateway/src/modules/execution/application/integration-transactions.js';
import {HostDeliveryReader} from '../apps/gateway/src/adapters/host-transport/delivery.js';
import {CollaborationService} from '../apps/gateway/src/modules/execution/application/collaboration.js';
import {PasskeySessions} from '../apps/gateway/src/adapters/host-transport/passkey.js';
import {ScopedPayloadEncryption} from '../apps/gateway/src/adapters/scoped-vault.js';
import {PersonalExecutionPki} from '../apps/gateway/src/gateway/personal-execution-pki.js';
import {executionFixture,fixtureTime} from './multi-device-fixture.js';
import {registerIntegrationFixture} from './integration-directory-fixture.js';
import {strongHostFixture} from './integration-strong-host-fixture.js';
import {IntegrationHostTransport} from '../apps/agent-host/src/integration-transport.js';
import {IntegrationHostSupervisor} from '../apps/agent-host/src/integration-supervisor.js';
import {IntegrationHostJournal} from '../apps/agent-host/src/integration-journal.js';
import type {HostTransportConfiguration} from '../apps/agent-host/src/transport.js';

/** Real TLS listener, installation PKI, current Execution directory and HTTP
 * binding. Original UV/Native authority ports below are explicit synthetic data;
 * this is not Native engine use or joint acceptance. */
async function fixture(){
  const root=mkdtempSync(join(tmpdir(),'memory-source-https-')),f=await executionFixture(),wire=strongHostFixture(),configured=await registerIntegrationFixture(f,{instanceFingerprint:wire.binding.instanceFingerprint}),pki=await PersonalExecutionPki.open(root,'PUBLIC-source-https');
  const keys=await webcrypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']) as webcrypto.CryptoKeyPair,csr=await Pkcs10CertificateRequestGenerator.create({name:'CN=PUBLIC Source Host',keys:keys as unknown as CryptoKeyPair,signingAlgorithm:{name:'Ed25519'}},webcrypto as unknown as Crypto),privateDer=Buffer.from(await webcrypto.subtle.exportKey('pkcs8',keys.privateKey)),privatePem='-----BEGIN PRIVATE KEY-----\n'+privateDer.toString('base64').match(/.{1,64}/g)!.join('\n')+'\n-----END PRIVATE KEY-----\n',pub=createPublicKey({key:Buffer.from(await webcrypto.subtle.exportKey('spki',keys.publicKey)),format:'der',type:'spki'}).export({format:'pem',type:'spki'}).toString(),issued=await pki.issue('tenant-a','node-a',csr.toString('pem'),pub),thumbprint=new X509Certificate(issued.certificate).fingerprint256,identity={tenant:'tenant-a',node:'node-a',generation:'1',certificateThumbprint:thumbprint};
  await f.database.transact(configured.host,{reads:[{name:'node',table:'nodes',where:{id:'node-a'}}],apply:rows=>{const node=rows.get('node')![0]!;return{result:null,writes:[{table:'nodes',expectedRevision:node.revision,value:{...node,revision:String(BigInt(node.revision)+1n),certificate_thumbprint:thumbprint}}]};}});
  const binding=configured.selection.binding,{signature,...requestBase}=wire.request;void signature;
  const {signature:mappingSignature,...mappingBase}=wire.request.ownerMapping;void mappingSignature;
  const mapping=signIntegrationOwnerMapping({...mappingBase,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,native:{...mappingBase.native,instanceId:binding.instanceId,fingerprint:binding.instanceFingerprint},remote:{tenantId:binding.tenantId,actorId:binding.actorId,deviceId:binding.deviceId,hostId:binding.hostId}},memorySourceTransportFixtureKey('native'));
  const input=signIntegrationStrongRequest({...requestBase,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,nativeBootId:configured.manifest.bootId,ownerMapping:mapping},memorySourceTransportFixtureKey('native')),{signature:oldResponseSignature,...responseBase}=wire.response;void oldResponseSignature;
  const output=signIntegrationStrongResponse({...responseBase,connectionId:input.connectionId,connectionEpoch:input.connectionEpoch,nativeBootId:input.nativeBootId,requestDigest:integrationDigest(input)},memoryLifecycleFixtureKey('source'));
  const encryption=new ScopedPayloadEncryption(f.keys),directory=new IntegrationHostDirectory(f.database);let allowed=true,calls=0,identityCalls=0;const beforeRevalidate={value:async()=>{}},afterIdentity={value:()=>{}},afterIdentityAwait={value:async()=>{}};
  const server=new ExecutionServer(pki.tls(),{hostOnly:true,now:()=>fixtureTime,transactions:f.transactions,directory:new HostDirectory(f.database),collaboration:new CollaborationService(f.database,integrationDigest,{append:async()=>{throw Error('PUBLIC recovery not exercised');},read:async()=>({complete:false,sequence:'0',records:[]})}),delivery:new HostDeliveryReader(f.database,encryption),sessions:new PasskeySessions(f.database,{origin:'http://localhost:18787',rp_id:'localhost'}),resolveEffectActor:async()=>{throw Error('PUBLIC no effect');},nodeIdentity:async req=>{identityCalls++;if(!(req.socket instanceof TLSSocket)||!req.socket.authorized||req.socket.getPeerCertificate().fingerprint256!==thumbprint)throw new HostError('AUTH_REVOKED');afterIdentity.value();await afterIdentityAwait.value();return identity;},integration:{execution:new IntegrationExecutionTransactions(f.database,encryption,{digest:integrationDigest,binding:integrationBindingDigest,sign:ticket=>signHost2Ticket(ticket,'PUBLIC-TLS-test',f.signing.privateKey)}),commands:{finalOffer:()=>{throw Error('PUBLIC no effect');},reconcileReceipts:async()=>({confirmed:0,pending:0,failures:[]})},directory,strongAuthentication:{authorize:async()=>{calls++;return{response:output,executionIdentity:{tenantId:input.ownerMapping.remote.tenantId,actorId:input.ownerMapping.remote.actorId,deviceId:input.ownerMapping.remote.deviceId,deviceGeneration:'1',authorityId:'authority-a',authorityEpoch:'1'},revalidate:async()=>{await beforeRevalidate.value();},assertCurrent:()=>{if(!allowed)throw new HostError('AUTH_REVOKED');}};}}}});
  const address=await server.start('127.0.0.1',0);
  const transportConfig:HostTransportConfiguration={gateway:'https://127.0.0.1:'+address.port+'/',ca:pki.tls().ca,key:privatePem,cert:issued.certificate,proxy:null,allow_poll_fallback:false,hello:{protocol:'anyvia.host/1',tenant_id:identity.tenant,node_id:identity.node,node_generation:'1',boot_id:'PUBLIC-domain-fixture-boot',host_version:'PUBLIC-fixture',manifest_digest:integrationDigest('manifest-a'),cursor:'0',stream_id:null,stream_generation:null}};
  const post=(body:unknown=input,cert=true,epoch='1')=>new Promise<{status:number;body:unknown;cache:string|undefined}>((resolve,reject)=>{const bytes=JSON.stringify(body),req=request({hostname:'127.0.0.1',port:address.port,path:'/v1/execution/host/integration/strong-authentication',method:'POST',ca:pki.tls().ca,...(cert?{key:privatePem,cert:issued.certificate}:{}),rejectUnauthorized:true,agent:false,headers:{'content-type':'application/json','x-anyvia-tenant':'tenant-a','x-anyvia-node':'node-a','x-anyvia-epoch':epoch}},res=>{const parts:Buffer[]=[];res.on('data',(b:Buffer)=>parts.push(b));res.once('end',()=>resolve({status:res.statusCode!,body:JSON.parse(Buffer.concat(parts).toString('utf8')),cache:res.headers['cache-control']}));});req.setTimeout(5000,()=>req.destroy(Error('PUBLIC TLS timeout')));req.once('error',reject);req.end(bytes);});
  const changeActor=async(table:'devices'|'memberships',patch:Record<string,unknown>)=>f.database.transact(configured.scope,{reads:[{name:'actor',table,where:{id:table==='devices'?input.ownerMapping.remote.deviceId:input.ownerMapping.remote.actorId}}],apply:rows=>{const row=rows.get('actor')![0]!;return{result:null,writes:[{table,expectedRevision:row.revision,value:{...row,...patch,revision:String(BigInt(row.revision)+1n)}}]};}});
  return{post,input,output,transportConfig,directory,database:f.database,changeActor,afterIdentityAwait:(hook:()=>Promise<void>)=>{afterIdentityAwait.value=hook;},calls:()=>calls,identityCalls:()=>identityCalls,deny:()=>{allowed=false;},afterIdentity:(hook:()=>void)=>{afterIdentity.value=hook;},beforeRevalidate:(hook:()=>Promise<void>)=>{beforeRevalidate.value=hook;},changeNode:async(patch:Record<string,unknown>)=>f.database.transact(configured.host,{reads:[{name:'node',table:'nodes',where:{id:'node-a'}}],apply:rows=>{const node=rows.get('node')![0]!;return{result:null,writes:[{table:'nodes',expectedRevision:node.revision,value:{...node,...patch,revision:String(BigInt(node.revision)+1n)}}]};}}),close:async()=>{await server.stop();await f.close();rmSync(root,{recursive:true,force:true});}};
}
it('requires actual mTLS/current Host2 binding and returns only the exact durably prepared UV response',async()=>{
  const f=await fixture();try{expect(await f.post()).toEqual({status:200,body:f.output,cache:'no-store'});expect(f.calls()).toBe(1);expect(f.identityCalls()).toBe(2);expect((await f.post(f.input,false)).status).toBe(403);expect((await f.post({...f.input,ownerMapping:{...f.input.ownerMapping,remote:{...f.input.ownerMapping.remote,hostId:'PUBLIC-wrong-host'}}})).status).toBe(403);expect((await f.post(f.input,true,'2')).status).toBe(403);expect(f.calls()).toBe(1);}finally{await f.close();}
},30000);
it.each(['missing','async','thenable'] as const)('rejects a backend with %s final synchronous Execution guarantee before disclosing the UV proof',async kind=>{
  const f=await fixture();let called=0;
  Object.defineProperty(f.database,'readCurrent',{configurable:true,value:kind==='missing'?undefined:kind==='async'?async()=>{called++;}:()=>{called++;return Promise.resolve();}});
  try{const result=await f.post();expect(result).toMatchObject({status:kind==='thenable'?403:409,body:{error:kind==='thenable'?'AUTH_REVOKED':'CAPABILITY_UNVERIFIED'}});expect(result.body).not.toHaveProperty('signature');expect(called).toBe(kind==='thenable'?1:0);}finally{await f.close();}
},30000);
it('checks Host outbound admission on the authenticated TLS socket and rejects async guards before sending UV metadata',async()=>{
  const f=await fixture(),db=new Database(':memory:'),signer=generateKeyPairSync('ed25519'),supervisor=new IntegrationHostSupervisor(new IntegrationHostJournal(db,randomBytes(32)),{tenantId:f.input.ownerMapping.remote.tenantId,hostId:f.input.ownerMapping.remote.hostId,bootId:'PUBLIC-client',trustedKeys:new Map([['PUBLIC-client',signer.publicKey]]),now:()=>fixtureTime,revoked:()=>false,connector:()=>{throw new HostError('CAPABILITY_UNVERIFIED');}}),transport=new IntegrationHostTransport(f.transportConfig,supervisor,()=> '1',f.input.schemaDigest);
  try{
    let checked=0;expect(await transport['http']('/v1/execution/host/integration/strong-authentication',f.input,()=>{checked++;})).toEqual(f.output);expect(checked).toBe(1);expect(f.calls()).toBe(1);
    await expect(transport['http']('/v1/execution/host/integration/strong-authentication',f.input,async()=>{checked++;})).rejects.toThrow('AUTH_REVOKED');expect(checked).toBe(1);
    await expect(transport['http']('/v1/execution/host/integration/strong-authentication',f.input,()=>Promise.resolve())).rejects.toThrow('AUTH_REVOKED');
    await expect(transport['http']('/v1/execution/host/integration/strong-authentication',f.input,()=>{throw new HostError('FENCE_STALE');})).rejects.toThrow('FENCE_STALE');expect(f.calls()).toBe(1);
  }finally{await transport.stop();db.close();await f.close();}
},30000);
it.each(['source-final-guard','host-revoked','epoch-changed'] as const)('rechecks %s after the authority await and discloses no proof on failure',async kind=>{
  const f=await fixture();try{if(kind==='source-final-guard')f.afterIdentity(()=>{if(f.identityCalls()===2)f.deny();});else f.beforeRevalidate(async()=>{await f.changeNode(kind==='host-revoked'?{revoked_at:fixtureTime}:{connection_epoch:'2'});});expect(await f.post()).toMatchObject({status:403,body:{error:'AUTH_REVOKED'}});expect(f.calls()).toBe(1);}finally{await f.close();}
},30000);

it.each(['device-revoked','device-rotated','member-viewer'] as const)('rejects committed %s during final Host identity await, before UV proof bytes leave',async kind=>{
  const f=await fixture();try{f.afterIdentityAwait(async()=>{if(f.identityCalls()===2)await f.changeActor(kind==='member-viewer'?'memberships':'devices',kind==='member-viewer'?{role:'viewer'}:kind==='device-revoked'?{revoked_at:fixtureTime}:{credential_generation:'2'});});expect(await f.post()).toMatchObject({status:403,body:{error:'AUTH_REVOKED'}});}finally{await f.close();}
},30000);
it.each(['device-revoked','device-rotated','member-viewer'] as const)('rejects committed %s after the LAST Execution read has succeeded but before its Promise returns to the UV writer',async kind=>{
  const f=await fixture(),original=f.directory.strongTransport.bind(f.directory);let lastReads=0;
  const observation=vi.spyOn(f.directory,'strongTransport').mockImplementation(async(...args)=>{
    const value=await original(...args);if(args[4]){lastReads++;await f.changeActor(kind==='member-viewer'?'memberships':'devices',kind==='member-viewer'?{role:'viewer'}:kind==='device-revoked'?{revoked_at:fixtureTime}:{credential_generation:'2'});}return value;
  });
  try{expect(await f.post()).toMatchObject({status:403,body:{error:'AUTH_REVOKED'}});expect(lastReads).toBe(1);}finally{observation.mockRestore();await f.close();}
},30000);
