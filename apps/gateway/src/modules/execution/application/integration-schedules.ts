import { HostError } from '@anyvia/contracts/host';
import type { IntegrationSchedule, IntegrationScheduleFence,IntegrationOccurrenceCause } from '@anyvia/contracts/integration';
import { cronCandidates, parseCron5, validateTimezone } from '../domain/integration-cron.js';
export type ScheduleObservedState='accepted'|'running'|'waiting_input'|'waiting_approval'|'paused'|'succeeded'|'failed'|'expired'|'unknown';
export interface ScheduleProgressObservation {eventId:string;ledgerRevision:string;state:ScheduleObservedState;nativeRunId:string|null}
export interface ScheduleProgressQuery {operationId:string;sequence:number;state:'handoff'|'confirmed'|'expired_unattempted';preparedAt:number;confirmedAt:number|null;cursor:string|null;nextCursor:string|null;receiptDigest:string|null;observation:ScheduleProgressObservation|null;localEnd?:{reason:'deadline_expired';observedAt:number;commandDigest:string;dispatchRevision:number}}
export interface ScheduledOccurrence { id: string; scheduleId: string; authorityEpoch: string; scheduleRevision: string; scheduledAt: number; dueAt: number; expiresAt: number; localSlot: string; state: 'pending' | 'handoff' | ScheduleObservedState | 'missed' | 'skipped' | 'expired'; operationId: string; reason: string; replayIntentId: string | null; eventKey: string | null;cause:IntegrationOccurrenceCause|null;progressQuery?:ScheduleProgressQuery }
export type ScheduleTransferPhase='prepare'|'fence'|'commit'|'activate';
export interface ScheduleSourceBoundary { scheduledThrough:number;eventWatermark:string;sourceRevision:string }
export interface ScheduleTransfer { transferId: string; from: 'anyvia' | 'octodesk'; to: 'anyvia' | 'octodesk'; epoch: string; state: 'draining'|'prepared' | 'fenced' | 'reconciling' | 'committed' | 'active'; watermark: string | null; fenceReceiptDigest: string | null; registryReceiptDigest: string | null; sourceBoundary:ScheduleSourceBoundary|null;fence:IntegrationScheduleFence|null;steps:Partial<Record<ScheduleTransferPhase,{operationId:string;state:'handoff'|'confirmed';result:unknown}>>;reason:string }
export interface ScheduleRecord { schemaVersion:4;definition: IntegrationSchedule; scanAt: number; eventWatermark:string;state: 'active' | 'disabled' | 'deleted' | 'fenced'; occurrences: Record<string, ScheduledOccurrence>; wallSlots: Record<string, boolean>; eventKeys: Record<string, boolean>; rateTimes: number[]; pendingEvents: Record<string, TrustedScheduleEvent>; transfer: ScheduleTransfer | null; transferHistory:Record<string,ScheduleTransfer>;sourceHealthy: boolean }
export interface ScheduleRegistry { schedules: Record<string, ScheduleRecord>; revision: string }
export interface ScheduleRepository { transaction<T>(action: (registry: ScheduleRegistry) => T): Promise<T> }
export interface ScheduleExecution {
  assertCurrent(schedule: IntegrationSchedule): void;
  /** Commits the SAME Original intent and this occurrence's handoff in one
   * Original transaction. No Execution/Native call is allowed in this step. */
  prepareHandoff(schedule: IntegrationSchedule, occurrence: ScheduledOccurrence): Promise<void>;
  submit(schedule: IntegrationSchedule, occurrence: ScheduledOccurrence): Promise<'accepted' | 'rejected' | 'unknown'>;
  query(operationId: string): Promise<ScheduleObservedState | null>;
  assertReplay(schedule: IntegrationSchedule, replayIntentId: string): void;
  assertEvent(schedule: IntegrationSchedule, event: TrustedScheduleEvent): void;
}
export interface TrustedScheduleEvent { source: string; eventId: string; sequence: string; occurredAt: number; originRuleId: string | null; causationId: string; causalDepth: number; authenticatedRegistration: string }
/** Seed only after an Original command receipt has established the Native
 * mapping. This function alone grants no scheduling or execution authority. */
export function initialIntegrationScheduleRecord(schedule:IntegrationSchedule,now:number):ScheduleRecord{
  if(!Number.isSafeInteger(now)||now<1)throw new HostError('INVALID_REQUEST');
  return{schemaVersion:4,definition:structuredClone(schedule),scanAt:Math.min(now-1,schedule.trigger.kind==='once'?schedule.trigger.at-1:now-1),eventWatermark:schedule.trigger.kind==='event'?schedule.trigger.effectiveWatermark:'0',state:schedule.enabled?'active':'disabled',occurrences:{},wallSlots:{},eventKeys:{},rateTimes:[],pendingEvents:{},transfer:null,transferHistory:{},sourceHealthy:schedule.trigger.kind!=='event'};
}
/** Unattempted occurrences cannot silently acquire an edited definition.
 * Every in-flight Original operation retains its ID and remains queryable. */
export function invalidateUnpreparedScheduleOccurrences(record:ScheduleRecord):void{
  for(const occurrence of Object.values(record.occurrences))if(occurrence.state==='pending'&&(occurrence.scheduleRevision!==record.definition.revision||occurrence.authorityEpoch!==record.definition.authorityEpoch)){
    occurrence.state='skipped';occurrence.reason='schedule_definition_changed';
  }
}
/** Time/event scheduling owns occurrences only; all native execution uses the original command/effect service. */
export class IntegrationSchedules {
  constructor(private readonly repository: ScheduleRepository, private readonly execution: ScheduleExecution, private readonly digest: (value: unknown) => string, private readonly now: () => number = Date.now, private readonly maxEnabledPerWorkspace = 1000) {}
  private validate(schedule: IntegrationSchedule): void {
    validateTimezone(schedule.timezone);
    if (schedule.trigger.kind === 'cron5') parseCron5(schedule.trigger.expression);
    if(schedule.trigger.kind==='event'&&!schedule.template.trustedTemplateId)throw new HostError('CAPABILITY_UNVERIFIED');
    if (schedule.trigger.kind === 'once' && (schedule.trigger.at < schedule.startsAt || schedule.trigger.at > schedule.endsAt)) throw new HostError('INVALID_REQUEST');
    if (schedule.startsAt >= schedule.endsAt || schedule.ttlMs <= 0 || schedule.catchUpLimit < 1 || schedule.catchUpLimit > 100 || schedule.maxConcurrent < 1 || schedule.overlap === 'forbid' && schedule.maxConcurrent !== 1 || schedule.overlap === 'queue' && schedule.queueLimit < 1 || schedule.budget.maxIterations < 1 || !schedule.scopeGrantRef) throw new HostError('INVALID_REQUEST');
  }
  async create(schedule: IntegrationSchedule, imported = false): Promise<void> {
    this.validate(schedule); this.execution.assertCurrent(schedule);
    await this.repository.transaction(registry => {
      if (registry.schedules[schedule.scheduleId]) throw new HostError('IDEMPOTENCY_CONFLICT');
      if (!imported && schedule.authority !== 'anyvia') throw new HostError('AUTH_REVOKED');
      if (Object.values(registry.schedules).filter(r => r.definition.target.id === schedule.target.id && r.definition.enabled && r.state !== 'deleted').length >= this.maxEnabledPerWorkspace && schedule.enabled) throw new HostError('CAPACITY_EXHAUSTED');
      registry.schedules[schedule.scheduleId] = initialIntegrationScheduleRecord(schedule,this.now()); registry.revision = String(BigInt(registry.revision) + 1n);
    });
  }
  async update(id: string, expectedRevision: string, next: IntegrationSchedule): Promise<void> {
    this.validate(next); this.execution.assertCurrent(next);
    await this.repository.transaction(registry => {
      const r = this.current(registry, id);
      if (r.definition.authority !== 'anyvia' || r.definition.revision !== expectedRevision || next.revision !== String(BigInt(expectedRevision) + 1n) || next.scheduleId !== id || next.authority !== r.definition.authority || next.authorityEpoch !== r.definition.authorityEpoch || r.transfer&&r.transfer.state!=='active') throw new HostError('FENCE_STALE');
      if (next.trigger.kind === 'event' && r.definition.trigger.kind === 'event' && (next.trigger.ruleId !== r.definition.trigger.ruleId || BigInt(next.trigger.effectiveWatermark) < BigInt(r.eventWatermark))) throw new HostError('INVALID_REQUEST');
      r.definition = structuredClone(next); r.state = next.enabled ? 'active' : 'disabled';
      invalidateUnpreparedScheduleOccurrences(r);
      // Editing takes effect at the persisted boundary. Occurrence and stable event identities survive revision changes.
      r.scanAt = Math.max(r.scanAt, this.now());
    });
  }
  async setState(id: string, revision: string, state: 'active' | 'disabled' | 'deleted'): Promise<void> {
    await this.repository.transaction(registry => {
      const r = this.current(registry, id); this.execution.assertCurrent(r.definition);
      if (r.definition.authority !== 'anyvia' || r.definition.revision !== revision || r.transfer&&r.transfer.state!=='active') throw new HostError('FENCE_STALE');
      r.definition.revision = String(BigInt(revision) + 1n); r.definition.enabled = state === 'active'; r.state = state;
      invalidateUnpreparedScheduleOccurrences(r);
      r.scanAt = Math.max(r.scanAt, this.now());
      if (state !== 'active') { r.pendingEvents = {}; for (const o of Object.values(r.occurrences)) if (o.state === 'pending') { o.state = 'skipped'; o.reason = 'schedule_disabled'; } }
    });
  }
  private current(registry: ScheduleRegistry, id: string): ScheduleRecord { const r = registry.schedules[id]; if (!r || r.state === 'deleted') throw new HostError('INVALID_REQUEST'); return r; }
  private occurrence(r: ScheduleRecord, scheduledAt: number, dueAt: number, localSlot: string, replayIntentId: string | null = null, eventKey: string | null = null,cause:IntegrationOccurrenceCause={kind:'time'}): ScheduledOccurrence {
    const d = r.definition;
    // Preserve earlier candidate IDs on migration; edits and authority transfers
    // never create new execution eligibility for an existing occurrence.
    const prior=Object.values(r.occurrences).find(o=>o.scheduledAt===scheduledAt&&o.localSlot===localSlot&&o.replayIntentId===replayIntentId&&o.eventKey===eventKey);
    if(prior)return prior;
    const id = this.digest({ scheduleId: d.scheduleId, scheduledInstant: scheduledAt, localSlot, ...(replayIntentId ? { replayIntentId } : {}), ...(eventKey ? { eventKey } : {}) });
    if (r.occurrences[id]) return r.occurrences[id]!;
    if(eventKey&&cause.kind==='time')throw new HostError('INVALID_REQUEST');
    const value: ScheduledOccurrence = { id, scheduleId: d.scheduleId, authorityEpoch: d.authorityEpoch, scheduleRevision: d.revision, scheduledAt, dueAt, expiresAt: (replayIntentId!==null?dueAt:scheduledAt) + d.ttlMs, localSlot, state: 'pending', operationId: 'schedule:' + id.slice(7), reason: '', replayIntentId, eventKey,cause:structuredClone(cause) };
    r.occurrences[id] = value; return value;
  }
  async tick(): Promise<void> {
    const now = this.now(), work: Array<{ definition: IntegrationSchedule; occurrence: ScheduledOccurrence }> = [];
    await this.repository.transaction(registry => {
      for (const r of Object.values(registry.schedules)) {
        const d = r.definition;
        const draining=r.transfer?.state==='draining'&&r.transfer.from==='anyvia';
        if (d.authority !== 'anyvia' || r.state === 'deleted' || r.state === 'fenced' || r.transfer && r.transfer.state !== 'active'&&!draining) continue;
        const autonomous = !draining&&d.enabled && r.state === 'active' && now >= d.startsAt && now <= d.endsAt;
        if (now < r.scanAt) throw new HostError('AUTH_REVOKED');
        const through = Math.min(now, r.scanAt + 32 * 86400000);
        const candidates = !autonomous ? [] : d.trigger.kind === 'once' ? d.trigger.at > r.scanAt && d.trigger.at <= now ? [{ scheduledAt: d.trigger.at, dueAt: d.trigger.at, localSlot: 'once', gap: false }] : [] : d.trigger.kind === 'cron5' ? cronCandidates(d.trigger.expression, d.timezone, Math.max(r.scanAt, d.startsAt - 1), through) : [];
        const slots=new Set(Object.keys(r.wallSlots));
        const fresh = candidates.filter(c => {const slot=d.timezone+':'+c.localSlot;if(slots.has(slot))return false;slots.add(slot);return true;});
        const eligible = fresh.filter(c => now - c.dueAt <= d.ttlMs);
        const misfired = eligible.length > 1 || eligible.some(c => c.gap || now - c.dueAt > 60000);
        const selected = misfired ? d.misfire === 'skip' ? [] : d.misfire === 'latest' ? eligible.slice(-1) : eligible.slice(0, d.catchUpLimit) : eligible;
        for (const c of fresh) {
          r.wallSlots[d.timezone + ':' + c.localSlot] = true;
          const o = this.occurrence(r, c.scheduledAt, c.dueAt, c.localSlot);
          if (o.state !== 'pending') continue;
          if (now > o.expiresAt) { o.state = 'expired'; o.reason = 'ttl_expired'; }
          else if (!selected.includes(c)) { o.state = 'missed'; o.reason = c.gap ? 'dst_missing_local_time' : 'misfire_policy'; }
        }
        if (autonomous) r.scanAt = d.trigger.kind === 'cron5' ? through : now;
        for (const [eventKey, event] of Object.entries(r.pendingEvents)) {
          if ((!autonomous&&!draining) || d.trigger.kind !== 'event' || now < event.occurredAt + d.trigger.debounceMs) continue;
          delete r.pendingEvents[eventKey];
          if(event.source!==d.trigger.source||BigInt(event.sequence)<=BigInt(d.trigger.effectiveWatermark))continue;
          this.execution.assertEvent(d,event);
          this.occurrence(r, event.occurredAt, event.occurredAt + d.trigger.debounceMs, 'event:' + event.eventId, null, eventKey,{kind:'trusted_event',source:event.source,ruleId:d.trigger.ruleId,eventId:event.eventId,sourceWatermark:event.sequence,causationId:event.causationId,causalDepth:event.causalDepth});
        }
        const active = Object.values(r.occurrences).filter(o => ['handoff', 'accepted', 'running', 'waiting_input','waiting_approval','paused','unknown'].includes(o.state)).length;
        let admitted = active;
        const preparing=new Set<string>();
        for (const o of Object.values(r.occurrences).filter(o => o.state === 'pending' && (autonomous ||draining|| o.replayIntentId !== null)).sort((a, b) => a.dueAt - b.dueAt)) {
          if(!o.cause||o.cause.kind==='trusted_event'&&(d.trigger.kind!=='event'||o.cause.source!==d.trigger.source||o.cause.ruleId!==d.trigger.ruleId||BigInt(o.cause.sourceWatermark)<=BigInt(d.trigger.effectiveWatermark))){o.state='skipped';o.reason='source_boundary_or_cause_unverified';continue;}
          if (o.expiresAt <= now) { o.state = 'expired'; o.reason = 'ttl_expired'; continue; }
          if (admitted >= d.maxConcurrent) { if (d.overlap === 'forbid') { o.state = 'skipped'; o.reason = 'overlap_forbidden'; } continue; }
          try { this.execution.assertCurrent(d); } catch { o.state = 'failed'; o.reason = 'original_scope_unavailable'; continue; }
          admitted++; preparing.add(o.id); work.push({ definition: structuredClone(d), occurrence: structuredClone(o) });
        }
        const pending = Object.values(r.occurrences).filter(o => o.state === 'pending'&&!preparing.has(o.id));
        for (const o of pending.slice(d.overlap === 'queue' ? d.queueLimit : 0)) { o.state = 'missed'; o.reason = 'bounded_queue_full'; }
      }
    });
    for (const item of work) {
      let result: 'accepted' | 'rejected' | 'unknown' = 'unknown';
      try {
        this.execution.assertCurrent(item.definition);
        await this.execution.prepareHandoff(item.definition, item.occurrence);
        const committed = await this.repository.transaction(registry => {
          const record = registry.schedules[item.definition.scheduleId], occurrence = record?.occurrences[item.occurrence.id];
          if (!record || !occurrence || occurrence.state !== 'handoff' || this.digest(record.definition) !== this.digest(item.definition) || this.digest({...occurrence, state:'pending'}) !== this.digest(item.occurrence)) throw new HostError('FENCE_STALE');
          return structuredClone(occurrence);
        });
        this.execution.assertCurrent(item.definition);
        result = await this.execution.submit(item.definition, committed);
      } catch { /* A rolled-back preparation stays pending. A committed handoff keeps its exact Original operation for recovery. */ }
      await this.repository.transaction(registry => { const o = registry.schedules[item.definition.scheduleId]?.occurrences[item.occurrence.id]; if (o?.state === 'handoff') { o.state = result === 'rejected' ? 'failed' : result; o.reason = result === 'unknown' ? 'delivery_unknown' : ''; } });
    }
  }
  async event(id: string, event: TrustedScheduleEvent): Promise<void> {
    const now = this.now();
    await this.repository.transaction(registry => {
      const r = this.current(registry, id), d = r.definition;
      this.execution.assertEvent(d, event);
      if (d.authority !== 'anyvia' ||r.transfer&&r.transfer.state!=='active'|| r.state !== 'active' || !d.enabled || d.trigger.kind !== 'event' || event.source !== d.trigger.source || !event.authenticatedRegistration || event.originRuleId === d.trigger.ruleId || event.causalDepth > d.trigger.maxCausalDepth || event.occurredAt > now + 2000 || now - event.occurredAt > d.ttlMs || BigInt(event.sequence) <= BigInt(d.trigger.effectiveWatermark)) return;
      const key = this.digest([event.source, d.trigger.ruleId, event.eventId]); if (r.eventKeys[key]) return;
      this.execution.assertCurrent(d); r.eventKeys[key] = true;r.eventWatermark=String(BigInt(event.sequence)>BigInt(r.eventWatermark)?BigInt(event.sequence):BigInt(r.eventWatermark));
      r.rateTimes = r.rateTimes.filter(t => t > now - 60000); if (r.rateTimes.length >= d.trigger.maxPerMinute) return; r.rateTimes.push(now);
      // One debounce winner per stable rule. Earlier event IDs remain consumed across edits/reconnect.
      r.pendingEvents = { [key]: structuredClone(event) }; r.sourceHealthy = true;
    });
  }
  async runNow(id: string, replayIntentId: string): Promise<string> {
    return this.repository.transaction(registry => { const r = this.current(registry, id); if (r.definition.authority !== 'anyvia' || r.transfer && r.transfer.state !== 'active') throw new HostError('FENCE_STALE'); this.execution.assertReplay(r.definition, replayIntentId); const old = Object.values(r.occurrences).find(o => o.replayIntentId === replayIntentId && o.localSlot === 'manual:' + replayIntentId); return old?.id ?? this.occurrence(r, this.now(), this.now(), 'manual:' + replayIntentId, replayIntentId,null,{kind:'replay',replayIntentId,originalOccurrenceId:null}).id; });
  }
  async catchUp(id: string, occurrenceIds: string[], replayIntentId: string): Promise<void> {
    await this.repository.transaction(registry => {
      const r = this.current(registry, id); this.execution.assertReplay(r.definition, replayIntentId);
      if (r.definition.authority !== 'anyvia' || r.transfer && r.transfer.state !== 'active') throw new HostError('FENCE_STALE');
      if (occurrenceIds.length > r.definition.catchUpLimit || new Set(occurrenceIds).size !== occurrenceIds.length) throw new HostError('CAPACITY_EXHAUSTED');
      for (const key of occurrenceIds) { const old = r.occurrences[key]; if (!old || !['missed', 'skipped', 'expired'].includes(old.state)) throw new HostError('DELIVERY_UNKNOWN'); this.occurrence(r, old.scheduledAt, this.now(), old.localSlot, replayIntentId, old.eventKey,{kind:'replay',replayIntentId,originalOccurrenceId:old.id}); }
    });
  }
  async reconcile(): Promise<void> {
    const items = await this.repository.transaction(registry => Object.values(registry.schedules).flatMap(r => Object.values(r.occurrences).filter(o => ['handoff', 'accepted', 'running', 'waiting_input','waiting_approval','paused','unknown'].includes(o.state)).map(o => ({ scheduleId: r.definition.scheduleId, id: o.id, operationId: o.operationId }))));
    for (const item of items) {
      const state = await this.execution.query(item.operationId).catch(() => null);
      await this.repository.transaction(registry => { const o = registry.schedules[item.scheduleId]?.occurrences[item.id]; if (o && state) o.state = state; else if (o?.state === 'handoff') o.state = 'unknown'; });
    }
  }
  list(): Promise<ScheduleRecord[]> { return this.repository.transaction(registry => structuredClone(Object.values(registry.schedules))); }
}
