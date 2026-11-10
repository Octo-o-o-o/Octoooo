import {randomUUID} from 'node:crypto';
import {integrationDigest,signIntegrationPairingApproval} from '@anyvia/contracts/integration-digest';
import {counterSignHostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import type {IntegrationPairingSetup} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-types.js';
import {PersonalIntegrationPairingCompletion} from '../apps/gateway/src/adapters/sqlite/personal-integration-pairing-completion.js';
import {PersonalIntegrationPairingCompletionPlacement} from '../apps/gateway/src/gateway/personal-integration-pairing-completion-placement.js';
import {setupFixture} from './integration-pairing-setup-fixture.js';

/** Real isolated Original/Execution transactions. All Native/Host signatures
 * and UV are synthetic; this never accesses the real connection/provider. */
export async function approvedRenewalFixture(){
  const f=await setupFixture();try{
    f.input.grantExpiresAt=f.now()+2000;
    const setups=f.make(),completion=()=>new PersonalIntegrationPairingCompletion(setups,f.identities,f.application.permissions,f.application.intents,new PersonalIntegrationPairingCompletionPlacement(f.ex.database,f.identities,f.placement,(actor,v)=>setups.assertOriginalCurrent(actor,v),f.now),f.now);
    const signed=(v:IntegrationPairingSetup,narrow=false)=>{
      const s=v.scope,invite=counterSignHostIntegrationPairingProposal(v.proposal!,{tenantId:s.tenantId,actorId:s.actorId,deviceId:s.deviceId,hostId:s.hostId,authorityEpoch:s.authorityEpoch,instanceId:s.instanceId,instanceFingerprint:s.instanceFingerprint,gatewayKeys:new Map([['fixture-gateway',f.ex.signing.publicKey]])},f.host.privateKey,f.now());
      const approval=signIntegrationPairingApproval({format:'anyvia.integration.pairing-approval/1',contractVersion:invite.contractVersion,schemaDigest:invite.schemaDigest,fixturesDigest:invite.fixturesDigest,inviteId:invite.inviteId,inviteDigest:integrationDigest(invite),connectionId:s.connectionId,connectionEpoch:s.connectionEpoch,tenantId:s.tenantId,actorId:s.actorId,deviceId:s.deviceId,hostId:s.hostId,octodeskInstanceId:s.instanceId,instanceFingerprint:s.instanceFingerprint,hostFingerprint:s.hostFingerprint,credentialId:randomUUID(),publicKey:s.instancePublicKey,grantRef:v.grantId!,grantExpiresAt:v.input.grantExpiresAt,approvedAt:f.now(),operations:invite.operations,workspaces:invite.workspaces,namespaces:invite.namespaces,receivers:invite.receivers,purposes:narrow?[]:invite.purposes},f.nativeKeys.privateKey);
      return{format:'anyvia.host.integration-pairing-completion/1',invite,approval};
    };
    const record=async(v:IntegrationPairingSetup)=>{const{session:_session,...scope}=f.actor.scope;void _session;const hostScope={...scope,actor:f.refs.nodeId,device:null,service:true},challenge=await f.directory.challenge(hostScope,f.directoryIdentity);if(!challenge)throw Error('missing probe challenge');await f.directory.record(hostScope,f.directoryIdentity,{nonce:challenge.nonce,selection:v.selection,manifest:v.input.manifest,digest:integrationDigest({selection:v.selection,manifest:v.input.manifest})});};
    const proposed=await setups.prepare(f.actor,f.input),originalFile=signed(proposed,true);await completion().import(f.actor,proposed.id,originalFile);await record(proposed);const parent=await completion().resume(f.actor,proposed.id);
    const context=()=>({connectionId:parent.scope.connectionId,previousApprovalDigest:integrationDigest(originalFile.approval),previousInviteId:parent.id,previousGrantRef:parent.grantId!,publicManifest:JSON.stringify(f.input.manifest),expiresAt:f.now()+600000});
    const request=()=>({operationId:randomUUID(),grantExpiresAt:f.now()+60000,approvalDigest:integrationDigest(originalFile.approval),context:context()});
    return{...f,setups,parent,originalFile,signed,record,completion,context,request};
  }catch(e){await f.close();throw e;}
}
