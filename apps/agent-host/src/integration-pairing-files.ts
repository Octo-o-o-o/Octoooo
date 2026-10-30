import {createPrivateKey,createPublicKey,randomBytes} from 'node:crypto';
import {existsSync,readdirSync,lstatSync,realpathSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {canonicalHost,closedObject,HostError,identifier} from '@anyvia/contracts/host';
import {decodeIntegrationPairingInvite,decodeIntegrationPairingApproval,type IntegrationPairingInvite,type IntegrationPairingApproval} from '@anyvia/contracts/integration';
import {counterSignHostIntegrationPairingProposal,decodeHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {decodeHostIntegrationPairingFile,verifyHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {verifyIntegrationPairingInviteForDisposition} from '@anyvia/contracts/integration-pairing-disposition';
import {verifyHostIntegrationPairingDispositionFile,verifyRetainedHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-disposition';
import {integrationOpaqueToken,integrationDigest,integrationKeyFingerprint,integrationNamespaceIdentities,verifyIntegrationPairingInvite,verifyIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {verifyPersonalHostBootstrap} from '@anyvia/contracts/host-bootstrap';
import {readHostSetup} from './host-setup.js';
import {assertHostSetupConfiguration,verifyRetainedHostSetupConfiguration} from './host-enrollment.js';
import {assertHostDirectory,createHostDirectory,readHostFile,writeHostFileExclusive} from './private-file.js';
import type {OctoDeskHostConfiguration} from './octodesk-connector.js';
import {assertSameApprovedScope,assertHostConnectionClosed,retainedRenewalHead,type RetainedApprovedPairing,type HostRenewalParent} from './integration-pairing-renewal.js';
import {HostSuccessorRenewalFence} from './integration-successor-renewal.js';

export interface NativePairingHealth {instanceId:string;fingerprint:string;publicKey:string;contractVersion:string;schemaDigest:string;fixturesDigest:string;secureStorage:boolean;pendingOperations:number}
export function decodeNativePairingHealth(value:unknown):NativePairingHealth{
  const v=closedObject(value,['instanceId','fingerprint','publicKey','contractVersion','schemaDigest','fixturesDigest','secureStorage','pendingOperations']);integrationOpaqueToken(v.instanceId);
  if(v.secureStorage!==true||!Number.isSafeInteger(v.pendingOperations)||Number(v.pendingOperations)<0||typeof v.publicKey!=='string'||v.publicKey.length>4096||!['fingerprint','schemaDigest','fixturesDigest'].every(key=>typeof v[key]==='string'&&/^sha256:[0-9a-f]{64}$/.test(v[key] as string)))throw new HostError('CAPABILITY_UNVERIFIED');
  const key=createPublicKey(v.publicKey);if(key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==v.fingerprint)throw new HostError('TARGET_CHANGED');return structuredClone(v)as unknown as NativePairingHealth;
}
function fixed(path:string,value:unknown){const bytes=typeof value==='string'?value:canonicalHost(value)+'\n';if(existsSync(path)){if(readHostFile(path).toString('utf8')!==bytes)throw new HostError('IDEMPOTENCY_CONFLICT');}else writeHostFileExclusive(path,bytes);}
const bucketName=(id:string)=>integrationDigest(identifier(id)).slice(7);
function bucket(home:string,id:string,create=false){const parent=join(home,'integration-pairings'),path=join(parent,bucketName(id));if(create){if(!existsSync(parent))createHostDirectory(parent);if(!existsSync(path))createHostDirectory(path);}assertHostDirectory(parent);assertHostDirectory(path);return path;}
function retainedOriginal(home:string){
  const setup=readHostSetup(home),base=JSON.parse(readHostFile(join(home,'host-config.json')).toString('utf8')) as {format:'anyvia.agent-host/1';setup_only:true;home:string;node_generation:string;authority_id:string;authority_epoch:string;trusted_keys:Array<{kid:string;file:string}>;instances:[];transport:{gateway:string;key:string;ca:string;cert:string;proxy:null;allow_poll_fallback:boolean;hello:{node_id:string;tenant_id:string;manifest_digest:string;[key:string]:unknown}}};
  verifyRetainedHostSetupConfiguration(base);
  const envelope=verifyPersonalHostBootstrap(JSON.parse(readHostFile(join(home,'bootstrap.json')).toString('utf8')),setup.caFingerprint,JSON.parse(readHostFile(join(home,'bootstrap.json')).toString('utf8')).issuedAt),key=createPrivateKey(readHostFile(join(home,'enrollment.key'))),gatewayKeys=new Map([[envelope.ticketIssuer.kid,createPublicKey(envelope.ticketIssuer.publicKey)]]);
  return{setup,base,key,gatewayKeys};
}
function original(home:string){const r=retainedOriginal(home);assertHostSetupConfiguration(r.base);return r;}
/** Public files are copied from the real Native settings. The human checks
 * its fingerprint independently; successful local socket probing is later.
 * The Host's existing private enrollment key never leaves this private home. */
export function prepareHostIntegrationInvitation(home:string,fileInput:unknown,healthInput:unknown,confirmedInstanceFingerprint:string,now:number=Date.now()){
  return prepareInvitation(home,fileInput,healthInput,confirmedInstanceFingerprint,now);
}
export function prepareHostSuccessorInvitation(home:string,fileInput:unknown,healthInput:unknown,confirmedInstanceFingerprint:string,successor:HostSuccessorRenewalFence,now:number=Date.now()){
  HostSuccessorRenewalFence.assertAuthentic(successor);
  return prepareInvitation(home,fileInput,healthInput,confirmedInstanceFingerprint,now,successor);
}
function prepareInvitation(home:string,fileInput:unknown,healthInput:unknown,confirmedInstanceFingerprint:string,now:number,successor?:HostSuccessorRenewalFence){
  const{setup,base,key,gatewayKeys}=original(home),file=verifyHostIntegrationPairingFile(fileInput,gatewayKeys),proposal=decodeHostIntegrationPairingProposal(file.proposal),health=decodeNativePairingHealth(healthInput),b=proposal.body;
  if(file.placement.nodeGeneration!==base.node_generation||file.placement.authorityId!==setup.authorityId)throw new HostError('TARGET_CHANGED');
  if(confirmedInstanceFingerprint!==health.fingerprint||health.contractVersion!==b.contractVersion||health.schemaDigest!==b.schemaDigest||health.fixturesDigest!==b.fixturesDigest)throw new HostError('TARGET_CHANGED');
  const invite=counterSignHostIntegrationPairingProposal(proposal,{tenantId:setup.tenantId,actorId:setup.actorId,deviceId:setup.deviceId,hostId:base.transport.hello.node_id,authorityEpoch:setup.authorityEpoch,instanceId:health.instanceId,instanceFingerprint:health.fingerprint,gatewayKeys},key,now);
  const approved=approvedConnectionPairings(home,invite.connectionId).filter(x=>x.invite.inviteId!==invite.inviteId),parent=approved.length?retainedRenewalHead(approved):null;
  if(successor)successor.assertScope(home,invite.connectionId);
  if(parent){successor?.assertParent(integrationDigest(parent.approval));assertSameApprovedScope(parent,invite);if(parent.approval.grantExpiresAt>now||invite.maxGrantExpiresAt>now+3600000)throw new HostError('AUTH_REVOKED');assertHostConnectionClosed(home,invite.connectionId,successor);}
  else if(successor)throw new HostError('AUTH_REVOKED');
  const path=bucket(home,invite.inviteId,true);
  if(parent){const link:HostRenewalParent={format:'anyvia.host.integration-renewal-parent/1',inviteId:parent.invite.inviteId,approvalDigest:integrationDigest(parent.approval),grantRef:parent.approval.grantRef};fixed(join(path,'renewal-parent.json'),link);}
  fixed(join(path,'pairing-file.json'),file);fixed(join(path,'proposal.json'),proposal);fixed(join(path,'native-health.json'),health);fixed(join(path,'invite.json'),invite);
  return{invite,invitePath:join(path,'invite.json'),hostFingerprint:invite.hostFingerprint,nativeFingerprint:health.fingerprint,renewalOf:parent?.invite.inviteId??null};
}
function retainedEvidence(home:string,inviteId:string){
  const current=retainedOriginal(home),path=bucket(home,inviteId),health=decodeNativePairingHealth(JSON.parse(readHostFile(join(path,'native-health.json')).toString('utf8'))),trust={gatewayKeys:current.gatewayKeys,hostPublicKey:createPublicKey(current.key),instancePublicKey:createPublicKey(health.publicKey)},invite=verifyIntegrationPairingInviteForDisposition(JSON.parse(readHostFile(join(path,'invite.json')).toString('utf8')),trust.gatewayKeys,trust.hostPublicKey,trust.instancePublicKey),file=verifyRetainedHostIntegrationPairingFile(JSON.parse(readHostFile(join(path,'pairing-file.json')).toString('utf8')),invite,trust);
  if(invite.inviteId!==inviteId||invite.tenantId!==current.setup.tenantId||invite.actorId!==current.setup.actorId||invite.deviceId!==current.setup.deviceId||invite.hostId!==current.base.transport.hello.node_id||invite.authorityEpoch!==current.setup.authorityEpoch||invite.octodeskInstanceId!==health.instanceId||invite.instanceFingerprint!==health.fingerprint||invite.schemaDigest!==health.schemaDigest||invite.fixturesDigest!==health.fixturesDigest)throw new HostError('TARGET_CHANGED');
  const{gatewayProof,hostProof:_host,...body}=invite;void _host;
  const proposal={format:'anyvia.host.integration-pairing-proposal/1',body,gatewayProof};
  if(canonicalHost(JSON.parse(readHostFile(join(path,'proposal.json')).toString('utf8')))!==canonicalHost(proposal)||canonicalHost(file.proposal)!==canonicalHost(proposal)||file.placement.nodeGeneration!==current.base.node_generation||file.placement.authorityId!==current.setup.authorityId)throw new HostError('TARGET_CHANGED');
  return{...current,path,invite,health,file,trust};
}
function retained(home:string,inviteId:string){const r=retainedEvidence(home,inviteId);assertHostSetupConfiguration(r.base);return{...r,invite:decodeIntegrationPairingInvite(r.invite),file:decodeHostIntegrationPairingFile(r.file)};}
function approvedConnectionPairings(home:string,connectionId:string):RetainedApprovedPairing[]{
  return retainedHostIntegrationInvitations(home).filter(x=>x.connectionId===connectionId&&x.approved&&x.inviteId).map(item=>{
    const r=retainedEvidence(home,item.inviteId!),invite=decodeIntegrationPairingInvite(r.invite),raw=decodeIntegrationPairingApproval(JSON.parse(readHostFile(join(r.path,'approval.json')).toString('utf8'))),approval=verifyIntegrationPairingApproval(raw,invite,createPublicKey(r.health.publicKey),invite.maxGrantExpiresAt,raw.approvedAt);
    return{path:r.path,invite:decodeIntegrationPairingInvite(r.invite),approval};
  });
}
function dispositionState(r:ReturnType<typeof retainedEvidence>,now:number=Date.now()){
  const all=readdirSync(r.path),names=all.filter(name=>name.startsWith('d-intent-')).sort();if(names.length>16)throw new HostError('RESTORE_QUARANTINED');let complete=false;
  for(const name of all.filter(name=>name.startsWith('d-')&&!name.startsWith('d-intent-'))){const match=/^d-([0-9a-f]{64})\.json$/.exec(name);if(!match||!names.includes('d-intent-'+match[1]+'.json'))throw new HostError('RESTORE_QUARANTINED');}
  for(const name of names){
    const match=/^d-intent-([0-9a-f]{64})\.json$/.exec(name);if(!match)throw new HostError('RESTORE_QUARANTINED');
    const intent=closedObject(JSON.parse(readHostFile(join(r.path,name)).toString('utf8')),['format','inviteId','fileDigest']);
    if(intent.format!=='anyvia.host.integration-pairing-disposition-intent/1'||intent.inviteId!==r.invite.inviteId||typeof intent.fileDigest!=='string'||!/^sha256:[0-9a-f]{64}$/.test(intent.fileDigest)||intent.fileDigest!=='sha256:'+match[1])throw new HostError('RESTORE_QUARANTINED');
    const filePath=join(r.path,'d-'+match[1]+'.json');if(existsSync(filePath)){const file=verifyHostIntegrationPairingDispositionFile(JSON.parse(readHostFile(filePath).toString('utf8')),r.trust,now);if(integrationDigest(file)!==intent.fileDigest||integrationDigest(file.invite)!==integrationDigest(r.invite))throw new HostError('RESTORE_QUARANTINED');complete=true;}
  }
  return names.length?(complete?'fenced' as const:'fencing' as const):null;
}
interface RetainedInvitation {bucketHash:string;state:'preparing'|'invited'|'approved'|'fenced'|'fencing';inviteId:string|null;connectionId:string|null;instanceId:string|null;expiresAt:number|null;approved:boolean;invitePath:string|null}
export function retainedHostIntegrationInvitations(home:string){
  const current=retainedOriginal(home),parent=join(home,'integration-pairings');if(!existsSync(parent))return[];assertHostDirectory(parent);
  return readdirSync(parent).sort().map((name):RetainedInvitation=>{
    if(!/^[0-9a-f]{64}$/.test(name))throw new HostError('AUTH_REVOKED');const path=join(parent,name);assertHostDirectory(path);
    if(!existsSync(join(path,'invite.json'))){
      if(['approval.json','credential.json','profile.json'].some(file=>existsSync(join(path,file))))throw new HostError('RESTORE_QUARANTINED');
      const file=existsSync(join(path,'pairing-file.json'))?verifyHostIntegrationPairingFile(JSON.parse(readHostFile(join(path,'pairing-file.json')).toString('utf8')),current.gatewayKeys):null,b=file?.proposal.body;
      if(b&&bucketName(b.inviteId)!==name)throw new HostError('TARGET_CHANGED');
      return{bucketHash:name,state:'preparing',inviteId:b?.inviteId??null,connectionId:b?.connectionId??null,instanceId:b?.octodeskInstanceId??null,expiresAt:b?.expiresAt??null,approved:false,invitePath:null};
    }
    const raw=JSON.parse(readHostFile(join(path,'invite.json')).toString('utf8'))as {inviteId?:unknown}|null,id=identifier(raw?.inviteId);if(bucketName(id)!==name)throw new HostError('TARGET_CHANGED');const r=retainedEvidence(home,id),invite=r.invite,negative=dispositionState(r),approved=existsSync(join(path,'approval.json'));if(negative&&approved)throw new HostError('RESTORE_QUARANTINED');return{bucketHash:name,state:negative??(approved?'approved':'invited'),inviteId:invite.inviteId,connectionId:invite.connectionId,instanceId:invite.octodeskInstanceId,expiresAt:invite.expiresAt,approved,invitePath:join(path,'invite.json')};
  });
}
function endpoint(value:string,live=true){
  if(process.platform==='win32'){if(!/^\\\\\.\\pipe\\[A-Za-z0-9_.-]+$/.test(value))throw new HostError('INVALID_REQUEST');}
  else{if(!isAbsolute(value))throw new HostError('INVALID_REQUEST');if(live){if(realpathSync(value)!==value)throw new HostError('INVALID_REQUEST');const stat=lstatSync(value);if(!stat.isSocket()||stat.isSymbolicLink()||stat.uid!==process.getuid?.()||stat.mode&0o077)throw new HostError('AUTH_REVOKED');}}return value;
}
function bindingFor(invite:IntegrationPairingInvite,approval:IntegrationPairingApproval){return{connectionId:invite.connectionId,connectionEpoch:invite.connectionEpoch,tenantId:invite.tenantId,actorId:invite.actorId,deviceId:invite.deviceId,hostId:invite.hostId,instanceId:invite.octodeskInstanceId,instanceFingerprint:invite.instanceFingerprint,authorityEpoch:invite.authorityEpoch,workspaceIdentities:Object.fromEntries(approval.workspaces.map(w=>[w.id,w.canonicalIdentity])),...(invite.namespaceTarget?{namespaceTarget:invite.namespaceTarget,namespaceIdentities:integrationNamespaceIdentities(approval.namespaces.filter(n=>n.ownerSystem==='octodesk'))}:{})};}
function profileFor(home:string,r:ReturnType<typeof retained>,approval:IntegrationPairingApproval,address:string):OctoDeskHostConfiguration{return{provider:'octodesk',instance_id:r.invite.octodeskInstanceId,connector_revision:r.file.placement.connectorRevision,checkout_id:r.file.placement.checkoutId,runtime_home:home,control_scope:{tenant_id:r.invite.tenantId},endpoint:address,credentialFile:join(r.path,'credential.json'),instancePublicKeyFile:join(r.path,'native-instance.pub'),binding:bindingFor(r.invite,approval),schemaDigest:r.invite.schemaDigest,fixturesDigest:r.invite.fixturesDigest};}
function credentialFor(r:ReturnType<typeof retained>,approval:IntegrationPairingApproval){return{format:'anyvia.integration.credential/1',credentialId:approval.credentialId,privateKey:r.key.export({type:'pkcs8',format:'pem'}).toString(),expiresAt:approval.grantExpiresAt,connectionEpoch:r.invite.connectionEpoch,connectionId:r.invite.connectionId,hostId:r.invite.hostId};}
function verifiedRetainedProfile(home:string,id:string,now:number){
  const r=retained(home,id),raw=decodeIntegrationPairingApproval(JSON.parse(readHostFile(join(r.path,'approval.json')).toString('utf8'))),approval=verifyIntegrationPairingApproval(raw,r.invite,createPublicKey(r.health.publicKey),r.invite.maxGrantExpiresAt,Math.min(now,raw.grantExpiresAt-1));verifyIntegrationPairingInvite(r.invite,r.gatewayKeys,createPublicKey(r.key),approval.approvedAt);
  // Expired profiles retain their original minimal-query/cleanup channel.
  // Neither this stored-evidence check nor a running Host extends its grant.
  const address=closedObject(JSON.parse(readHostFile(join(r.path,'endpoint.json')).toString('utf8')),['endpoint']),profile=profileFor(home,r,approval,endpoint(String(address.endpoint),false));
  if(canonicalHost(JSON.parse(readHostFile(join(r.path,'profile.json')).toString('utf8')))!==canonicalHost(profile)||canonicalHost(JSON.parse(readHostFile(profile.credentialFile).toString('utf8')))!==canonicalHost(credentialFor(r,approval))||readHostFile(profile.instancePublicKeyFile).toString('utf8')!==r.health.publicKey)throw new HostError('TARGET_CHANGED');return profile;
}
/** Import is evidence/credential provisioning only. Native approval and its
 * exact original invite are verified before any local private file is made.
 * Gateway still needs its original scope and a real Host probe to activate. */
export function acceptHostIntegrationApproval(home:string,inviteId:string,approvalInput:unknown,socketEndpoint:string,now:number=Date.now()){
  return acceptApproval(home,inviteId,approvalInput,socketEndpoint,now);
}
export function acceptHostSuccessorApproval(home:string,inviteId:string,approvalInput:unknown,socketEndpoint:string,successor:HostSuccessorRenewalFence,now:number=Date.now()){
  HostSuccessorRenewalFence.assertAuthentic(successor);
  return acceptApproval(home,inviteId,approvalInput,socketEndpoint,now,successor);
}
function acceptApproval(home:string,inviteId:string,approvalInput:unknown,socketEndpoint:string,now:number,successor?:HostSuccessorRenewalFence){
  const r=retained(home,inviteId),approval=verifyIntegrationPairingApproval(approvalInput,r.invite,createPublicKey(r.health.publicKey),r.invite.maxGrantExpiresAt,now);
  if(dispositionState(r,now))throw new HostError('AUTH_REVOKED');
  const approved=approvedConnectionPairings(home,r.invite.connectionId).filter(x=>x.invite.inviteId!==inviteId);
  if(successor&&!approved.length)throw new HostError('AUTH_REVOKED');
  if(approved.length){const parent=retainedRenewalHead(approved);successor?.assertParent(integrationDigest(parent.approval));assertSameApprovedScope(parent,r.invite);
    const link=closedObject(JSON.parse(readHostFile(join(r.path,'renewal-parent.json')).toString('utf8')),['format','inviteId','approvalDigest','grantRef']);
    if(link.format!=='anyvia.host.integration-renewal-parent/1'||link.inviteId!==parent.invite.inviteId||link.approvalDigest!==integrationDigest(parent.approval)||link.grantRef!==parent.approval.grantRef)throw new HostError('TARGET_CHANGED');
    for(const k of ['operations','workspaces','namespaces','receivers','purposes']as const)if(integrationDigest(approval[k])!==integrationDigest(parent.approval[k]))throw new HostError('AUTH_REVOKED');
    assertHostConnectionClosed(home,r.invite.connectionId,successor);
  }
  // Verify the invite at Native's signed admission time. Importing an already
  // approved receipt later never reopens the expired invitation for approval.
  verifyIntegrationPairingInvite(r.invite,r.gatewayKeys,createPublicKey(r.key),approval.approvedAt);
  const invite=r.invite,binding=bindingFor(invite,approval);
  if(!invite.namespaceTarget&&approval.workspaces.length!==1)throw new HostError('TARGET_CHANGED');
  const target=invite.namespaceTarget?.targetId??'';
  // A real workspace's Anyvia checkout is not part of the Native wire invite.
  // It is supplied by the signed Gateway placement file below, never guessed.
  const result={invite,approval,binding,namespaceTargetId:target,socketEndpoint:endpoint(socketEndpoint)};
  fixed(join(r.path,'approval.json'),approval);fixed(join(r.path,'endpoint.json'),{endpoint:result.socketEndpoint});
  return{...result,path:r.path};
}

/** The original enrolled Host imports actual Native public negative evidence.
 * Its durable local intent precedes publication; a restart resumes exact files.
 * No credential/profile/socket/provider is created, and old approval paths stop. */
export function acceptHostIntegrationDisposition(home:string,inviteId:string,dispositionInput:unknown,publicManifestInput:unknown,now:number=Date.now()){
  const r=retainedEvidence(home,inviteId);
  if(['approval.json','credential.json','profile.json','endpoint.json','gateway-approval.json'].some(name=>existsSync(join(r.path,name))))throw new HostError('FENCE_STALE');
  const file=verifyHostIntegrationPairingDispositionFile({format:'anyvia.host.integration-pairing-disposition/1',invite:r.invite,disposition:structuredClone(dispositionInput),publicManifest:structuredClone(publicManifestInput)},r.trust,now),digest=integrationDigest(file),suffix=digest.slice(7),intentPath=join(r.path,'d-intent-'+suffix+'.json'),completionPath=join(r.path,'d-'+suffix+'.json');
  if(!existsSync(intentPath)&&readdirSync(r.path).filter(name=>name.startsWith('d-intent-')).length>=16)throw new HostError('CAPABILITY_UNVERIFIED');
  fixed(intentPath,{format:'anyvia.host.integration-pairing-disposition-intent/1',inviteId,fileDigest:digest});fixed(completionPath,file);
  if(integrationDigest(verifyHostIntegrationPairingDispositionFile(JSON.parse(readHostFile(completionPath).toString('utf8')),r.trust,now))!==digest)throw new HostError('RESTORE_QUARANTINED');
  return{state:'native_invite_fenced' as const,inviteId,connectionId:r.invite.connectionId,completionPath,fileDigest:digest};
}

export function configureHostIntegrationProfile(home:string,inviteId:string,now:number=Date.now()){
  return configureProfile(home,inviteId,now);
}
export function configureHostSuccessorProfile(home:string,inviteId:string,successor:HostSuccessorRenewalFence,now:number=Date.now()){
  HostSuccessorRenewalFence.assertAuthentic(successor);return configureProfile(home,inviteId,now,successor);
}
function configureProfile(home:string,inviteId:string,now:number,successor?:HostSuccessorRenewalFence){
  const r=retained(home,inviteId),placement=r.file.placement,approved=acceptApproval(home,inviteId,JSON.parse(readHostFile(join(r.path,'approval.json')).toString('utf8')),JSON.parse(readHostFile(join(r.path,'endpoint.json')).toString('utf8')).endpoint,now,successor);
  if(r.invite.namespaceTarget&&r.invite.namespaceTarget.targetId!==placement.checkoutId)throw new HostError('TARGET_CHANGED');
  const profile=profileFor(home,r,approved.approval,approved.socketEndpoint);fixed(profile.credentialFile,credentialFor(r,approved.approval));fixed(profile.instancePublicKeyFile,r.health.publicKey);fixed(join(r.path,'profile.json'),profile);
  const integrationJournalKey=join(home,'integration-journal.key');if(!existsSync(integrationJournalKey))writeHostFileExclusive(integrationJournalKey,randomBytes(32).toString('base64')+'\n');if(Buffer.from(readHostFile(integrationJournalKey).toString('utf8').trim(),'base64').length!==32)throw new HostError('AUTH_REVOKED');
  const all=retainedHostIntegrationInvitations(home).filter(item=>item.inviteId&&existsSync(join(bucket(home,item.inviteId),'profile.json'))),connections=[...new Set(all.map(item=>item.connectionId!))];
  const profiles=connections.map(id=>{const head=retainedRenewalHead(approvedConnectionPairings(home,id));if(!existsSync(join(head.path,'profile.json')))throw new HostError('DELIVERY_UNKNOWN');return verifiedRetainedProfile(home,head.invite.inviteId,now);});
  if(new Set(profiles.map(p=>p.binding.connectionId)).size!==profiles.length||profiles.some(p=>p.schemaDigest!==profile.schemaDigest))throw new HostError('TARGET_CHANGED');
  const config={...r.base,setup_only:false,integrations:profiles,integration_journal_key:integrationJournalKey,transport:{...r.base.transport,hello:{...r.base.transport.hello,manifest_digest:integrationDigest({setup:r.base.transport.hello.manifest_digest,profiles:profiles.map(p=>({binding:p.binding,connectorRevision:p.connector_revision,checkoutId:p.checkout_id}))})}}};
  const configPath=join(home,'host-integration-'+integrationDigest(config).slice(7)+'.json');fixed(configPath,config);
  return{configPath,config,connectionId:r.invite.connectionId,requiresActualProbe:true as const};
}
