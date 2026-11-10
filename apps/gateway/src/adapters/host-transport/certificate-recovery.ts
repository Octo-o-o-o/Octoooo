import {createHash,createPublicKey,verify,X509Certificate} from 'node:crypto';
import {canonicalHost,closedObject,decimal,HostError,identifier} from '@anyvia/contracts/host';
import {verifyHostEnrollmentStart} from '@anyvia/contracts/host-enrollment';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {ExecutionDatabase,ReadSet,StoredEntity,TxScope} from '../../modules/execution/ports/database.js';
import type {CertificateIssuer} from './certificate-issuer.js';

/** This is a private Host transport operation, not a new Native SDK or an
 * enrollment approval. Only the original enrollment key can recover its
 * already-approved node, with the same key and unchanged permissions. */
function request(input:unknown){
  const value=closedObject(input,['format','enrollment','input','proof']);
  if(value.format!=='anyvia.host.certificate-recovery/1')throw new HostError('INVALID_REQUEST');
  const enrollment=verifyHostEnrollmentStart(value.enrollment);
  const body=closedObject(value.input,['operationId','nodeId','nodeGeneration','previousCertificateThumbprint','issuedAt']);
  const operationId=identifier(body.operationId),nodeId=identifier(body.nodeId),nodeGeneration=decimal(body.nodeGeneration);
  if(typeof body.previousCertificateThumbprint!=='string'||!/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(body.previousCertificateThumbprint)||!Number.isSafeInteger(body.issuedAt)||Number(body.issuedAt)<0||typeof value.proof!=='string'||Buffer.byteLength(canonicalHost(value))>32768)throw new HostError('INVALID_REQUEST');
  const signature=Buffer.from(value.proof,'base64url'),signed={format:value.format,enrollment:enrollment.value,input:body};
  if(signature.toString('base64url')!==value.proof||!verify(null,Buffer.from(canonicalHost(signed)),createPublicKey(enrollment.value.publicKey),signature))throw new HostError('AUTH_REVOKED');
  return{enrollment,input:{operationId,nodeId,nodeGeneration,previousCertificateThumbprint:body.previousCertificateThumbprint,issuedAt:Number(body.issuedAt)},digest:integrationDigest(signed)};
}
export interface CertificateResult {node_id:string;certificate:string;expires_at:number}
interface RecoveryRecord {operationId:string;requestDigest:string;previousCertificateThumbprint:string;result:CertificateResult;recordedAt:number}

export class HostCertificateRecovery {
  constructor(private readonly db:ExecutionDatabase,private readonly issuer:CertificateIssuer,private readonly installation:{installationId:string;tenant:string;assertFresh():Promise<void>},private readonly now:()=>number,private readonly ownerScope?:TxScope){}
  private scope(r:ReturnType<typeof request>):TxScope{return this.ownerScope?{...this.ownerScope,requestId:r.input.operationId,observedAt:this.now()}:{tenant:r.enrollment.value.input.tenant,actor:'host-certificate-recovery',device:null,service:true,requestId:r.input.operationId,observedAt:this.now()};}
  private reads(r:ReturnType<typeof request>):ReadSet[]{
    const e=r.enrollment.value.input,id='pairing-v2:'+createHash('sha256').update(canonicalHost([e.tenant,e.operationId])).digest('hex');
    return[{name:'pairing',table:'pairings',where:{id}},{name:'node',table:'nodes',where:{id:r.input.nodeId}},{name:'tenant',table:'tenants',where:{id:e.tenant}},{name:'member',table:'memberships',where:{id:e.actorId}},{name:'device',table:'devices',where:{id:e.deviceId}}];
  }
  private checked(r:ReturnType<typeof request>,rows:ReadonlyMap<string,StoredEntity[]>){
    const e=r.enrollment.value.input,p=rows.get('pairing')?.[0],node=rows.get('node')?.[0],tenant=rows.get('tenant')?.[0],member=rows.get('member')?.[0],device=rows.get('device')?.[0];
    if(!p||!node||!tenant||!member||!device||tenant.status!=='active'||tenant.quarantined!==false||tenant.authority_id!==e.authorityId||tenant.authority_epoch!==e.authorityEpoch||member.status!=='active'||!['owner','admin'].includes(String(member.role))||device.user_id!==e.actorId||device.revoked_at!==null||node.owner_id!==e.actorId||node.revoked_at!==null||node.generation!==r.input.nodeGeneration||node.enrollment_key!==r.enrollment.keyThumbprint||node.enrollment_public_key!==r.enrollment.value.publicKey||node.enrollment_format!=='anyvia.host.enrollment/2'||node.enrollment_binding_version!==2||p.state!=='consumed'||p.enrollment_format!=='anyvia.host.enrollment/2'||p.enrollment_binding_version!==2||p.node_id!==node.id||p.owner_id!==e.actorId||p.requested_actor_id!==e.actorId||p.requested_device_id!==e.deviceId||p.authority_id!==e.authorityId||p.authority_epoch!==e.authorityEpoch||p.payload_digest!==r.enrollment.payloadDigest||p.key_thumbprint!==r.enrollment.keyThumbprint||typeof p.certificate!=='string')throw new HostError('AUTH_REVOKED');
    const history=(p.certificate_recoveries??[]) as RecoveryRecord[];
    if(!Array.isArray(history)||history.length>32)throw new HostError('RESTORE_QUARANTINED');
    const old=history.find(x=>x.operationId===r.input.operationId);
    if(old&&old.requestDigest!==r.digest)throw new HostError('IDEMPOTENCY_CONFLICT');
    return{p,node,history,old};
  }
  private async fresh(r:ReturnType<typeof request>){
    if(r.enrollment.value.input.installationId!==this.installation.installationId||r.enrollment.value.input.tenant!==this.installation.tenant||!this.issuer.issuePublic)throw new HostError('TARGET_CHANGED');
    await this.installation.assertFresh();
  }
  /** A lost reply can only query the original request; this never issues a
   * certificate or interprets a missing record as a successful recovery. */
  async status(input:unknown){
    const r=request(input);await this.fresh(r);
    return this.db.transact(this.scope(r),{readOnly:true,reads:this.reads(r),apply:rows=>{const {old}=this.checked(r,rows);return{result:old?{state:'recovered' as const,...old.result}:{state:'not_recorded' as const},writes:[]};}});
  }
  async recover(input:unknown):Promise<CertificateResult>{
    const r=request(input);await this.fresh(r);
    const owner=this.ownerScope,e=r.enrollment.value.input;
    if(!owner||owner.service||!owner.session||owner.tenant!==e.tenant||owner.actor!==e.actorId||owner.device!==e.deviceId)throw new HostError('AUTH_REVOKED');
    const admit=(rows:ReadonlyMap<string,StoredEntity[]>,time:number)=>{
      const state=this.checked(r,rows);if(state.old)return state;
      // The durable request is not an authorization lease. Fresh Owner UV is
      // checked by ownerDatabase at the actual commit; a changed certificate
      // or node fence invalidates this exact intent regardless of its age.
      if(r.input.issuedAt>time+1000||state.node.certificate_thumbprint!==r.input.previousCertificateThumbprint||!Number.isSafeInteger(state.node.certificate_expires_at)||Number(state.node.certificate_expires_at)>time||r.input.issuedAt<Number(state.node.certificate_expires_at))throw new HostError('FENCE_STALE');
      const previous=state.history.at(-1)?.result.certificate??String(state.p.certificate);
      if(new X509Certificate(previous).fingerprint256!==r.input.previousCertificateThumbprint||state.history.length>=32)throw new HostError('FENCE_STALE');
      return state;
    };
    const before=await this.db.transact(this.scope(r),{readOnly:true,reads:this.reads(r),apply:(rows,time)=>({result:admit(rows,time),writes:[]})});
    if(before.old)return before.old.result;
    const certificate=await this.issuer.issuePublic!(r.enrollment.value.input.tenant,r.input.nodeId,r.enrollment.value.publicKey);
    await this.fresh(r);
    // Issuance may await a CA. Recheck the original authoritative rows before
    // publishing its fingerprint; a losing candidate never becomes usable.
    return this.db.transact(this.scope(r),{reads:this.reads(r),apply:(rows,time)=>{
      const {p,node,history,old}=admit(rows,time);if(old)return{result:old.result,writes:[]};
      if(node.revision!==before.node.revision||p.revision!==before.p.revision)throw new HostError('FENCE_STALE');
      const cert=new X509Certificate(certificate.certificate),expiresAt=Date.parse(cert.validTo);
      if(!cert.publicKey.export({format:'der',type:'spki'}).equals(createPublicKey(r.enrollment.value.publicKey).export({format:'der',type:'spki'}))||cert.ca||!cert.keyUsage?.includes('1.3.6.1.5.5.7.3.2')||cert.subjectAltName!=='URI:urn:anyvia:'+r.enrollment.value.input.tenant+':'+node.id||Date.parse(cert.validFrom)>time||expiresAt<=time||expiresAt!==certificate.expires_at||cert.fingerprint256===r.input.previousCertificateThumbprint)throw new HostError('AUTH_REVOKED');
      const result={node_id:node.id,...certificate},record:RecoveryRecord={operationId:r.input.operationId,requestDigest:r.digest,previousCertificateThumbprint:r.input.previousCertificateThumbprint,result,recordedAt:time};
      return{result,writes:[{table:'pairings',expectedRevision:p.revision,value:{...p,revision:(BigInt(p.revision)+1n).toString(),certificate_recoveries:[...history,record]}},{table:'nodes',expectedRevision:node.revision,value:{...node,revision:(BigInt(node.revision)+1n).toString(),previous_certificate_thumbprints:[...(node.previous_certificate_thumbprints as string[]??[]),node.certificate_thumbprint].slice(-8),certificate_thumbprint:cert.fingerprint256,certificate_expires_at:expiresAt,connection_epoch:(BigInt(String(node.connection_epoch))+1n).toString()}}]};
    }});
  }
}
