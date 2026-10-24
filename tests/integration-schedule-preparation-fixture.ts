import {HostError} from '../protocol/src/host.js';
import {integrationDigest} from '../protocol/src/integration-digest.js';
import type {IntegrationSchedule} from '../protocol/src/integration.js';
import type {ScheduleRepository,ScheduledOccurrence} from '../apps/gateway/src/modules/execution/application/integration-schedules.js';

/** Synthetic kernel port only. It persists the local handoff for domain
 * tests; Original atomic staging is exercised in separate real-SQLite tests. */
export const componentSchedulePreparation=(repository:ScheduleRepository)=>async(schedule:IntegrationSchedule,occurrence:ScheduledOccurrence):Promise<void>=>{
 await repository.transaction(registry=>{
  const record=registry.schedules[schedule.scheduleId],row=record?.occurrences[occurrence.id];
  if(!record||!row||row.state!=='pending'||integrationDigest(record.definition)!==integrationDigest(schedule)||integrationDigest(row)!==integrationDigest(occurrence))throw new HostError('FENCE_STALE');
  row.state='handoff';
 });
};
