import {createPrivateKey,createPublicKey,generateKeyPairSync,sign} from 'node:crypto';
import type Database from 'better-sqlite3';
import {canonicalHost,HostError,identifier} from '@anyvia/contracts/host';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {integrationVersionForSchema} from '@anyvia/contracts/integration-history';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationMemoryPrivateResponse,type IntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import {decodeIntegrationMemoryPrivatePreflight,decodeIntegrationMemorySourceUseProof,decodeIntegrationMemoryAuthorizationStatus,type IntegrationMemoryPrivatePreflight,type IntegrationMemorySourceUseProof,type IntegrationMemoryAuthorizationStatus,type IntegrationMemorySigningKey} from '@anyvia/contracts/integration-memory-lifecycle';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import {assertIntegrationActorCurrent,type IntegrationActorAuthority} from '../../modules/personal/application/integration-commands.js';
import type {PersonalVault} from './personal-vault.js';
import {originalPersonalMemoryNamespace} from './personal-integration-memory-sources.js';

interface SourceKey {
  format:'anyvia.personal.integration-memory-key/1';id:string;revision:number;state:'active'|'revoked';
  input:{operationId:string;spaceId:string;notAfter:number};inputDigest:string;sourceAuthorityId:string;
  key:IntegrationMemorySigningKey;privateKey:string;
}
type Signable=IntegrationMemoryPrivateResponse|IntegrationMemoryPrivatePreflight|IntegrationMemorySourceUseProof|IntegrationMemoryAuthorizationStatus;
type Unsigned<T>=T extends {signature:string}?Omit<T,'signature'>:never;
const prefix='integration-memory-key:';
const decoders={
  'anyvia.integration.memory-source-response/2':decodeIntegrationMemoryPrivateResponse,
  'anyvia.integration.memory-source-preflight/2':decodeIntegrationMemoryPrivatePreflight,
  'anyvia.integration.memory-source-use-proof/2':decodeIntegrationMemorySourceUseProof,
  'anyvia.integration.memory-authorization-status/2':decodeIntegrationMemoryAuthorizationStatus,
};
/** Dedicated Source signatures in the original encrypted Vault. These are
 * neither Host credentials nor data/action grants. Native independently owns
 * its import/rotation/confirmation and assigns its own registration IDs. */
export class PersonalIntegrationMemorySigning {
  constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly actors:IntegrationActorAuthority,private readonly now:()=>number=Date.now){if(!vault.usesDatabase(db))throw new HostError('TENANT_MISMATCH');}
  assertOwnerRevocationTarget(spaceId:string,id:string,expectedRevision:number):void{
    const v=this.get(id);if(v.input.spaceId!==spaceId)throw new HostError('TENANT_MISMATCH');
    if(v.revision!==expectedRevision)throw new HostError('FENCE_STALE');
  }
  usesDatabase(db:Database.Database){return this.db===db;}
  authorityId(spaceId:string){identifier(spaceId);const status=this.vault.status();if(!status.nodeId)throw new HostError('AUTH_REVOKED');return'anyvia-personal:'+integrationDigest({nodeId:status.nodeId,spaceId}).slice(7);}
  private get(id:string):SourceKey {
    if(!/^[a-f0-9]{64}$/.test(id))throw new HostError('INVALID_REQUEST');
    const item=this.vault.readServiceObject<SourceKey>('integration',prefix+id),value=item?.value;
    if(!item||!value||value.format!=='anyvia.personal.integration-memory-key/1'||value.id!==id||value.revision!==item.revision||!['active','revoked'].includes(value.state)||value.inputDigest!==integrationDigest(value.input)||value.sourceAuthorityId!==this.authorityId(value.input.spaceId)||value.id!==integrationDigest({sourceAuthorityId:value.sourceAuthorityId,operationId:value.input.operationId}).slice(7)||value.key.kid!=='anyvia-source:'+value.id||value.key.notAfter!==value.input.notAfter||(value.state==='revoked')!==(value.key.revokedAt!==null))throw new HostError('RESTORE_QUARANTINED');
    this.vault.assertIntegrationMemoryMetadata(prefix+id,value.revision,value);
    const key=createPrivateKey(value.privateKey);if(key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==value.key.fingerprint||integrationKeyFingerprint(createPublicKey(value.key.publicKey))!==value.key.fingerprint)throw new HostError('RESTORE_QUARANTINED');
    return value;
  }
  private public(value:SourceKey){return{id:value.id,revision:value.revision,state:value.state,operationId:value.input.operationId,spaceId:value.input.spaceId,sourceAuthorityId:value.sourceAuthorityId,sourceNamespaces:[originalPersonalMemoryNamespace(this.vault.status().nodeId!,value.input.spaceId)],key:structuredClone(value.key)};}
  /** Public metadata only, including revoked keys for restart reconciliation. */
  async listForOwner(actor:IntegrationActor,spaceId:string,after:string|null){
    actor=structuredClone(actor);identifier(spaceId);if(actor.originalScopeGrantId||after!==null&&!/^[a-f0-9]{64}$/.test(after))throw new HostError('INVALID_REQUEST');await this.actors.assert(actor,false);
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);if(!this.vault.spaces().some(s=>s.id===spaceId))throw new HostError('AUTH_REVOKED');
      const rows=this.db.prepare("SELECT id FROM personal_objects WHERE kind='integration' AND id>=? AND id<? AND id>? ORDER BY id LIMIT 49").all(prefix,prefix+'z',prefix+(after??'')) as Array<{id:string}>;
      const selected=rows.slice(0,48),items=[];
      for(const row of selected){const value=this.get(row.id.slice(prefix.length));if(value.input.spaceId===spaceId)items.push({...this.public(value),operationId:value.input.operationId,spaceId:value.input.spaceId});}
      return{items,next:rows.length>48?selected.at(-1)!.id.slice(prefix.length):null};
    }).immediate(),this.now);
  }
  /** Internal Source service lookup of its actual original active key. This
   * exports public metadata only and grants no Native/data/action authority. */
  active(kid:string,sourceAuthorityId:string,expected:PersonalWriteBoundary){
    if(!/^anyvia-source:[a-f0-9]{64}$/.test(kid))throw new HostError('AUTH_REVOKED');
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(expected);const value=this.get(kid.slice('anyvia-source:'.length));
      if(wall<time||value.state!=='active'||value.sourceAuthorityId!==sourceAuthorityId||value.key.notBefore>time||value.key.notAfter<=time)throw new HostError('AUTH_REVOKED');
      return this.public(value);
    }).immediate(),this.now);
  }
  /** Internal synchronous historical lookup inside the Owner journal TX.
   * Never creates or activates a key; revoked creation facts stay revoked. */
  ownerCreationReceipt(actor:IntegrationActor,input:{operationId:string;spaceId:string;notAfter:number}){
    if(!this.db.inTransaction||actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!actor.scope.session)throw new HostError('AUTH_REVOKED');
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);assertIntegrationActorCurrent(this.actors,actor,false);
    const id=integrationDigest({sourceAuthorityId:this.authorityId(input.spaceId),operationId:input.operationId}).slice(7);
    if(!this.vault.readServiceObject('integration',prefix+id))return null;
    const value=this.get(id);
    if(value.inputDigest!==integrationDigest(input))throw new HostError('IDEMPOTENCY_CONFLICT');
    return this.public(value);
  }
  async create(actor:IntegrationActor,input:{operationId:string;spaceId:string;notAfter:number}){
    actor=structuredClone(actor);input=structuredClone(input);identifier(input.operationId);identifier(input.spaceId);
    if(actor.originalScopeGrantId||!Number.isSafeInteger(input.notAfter))throw new HostError('INVALID_REQUEST');
    await this.actors.assert(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      if(wall<time||actor.strongAuthAt>time||actor.strongAuthAt+300000<=time)throw new HostError('AUTH_REVOKED');
      const sourceAuthorityId=this.authorityId(input.spaceId),id=integrationDigest({sourceAuthorityId,operationId:input.operationId}).slice(7),old=this.vault.readServiceObject('integration',prefix+id);
      if(old){const value=this.get(id);if(value.inputDigest!==integrationDigest(input))throw new HostError('IDEMPOTENCY_CONFLICT');return this.public(value);}
      if(input.notAfter<=time||input.notAfter>time+366*86400000)throw new HostError('INVALID_REQUEST');
      // The real Personal space must exist before a source identity is made.
      if(!this.vault.spaces().some(space=>space.id===input.spaceId))throw new HostError('AUTH_REVOKED');
      const keys=generateKeyPairSync('ed25519'),value:SourceKey={format:'anyvia.personal.integration-memory-key/1',id,revision:1,state:'active',input,inputDigest:integrationDigest(input),sourceAuthorityId,key:{kid:'anyvia-source:'+id,publicKey:keys.publicKey.export({format:'pem',type:'spki'}).toString(),fingerprint:integrationKeyFingerprint(keys.publicKey),notBefore:time,notAfter:input.notAfter,revokedAt:null},privateKey:keys.privateKey.export({format:'pem',type:'pkcs8'}).toString()};
      this.vault.writeServiceObject('integration',prefix+id,1,value);this.vault.recordIntegrationMemoryMetadata(prefix+id,actor.ownerBoundary);return this.public(value);
    }).immediate(),this.now);
  }
  /** Internal original Source service only. Its caller has already checked
   * the actual request, Native policy, DataAccess and fresh Recovery head. */
  sign<T extends Signable>(id:string,input:Unsigned<T>,expected:PersonalWriteBoundary):T {
    const payload=structuredClone(input);
    if(!Object.hasOwn(decoders,payload.format)||Object.hasOwn(payload,'signature'))throw new HostError('INVALID_REQUEST');
    decoders[payload.format]({...payload,signature:'A'.repeat(86)});
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(expected);const value=this.get(id),authority='sourceAuthorityId'in payload?payload.sourceAuthorityId:payload.issuerAuthorityId;
      if(wall<time||value.state!=='active'||authority!==value.sourceAuthorityId||payload.kid!==value.key.kid||payload.contractVersion!==INTEGRATION_CONTRACT_VERSION||integrationVersionForSchema(payload.schemaDigest)!==INTEGRATION_CONTRACT_VERSION||value.key.notBefore>payload.issuedAt||payload.issuedAt>time+5000||payload.expiresAt<=time||payload.expiresAt>value.key.notAfter)throw new HostError('AUTH_REVOKED');
      const signature=sign(null,Buffer.from(canonicalHost(payload)),createPrivateKey(value.privateKey)).toString('base64url');
      return decoders[payload.format]({...payload,signature}) as T;
    }).immediate(),this.now);
  }
  async revoke(actor:IntegrationActor,id:string,expectedRevision:number){
    actor=structuredClone(actor);if(actor.originalScopeGrantId||!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw new HostError('INVALID_REQUEST');await this.actors.assert(actor,true);
    return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const value=this.get(id);
      if(wall<time||actor.strongAuthAt>time||actor.strongAuthAt+300000<=time)throw new HostError('AUTH_REVOKED');
      if(value.state==='revoked'&&value.revision===expectedRevision+1)return this.public(value);
      if(value.revision!==expectedRevision)throw new HostError('FENCE_STALE');
      value.revision++;value.state='revoked';value.key.revokedAt=time;
      this.vault.writeServiceObject('integration',prefix+id,value.revision,value);this.vault.recordIntegrationMemoryMetadata(prefix+id,actor.ownerBoundary);return this.public(value);
    }).immediate(),this.now);
  }
}
