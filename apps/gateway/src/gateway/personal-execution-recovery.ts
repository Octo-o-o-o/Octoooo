import 'reflect-metadata';
import {createPrivateKey,createPublicKey,randomUUID,X509Certificate,webcrypto,type KeyObject} from 'node:crypto';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {networkInterfaces} from 'node:os';
import {Pkcs10CertificateRequestGenerator} from '@peculiar/x509';
import {HostError,canonicalHost} from '@anyvia/contracts/host';
import type {ExecutionDatabase,StoredEntity,TxScope,Write} from '../modules/execution/ports/database.js';
import type {RecoveryAnchor} from '../modules/execution/ports/security.js';
import type {PersonalRecoverySource,PreparedPersonalRecoverySource} from '../modules/personal/ports/recovery-source.js';
import type {OriginalMemoryRecoveryObservation} from '../modules/personal/ports/integration-memory-source.js';
import {RemoteRecoveryAnchor,type RemoteRecoveryConfiguration} from '../adapters/host-transport/remote-recovery.js';
import {ensurePrivateDirectory,readPrivateFileSync,writePrivateFileExclusive} from '../private-fs.js';
import {parseRecoveryBundle,parseRecoveryRequest,recoveryDigest,recoveryInstallationBinding,recoveryPublicFingerprint,signRecoveryRequest,type RecoveryPairBundle,type RecoveryPairRequest} from '../recovery-authority/pairing.js';

export interface RecoveryInstallationIdentity {id:string;tenant:string;actor:string;device:string;authority:string;origin:string}
export interface PersonalRecoveryStatus {state:'required'|'verified'|'unavailable'|'reconciliation_required';authorityFingerprint:string|null;faultDomain:string|null;watermark:string|null;checkedAt:number|null}
export type PersonalRecoveryAuthorityClient=Pick<RemoteRecoveryAnchor,'read'|'append'|'currentHead'|'enroll'|'retirePrevious'|'close'>;
/** Internal diagnostic classification; wire clients still receive the original
 * RESTORE_QUARANTINED code, never a new authorization or recovery shortcut. */
export class PersonalRecoveryHeadMismatch extends HostError {constructor(){super('RESTORE_QUARANTINED');}}
/** Product setup and freshness around the existing remote read/append contract.
 * The authority is independently installed; no local authority or proxy fallback. */
export class PersonalExecutionRecovery implements RecoveryAnchor {
  private readonly anchors=new Map<string,PersonalRecoveryAuthorityClient>();private checkedAt:number|null=null;private checkedHistory:string|null=null;private checkedSource:string|null=null;
  private headTransition:Promise<void>=Promise.resolve();private closed=false;
  private memoryProofRevision=0;
  private lastDiagnostic:string|null=null;
  private diagnose(error:unknown,stage:string):void{
    try{
    const code=error instanceof HostError?error.code:error instanceof TypeError?'TYPE_ERROR':error instanceof RangeError?'RANGE_ERROR':'INTERNAL_ERROR';
    const identity=stage+':'+code;if(identity===this.lastDiagnostic)return;this.lastDiagnostic=identity;
    // Fixed stage/code only: no request, credential, record, path, address or
    // untrusted error message. Keep the original fail-closed wire response.
    const cause=(error as {cause?:unknown}|null)?.cause,transport=cause&&typeof cause==='object'?'phase' in cause&&'code' in cause&&['request','response','validation'].includes(String(cause.phase))&&typeof cause.code==='string'&&/^[A-Z_0-9]{1,80}$/.test(cause.code)?{phase:String(cause.phase),code:cause.code}:null:null;
    process.stderr.write(JSON.stringify({level:'warn',event:'execution.recovery.unavailable',stage,code,...(transport?{transport}:{})})+'\n');
    }catch{/* Diagnostic access/output can fail; it must never alter authorization or the original error. */}
  }
  constructor(private readonly home:string,private readonly identity:RecoveryInstallationIdentity,private readonly database:ExecutionDatabase,private readonly signing:KeyObject,private readonly now:()=>number=Date.now,private readonly source?:PersonalRecoverySource,private readonly createAnchor:(config:RemoteRecoveryConfiguration,now:()=>number)=>PersonalRecoveryAuthorityClient=(config,clock)=>new RemoteRecoveryAnchor(config,clock)){}
  /** Serialize this installation's remote-head/readback/local-ACK transition.
   * UI status and business freshness checks may overlap, but cannot each commit
   * the same tenant snapshot. No SQLite transaction spans an await and no
   * business callback is retried after an unknown result. */
  private transition<T>(action:()=>Promise<T>):Promise<T>{
    const work=this.headTransition.then(async()=>{if(this.closed)throw new HostError('AUTH_REVOKED');const result=await action();if(this.closed){this.invalidateMemoryObservations();throw new HostError('AUTH_REVOKED');}return result;});
    this.headTransition=work.then(()=>{},()=>{});return work;
  }
  private invalidateMemoryObservations():void {
    this.memoryProofRevision++;this.checkedAt=null;this.checkedHistory=null;this.checkedSource=null;
  }
  private scope():TxScope{return{tenant:this.identity.tenant,actor:'recovery-setup',device:null,service:true,recoveryAuthorization:true,observedAt:this.now(),requestId:randomUUID()};}
  private async tenant():Promise<StoredEntity>{return this.database.transact(this.scope(),{readOnly:true,reads:[{name:'tenant',table:'tenants',where:{id:this.identity.tenant}}],apply:rows=>{const tenant=rows.get('tenant')![0];if(!tenant||tenant.installation_id!==this.identity.id)throw new HostError('RESTORE_QUARANTINED');return{result:tenant,writes:[]};}});}
  private directory(id:string){if(!/^[0-9a-f-]{36}$/.test(id))throw new HostError('RESTORE_QUARANTINED');return join(this.home,'recovery','requests',id);}
  private assertRequest(request:RecoveryPairRequest){const i=this.identity;if(request.installationId!==i.id||request.tenantId!==i.tenant||request.actorId!==i.actor||request.deviceId!==i.device||request.businessAuthorityId!==i.authority||request.origin!==i.origin||request.installationPublicKey!==createPublicKey(this.signing).export({format:'pem',type:'spki'}).toString())throw new HostError('AUTH_REVOKED');}
  async request():Promise<{fileName:string;content:string;requestId:string;expiresAt:number}>{
    const tenant=await this.tenant(),id=randomUUID(),directory=this.directory(id);ensurePrivateDirectory(directory);
    const algorithm={name:'ECDSA',namedCurve:'P-256',hash:'SHA-256'},keys=await webcrypto.subtle.generateKey(algorithm,true,['sign','verify']),csr=await Pkcs10CertificateRequestGenerator.create({name:'CN=Anyvia Personal Recovery Client',keys:keys as unknown as CryptoKeyPair,signingAlgorithm:algorithm},webcrypto as unknown as Crypto);
    const key=Buffer.from(await webcrypto.subtle.exportKey('pkcs8',keys.privateKey)),pem='-----BEGIN PRIVATE KEY-----\n'+key.toString('base64').match(/.{1,64}/g)!.join('\n')+'\n-----END PRIVATE KEY-----\n';key.fill(0);writePrivateFileExclusive(join(directory,'client.key'),pem);
    let previousClientFingerprint:string|null=null;
    if(tenant.recovery_request_id){const active=this.bundle(String(tenant.recovery_request_id));previousClientFingerprint=new X509Certificate(active.certificate).fingerprint256;}
    const now=this.now(),request=signRecoveryRequest({format:'anyvia.recovery.pair-request/1',requestId:id,installationId:this.identity.id,tenantId:this.identity.tenant,actorId:this.identity.actor,deviceId:this.identity.device,businessAuthorityId:this.identity.authority,origin:this.identity.origin,clientCsr:csr.toString('pem'),installationPublicKey:createPublicKey(this.signing).export({format:'pem',type:'spki'}).toString(),previousClientFingerprint,createdAt:now,expiresAt:now+3600000},this.signing);
    const content=JSON.stringify(request,null,2)+'\n';writePrivateFileExclusive(join(directory,'request.json'),content);return{fileName:'anyvia-recovery-request-'+id+'.anyvia-pair',content,requestId:id,expiresAt:request.expiresAt};
  }
  private bundle(id:string):RecoveryPairBundle {
    const fingerprint=readPrivateFileSync(join(this.home,'recovery','authority.pin')).trim(),bundle=parseRecoveryBundle(JSON.parse(readPrivateFileSync(join(this.directory(id),'bundle.json'))),fingerprint);this.assertRequest(bundle.request);return bundle;
  }
  private anchor(bundle:RecoveryPairBundle):PersonalRecoveryAuthorityClient {
    const id=bundle.request.requestId,existing=this.anchors.get(id);if(existing)return existing;
    const directory=this.directory(id),cert=new X509Certificate(bundle.certificate),key=createPrivateKey(readPrivateFileSync(join(directory,'client.key')));
    if(!cert.checkPrivateKey(key)||Date.parse(cert.validFrom)>this.now()||Date.parse(cert.validTo)<=this.now())throw new HostError('AUTH_REVOKED');
    const config:RemoteRecoveryConfiguration={kind:'https_authority',endpoint:bundle.endpoint,key:join(directory,'client.key'),cert:join(directory,'client.pem'),ca:join(directory,'ca.pem'),authority_key:join(directory,'authority.pub')};
    const anchor=this.createAnchor(config,this.now);this.anchors.set(id,anchor);return anchor;
  }
  private checkRecords(bundle:RecoveryPairBundle,page:Awaited<ReturnType<RemoteRecoveryAnchor['read']>>,watermark?:string,headDigest?:string){
    if(!page.complete||page.records.length!==Number(page.sequence))throw new HostError('RESTORE_QUARANTINED');
    if(watermark!==undefined&&page.sequence!==watermark||headDigest!==undefined&&page.digest!==headDigest)throw new PersonalRecoveryHeadMismatch();
    const binding=page.records.find(record=>record.id==='installation-binding');if(!binding||recoveryDigest(binding.value)!==recoveryDigest(recoveryInstallationBinding(bundle.request)))throw new HostError('RESTORE_QUARANTINED');
    const latest=page.records.filter(record=>(record.value as {kind?:unknown})?.kind==='installation_credential').at(-1),value=latest?.value as {requestId?:string;clientFingerprint?:string;requestDigest?:string}|undefined;
    if(value?.requestId!==bundle.request.requestId||value.clientFingerprint!==new X509Certificate(bundle.certificate).fingerprint256||value.requestDigest!==recoveryDigest(bundle.request))throw new HostError('AUTH_REVOKED');
    this.source?.assertRemote(page.records,false);
    this.checkedAt=this.now();this.checkedHistory=bundle.request.requestId+':'+page.sequence+':'+page.digest;
  }
  private prepareSource(bundle:RecoveryPairBundle):PreparedPersonalRecoverySource|undefined{return this.source?.prepare({tenantId:this.identity.tenant,installationId:this.identity.id,authorityFingerprint:'sha256:'+recoveryPublicFingerprint(bundle.authorityPublicKey)});}
  private async syncSource(bundle:RecoveryPairBundle,prepared:PreparedPersonalRecoverySource,stage:(value:string)=>void=()=>{}):Promise<void>{
    for(const record of prepared.records)if(!record.confirmed){stage('source_append');const receipt=await this.appendCurrent(this.identity.tenant,record.id,record.value);stage('source_confirm');this.source!.confirm(record.id,record.value,receipt);}
    stage('source_sync_tenant');const tenant=await this.tenant();stage('source_sync_read');const page=await this.anchor(bundle).read(this.identity.tenant);
    stage('source_sync_history');this.checkRecords(bundle,page,String(tenant.recovery_watermark),String(tenant.recovery_digest));stage('source_sync_remote');this.source!.assertRemote(page.records,true);
    stage('source_sync_guard');this.source!.assertGuard(prepared.guard);this.checkedSource=prepared.guard;
  }
  async connect(input:unknown,expectedFingerprint:string,beforeCommit:()=>Promise<void>=async()=>{}):Promise<void>{
    this.invalidateMemoryObservations();
    const bundle=parseRecoveryBundle(JSON.parse(canonicalHost(input)) as unknown,expectedFingerprint);this.assertRequest(bundle.request);
    return this.transition(()=>this.connectCurrent(bundle,expectedFingerprint,beforeCommit));
  }
  private async connectCurrent(input:unknown,expectedFingerprint:string,beforeCommit:()=>Promise<void>):Promise<void>{
    const bundle=parseRecoveryBundle(input,expectedFingerprint),request=bundle.request;this.assertRequest(request);
    const original=parseRecoveryRequest(JSON.parse(readPrivateFileSync(join(this.directory(request.requestId),'request.json'))));if(recoveryDigest(original)!==recoveryDigest(request))throw new HostError('AUTH_REVOKED');
    const endpoint=new URL(bundle.endpoint),host=endpoint.hostname.replace(/^\[|\]$/g,'').toLowerCase();
    if(host==='localhost'||host==='::1'||/^127\./.test(host)||Object.values(networkInterfaces()).flat().some(address=>address?.address.toLowerCase()===host))throw new HostError('RESTORE_QUARANTINED');
    const tenant=await this.tenant(),directory=this.directory(request.requestId),pin=join(this.home,'recovery','authority.pin');
    if(existsSync(pin)){if(readPrivateFileSync(pin).trim()!==expectedFingerprint)throw new HostError('RESTORE_QUARANTINED');}
    // Every new authority binding starts from a quarantined, unused execution
    // installation. Existing business history never silently creates a new RA.
    else{await this.database.transact(this.scope(),{readOnly:true,reads:[{name:'effects',table:'effects'},{name:'tasks',table:'tasks'},{name:'grants',table:'grants'}],apply:rows=>{if(tenant.quarantined!==true||['effects','tasks','grants'].some(name=>rows.get(name)!.length))throw new HostError('RESTORE_QUARANTINED');return{result:null,writes:[]};}});}
    const cert=new X509Certificate(bundle.certificate);if(!cert.checkPrivateKey(createPrivateKey(readPrivateFileSync(join(directory,'client.key')))))throw new HostError('AUTH_REVOKED');
    const files:Record<string,string>={'bundle.json':JSON.stringify(bundle,null,2)+'\n','client.pem':bundle.certificate,'ca.pem':bundle.ca,'authority.pub':bundle.authorityPublicKey};
    for(const [name,content]of Object.entries(files)){const path=join(directory,name);if(existsSync(path)){if(readPrivateFileSync(path)!==content)throw new HostError('IDEMPOTENCY_CONFLICT');}else writePrivateFileExclusive(path,content);}
    if(!existsSync(pin))writePrivateFileExclusive(pin,expectedFingerprint+'\n');
    const anchor=this.anchor(bundle);let page:Awaited<ReturnType<RemoteRecoveryAnchor['read']>>;
    try{page=await anchor.read(this.identity.tenant);this.checkRecords(bundle,page);}catch{await anchor.enroll(this.identity.tenant,bundle);page=await anchor.read(this.identity.tenant);this.checkRecords(bundle,page);}
    const priorWatermark=BigInt(String(tenant.recovery_watermark??'0'));
    for(const [position,record]of page.records.entries())if(BigInt(position+1)>priorWatermark&&!['installation_enrolled','installation_credential'].includes(String((record.value as {kind?:unknown})?.kind))){if(this.source&&['personal_source_binding','personal_source_restriction','personal_source_metadata'].includes(String((record.value as {kind?:unknown})?.kind)))this.source.assertPrepared(record.id,record.value);else throw new HostError('RESTORE_QUARANTINED');}
    await anchor.retirePrevious(this.identity.tenant,bundle);page=await anchor.read(this.identity.tenant);this.checkRecords(bundle,page);
    const prepared=this.prepareSource(bundle);
    await beforeCommit();
    // Persist the approved credential while still quarantined. Original source
    // restrictions must reach the independent authority before admission opens.
    await this.database.transact(this.scope(),{reads:[{name:'tenant',table:'tenants',where:{id:this.identity.tenant}}],apply:rows=>{const current=rows.get('tenant')![0]!;if(current.revision!==tenant.revision)throw new HostError('FENCE_STALE');if(prepared)this.source!.assertGuard(prepared.guard);return{result:null,writes:[{table:'tenants',expectedRevision:current.revision,value:{...current,revision:String(BigInt(current.revision)+1n),quarantined:!!prepared,recovery_request_id:request.requestId,recovery_watermark:page.sequence,recovery_digest:page.digest,recovery_authority_fingerprint:expectedFingerprint}}]};}});
    if(prepared){
      await this.syncSource(bundle,prepared);const confirmed=await this.tenant();await beforeCommit();
      await this.database.transact(this.scope(),{reads:[{name:'tenant',table:'tenants',where:{id:this.identity.tenant}}],apply:rows=>{const current=rows.get('tenant')![0]!;if(current.revision!==confirmed.revision||current.recovery_request_id!==request.requestId)throw new HostError('FENCE_STALE');this.source!.assertGuard(prepared.guard);return{result:null,writes:[{table:'tenants',expectedRevision:current.revision,value:{...current,revision:String(BigInt(current.revision)+1n),quarantined:false}}]};}});
    }
  }
  async assertFresh():Promise<void>{
    return this.transition(()=>this.assertFreshCurrent());
  }
  private async assertFreshCurrent():Promise<void>{
    let stage='idle';try{await this.checkFresh(value=>{stage=value;});this.lastDiagnostic=null;}catch(error){this.invalidateMemoryObservations();this.diagnose(error,stage);throw error;}
  }
  private async checkFresh(stage:(value:string)=>void):Promise<void>{
    stage('tenant');const tenant=await this.tenant();if(!tenant.recovery_request_id||tenant.quarantined!==false)throw new HostError('RESTORE_QUARANTINED');
    stage('bundle');const bundle=this.bundle(String(tenant.recovery_request_id));if(tenant.recovery_authority_fingerprint!==recoveryPublicFingerprint(bundle.authorityPublicKey))throw new HostError('RESTORE_QUARANTINED');
    stage('source_prepare');const watermark=String(tenant.recovery_watermark),digest=String(tenant.recovery_digest),anchor=this.anchor(bundle),prepared=this.prepareSource(bundle);if(!/^sha256:[0-9a-f]{64}$/.test(digest))throw new HostError('RESTORE_QUARANTINED');
    if(prepared&&(prepared.records.some(record=>!record.confirmed)||this.checkedSource!==prepared.guard)){stage('source_sync');await this.syncSource(bundle,prepared,stage);return;}
    if(this.checkedHistory!==bundle.request.requestId+':'+watermark+':'+digest){stage('history_read');const page=await anchor.read(this.identity.tenant);stage('history_check');this.checkRecords(bundle,page,watermark,digest);this.source?.assertRemote(page.records,true);}
    else{stage('head_read');const head=await anchor.currentHead(this.identity.tenant,watermark);stage('head_check');if(head.sequence!==watermark||head.digest!==digest)throw new PersonalRecoveryHeadMismatch();this.checkedAt=this.now();}
    stage('source_guard');if(prepared)this.source!.assertGuard(prepared.guard);
  }
  /** A fresh independent nonce/CAS head AND the exact current original Source
   * graph, for Source signing only. A UI status/cache is never this evidence. */
  async memorySourceHead():Promise<OriginalMemoryRecoveryObservation>{
    try{
      await this.assertFresh();const proofRevision=this.memoryProofRevision;
      const tenant=await this.tenant();
      if(this.closed||!this.source||!tenant.recovery_request_id||tenant.quarantined!==false||this.checkedAt===null)throw new HostError('RESTORE_QUARANTINED');
      const bundle=this.bundle(String(tenant.recovery_request_id)),prepared=this.prepareSource(bundle)!;
      const history=bundle.request.requestId+':'+tenant.recovery_watermark+':'+tenant.recovery_digest,observedAt=this.checkedAt;
      const head=Object.freeze({authorityFingerprint:'sha256:'+recoveryPublicFingerprint(bundle.authorityPublicKey),sequence:String(tenant.recovery_watermark),recordsDigest:String(tenant.recovery_digest),observedAt,complete:true as const});
      const assertCurrent=()=>{
        const now=this.now();
        if(this.closed||proofRevision!==this.memoryProofRevision||this.checkedHistory!==history||this.checkedSource!==prepared.guard||this.checkedAt===null||this.checkedAt<observedAt||tenant.recovery_authority_fingerprint!==recoveryPublicFingerprint(bundle.authorityPublicKey)||now<observedAt||now-observedAt>=30000)throw new HostError('RESTORE_QUARANTINED');
        this.source!.assertGuard(prepared.guard);
      };
      assertCurrent();return{head,assertCurrent};
    }catch(error){this.invalidateMemoryObservations();throw error;}
  }
  async status():Promise<PersonalRecoveryStatus>{
    try{
      let tenant=await this.tenant();
      if(!tenant.recovery_request_id){this.invalidateMemoryObservations();return{state:'required',authorityFingerprint:null,faultDomain:null,watermark:null,checkedAt:null};}
      let bundle:RecoveryPairBundle;
      try{bundle=this.bundle(String(tenant.recovery_request_id));}catch{this.invalidateMemoryObservations();return{state:'reconciliation_required',authorityFingerprint:null,faultDomain:null,watermark:null,checkedAt:null};}
      let state:PersonalRecoveryStatus['state']='verified',freshnessChecked=false;
      try{
        await this.assertFresh();freshnessChecked=true;const current=await this.tenant();
        if(current.recovery_request_id!==tenant.recovery_request_id||current.quarantined!==false||current.recovery_authority_fingerprint!==recoveryPublicFingerprint(bundle.authorityPublicKey)||this.checkedHistory!==current.recovery_request_id+':'+current.recovery_watermark+':'+current.recovery_digest)state='reconciliation_required';
        tenant=current;
      }
      catch(error){this.invalidateMemoryObservations();if(freshnessChecked)this.diagnose(error,'status_tenant');state=error instanceof HostError&&error.code==='AUTH_REVOKED'?'reconciliation_required':'unavailable';}
      if(state!=='verified')this.invalidateMemoryObservations();
      return{state,authorityFingerprint:recoveryPublicFingerprint(bundle.authorityPublicKey),faultDomain:bundle.faultDomain,watermark:String(tenant.recovery_watermark),checkedAt:this.checkedAt};
    }catch(error){this.invalidateMemoryObservations();this.diagnose(error,'status_initial');throw error;}
  }
  async read(tenant:string){
    try{
      if(tenant!==this.identity.tenant)throw new HostError('TENANT_MISMATCH');
      const current=await this.tenant();if(!current.recovery_request_id)throw new HostError('RESTORE_QUARANTINED');
      const bundle=this.bundle(String(current.recovery_request_id));
      const observedBinding=(row:StoredEntity)=>row.quarantined===false&&row.recovery_request_id===bundle.request.requestId&&row.recovery_authority_fingerprint===recoveryPublicFingerprint(bundle.authorityPublicKey)&&this.checkedHistory===row.recovery_request_id+':'+row.recovery_watermark+':'+row.recovery_digest;
      // Recovery must still be able to read historical evidence while locally
      // quarantined. Knowing that state immediately invalidates Source use.
      if(!observedBinding(current))this.invalidateMemoryObservations();
      const page=await this.anchor(bundle).read(tenant),latest=await this.tenant();
      // A newly observed head is for recovery/reconciliation, not a refreshed
      // Source permission. Only assertFresh can validate the complete graph.
      if(!observedBinding(latest)||latest.recovery_request_id!==current.recovery_request_id||!page.complete||page.sequence!==String(latest.recovery_watermark)||page.digest!==String(latest.recovery_digest))this.invalidateMemoryObservations();
      return page;
    }catch(error){this.invalidateMemoryObservations();throw error;}
  }
  async append(tenant:string,id:string,value:unknown){
    this.invalidateMemoryObservations();
    if(tenant!==this.identity.tenant)throw new HostError('TENANT_MISMATCH');
    // Validate and snapshot before the FIRST await. The original authorization,
    // durable intent, remote append and readback must all use identical bytes.
    value=JSON.parse(canonicalHost(value)) as unknown;
    const snapshot=value;return this.transition(()=>this.appendCurrent(tenant,id,snapshot));
  }
  private async appendCurrent(tenant:string,id:string,value:unknown){
    this.invalidateMemoryObservations();
    const current=await this.tenant();if(!current.recovery_request_id)throw new HostError('RESTORE_QUARANTINED');
    const bundle=this.bundle(String(current.recovery_request_id)),anchor=this.anchor(bundle),digest=recoveryDigest(value),outboxId='ra:'+recoveryDigest(id).slice(7);
    let page=await anchor.read(tenant);this.checkRecords(bundle,page);if(BigInt(page.sequence)<BigInt(String(current.recovery_watermark)))throw new HostError('RESTORE_QUARANTINED');
    const pending=await this.database.transact(this.scope(),{reads:[{name:'intent',table:'audit',where:{id:outboxId}},{name:'deletion',table:'deletions',where:{id}},{name:'members',table:'memberships'}],apply:(rows,time)=>{
      const old=rows.get('intent')![0];if(old){if(old.anchor_record_id!==id||old.payload_digest!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');return{result:old,writes:[]};}
      if(page.sequence!==String(current.recovery_watermark))throw new HostError('RESTORE_QUARANTINED');
      const v=value as {kind?:string;object_id?:string;user_id?:string;version_range?:string},sourceRecord=!!v&&['personal_source_binding','personal_source_restriction','personal_source_metadata'].includes(String(v.kind));
      if(sourceRecord){if(!this.source)throw new HostError('AUTH_REVOKED');this.source.assertPrepared(id,value);}
      else if(!v||typeof v!=='object'||v.kind==='content_deleted'&&(!rows.get('deletion')!.some(row=>row.object_id===v.object_id&&row.state==='pending_anchor')||v.version_range!=='all')||v.kind==='membership_revoked'&&!rows.get('members')!.some(row=>row.id===v.user_id&&row.status==='revoked'&&row.revocation_id===id)||!['content_deleted','membership_revoked'].includes(String(v.kind)))throw new HostError('AUTH_REVOKED');
      const intent:StoredEntity={id:outboxId,revision:'1',actor_id:this.identity.actor,operation:'recovery.anchor_intent',object_id:id,at:time,anchor_record_id:id,payload_digest:digest,state:'pending'};
      return{result:intent,writes:[{table:'audit',expectedRevision:null,value:intent}]};
    }});
    let existing=page.records.find(record=>record.id===id);if(existing&&recoveryDigest(existing.value)!==digest)throw new HostError('IDEMPOTENCY_CONFLICT');
    if(!existing){if(page.sequence!==String(current.recovery_watermark))throw new HostError('RESTORE_QUARANTINED');await anchor.append(tenant,id,value);page=await anchor.read(tenant);this.checkRecords(bundle,page);existing=page.records.find(record=>record.id===id);if(!existing||recoveryDigest(existing.value)!==digest)throw new HostError('RESTORE_QUARANTINED');}
    const delta=page.records.slice(Number(current.recovery_watermark)),intentIds=delta.map(record=>'ra:'+recoveryDigest(record.id).slice(7));
    await this.database.transact(this.scope(),{reads:[{name:'tenant',table:'tenants',where:{id:tenant}},{name:'intents',table:'audit',ids:[...new Set([pending.id,...intentIds])]}],apply:rows=>{
      const row=rows.get('tenant')![0]!;if(row.revision!==current.revision)throw new HostError('FENCE_STALE');
      for(const record of delta)if(!rows.get('intents')!.some(intent=>intent.anchor_record_id===record.id&&intent.payload_digest===recoveryDigest(record.value)))throw new HostError('RESTORE_QUARANTINED');
      const writes:Write[]=rows.get('intents')!.filter(intent=>intent.state!=='confirmed'&&(intent.id===pending.id||intentIds.includes(intent.id))).map(intent=>({table:'audit',expectedRevision:intent.revision,value:{...intent,revision:String(BigInt(intent.revision)+1n),state:'confirmed',anchor_sequence:page.sequence,anchor_digest:page.digest}}));
      if(String(row.recovery_watermark)!==page.sequence)writes.push({table:'tenants',expectedRevision:row.revision,value:{...row,revision:String(BigInt(row.revision)+1n),recovery_watermark:page.sequence,recovery_digest:page.digest}});
      return{result:null,writes};
    }});
    return{sequence:page.sequence,digest:page.digest};
  }
  close(){this.closed=true;this.invalidateMemoryObservations();for(const anchor of this.anchors.values())anchor.close();this.anchors.clear();}
}
