import type Database from 'better-sqlite3';
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {canonicalHost,HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {INTEGRATION_CONTRACT_VERSION} from '@anyvia/contracts/integration';
import {integrationVersionForSchema} from '@anyvia/contracts/integration-history';
import {decodeIntegrationStrongRequest,decodeIntegrationStrongResponse,decodeIntegrationStrongAck,decodeIntegrationStrongPoll,decodeIntegrationStrongPage,type IntegrationStrongRequest,type IntegrationStrongResponse,type IntegrationStrongAck,type IntegrationStrongPoll,type IntegrationStrongPage} from '@anyvia/contracts/integration-strong-auth';
import {assertNativeStrongRequest} from './integration-strong-transport.js';
import type {IntegrationConnectionBinding} from '@anyvia/connector-api/integration';
import {migrateIntegrationStrongJournal} from './integration-strong-schema.js';

interface Row {id:string;binding_digest:string;connection_id:string;native_instance_id:string;native_challenge_id:string;request_digest:string;request_hash:string;expires_at:number;state:'pending'|'responded'|'acknowledged'|'expired'|'revoked';request_data:string|null;response_data:string|null;response_digest:string|null;ack_data:string|null;tombstone_digest:string|null}
const terminal=(state:Row['state'])=>['acknowledged','expired','revoked'].includes(state);
const id=(request:Pick<IntegrationStrongRequest,'connectionId'|'nativeChallengeId'>)=>integrationDigest([request.connectionId,request.nativeChallengeId]);
const bindingDigest=(binding:IntegrationConnectionBinding)=>integrationDigest(binding);
const margin=5000;
/** Encrypted, FULL-commit Strong-authentication metadata carrier in the ORIGINAL Host DB.
 * It grants no data permission and never records an ACK as engine use. */
export class IntegrationStrongJournal {
  constructor(private readonly db:Database.Database,private readonly key:Buffer,private readonly now:()=>number=Date.now){
    if(key.length!==32)throw new HostError('INVALID_REQUEST');db.pragma('synchronous=FULL');migrateIntegrationStrongJournal(db);
  }
  private seal(identity:string,value:unknown){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.key,iv);cipher.setAAD(Buffer.from('anyvia.host.strong/1:'+identity));const bytes=Buffer.concat([cipher.update(canonicalHost(value),'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64');}
  private open(identity:string,value:string):unknown{try{const bytes=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',this.key,bytes.subarray(0,12));cipher.setAAD(Buffer.from('anyvia.host.strong/1:'+identity));cipher.setAuthTag(bytes.subarray(12,28));return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8'));}catch{throw new HostError('RESTORE_QUARANTINED');}}
  private request(row:Row){if(!row.request_data||terminal(row.state))throw new HostError('AUTH_REVOKED');const request=decodeIntegrationStrongRequest(this.open(row.id,row.request_data));if(id(request)!==row.id||integrationDigest(request)!==row.request_digest||integrationDigest(request)!==row.request_hash||request.expiresAt!==row.expires_at)throw new HostError('RESTORE_QUARANTINED');return request;}
  private get(identity:string){return this.db.prepare('SELECT * FROM integration_strong_inbox WHERE id=?').get(identity) as Row|undefined;}
  cursor(binding:IntegrationConnectionBinding):IntegrationStrongPoll['cursor']{const row=this.db.prepare('SELECT * FROM integration_strong_cursors WHERE binding_digest=?').get(bindingDigest(binding)) as {stream_id:string;stream_epoch:string;sequence:string}|undefined;return row?{streamId:row.stream_id,streamEpoch:row.stream_epoch,sequence:row.sequence}:null;}
  /** The connector authenticates the page before this call. Every member and
   * the final cursor commit together; a conflict leaves the whole page pending. */
  page(binding:IntegrationConnectionBinding,poll:IntegrationStrongPoll,page:IntegrationStrongPage){
    decodeIntegrationStrongPoll(poll);decodeIntegrationStrongPage(page);
    if(page.instanceId!==binding.instanceId||page.instanceFingerprint!==binding.instanceFingerprint||page.contractVersion!==poll.contractVersion||page.schemaDigest!==poll.schemaDigest||page.entries.length>poll.limit)throw new HostError('TARGET_CHANGED');
    return this.db.transaction(()=>{
      const key=bindingDigest(binding),cursor=this.cursor(binding);
      if(canonicalHost(cursor)!==canonicalHost(poll.cursor)||page.connectionId!==binding.connectionId||page.connectionEpoch!==binding.connectionEpoch||page.pollId!==poll.pollId||page.nonce!==poll.nonce||page.from!==(cursor?.sequence??'0')||cursor&&(page.streamId!==cursor.streamId||page.streamEpoch!==cursor.streamEpoch))throw new HostError('FENCE_STALE');
      let sequence=BigInt(page.from);
      for(const entry of page.entries){
        if(BigInt(entry.sequence)!==++sequence)throw new HostError('FENCE_STALE');
        const identity=entry.kind==='request'?id(entry.request):id({connectionId:binding.connectionId,nativeChallengeId:entry.nativeChallengeId}),old=this.get(identity);
        if(entry.kind==='request'){
          const request=decodeIntegrationStrongRequest(entry.request),hash=integrationDigest(request);
          assertNativeStrongRequest(request,binding,poll.schemaDigest);
          if(old){if(old.binding_digest!==key||old.request_digest!==integrationDigest(request)||old.request_hash!=='tombstone'&&old.request_hash!==hash)throw new HostError('IDEMPOTENCY_CONFLICT');continue;}
          if((this.db.prepare("SELECT count(*) n FROM integration_strong_inbox WHERE state IN('pending','responded')").get() as {n:number}).n>=128)throw new HostError('CAPACITY_EXHAUSTED');
          const expired=request.expiresAt<=this.now()+margin;
          this.db.prepare('INSERT INTO integration_strong_inbox VALUES(?,?,?,?,?,?,?,?,?,?,NULL,NULL,NULL,NULL)').run(identity,key,binding.connectionId,binding.instanceId,request.nativeChallengeId,integrationDigest(request),hash,request.expiresAt,expired?'expired':'pending',expired?null:this.seal(identity,request));
        }else{
          // Retain even a tombstone that arrived before its body. No future
          // page may hydrate it or give that business ID execution eligibility.
          if(old){if(old.binding_digest!==key||old.request_digest!==entry.requestDigest)throw new HostError('IDEMPOTENCY_CONFLICT');this.db.prepare("UPDATE integration_strong_inbox SET state=CASE WHEN state='revoked' THEN state ELSE ? END,request_data=NULL,response_data=NULL,tombstone_digest=CASE WHEN state='revoked' THEN tombstone_digest ELSE ? END WHERE id=?").run(entry.reason,integrationDigest({page:integrationDigest(page),entry}),identity);}
          else this.db.prepare('INSERT INTO integration_strong_inbox VALUES(?,?,?,?,?,?,?,?,?,NULL,NULL,NULL,NULL,?)').run(identity,key,binding.connectionId,binding.instanceId,entry.nativeChallengeId,entry.requestDigest,'tombstone',0,entry.reason,integrationDigest({page:integrationDigest(page),entry}));
        }
      }
      if(sequence!==BigInt(page.through)||page.more&&!page.entries.length)throw new HostError('FENCE_STALE');
      this.db.prepare('INSERT INTO integration_strong_cursors VALUES(?,?,?,?) ON CONFLICT(binding_digest) DO UPDATE SET stream_id=excluded.stream_id,stream_epoch=excluded.stream_epoch,sequence=excluded.sequence').run(key,page.streamId,page.streamEpoch,page.through);
    }).immediate();
  }
  pending(binding:IntegrationConnectionBinding){this.expire();return(this.db.prepare("SELECT * FROM integration_strong_inbox WHERE binding_digest=? AND state IN('pending','responded') ORDER BY rowid LIMIT 8").all(bindingDigest(binding)) as Row[]).map(row=>this.request(row));}
  assertCurrent(request:IntegrationStrongRequest,response?:IntegrationStrongResponse){const row=this.get(id(request));if(!row||integrationDigest(this.request(row))!==integrationDigest(request)||row.expires_at<=this.now()+margin||response&&(response.expiresAt<=this.now()+margin||row.response_digest!==integrationDigest(response)||!row.response_data||integrationDigest(this.open(row.id,row.response_data))!==row.response_digest))throw new HostError('AUTH_REVOKED');}
  ready(request:IntegrationStrongRequest,response:IntegrationStrongResponse){
    decodeIntegrationStrongResponse(response);
    if(response.requestDigest!==integrationDigest(request))throw new HostError('RECEIPT_CONFLICT');
    for(const field of ['contractVersion','schemaDigest','connectionId','connectionEpoch','nativeChallengeId','nativeChallengeNonce','nativeBootId','operationId','payloadDigest'] as const)if(response[field]!==request[field])throw new HostError('RECEIPT_CONFLICT');
    return this.db.transaction(()=>{const row=this.get(id(request));if(!row||integrationDigest(this.request(row))!==integrationDigest(request)||request.expiresAt<=this.now()+margin||response.expiresAt<=this.now()+margin)throw new HostError('AUTH_REVOKED');const digest=integrationDigest(response);if(row.response_digest&&row.response_digest!==digest)throw new HostError('RECEIPT_CONFLICT');this.db.prepare("UPDATE integration_strong_inbox SET state='responded',response_data=?,response_digest=? WHERE id=?").run(this.seal(row.id,response),digest,row.id);}).immediate();
  }
  acknowledge(request:IntegrationStrongRequest,response:IntegrationStrongResponse,ack:IntegrationStrongAck){
    decodeIntegrationStrongAck(ack);const digest=integrationDigest(response);
    if(ack.instanceId!==request.ownerMapping.native.instanceId||ack.instanceFingerprint!==request.ownerMapping.native.fingerprint||ack.nativeChallengeId!==request.nativeChallengeId||ack.requestDigest!==integrationDigest(request)||ack.responseDigest!==digest||ack.connectionId!==request.connectionId||ack.connectionEpoch!==request.connectionEpoch)throw new HostError('RECEIPT_CONFLICT');
    this.db.transaction(()=>{const row=this.get(id(request));if(!row||row.request_hash!==integrationDigest(request)||row.response_digest!==digest)throw new HostError('RECEIPT_CONFLICT');if(row.ack_data){if(canonicalHost(this.open(row.id,row.ack_data))!==canonicalHost(ack))throw new HostError('RECEIPT_CONFLICT');return;}this.db.prepare("UPDATE integration_strong_inbox SET state=CASE WHEN state IN('revoked','expired') THEN state ELSE 'acknowledged' END,request_data=NULL,response_data=NULL,ack_data=? WHERE id=?").run(this.seal(row.id,ack),row.id);}).immediate();
  }
  expire(){this.db.transaction(()=>{for(const row of this.db.prepare("SELECT * FROM integration_strong_inbox WHERE state IN('pending','responded')").all() as Row[]){
    if(!row.request_data)throw new HostError('RESTORE_QUARANTINED');
    const retained=this.open(row.id,row.request_data) as {contractVersion?:unknown;schemaDigest?:unknown};
    if(integrationDigest(retained)!==row.request_hash)throw new HostError('RESTORE_QUARANTINED');
    // Cached grants from another contract are never current admission. Purge
    // private bytes without interpreting them as this version, retaining the
    // business identity/digests and Native's independent unknown operation.
    const unsupported=retained.contractVersion!==INTEGRATION_CONTRACT_VERSION||typeof retained.schemaDigest!=='string'||integrationVersionForSchema(retained.schemaDigest)!==INTEGRATION_CONTRACT_VERSION;
    let expires=row.expires_at;
    if(!unsupported&&row.response_data){const response=decodeIntegrationStrongResponse(this.open(row.id,row.response_data));if(integrationDigest(response)!==row.response_digest)throw new HostError('RESTORE_QUARANTINED');expires=Math.min(expires,response.expiresAt);}
    if(unsupported||expires<=this.now()+margin)this.db.prepare("UPDATE integration_strong_inbox SET state='expired',request_data=NULL,response_data=NULL WHERE id=?").run(row.id);
  }}).immediate();}
}
