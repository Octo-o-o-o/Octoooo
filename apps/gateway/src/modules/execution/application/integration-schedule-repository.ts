import { HostError } from '@anyvia/contracts/host';
import type { ExecutionDatabase, TxScope, StoredEntity, Write } from '../ports/database.js';
import type { PayloadEncryption } from '../ports/security.js';
import { ExecutionUnit, member } from '../domain/transaction.js';
import type { ScheduleRepository, ScheduleRegistry, ScheduleRecord } from './integration-schedules.js';
/** SQLite and PG use the same existing encrypted vault store and CAS port. This
 * registry stores scheduling state, never independently grantable permission. */
export class ExecutionScheduleRepository implements ScheduleRepository {
  constructor(private readonly database: ExecutionDatabase, private readonly encryption: PayloadEncryption, private readonly digest: (value: unknown) => string, private readonly context: () => TxScope) {}
  async transaction<T>(action: (registry: ScheduleRegistry) => T): Promise<T> {
    const scope = this.context(), id = 'integration-schedules:' + this.digest(scope.actor).slice(7), vault = `private:${scope.actor}`;
    return this.database.transact(scope, { reads: [{ name: 'tenant', table: 'tenants', where: { id: scope.tenant } }, { name: 'member', table: 'memberships', where: { id: scope.actor } }, ...(scope.device ? [{ name: 'device', table: 'devices' as const, where: { id: scope.device } }] : []), { name: 'vault', table: 'vaults', where: { id: vault } }, { name: 'registry', table: 'vault_objects', where: { id } }, { name: 'schedules', table: 'vault_objects', idsFrom: { read: 'registry', field: 'object_ids' } }], apply: (rows, time) => {
      const unit = new ExecutionUnit(rows, scope, time); member(unit, true); if (unit.one('vault').locked !== false) throw new HostError('AUTH_REVOKED');
      const metadata = rows.get('registry')![0], state: ScheduleRegistry = { revision: String(metadata?.schedule_revision ?? '0'), schedules: {} };
      const previous = new Map<string, { row: StoredEntity; digest: string }>();
      for (const row of rows.get('schedules')!) {
        if (row.vault_id !== vault || typeof row.payload !== 'string') throw new HostError('RESTORE_QUARANTINED');
        const record = this.encryption.open({ tenant: scope.tenant, owner: scope.actor, vault, object: row.id, revision: row.revision }, row.payload) as ScheduleRecord;
        previous.set(record.definition.scheduleId, { row, digest: this.digest(record) });
        const version=(record as {schemaVersion?:number}).schemaVersion??1;
        if(![1,2,3,4].includes(version))throw new HostError('PROTOCOL_INCOMPATIBLE');
        if(version===1){
          record.eventWatermark=record.definition.trigger.kind==='event'?record.definition.trigger.effectiveWatermark:'0';
          for(const event of Object.values(record.pendingEvents))if(BigInt(event.sequence)>BigInt(record.eventWatermark))record.eventWatermark=event.sequence;
          if(record.transfer){record.transfer.state='reconciling';record.transfer.reason='old_candidate_transfer_requires_original_fence_evidence';record.transfer.steps={};record.transfer.sourceBoundary=null;record.transfer.fence=null;}
        }
        if(version<3)record.transferHistory={};
        if(version<4){
          record.schemaVersion=4;
          record.definition.template.trustedTemplateId??=null;
          if(record.definition.trigger.kind==='event'&&!record.definition.template.trustedTemplateId){record.state='disabled';record.sourceHealthy=false;record.pendingEvents={};}
          for(const occurrence of Object.values(record.occurrences))if(!Object.hasOwn(occurrence,'cause')){
            // Never invent source evidence or a replay authorization for old
            // pending events. In-flight identities remain query-only.
            occurrence.cause=!occurrence.eventKey&&!occurrence.replayIntentId?{kind:'time'}:null;
            if(!occurrence.cause&&occurrence.state==='pending'){occurrence.state='skipped';occurrence.reason='migration_source_cause_unverified';}
          }
        }
        state.schedules[record.definition.scheduleId] = record;
      }
      const result = action(state); if (result instanceof Promise) throw new HostError('INVALID_REQUEST');
      const writes: Write[] = [], objectIds: string[] = [];
      if (Object.keys(state.schedules).length > 4096 || [...previous.keys()].some(key => !state.schedules[key])) throw new HostError('CAPACITY_EXHAUSTED');
      for (const [key, record] of Object.entries(state.schedules)) {
        const old = previous.get(key), object = old?.row.id ?? 'integration-schedule:' + this.digest([scope.actor, key]).slice(7); objectIds.push(object);
        if (old?.digest === this.digest(record)) continue;
        const revision = String(BigInt(old?.row.revision ?? '0') + 1n);
        writes.push({ table: 'vault_objects', expectedRevision: old?.row.revision ?? null, value: { id: object, revision, vault_id: vault, object_id: object, payload: this.encryption.seal({ tenant: scope.tenant, owner: scope.actor, vault, object, revision }, record) } });
      }
      if (writes.length || !metadata) writes.push({ table: 'vault_objects', expectedRevision: metadata?.revision ?? null, value: { id, revision: String(BigInt(metadata?.revision ?? '0') + 1n), vault_id: vault, object_id: id, object_ids: objectIds.sort(), schedule_revision: state.revision,schedule_schema_version:4, payload: null } });
      return { result, writes };
    } });
  }
}
