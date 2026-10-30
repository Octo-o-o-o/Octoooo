import type {IntegrationPairingCompletionPlacement} from './personal-integration-pairing-completion-port.js';
import {randomUUID} from 'node:crypto';
import {closedObject,HostError} from '@anyvia/contracts/host';
import {decodeIntegrationPairingInvite,decodeIntegrationPairingApproval} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationActor,IntegrationConnectionReference} from '../../modules/personal/ports/integration.js';
import type {IntegrationActorAuthority} from '../../modules/personal/application/integration-commands.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';
import type {PersonalIntegrationPermissions} from './personal-integration-permissions.js';
import type {PersonalIntegrationPairingSetups} from './personal-integration-pairing.js';
import type {IntegrationPairingSetup} from './personal-integration-pairing-types.js';
import type {IntegrationPairingCompletion,PairingDirectoryEvidence} from './personal-integration-pairing-completion-types.js';
import {pairingConnectionReference} from './personal-integration-renewal.js';

/** Completion of the ORIGINAL setup, not a second connection/permission
 * registry. All external writes are idempotent metadata operations with
 * explicit readback. No Native command or model invocation happens here. */
export class PersonalIntegrationPairingCompletion {
  constructor(private readonly setups:PersonalIntegrationPairingSetups,private readonly identities:IntegrationActorAuthority,private readonly permissions:PersonalIntegrationPermissions,private readonly intents:PersonalIntegrationIntents,private readonly placement:IntegrationPairingCompletionPlacement,private readonly now:()=>number=Date.now){}

  private reference(v:IntegrationPairingSetup):IntegrationConnectionReference {
    return pairingConnectionReference(v);
  }
  private current(actor:IntegrationActor,v:IntegrationPairingSetup,active=false):PairingDirectoryEvidence {
    if(!v.completion)throw new HostError('CAPABILITY_UNVERIFIED');
    if(v.renewalOf){
      for(const k of ['operations','workspaces','namespaces','receivers','purposes']as const)if(integrationDigest(v.completion.file.approval[k])!==integrationDigest(v.scope[k]))throw new HostError('AUTH_REVOKED');
      if(v.completion.manifest&&v.scope.workspaces.some(w=>integrationDigest(v.completion!.manifest!.workspaces.find(x=>x.id===w.id)??null)!==integrationDigest(w)))throw new HostError('TARGET_CHANGED');
    }
    // Older un-clipped proposals encode their exact creation instant in the
    // signed ten-minute deadline. A clipped legacy deadline is ambiguous and
    // must remain pending reconciliation; never invent its issuance time.
    const issuedAt=v.proposalIssuedAt??(v.proposal&&v.proposal.body.expiresAt<v.input.grantExpiresAt?v.proposal.body.expiresAt-600000:null);
    if(issuedAt===null)throw new HostError('CAPABILITY_UNVERIFIED');
    if(v.completion.file.approval.approvedAt<issuedAt)throw new HostError('AUTH_REVOKED');
    this.permissions.assertPairing(actor,this.reference(v),v.completion.file.invite);
    return this.placement.assertCurrent(actor,v,active);
  }
  private async fresh(actor:IntegrationActor,id:string):Promise<IntegrationPairingSetup>{
    await this.identities.assert(actor,true);
    return this.setups.withCurrent(actor,id,v=>{this.current(actor,v);return structuredClone(v);});
  }
  async import(actorInput:IntegrationActor,id:string,input:unknown):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput),row=closedObject(structuredClone(input),['format','invite','approval']);
    if(row.format!=='anyvia.host.integration-pairing-completion/1')throw new HostError('INVALID_REQUEST');
    const file:IntegrationPairingCompletion={format:row.format,invite:decodeIntegrationPairingInvite(row.invite),approval:decodeIntegrationPairingApproval(row.approval)},digest=integrationDigest(file);
    await this.identities.assert(actor,true);
    this.setups.withCurrent(actor,id,v=>{
      if(!v.proposal||v.state==='intent')throw new HostError('CAPABILITY_UNVERIFIED');
      const{hostProof:_host,...signed}=file.invite;void _host;
      if(integrationDigest(signed)!==integrationDigest({...v.proposal.body,gatewayProof:v.proposal.gatewayProof}))throw new HostError('TARGET_CHANGED');
      if(v.completion){if(v.completion.fileDigest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');this.current(actor,v);return;}
      v.completion={file,fileDigest:digest,phase:'imported',probe:null,approval:null,manifest:null};
      // Approval verification uses Native's signed admission time for the
      // invitation, and today's Original permission/recovery/identity gates.
      this.current(actor,v);this.setups.persistCurrent(v);
    });
    return this.resume(actor,id);
  }
  private async evidence(actor:IntegrationActor,v:IntegrationPairingSetup):Promise<PairingDirectoryEvidence>{
    const value=await this.placement.inspect(actor,v);
    this.setups.withCurrent(actor,v.id,current=>this.current(actor,current));
    return value;
  }
  async resume(actorInput:IntegrationActor,id:string):Promise<IntegrationPairingSetup>{
    const actor=structuredClone(actorInput);
    const original=await this.setups.get(actor,id);
    if(original.state==='intent')return this.setups.prepare(actor,original.input);
    if(original.state==='proposed')return original;
    // Bounded state progression. Every awaited mutation is followed by query
    // evidence; lost ACK leaves the persisted phase for an exact retry.
    for(let step=0;step<8;step++){
      let v=await this.fresh(actor,id);const p=v.completion!;
      if(p.phase==='active'){
        this.setups.withCurrent(actor,id,current=>{this.current(actor,current,true);if(integrationDigest(this.intents.connectionMetadata(current.scope.connectionId))!==integrationDigest(this.reference(current)))throw new HostError('FENCE_STALE');});
        return v;
      }
      if(p.phase==='imported'){
        this.setups.withCurrent(actor,id,current=>{this.current(actor,current);if(current.completion!.phase!=='imported')return;current.completion!.phase='probe_requested';current.completion!.probe={nonce:randomUUID(),expiresAt:this.now()+300000};this.setups.persistCurrent(current);});continue;
      }
      if(p.phase==='probe_requested'){
        const evidence=await this.evidence(actor,v),intent=p.probe!;
        if(evidence.probe?.nonce===intent.nonce&&evidence.probe.expiresAt>this.now()){
          this.setups.withCurrent(actor,id,current=>{this.current(actor,current);const progress=current.completion!;if(progress.phase!=='probe_requested'||progress.probe?.nonce!==intent.nonce)return;progress.phase='approval_requested';progress.manifest=structuredClone(evidence.probe!.manifest);progress.approval={digest:evidence.probe!.digest,expectedInstanceRevision:evidence.instanceRevision,expectedCheckoutRevision:evidence.checkoutRevision};this.current(actor,current);this.setups.persistCurrent(current);});continue;
        }
        if(intent.expiresAt<=this.now()){
          // Only a read-only probe can be renewed, after authoritative lookup
          // and before a durable approval intent exists. No Native operation
          // or invitation is reissued or extended.
          this.setups.withCurrent(actor,id,current=>{this.current(actor,current);const progress=current.completion!;if(progress.phase!=='probe_requested'||progress.probe?.nonce!==intent.nonce)return;(progress.retiredProbes??=[]).push({probe:structuredClone(intent),approval:null,manifest:null,observedAt:this.now(),disposition:'expired_no_approval_receipt'});progress.probe={nonce:randomUUID(),expiresAt:this.now()+300000};this.setups.persistCurrent(current);});continue;
        }
        if(evidence.challenge?.nonce!==intent.nonce){await this.placement.beginProbe(actor,v,intent);v=await this.fresh(actor,id);const confirmed=await this.evidence(actor,v);if(confirmed.challenge?.nonce!==intent.nonce&&confirmed.probe?.nonce!==intent.nonce)throw new HostError('DELIVERY_UNKNOWN');}
        return this.fresh(actor,id);
      }
      if(p.phase==='approval_requested'){
        let evidence=await this.evidence(actor,v);
        if(!evidence.approval&&p.probe!.expiresAt<=this.now()){
          this.setups.withCurrent(actor,id,current=>{
            const confirmed=this.current(actor,current),progress=current.completion!;
            // This final synchronous lookup shares the Original transition.
            // The exact setup digest at every Execution commit fences any old
            // concurrent approve. Failed/unknown lookup cannot retire intent.
            if(progress.phase!=='approval_requested'||confirmed.approval||progress.probe!.expiresAt>this.now())return;
            (progress.retiredProbes??=[]).push({probe:structuredClone(progress.probe!),approval:structuredClone(progress.approval),manifest:structuredClone(progress.manifest),observedAt:this.now(),disposition:'expired_no_approval_receipt'});
            progress.phase='probe_requested';progress.probe={nonce:randomUUID(),expiresAt:this.now()+300000};progress.approval=null;progress.manifest=null;this.setups.persistCurrent(current);
          });continue;
        }
        if(!evidence.approval){await this.placement.approve(actor,v,p.approval!);v=await this.fresh(actor,id);evidence=await this.evidence(actor,v);}
        if(!evidence.approval||integrationDigest(evidence.approval.manifest)!==integrationDigest(p.manifest))throw new HostError('DELIVERY_UNKNOWN');
        this.setups.withCurrent(actor,id,current=>{this.current(actor,current);if(current.completion!.phase!=='approval_requested')return;current.completion!.phase='profile_approved';this.setups.persistCurrent(current);});continue;
      }
      if(p.phase==='profile_approved'){
        this.setups.withCurrent(actor,id,current=>{this.current(actor,current);if(current.completion!.phase!=='profile_approved')return;current.completion!.phase='activation_requested';this.setups.persistCurrent(current);});continue;
      }
      if(p.phase==='activation_requested'){
        let evidence=await this.evidence(actor,v);
        if(!evidence.active){await this.placement.activate(actor,v);v=await this.fresh(actor,id);evidence=await this.evidence(actor,v);}
        if(!evidence.active)throw new HostError('DELIVERY_UNKNOWN');
        this.setups.withCurrent(actor,id,current=>{this.current(actor,current,true);if(current.completion!.phase!=='activation_requested')return;current.completion!.phase='registering';this.setups.persistCurrent(current);});continue;
      }
      this.setups.withCurrent(actor,id,current=>{
        this.current(actor,current,true);if(current.completion!.phase!=='registering')return;
        if(current.renewalOf)this.intents.renew(actor,this.reference(current),current.completion!.file.invite,this.setups.renewalReference(actor,current));
        else this.intents.register(actor,this.reference(current),current.completion!.file.invite);
        current.completion!.phase='active';this.setups.persistCurrent(current);
        this.current(actor,current,true);
      });
    }
    return this.fresh(actor,id);
  }
}
