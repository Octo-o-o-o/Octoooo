import { HostError } from '@anyvia/contracts/host';
import { decodeIntegrationEvent, decodeIntegrationSnapshot, type IntegrationEvent, type IntegrationEntity, type IntegrationSnapshot,type MemoryNamespace } from '@anyvia/contracts/integration';
import type { ExecutionDatabase, TxScope, StoredEntity } from '../ports/database.js';
import type { PayloadEncryption } from '../ports/security.js';
import { ExecutionUnit, member } from '../domain/transaction.js';
export interface IntegrationReplica {
  streamId: string | null; epoch: string; sequence: string; deletionEpoch: string; permissionStamp: string;
  entities: Record<string, IntegrationEntity>; tombstones: Record<string, { revision: string; deletionEpoch: string }>;
  recent: Record<string, string>; history: IntegrationEvent[]; staging: { id: string; streamId: string; pages: number; watermark: string; epoch: string; deletionEpoch: string; permissionEpoch: string; digest: string; items: Record<string, IntegrationEvent[]> } | null;
}
/** Authorization remains the original Personal authority. A stamp only detects change; it never grants access. */
export interface ReplicaPermission { assertCurrent(scope: TxScope, connectionId: string): string }
export class IntegrationReplication {
  constructor(private readonly db: ExecutionDatabase, private readonly encryption: PayloadEncryption, private readonly digest: (value: unknown) => string, private readonly permission: ReplicaPermission) {}
  private key(connectionId: string) { return 'integration-replica:' + this.digest(connectionId).slice(7); }
  private entityKey(type:string,id:string,namespace:MemoryNamespace|null=null){if(type==='memory'){if(!namespace)throw new HostError('INVALID_REQUEST');return'memory:'+this.digest(namespace).slice(7)+':'+id;}return type+':'+id;}
  private memoryInvalidation(event:IntegrationEvent){const entity=event.payload.entity;return Boolean(entity&&((entity.entityType==='tombstone'||entity.entityType==='permission')&&entity.objectType==='memory'||entity.entityType==='memory'&&['forgotten','revoked'].includes(entity.state)));}
  private async update<T>(scope: TxScope, connectionId: string, action: (state: IntegrationReplica) => T, readOnly = false): Promise<T> {
    const stamp = this.permission.assertCurrent(scope, connectionId), id = this.key(connectionId), vault = `private:${scope.actor}`;
    return this.db.transact(scope, { readOnly, reads: [{ name: 'tenant', table: 'tenants', where: { id: scope.tenant } }, { name: 'member', table: 'memberships', where: { id: scope.actor } }, ...(scope.device ? [{ name: 'device', table: 'devices' as const, where: { id: scope.device } }] : []), { name: 'vault', table: 'vaults', where: { id: vault } }, { name: 'replica', table: 'vault_objects', where: { id } }], apply: (rows, time) => {
      const unit = new ExecutionUnit(rows, scope, time); member(unit); const v = unit.one('vault'); if (v.locked !== false || v.owner_id !== scope.actor || this.permission.assertCurrent(scope, connectionId) !== stamp) throw new HostError('AUTH_REVOKED');
      const old = rows.get('replica')![0];
      const state = old ? this.encryption.open({ tenant: scope.tenant, owner: scope.actor, vault, object: id, revision: old.revision }, String(old.payload)) as IntegrationReplica : { streamId: null, epoch: '0', sequence: '0', deletionEpoch: '0', permissionStamp: stamp, entities: {}, tombstones: {}, recent: {}, history: [], staging: null };
      if (state.permissionStamp !== stamp) throw new HostError('AUTH_REVOKED');
      const result = action(state);
      if (readOnly) return { result, writes: [] };
      if (Object.keys(state.entities).length > 4096 || Object.keys(state.tombstones).length > 100000) throw new HostError('CAPACITY_EXHAUSTED');
      const revision = old ? String(BigInt(old.revision) + 1n) : '1';
      const value: StoredEntity = { id, revision, vault_id: vault, object_id: id, payload: this.encryption.seal({ tenant: scope.tenant, owner: scope.actor, vault, object: id, revision }, state) };
      return { result, writes: [{ table: 'vault_objects', expectedRevision: old?.revision ?? null, value }] };
    } });
  }
  private apply(state: IntegrationReplica, event: IntegrationEvent): void {
    const payload=event.payload,record=payload.entity?.entityType==='memory'?payload.entity:null;
    if(record&&record.id!==record.record.recordId)throw new HostError('RECEIPT_CONFLICT');
    const key = this.entityKey(event.entityType,event.entityId,record?.record.namespace??null);
    if (this.digest(payload) !== event.payloadDigest) throw new HostError('IDEMPOTENCY_CONFLICT');
    if (payload.entity && (payload.entity.id !== event.entityId || payload.entity.entityType !== event.entityType || payload.entity.revision !== event.entityRevision)) throw new HostError('RECEIPT_CONFLICT');
    if (BigInt(event.deletionEpoch) > BigInt(state.deletionEpoch)) state.deletionEpoch = event.deletionEpoch;
    if (payload.tombstone || event.entityType === 'permission' || event.entityType === 'tombstone'||this.memoryInvalidation(event)) {
      const entity = payload.entity;
      const target = entity && (entity.entityType === 'tombstone' || entity.entityType === 'permission') ? this.entityKey(entity.objectType,entity.objectId,entity.namespace) : key;
      const prior = state.tombstones[target];
      if (!prior || BigInt(event.entityRevision) > BigInt(prior.revision)) state.tombstones[target] = { revision: event.entityRevision, deletionEpoch: event.deletionEpoch };
      delete state.entities[target];
      if(this.memoryInvalidation(event)){
        const namespace=record?.record.namespace??(entity&&(entity.entityType==='tombstone'||entity.entityType==='permission')?entity.namespace:null);if(!namespace)throw new HostError('INVALID_REQUEST');const digest=this.digest(namespace);
        // This is a disposable projection, never the native history authority.
        // Without complete derivative lineage, clear uncertain summaries and
        // artifacts and require an authorized complete snapshot. Other Memory
        // namespaces keep their distinct identities, including colliding IDs.
        for(const [id,value]of Object.entries(state.entities))if(value.entityType!=='memory')delete state.entities[id];
        state.history=state.history.filter(item=>item.payload.entity?.entityType==='memory'&&this.digest(item.payload.entity.record.namespace)!==digest);
        state.staging=null;
      }
      return;
    }
    // A deleted identity cannot be revived by a late event or old snapshot. Explicit recreation uses a new native identity.
    if (state.tombstones[key]) return;
    const previous = state.entities[key];
    if (previous && BigInt(previous.revision) > BigInt(event.entityRevision)) return;
    if (previous?.revision === event.entityRevision && payload.entity && this.digest(previous) !== this.digest(payload.entity)) throw new HostError('RECEIPT_CONFLICT');
    if (payload.entity) state.entities[key] = payload.entity;
  }
  async ingest(scope: TxScope, connectionId: string, events: IntegrationEvent[]): Promise<{ durableThrough: string; snapshotRequired: boolean }> {
    if (!events.length || events.length > 100) throw new HostError('INVALID_REQUEST'); events.forEach(decodeIntegrationEvent);
    return this.update(scope, connectionId, state => {
      for (const event of events) {
        if (event.connectionId !== connectionId || event.tenantId !== scope.tenant) throw new HostError('TENANT_MISMATCH');
        if (state.streamId !== null && (state.streamId !== event.streamId || state.epoch !== event.streamEpoch)) throw new HostError('CURSOR_EXPIRED');
        const previousDigest = state.recent[event.eventId], digest = this.digest(event);
        if (previousDigest) { if (previousDigest !== digest) throw new HostError('RECEIPT_CONFLICT'); continue; }
        if (BigInt(event.sequence) <= BigInt(state.sequence)) continue;
        if (BigInt(event.sequence) !== BigInt(state.sequence) + 1n) throw new HostError('CURSOR_EXPIRED');
        state.streamId = event.streamId; state.epoch = event.streamEpoch;
        this.apply(state, event); state.sequence = event.sequence; state.recent[event.eventId] = digest;
        state.history.push(event); if (state.history.length > 1000) state.history.shift();
        if (Object.keys(state.recent).length > 4096) delete state.recent[Object.keys(state.recent)[0]!];
      }
      return { durableThrough: state.sequence, snapshotRequired: events.some(e=>this.memoryInvalidation(e)) };
    });
  }
  async snapshotPage(scope: TxScope, connectionId: string, input: IntegrationSnapshot): Promise<{ complete: boolean; watermark: string }> {
    const page = decodeIntegrationSnapshot(input);
    if (page.connectionId !== connectionId || page.tenantId !== scope.tenant || page.page >= page.pages || page.pages > 1000 || page.items.some(e => e.connectionId !== connectionId || e.tenantId !== scope.tenant || e.streamId !== page.streamId || e.streamEpoch !== page.streamEpoch || BigInt(e.sequence) > BigInt(page.watermark))) throw new HostError('INVALID_REQUEST');
    return this.update(scope, connectionId, state => {
      if (BigInt(page.deletionEpoch) < BigInt(state.deletionEpoch) || state.streamId === page.streamId && state.epoch === page.streamEpoch && BigInt(page.watermark) < BigInt(state.sequence)) throw new HostError('CURSOR_EXPIRED');
      if (!state.staging) {
        if (page.page !== 0) throw new HostError('CURSOR_EXPIRED');
        state.staging = { id: page.snapshotId, streamId: page.streamId, pages: page.pages, watermark: page.watermark, epoch: page.streamEpoch, deletionEpoch: page.deletionEpoch, permissionEpoch: page.permissionEpoch, digest: page.digest, items: {} };
      }
      const s = state.staging;
      if (s.id !== page.snapshotId || s.streamId !== page.streamId || s.pages !== page.pages || s.watermark !== page.watermark || s.epoch !== page.streamEpoch || s.permissionEpoch !== page.permissionEpoch || s.deletionEpoch !== page.deletionEpoch || s.digest !== page.digest) throw new HostError('CURSOR_EXPIRED');
      const old = s.items[String(page.page)]; if (old && this.digest(old) !== this.digest(page.items)) throw new HostError('RECEIPT_CONFLICT');
      s.items[String(page.page)] = page.items;
      if (Object.keys(s.items).length !== s.pages) return { complete: false, watermark: state.sequence };
      const items = Array.from({ length: s.pages }, (_, n) => s.items[String(n)]!).flat();
      if (this.digest(items) !== s.digest) throw new HostError('RECEIPT_CONFLICT');
      const replacement: IntegrationReplica = { ...state, entities: {}, recent: {}, history: [], deletionEpoch: s.deletionEpoch, streamId: page.streamId, epoch: page.streamEpoch, sequence: page.watermark, staging: null };
      for (const event of items) { decodeIntegrationEvent(event); this.apply(replacement, event); }
      Object.assign(state, replacement); return { complete: true, watermark: page.watermark };
    });
  }
  view(scope: TxScope, connectionId: string): Promise<IntegrationReplica> { return this.update(scope, connectionId, state => structuredClone(state), true); }
}
