import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {capturePersonalIntegrationMetadata,assertPersonalIntegrationMetadata} from './personal-recovery-metadata.js';
import type {OriginalMemoryUseRecord} from './personal-integration-memory-use-types.js';
export interface MemoryUseErasureVault {
  usesDatabase(db:Database.Database):boolean;
  readServiceObject<T>(kind:'integration',id:string):{revision:number;value:T}|null;
  writeServiceObject(kind:'integration',id:string,revision:number,value:unknown):void;
}
/** Called only inside the original record/case/attachment erasure transaction.
 * Revoke every dependent use and purge cached proof bodies while retaining
 * minimal operation/digest/accounting receipts for unknown reconciliation. */
export function eraseIntegrationMemoryUseContext(db:Database.Database,vault:MemoryUseErasureVault,contextId:string,time:number):void {
  if(!db.inTransaction||!vault.usesDatabase(db))throw new HostError('AUTH_REVOKED');
  const rows=db.prepare('SELECT u.* FROM personal_integration_memory_uses u JOIN personal_integration_memory_contexts c ON c.use_id=u.id WHERE c.context_id=? ORDER BY u.id').all(contextId) as Array<{id:string;object_id:string;revision:number;request_digest:string}>;
  for(const row of rows){
    const item=vault.readServiceObject<OriginalMemoryUseRecord>('integration',row.object_id),value=item?.value;
    if(!item||!value||row.object_id!=='integration-memory-use:'+row.id||value.id!==row.id||value.revision!==row.revision||item.revision!==row.revision||value.requestDigest!==row.request_digest||value.inputDigest!==integrationDigest(value.input)||!value.input.contextIds.includes(contextId))throw new HostError('RESTORE_QUARANTINED');
    assertPersonalIntegrationMetadata(db,row.object_id,row.revision,value);
    if(value.state==='revoked'){if(value.response!==null)throw new HostError('RESTORE_QUARANTINED');continue;}
    value.state='revoked';value.response=null;if(value.privateRequest!==undefined)value.privateRequest=null;
    for(const status of value.privateStatuses??[]){status.state='revoked';status.request=null;status.response=null;}
    value.revision++;
    if(db.prepare('UPDATE personal_integration_memory_uses SET revision=? WHERE id=? AND revision=?').run(value.revision,row.id,row.revision).changes!==1)throw new HostError('FENCE_STALE');
    vault.writeServiceObject('integration',row.object_id,value.revision,value);
    capturePersonalIntegrationMetadata(db,row.object_id,value.revision,value,time);
    db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('integration.memory.use_redacted',?,?,?)").run(row.id,value.revision,time);
  }
}
