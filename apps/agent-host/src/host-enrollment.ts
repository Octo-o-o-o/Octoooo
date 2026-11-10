import {createPrivateKey,createPublicKey,randomBytes,randomUUID,sign,verify,X509Certificate} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {request} from 'node:https';
import {HostError,canonicalHost,closedObject,identifier,parseHostBytes,HOST_PROTOCOL} from '@anyvia/contracts/host';
import {verifyPersonalHostBootstrap} from '@anyvia/contracts/host-bootstrap';
import {decodeHostEnrollmentReceipt,decodeHostEnrollmentStatus,signHostEnrollmentStart,verifyHostEnrollmentStart,type HostEnrollmentStart,type HostEnrollmentReceipt} from '@anyvia/contracts/host-enrollment';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {readHostSetup} from './host-setup.js';
import {readHostFile,writeHostFileExclusive} from './private-file.js';

function fixed(path:string,bytes:string){if(existsSync(path)){if(readHostFile(path).toString('utf8')!==bytes)throw new HostError('IDEMPOTENCY_CONFLICT');}else writeHostFileExclusive(path,bytes);}
const renewalPath=(home:string,operationId:string)=>join(home,'host-enrollment-renewal-'+integrationDigest(operationId).slice(7)+'.json');
function intentState(home:string,allowCreate=false):{current:HostEnrollmentStart;previous:HostEnrollmentStart|null;bootstrap:ReturnType<typeof verifyPersonalHostBootstrap>}{
  const setup=readHostSetup(home),path=join(home,'host-pairing-intent.json'),key=createPrivateKey(readHostFile(join(home,'enrollment.key')));
  if(!existsSync(path)){
    if(!allowCreate)throw new HostError('CAPABILITY_UNVERIFIED');
    const envelope=verifyPersonalHostBootstrap(JSON.parse(readHostFile(join(home,'bootstrap.json')).toString('utf8')),setup.caFingerprint),now=Date.now();
    const value=signHostEnrollmentStart({installationId:setup.installationId,tenant:setup.tenantId,actorId:setup.actorId,deviceId:setup.deviceId,authorityId:setup.authorityId,authorityEpoch:setup.authorityEpoch,os:process.platform,arch:process.arch,operationId:randomUUID(),deviceCode:randomBytes(32).toString('base64url'),userCode:randomBytes(6).toString('hex').toUpperCase(),issuedAt:now,expiresAt:Math.min(now+600000,envelope.expiresAt)},key);
    // Persist before the first possible submission. A lost HTTP response can
    // only reuse this exact operation and payload, including its original TTL.
    writeHostFileExclusive(path,canonicalHost(value)+'\n');
  }
  const verified=verifyHostEnrollmentStart(JSON.parse(readHostFile(path).toString('utf8')));let value=verified.value,previous:HostEnrollmentStart|null=null,currentBootstrap=verifyPersonalHostBootstrap(JSON.parse(readHostFile(join(home,'bootstrap.json')).toString('utf8')),setup.caFingerprint,value.input.issuedAt);
  if(value.input.installationId!==setup.installationId||value.input.tenant!==setup.tenantId||value.input.actorId!==setup.actorId||value.input.deviceId!==setup.deviceId||value.input.authorityId!==setup.authorityId||value.input.authorityEpoch!==setup.authorityEpoch||value.input.os!==process.platform||value.input.arch!==process.arch||verified.keyThumbprint!==integrationKeyFingerprint(createPublicKey(key)))throw new HostError('TARGET_CHANGED');
  // Append-only recovery chain: old intent, receipt, bootstrap and key stay
  // intact. A crash after publishing a renewal can only resume that exact one.
  for(let n=0;existsSync(renewalPath(home,value.input.operationId));n++){
    if(n>=32)throw new HostError('CAPACITY_EXHAUSTED');
    const record=closedObject(JSON.parse(readHostFile(renewalPath(home,value.input.operationId)).toString('utf8')),['format','previous','bootstrap','next']);
    if(record.format!=='anyvia.host.enrollment-renewal/1'||canonicalHost(record.previous)!==canonicalHost(value))throw new HostError('RECEIPT_CONFLICT');
    const next=verifyHostEnrollmentStart(record.next);if(next.keyThumbprint!==verified.keyThumbprint)throw new HostError('TARGET_CHANGED');
    const bootstrap=verifyPersonalHostBootstrap(record.bootstrap,setup.caFingerprint,next.value.input.issuedAt);
    for(const field of ['installationId','tenant','actorId','deviceId','authorityId','authorityEpoch','os','arch']as const)if(next.value.input[field]!==value.input[field])throw new HostError('TARGET_CHANGED');
    if(next.value.input.operationId===value.input.operationId||next.value.input.expiresAt>bootstrap.expiresAt||bootstrap.gatewayUrl!==setup.gatewayUrl||bootstrap.installationId!==setup.installationId||bootstrap.tenantId!==setup.tenantId||bootstrap.actorId!==setup.actorId||bootstrap.deviceId!==setup.deviceId||bootstrap.authorityId!==setup.authorityId||bootstrap.authorityEpoch!==setup.authorityEpoch||bootstrap.ticketIssuer.publicKey!==readHostFile(join(home,'gateway-ticket.pub')).toString('utf8'))throw new HostError('TARGET_CHANGED');
    previous=value;value=next.value;currentBootstrap=bootstrap;
  }
  return{current:value,previous,bootstrap:currentBootstrap};
}
function intent(home:string,allowCreate=false){return intentState(home,allowCreate).current;}
function receiptPath(home:string,state:ReturnType<typeof intentState>){return join(home,state.previous?'host-pairing-receipt-'+integrationDigest(state.current.input.operationId).slice(7)+'.json':'host-pairing-receipt.json');}
function checkReceipt(value:unknown,original:HostEnrollmentStart):HostEnrollmentReceipt{
  const receipt=decodeHostEnrollmentReceipt(value),input=original.input;
  if(receipt.operationId!==input.operationId||receipt.deviceCode!==input.deviceCode||receipt.userCode!==input.userCode||receipt.keyThumbprint!==verifyHostEnrollmentStart(original).keyThumbprint||receipt.expiresAt!==input.expiresAt)throw new HostError('RECEIPT_CONFLICT');
  return receipt;
}
function configuration(home:string,node:string){
  const setup=readHostSetup(home);
  return{format:'anyvia.agent-host/1',setup_only:true,home,node_generation:'1',authority_id:setup.authorityId,authority_epoch:setup.authorityEpoch,trusted_keys:[{kid:setup.installationId,file:join(home,'gateway-ticket.pub')}],transport:{gateway:setup.gatewayUrl,key:join(home,'enrollment.key'),ca:join(home,'gateway-ca.pem'),cert:join(home,'host-client.pem'),proxy:null,allow_poll_fallback:true,hello:{protocol:HOST_PROTOCOL,node_id:node,tenant_id:setup.tenantId,node_generation:'1',boot_id:'pending-start',host_version:'0.1.0-local.1',manifest_digest:integrationDigest({profile:'setup-only',bootstrap:setup.bootstrapDigest}),cursor:'0',stream_id:null,stream_generation:null}},instances:[]};
}
/** Identity and signature verification for retained evidence only. Expiry does
 * not invalidate a historical signature, but this is never live admission. */
export function verifyRetainedHostSetupConfiguration(value:unknown):{expiresAt:number}{
  if(!value||typeof value!=='object'||Array.isArray(value)||typeof (value as {home?:unknown}).home!=='string')throw new HostError('INVALID_REQUEST');
  const home=(value as {home:string}).home,setup=readHostSetup(home),state=intentState(home),original=state.current,enrollment=JSON.parse(readHostFile(join(home,'host-enrollment.json')).toString('utf8')) as Record<string,unknown>,node=identifier(enrollment.node_id);
  if(canonicalHost(enrollment)!==canonicalHost({node_id:node,tenant_id:setup.tenantId,certificate:join(home,'host-client.pem'),key:join(home,'enrollment.key'),ca:join(home,'gateway-ca.pem'),gateway:setup.gatewayUrl,expires_at:enrollment.expires_at,operation_id:original.input.operationId})||canonicalHost(value)!==canonicalHost(configuration(home,node)))throw new HostError('TARGET_CHANGED');
  const certificate=new X509Certificate(readHostFile(join(home,'host-client.pem'))),authority=new X509Certificate(readHostFile(join(home,'gateway-ca.pem'))),key=createPrivateKey(readHostFile(join(home,'enrollment.key'))),envelope=state.bootstrap;
  const expiresAt=Date.parse(certificate.validTo);
  if(authority.fingerprint256!==setup.caFingerprint||readHostFile(join(home,'gateway-ticket.pub')).toString('utf8')!==envelope.ticketIssuer.publicKey||!certificate.checkPrivateKey(key)||!certificate.verify(authority.publicKey)||certificate.ca||!certificate.keyUsage?.includes('1.3.6.1.5.5.7.3.2')||certificate.subjectAltName!=='URI:urn:anyvia:'+setup.tenantId+':'+node||expiresAt!==enrollment.expires_at)throw new HostError('AUTH_REVOKED');
  return{expiresAt};
}
export function assertHostSetupConfiguration(value:unknown):void{
  const current=currentHostSetupCertificate(value);if(current.validFrom>Date.now()||current.expiresAt<=Date.now())throw new HostError('AUTH_REVOKED');
}
interface CertificateRecoveryRequest {format:'anyvia.host.certificate-recovery/1';enrollment:HostEnrollmentStart;input:{operationId:string;nodeId:string;nodeGeneration:string;previousCertificateThumbprint:string;issuedAt:number};proof:string}
const recoveryPaths=(home:string,fingerprint:string)=>{const stem=join(home,'host-cert-recovery-'+integrationDigest(fingerprint).slice(7));return{intent:stem+'.intent.json',result:stem+'.result.json',certificate:stem+'.pem'};};
function verifyRecoveryRequest(value:unknown,original:HostEnrollmentStart,node:string,previous:X509Certificate){
  const v=closedObject(value,['format','enrollment','input','proof']),input=closedObject(v.input,['operationId','nodeId','nodeGeneration','previousCertificateThumbprint','issuedAt']);
  identifier(input.operationId);
  if(v.format!=='anyvia.host.certificate-recovery/1'||canonicalHost(v.enrollment)!==canonicalHost(original)||input.nodeId!==node||input.nodeGeneration!=='1'||input.previousCertificateThumbprint!==previous.fingerprint256||!Number.isSafeInteger(input.issuedAt)||Number(input.issuedAt)<Date.parse(previous.validTo)||typeof v.proof!=='string')throw new HostError('TARGET_CHANGED');
  const {proof,...body}=v,signature=Buffer.from(proof as string,'base64url');
  if(signature.toString('base64url')!==proof||!verify(null,Buffer.from(canonicalHost(body)),createPublicKey(original.publicKey),signature))throw new HostError('AUTH_REVOKED');
  return v as unknown as CertificateRecoveryRequest;
}
function verifyRecoveredCertificate(home:string,value:unknown,request:CertificateRecoveryRequest){
  const result=closedObject(value,['node_id','certificate','expires_at']);
  if(result.node_id!==request.input.nodeId||typeof result.certificate!=='string'||Buffer.byteLength(result.certificate)>16384||!Number.isSafeInteger(result.expires_at))throw new HostError('TARGET_CHANGED');
  const certificate=new X509Certificate(result.certificate),authority=new X509Certificate(readHostFile(join(home,'gateway-ca.pem'))),key=createPrivateKey(readHostFile(join(home,'enrollment.key')));
  if(!certificate.checkPrivateKey(key)||!certificate.verify(authority.publicKey)||certificate.ca||!certificate.keyUsage?.includes('1.3.6.1.5.5.7.3.2')||certificate.subjectAltName!=='URI:urn:anyvia:'+request.enrollment.input.tenant+':'+request.input.nodeId||Date.parse(certificate.validFrom)<request.input.issuedAt-2000||Date.parse(certificate.validTo)<=request.input.issuedAt||Date.parse(certificate.validTo)!==result.expires_at||certificate.fingerprint256===request.input.previousCertificateThumbprint)throw new HostError('AUTH_REVOKED');
  return{result:{node_id:result.node_id as string,certificate:result.certificate,expires_at:result.expires_at as number},certificate};
}
/** The original certificate/configuration remains immutable. Live transports
 * resolve an append-only, signature-checked recovery chain from that anchor. */
export function currentHostSetupCertificate(value:unknown){
  verifyRetainedHostSetupConfiguration(value);
  const home=(value as {home:string}).home,original=intent(home),node=identifier(JSON.parse(readHostFile(join(home,'host-enrollment.json')).toString('utf8')).node_id);
  let certificatePath=join(home,'host-client.pem'),certificate=new X509Certificate(readHostFile(certificatePath));
  for(let n=0;n<33;n++){
    const paths=recoveryPaths(home,certificate.fingerprint256);
    if(!existsSync(paths.result)){
      const pending=existsSync(paths.intent)?verifyRecoveryRequest(JSON.parse(readHostFile(paths.intent).toString('utf8')),original,node,certificate):null;
      return{certificatePath,validFrom:Date.parse(certificate.validFrom),expiresAt:Date.parse(certificate.validTo),fingerprint:certificate.fingerprint256,nodeId:node,pending,paths};
    }
    if(n>=32||!existsSync(paths.intent))throw new HostError('RESTORE_QUARANTINED');
    const request=verifyRecoveryRequest(JSON.parse(readHostFile(paths.intent).toString('utf8')),original,node,certificate),completion=closedObject(JSON.parse(readHostFile(paths.result).toString('utf8')),['requestDigest','result']);
    if(completion.requestDigest!==integrationDigest(request))throw new HostError('RECEIPT_CONFLICT');
    const recovered=verifyRecoveredCertificate(home,completion.result,request);
    if(readHostFile(paths.certificate).toString('utf8')!==recovered.result.certificate)throw new HostError('RECEIPT_CONFLICT');
    certificate=recovered.certificate;certificatePath=paths.certificate;
  }
  throw new HostError('CAPACITY_EXHAUSTED');
}
function recoveryBase(home:string){return JSON.parse(readHostFile(join(home,'host-config.json')).toString('utf8'));}
export function resolveHostTransportCertificate(config:{home?:string;setup_only?:boolean;transport:{gateway:string;key:string;cert:string;ca:string;hello:{node_id:string;tenant_id:string}}}):string{
  if(!config.home||!existsSync(join(config.home,'host-enrollment.json')))return config.transport.cert;
  const enrollment=JSON.parse(readHostFile(join(config.home,'host-enrollment.json')).toString('utf8'));
  const setup=config.setup_only||existsSync(join(config.home,'host-setup.json'))||existsSync(join(config.home,'bootstrap.json'))||Object.hasOwn(enrollment,'operation_id');
  if(!setup){closedObject(enrollment,['node_id','tenant_id','certificate','key','ca','gateway','expires_at']);return config.transport.cert;}
  const base=recoveryBase(config.home),current=currentHostSetupCertificate(base),transport=config.transport;
  if(current.validFrom>Date.now()||current.expiresAt<=Date.now()||transport.hello.node_id!==current.nodeId||transport.hello.tenant_id!==base.transport.hello.tenant_id||transport.gateway!==base.transport.gateway||transport.key!==base.transport.key||transport.ca!==base.transport.ca||![base.transport.cert,current.certificatePath].includes(transport.cert))throw new HostError('AUTH_REVOKED');
  return current.certificatePath;
}
function publishRecovery(home:string,state:ReturnType<typeof currentHostSetupCertificate>,request:CertificateRecoveryRequest,value:unknown){
  const recovered=verifyRecoveredCertificate(home,value,request);
  fixed(state.paths.certificate,recovered.result.certificate);
  fixed(state.paths.result,canonicalHost({requestDigest:integrationDigest(request),result:recovered.result})+'\n');
  const current=currentHostSetupCertificate(recoveryBase(home));
  return{state:'recovered' as const,nodeId:current.nodeId,operationId:request.input.operationId,expiresAt:current.expiresAt,certificatePath:current.certificatePath};
}
export async function queryHostCertificateRecovery(home:string,signal?:AbortSignal){
  const state=currentHostSetupCertificate(recoveryBase(home));if(!state.pending)return{state:'no_pending_recovery' as const,nodeId:state.nodeId,expiresAt:state.expiresAt};
  const value=await post(home,'/v1/execution/pairing/certificate/status',state.pending,signal),result=closedObject(value,['state',...(value&&typeof value==='object'&&'state' in value&&value.state==='recovered'?['node_id','certificate','expires_at']:[])]);
  if(result.state==='not_recorded'&&Object.keys(result).length===1)return{state:'not_recorded' as const,operationId:state.pending.input.operationId,nodeId:state.nodeId};
  if(result.state!=='recovered')throw new HostError('INVALID_REQUEST');
  const {state:_state,...certificate}=result;void _state;return publishRecovery(home,state,state.pending,certificate);
}
export async function recoverHostSetupCertificate(home:string,signal?:AbortSignal){
  const state=currentHostSetupCertificate(recoveryBase(home));
  // An existing durable intent may have reached the CA/transaction. Never
  // resubmit it on timeout, restart or a repeated foreground command.
  if(state.pending)return queryHostCertificateRecovery(home,signal);
  if(state.expiresAt>Date.now())return{state:'current' as const,nodeId:state.nodeId,expiresAt:state.expiresAt};
  const now=Date.now(),body={format:'anyvia.host.certificate-recovery/1' as const,enrollment:intent(home),input:{operationId:randomUUID(),nodeId:state.nodeId,nodeGeneration:'1',previousCertificateThumbprint:state.fingerprint,issuedAt:now}},request={...body,proof:sign(null,Buffer.from(canonicalHost(body)),createPrivateKey(readHostFile(join(home,'enrollment.key')))).toString('base64url')};
  writeHostFileExclusive(state.paths.intent,canonicalHost(request)+'\n');
  return{state:'owner_authorization_required' as const,nodeId:state.nodeId,operationId:request.input.operationId,requestPath:state.paths.intent,issuedAt:request.input.issuedAt};
}
async function post(home:string,path:'/v1/execution/pairing/start'|'/v1/execution/pairing/poll'|'/v1/execution/pairing/status'|'/v1/execution/pairing/renew'|'/v1/execution/pairing/certificate/status',body:unknown,signal?:AbortSignal):Promise<unknown>{
  const setup=readHostSetup(home),origin=new URL(setup.gatewayUrl),ca=readHostFile(join(home,'gateway-ca.pem')).toString('utf8');
  if(new X509Certificate(ca).fingerprint256!==setup.caFingerprint)throw new HostError('AUTH_REVOKED');
  const bytes=Buffer.from(canonicalHost(body));
  return new Promise((resolve,reject)=>{
    const req=request(new URL(path,origin),{method:'POST',ca,rejectUnauthorized:true,minVersion:'TLSv1.3',agent:false,timeout:10000,...(signal?{signal}:{}),headers:{'content-type':'application/json','content-length':String(bytes.length),'x-anyvia-tenant':setup.tenantId}},res=>{
      const chunks:Buffer[]=[];let size=0;
      res.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>65536)req.destroy(new HostError('CAPACITY_EXHAUSTED'));else chunks.push(chunk);});
      res.once('error',reject);res.once('aborted',()=>reject(new HostError('NODE_UNAVAILABLE')));
      res.once('end',()=>{try{if(res.statusCode!==200)throw new HostError(res.statusCode===401||res.statusCode===403?'AUTH_REVOKED':res.statusCode===400?'INVALID_REQUEST':'NODE_UNAVAILABLE');resolve(parseHostBytes(Buffer.concat(chunks)));}catch(error){reject(error);}});
    });
    req.once('error',reject);req.once('timeout',()=>req.destroy(new HostError('NODE_UNAVAILABLE')));req.end(bytes);
  });
}
/** No background process, retry loop or new operation is created here. */
export async function startHostSetupPairing(home:string,signal?:AbortSignal){
  const state=intentState(home,true),original=state.current,path=receiptPath(home,state);
  const receipt=checkReceipt(existsSync(path)?JSON.parse(readHostFile(path).toString('utf8')):await post(home,state.previous?'/v1/execution/pairing/renew':'/v1/execution/pairing/start',state.previous?{previous:state.previous,next:original}:original,signal),original);
  fixed(path,canonicalHost(receipt)+'\n');
  return{state:'pending' as const,operationId:receipt.operationId,userCode:receipt.userCode,keyThumbprint:receipt.keyThumbprint,expiresAt:receipt.expiresAt,intervalMs:receipt.intervalMs};
}
/** Authenticated authoritative inquiry, including expired originals. Local
 * elapsed time alone cannot establish that an approval was never committed. */
export async function queryHostSetupPairing(home:string,signal?:AbortSignal){
  const original=intent(home),verified=verifyHostEnrollmentStart(original),status=decodeHostEnrollmentStatus(await post(home,'/v1/execution/pairing/status',original,signal));
  if(status.operationId!==original.input.operationId||status.payloadDigest!==verified.payloadDigest||status.keyThumbprint!==verified.keyThumbprint||status.expiresAt!==original.input.expiresAt||status.state==='expired_unapproved'&&(status.nodeId!==null||status.nextOperationId!==null||status.observedAt<status.expiresAt))throw new HostError('RECEIPT_CONFLICT');
  return status;
}
export async function renewHostSetupPairing(home:string,bootstrapInput:unknown,signal?:AbortSignal){
  const setup=readHostSetup(home),previous=intent(home),bootstrap=verifyPersonalHostBootstrap(bootstrapInput,setup.caFingerprint);
  if(bootstrap.gatewayUrl!==setup.gatewayUrl||bootstrap.installationId!==setup.installationId||bootstrap.tenantId!==setup.tenantId||bootstrap.actorId!==setup.actorId||bootstrap.deviceId!==setup.deviceId||bootstrap.authorityId!==setup.authorityId||bootstrap.authorityEpoch!==setup.authorityEpoch||bootstrap.ticketIssuer.publicKey!==readHostFile(join(home,'gateway-ticket.pub')).toString('utf8'))throw new HostError('TARGET_CHANGED');
  const status=await queryHostSetupPairing(home,signal);
  if(status.state!=='expired_unapproved')throw new HostError(status.state==='superseded'?'RECEIPT_CONFLICT':'AUTH_REVOKED');
  if(existsSync(join(home,'host-enrollment.json'))||existsSync(join(home,'host-config.json')))throw new HostError('RECEIPT_CONFLICT');
  const now=Date.now(),next=signHostEnrollmentStart({...previous.input,operationId:randomUUID(),deviceCode:randomBytes(32).toString('base64url'),userCode:randomBytes(6).toString('hex').toUpperCase(),issuedAt:now,expiresAt:Math.min(now+600000,bootstrap.expiresAt)},createPrivateKey(readHostFile(join(home,'enrollment.key'))));
  writeHostFileExclusive(renewalPath(home,previous.input.operationId),canonicalHost({format:'anyvia.host.enrollment-renewal/1',previous,bootstrap,next})+'\n');
  return startHostSetupPairing(home,signal);
}
export async function pollHostSetupPairing(home:string,signal?:AbortSignal){
  const original=intent(home),setup=readHostSetup(home);await startHostSetupPairing(home,signal);
  const keyPath=join(home,'enrollment.key'),key=createPrivateKey(readHostFile(keyPath)),input={tenant:setup.tenantId,os:process.platform,arch:process.arch,device_code:original.input.deviceCode,csr:null},proof={public_key:createPublicKey(key).export({format:'pem',type:'spki'}).toString(),input,signature:sign(null,Buffer.from(canonicalHost(input)),key).toString('base64url')};
  const value=await post(home,'/v1/execution/pairing/poll',proof,signal);
  if(!value||typeof value!=='object'||Array.isArray(value))throw new HostError('INVALID_REQUEST');
  const result=value as Record<string,unknown>;
  if(!Object.hasOwn(result,'certificate')){
    if(Object.keys(result).sort().join(',')!=='error,interval'||!['authorization_pending','slow_down'].includes(String(result.error))||!Number.isFinite(result.interval)||Number(result.interval)<5||Number(result.interval)>60)throw new HostError('INVALID_REQUEST');
    return{state:'pending' as const,operationId:original.input.operationId,userCode:original.input.userCode,keyThumbprint:verifyHostEnrollmentStart(original).keyThumbprint,retryAfterMs:Number(result.interval)*1000};
  }
  if(Object.keys(result).sort().join(',')!=='certificate,expires_at,node_id'||typeof result.certificate!=='string'||Buffer.byteLength(result.certificate)>16384||!Number.isSafeInteger(result.expires_at))throw new HostError('INVALID_REQUEST');
  const node=identifier(result.node_id),certificate=new X509Certificate(result.certificate),authority=new X509Certificate(readHostFile(join(home,'gateway-ca.pem'))),now=Date.now(),expiresAt=Date.parse(certificate.validTo);
  if(certificate.ca||!certificate.checkPrivateKey(key)||!certificate.verify(authority.publicKey)||!certificate.keyUsage?.includes('1.3.6.1.5.5.7.3.2')||certificate.subjectAltName!=='URI:urn:anyvia:'+setup.tenantId+':'+node||Date.parse(certificate.validFrom)>now||expiresAt<=now||Number(result.expires_at)<expiresAt||Number(result.expires_at)-expiresAt>=1000)throw new HostError('AUTH_REVOKED');
  const certificatePath=join(home,'host-client.pem'),caPath=join(home,'gateway-ca.pem');fixed(certificatePath,result.certificate);
  const enrollment={node_id:node,tenant_id:setup.tenantId,certificate:certificatePath,key:keyPath,ca:caPath,gateway:setup.gatewayUrl,expires_at:expiresAt,operation_id:original.input.operationId};fixed(join(home,'host-enrollment.json'),canonicalHost(enrollment)+'\n');
  const configPath=join(home,'host-config.json');fixed(configPath,canonicalHost(configuration(home,node))+'\n');
  return{state:'paired' as const,operationId:original.input.operationId,nodeId:node,expiresAt,configPath,nativeState:'not_paired' as const};
}

export function hostSetupPairingStatus(home:string){
  readHostSetup(home);if(!existsSync(join(home,'host-pairing-intent.json')))return{state:'not_requested' as const,nativeState:'not_paired' as const};
  const state=intentState(home),original=state.current,path=receiptPath(home,state),receipt=existsSync(path)?checkReceipt(JSON.parse(readHostFile(path).toString('utf8')),original):null;
  const paired=existsSync(join(home,'host-enrollment.json'));if(paired)assertHostSetupConfiguration(JSON.parse(readHostFile(join(home,'host-config.json')).toString('utf8')));
  return{operationId:original.input.operationId,state:paired?'paired' as const:receipt?'pending' as const:'unknown' as const,keyThumbprint:verifyHostEnrollmentStart(original).keyThumbprint,userCode:original.input.userCode,expiresAt:original.input.expiresAt,nativeState:'not_paired' as const};
}
