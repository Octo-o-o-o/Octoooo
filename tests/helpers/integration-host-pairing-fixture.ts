import {createPrivateKey,createPublicKey,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PersonalExecutionHostControl} from '../../apps/gateway/src/gateway/personal-execution-host-control.js';
import {PasskeySessions} from '../../apps/gateway/src/adapters/host-transport/passkey.js';
import {HostDirectory} from '../../apps/gateway/src/modules/execution/application/host-directory.js';
import {initializeHostSetup} from '../../apps/agent-host/src/host-setup.js';
import {startHostSetupPairing,pollHostSetupPairing} from '../../apps/agent-host/src/host-enrollment.js';
import {readHostFile} from '../../apps/agent-host/src/private-file.js';
import {ensurePrivateDirectory} from '../../apps/gateway/src/private-fs.js';
import {prepareHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import {prepareHostIntegrationPairingFile} from '@anyvia/contracts/host-integration-pairing-file';
import {integrationDigest,integrationKeyFingerprint,signIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {originalExecutionFixture} from '../integration-original-execution-fixture.js';

/** Actual isolated PKI/Host enrollment HTTPS. Native and Recovery are explicit
 * fixtures. No live Native, Original physical UV, model or joint claim. */
export async function enrolledIntegrationHostFixture(){
  const root=mkdtempSync(join(tmpdir(),'integration-host-files-'));ensurePrivateDirectory(root);const f=await originalExecutionFixture(Date.now()),installationId='PUBLIC-host-pairing-files';
  const control=new PersonalExecutionHostControl({home:root,installationId,tenant:f.scope.tenant,database:f.ex.database,encryption:f.encryption,signing:f.ex.signing.privateKey,sessions:new PasskeySessions(f.ex.database,{origin:'http://localhost:18787',rp_id:'localhost'}),integration:f.execution,commands:f.commands,recovery:{assertFresh:async()=>{},append:async()=>({sequence:'0',digest:'PUBLIC-component-only'}),read:async()=>({complete:true,sequence:'0',records:[]})}});
  try{
    const identity=await control.start({bind:'127.0.0.1',port:0},async()=>{}),exported=control.current().bootstrap({tenantId:f.scope.tenant,actorId:f.scope.actor,deviceId:f.scope.device!,authorityId:'authority-a',authorityEpoch:'1'}),home=join(root,'host');initializeHostSetup({home,bootstrap:exported.bootstrap,expectedCaFingerprint:identity.fingerprint});
    const pending=await startHostSetupPairing(home),now=Date.now(),approved=await new HostDirectory(f.ex.database).approvePairing({...f.scope,observedAt:now},pending.userCode,pending.keyThumbprint,{cpu_millis:'1000',memory_bytes:'1073741824',gpu_slots:'0',processes:'2',disk_bytes:'1048576',bandwidth_bytes:'1024'},now),paired=await pollHostSetupPairing(home);if(paired.state!=='paired')throw Error('Fixture Host certificate missing');
    const hostKey=createPrivateKey(readHostFile(join(home,'enrollment.key'))),publicKey=createPublicKey(hostKey),pem=publicKey.export({type:'spki',format:'pem'}).toString(),{gatewayProof:_g,hostProof:_h,...old}=f.invite;void _g;void _h;
    const body={...old,inviteId:randomUUID(),connectionId:randomUUID(),hostId:approved.node_id,hostPublicKey:pem,hostFingerprint:integrationKeyFingerprint(publicKey),gatewayIssuers:[{kid:installationId,publicKey:f.ex.signing.publicKey.export({type:'spki',format:'pem'}).toString(),fingerprint:integrationKeyFingerprint(f.ex.signing.publicKey)}],expiresAt:now+600000,maxGrantExpiresAt:now+3600000},proposal=prepareHostIntegrationPairingProposal(body,f.ex.signing.privateKey),file=prepareHostIntegrationPairingFile(proposal,{connectionId:body.connectionId,checkoutId:randomUUID(),profileId:randomUUID(),spaceId:'default',connectorRevision:f.connection.manifest.providerBuild,nodeGeneration:'1',resourceFence:'0',authorityId:'authority-a'},installationId,f.ex.signing.privateKey),health={instanceId:f.connection.instanceId,fingerprint:f.connection.manifest.instanceFingerprint,publicKey:f.nativeKeys.publicKey.export({type:'spki',format:'pem'}).toString(),contractVersion:f.connection.manifest.contractVersion,schemaDigest:f.connection.manifest.schemaDigest,fixturesDigest:f.connection.manifest.fixturesDigest,secureStorage:true,pendingOperations:0};
    const approve=(invite:typeof f.invite,at=now)=>signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:invite.contractVersion,schemaDigest:invite.schemaDigest,fixturesDigest:invite.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:invite.connectionId,connectionEpoch:invite.connectionEpoch,tenantId:invite.tenantId,actorId:invite.actorId,deviceId:invite.deviceId,hostId:invite.hostId,octodeskInstanceId:invite.octodeskInstanceId,instanceFingerprint:invite.instanceFingerprint,hostFingerprint:invite.hostFingerprint,credentialId:randomUUID(),publicKey:health.publicKey,grantRef:invite.grantRef,grantExpiresAt:invite.maxGrantExpiresAt,approvedAt:at,operations:invite.operations,workspaces:invite.workspaces,namespaces:invite.namespaces,receivers:invite.receivers,purposes:invite.purposes},f.nativeKeys.privateKey);
    return{root,home,file,health,hostKey,now,approve,paired,control,execution:f.execution,ex:f.ex,nativeKeys:f.nativeKeys,manifest:f.connection.manifest,gatewayKeys:f.ex.signing,close:async()=>{await control.close();await f.close();rmSync(root,{recursive:true,force:true});}};
  }catch(error){await control.close();await f.close();rmSync(root,{recursive:true,force:true});throw error;}
}
