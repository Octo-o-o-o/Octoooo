import {componentSchedulePreparation} from './integration-schedule-preparation-fixture.js';
import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { executionFixture, fixtureScope, fixtureTime } from './multi-device-fixture.js';
import { ScopedPayloadEncryption } from '../apps/gateway/src/adapters/scoped-vault.js';
import { ExecutionScheduleRepository } from '../apps/gateway/src/modules/execution/application/integration-schedule-repository.js';
import { IntegrationSchedules } from '../apps/gateway/src/modules/execution/application/integration-schedules.js';
import { cronCandidates, parseCron5 } from '../apps/gateway/src/modules/execution/domain/integration-cron.js';
import { integrationDigest } from '../protocol/src/integration-digest.js';
import type { IntegrationSchedule } from '../protocol/src/integration.js';
const f = JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json', import.meta.url), 'utf8'));
it('persists user occurrences independently from revisions and never resubmits an unknown handoff', async () => {
  const fixture = await executionFixture(); let now = fixtureTime, allowed = true, submits = 0;
  const repo = new ExecutionScheduleRepository(fixture.database, new ScopedPayloadEncryption(fixture.keys), integrationDigest, () => fixtureScope('tenant-a','alice',now));
  const base: IntegrationSchedule = { ...f.requests.find((c: { operation: string }) => c.operation === 'schedule.create').payload.schedule, scheduleId: 'schedule-a', authority: 'anyvia', authorityEpoch: '1', revision: '1', timezone: 'Asia/Shanghai', enabled: false, startsAt: fixtureTime - 86400000, endsAt: fixtureTime + 86400000, trigger: { kind: 'cron5', expression: '* * * * *' }, ttlMs: 3600000, overlap: 'forbid', maxConcurrent: 1, scopeGrantRef: 'original-personal-mandate' };
  const port = { prepareHandoff:componentSchedulePreparation(repo), assertCurrent: () => { if (!allowed) throw new Error('scope_revoked'); }, assertReplay: () => { if (!allowed) throw new Error('scope_revoked'); }, assertEvent: () => {}, submit: async () => { submits++; throw new Error('after_native_accept'); }, query: async () => 'unknown' as const };
  const service = new IntegrationSchedules(repo, port, integrationDigest, () => now);
  try {
    await service.create(base);
    const first = await service.runNow('schedule-a','explicit-intent'); now += 1000;
    expect(await service.runNow('schedule-a','explicit-intent')).toBe(first);
    await service.tick(); await service.tick(); await service.reconcile(); expect(submits).toBe(1);
    expect((await service.list())[0]!.occurrences[first]!.state).toBe('unknown');
    const recreated = new IntegrationSchedules(repo, port, integrationDigest, () => now); await recreated.tick(); expect(submits).toBe(1);
    await recreated.update('schedule-a','1',{...base,revision:'2'}); expect(await recreated.runNow('schedule-a','explicit-intent')).toBe(first);
    allowed = false; await expect(recreated.runNow('schedule-a','another-intent')).rejects.toThrow('scope_revoked');
  } finally { await fixture.close(); }
});
it('uses IANA DST folds and rejects invalid cron fields without a fake clock acceptance claim', () => {
  expect(() => parseCron5('60 * * * *')).toThrow(); expect(() => parseCron5('* * * * * *')).toThrow();
  const fold = cronCandidates('30 1 * * *','America/New_York',Date.parse('2026-11-01T04:59:00Z'),Date.parse('2026-11-01T07:00:00Z'));
  expect(fold).toHaveLength(1);expect(fold[0]!.scheduledAt).toBe(Date.parse('2026-11-01T05:30:00Z'));
  // A new authority starting after the first fold occurrence must not admit the second.
  expect(cronCandidates('30 1 * * *','America/New_York',Date.parse('2026-11-01T05:40:00Z'),Date.parse('2026-11-01T07:00:00Z'))).toEqual([]);
  const gap = cronCandidates('30 2 * * *','America/New_York',Date.parse('2026-03-08T06:59:00Z'),Date.parse('2026-03-08T08:00:00Z'));
  expect(gap.some(g => g.gap)).toBe(true);
});
