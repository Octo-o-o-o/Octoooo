import type Database from 'better-sqlite3';
import {canonicalHost,HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalRecoverySource,PersonalRecoverySourceTarget,PreparedPersonalRecoverySource} from '../../modules/personal/ports/recovery-source.js';
import {readPersonalIntegrationMetadata,type PersonalRecoveryMetadataEvent} from './personal-recovery-metadata.js';
import {assertOriginalMemoryUseIntegrity,type OriginalMemoryAccountingVault} from './personal-integration-memory-use-integrity.js';

interface SourceNode {node_id:string;owner_id:string;authority_epoch:number;vault_generation:number;restriction_sequence:number;restore_quarantined:number}
interface Restriction {sequence:number;kind:string;object_id:string;authority_epoch:number;created_at:number}
interface Outbox {id:string;source_kind:'binding'|'restriction'|'metadata';source_sequence:number;tenant_id:string;installation_id:string;authority_fingerprint:string;value_json:string;payload_digest:string;state:'prepared'|'confirmed';anchor_sequence:string|null;anchor_digest:string|null}

/** The only inputs are the original Personal database and operator-approved
 * Recovery binding. Stored metadata is an outbox, never permission authority. */
export class SqlitePersonalRecoverySource implements PersonalRecoverySource {
  constructor(private readonly db:Database.Database,private readonly vault?:OriginalMemoryAccountingVault){}
  private original(){
    const versions=this.db.prepare('SELECT version FROM personal_recovery_source_versions ORDER BY version').all() as Array<{version:number}>;
    if(versions.length!==16||versions.some((row,index)=>row.version!==index+1))throw new HostError('RESTORE_QUARANTINED');
    assertOriginalMemoryUseIntegrity(this.db,this.vault);
    const node=this.db.prepare('SELECT node_id,owner_id,authority_epoch,vault_generation,restriction_sequence,restore_quarantined FROM personal_vault WHERE singleton=1').get() as SourceNode|undefined;
    if(!node||node.restore_quarantined!==0||![node.authority_epoch,node.vault_generation,node.restriction_sequence].every(value=>Number.isSafeInteger(value)&&value>=0))throw new HostError('RESTORE_QUARANTINED');
    const restrictions=this.db.prepare('SELECT sequence,kind,object_id,authority_epoch,created_at FROM personal_restrictions ORDER BY sequence').all() as Restriction[],events=this.db.prepare('SELECT sequence,node_id FROM personal_recovery_source_events ORDER BY sequence').all() as Array<{sequence:number;node_id:string}>;
    if((restrictions.at(-1)?.sequence??0)!==node.restriction_sequence||restrictions.length!==events.length||restrictions.some((row,index)=>row.sequence!==events[index]!.sequence||events[index]!.node_id!==node.node_id))throw new HostError('RESTORE_QUARANTINED');
    const metadata=readPersonalIntegrationMetadata(this.db,node.node_id);
    return{node,restrictions,metadata,guard:integrationDigest({node,restrictions,metadata})};
  }
  private value(node:SourceNode,restriction?:Restriction):unknown{
    return restriction?{format:'anyvia.personal.recovery-source/1',kind:'personal_source_restriction',sourceNodeId:node.node_id,restrictionSequence:String(restriction.sequence),authorityEpoch:String(restriction.authority_epoch),restrictionKind:restriction.kind,objectDigest:integrationDigest(['original-personal-object',node.node_id,restriction.object_id]),restrictionDigest:integrationDigest(restriction)}:{format:'anyvia.personal.recovery-source/1',kind:'personal_source_binding',sourceNodeId:node.node_id,ownerDigest:integrationDigest(['original-personal-owner',node.node_id,node.owner_id])};
  }
  private metadataValue(event:PersonalRecoveryMetadataEvent):unknown {
    return{format:'anyvia.personal.recovery-source/1',kind:'personal_source_metadata',sourceNodeId:event.node_id,metadataSequence:String(event.sequence),objectDigest:integrationDigest(['original-personal-object',event.node_id,event.object_id]),objectRevision:String(event.object_revision),valueDigest:event.value_digest,eventDigest:integrationDigest(event)};
  }
  private expected(original:ReturnType<SqlitePersonalRecoverySource['original']>){
    return[
      {id:'personal-source-binding',kind:'binding',sequence:0,value:this.value(original.node)},
      ...original.restrictions.map(restriction=>({id:'personal-source-restriction:'+restriction.sequence,kind:'restriction',sequence:restriction.sequence,value:this.value(original.node,restriction)})),
      ...original.metadata.map(event=>({id:'personal-source-metadata:'+event.sequence,kind:'metadata',sequence:event.sequence,value:this.metadataValue(event)})),
    ];
  }
  private rows(){return this.db.prepare("SELECT * FROM personal_recovery_source_outbox ORDER BY CASE source_kind WHEN 'binding' THEN 0 WHEN 'restriction' THEN 1 ELSE 2 END,source_sequence").all() as Outbox[];}
  private assertRows(original:ReturnType<SqlitePersonalRecoverySource['original']>,rows:Outbox[]){
    const expected=new Map(this.expected(original).map(record=>[record.id,record]));
    for(const row of rows){
      const record=expected.get(row.id);
      if(!record||record.kind!==row.source_kind||record.sequence!==row.source_sequence||row.value_json!==canonicalHost(record.value)||row.payload_digest!==integrationDigest(record.value))throw new HostError('RESTORE_QUARANTINED');
    }
  }
  prepare(target:PersonalRecoverySourceTarget):PreparedPersonalRecoverySource{
    if(!target.tenantId||!target.installationId||!/^sha256:[a-f0-9]{64}$/.test(target.authorityFingerprint))throw new HostError('AUTH_REVOKED');
    return this.db.transaction(()=>{
      const original=this.original(),rows=this.rows();this.assertRows(original,rows);
      if(rows.some(row=>row.tenant_id!==target.tenantId||row.installation_id!==target.installationId||row.authority_fingerprint!==target.authorityFingerprint))throw new HostError('RESTORE_QUARANTINED');
      for(const record of this.expected(original)){
        if(rows.some(row=>row.id===record.id))continue;
        this.db.prepare("INSERT INTO personal_recovery_source_outbox VALUES(?,?,?,?,?,?,?,?,'prepared',NULL,NULL)").run(record.id,record.kind,record.sequence,target.tenantId,target.installationId,target.authorityFingerprint,canonicalHost(record.value),integrationDigest(record.value));
      }
      return{guard:original.guard,records:this.rows().map(row=>({id:row.id,value:JSON.parse(row.value_json) as unknown,confirmed:row.state==='confirmed'}))};
    }).immediate();
  }
  assertPrepared(id:string,value:unknown):void{
    const original=this.original(),rows=this.rows();this.assertRows(original,rows);const row=rows.find(row=>row.id===id);
    if(!row||row.payload_digest!==integrationDigest(value)||row.value_json!==canonicalHost(value))throw new HostError('AUTH_REVOKED');
  }
  confirm(id:string,value:unknown,receipt:{sequence:string;digest:string}):void{
    if(!/^(0|[1-9][0-9]{0,18})$/.test(receipt.sequence)||!/^sha256:[a-f0-9]{64}$/.test(receipt.digest))throw new HostError('RESTORE_QUARANTINED');
    this.db.transaction(()=>{this.assertPrepared(id,value);this.db.prepare("UPDATE personal_recovery_source_outbox SET state='confirmed',anchor_sequence=?,anchor_digest=? WHERE id=? AND state='prepared'").run(receipt.sequence,receipt.digest,id);}).immediate();
  }
  assertGuard(guard:string):void{if(this.original().guard!==guard)throw new HostError('FENCE_STALE');}
  assertRemote(records:Array<{id:string;value:unknown}>,complete:boolean):void{
    const original=this.original(),rows=this.rows();this.assertRows(original,rows);
    for(const record of records){const kind=(record.value as {kind?:unknown})?.kind;if(typeof kind==='string'&&kind.startsWith('personal_source_'))this.assertPrepared(record.id,record.value);}
    if(complete)for(const row of rows)if(!records.some(record=>record.id===row.id&&integrationDigest(record.value)===row.payload_digest))throw new HostError('RESTORE_QUARANTINED');
  }
}
