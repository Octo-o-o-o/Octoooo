import { test, expect } from 'vitest';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { IntegrationHostJournal } from '../apps/agent-host/src/integration-journal.js';
import { IntegrationHostSupervisor } from '../apps/agent-host/src/integration-supervisor.js';
import { integrationBindingDigest, integrationDigest, integrationPayloadDigest, signHost2Ticket,integrationMinimalReceipt } from '../protocol/src/integration-digest.js';
import type { IntegrationCommand, IntegrationReceipt, IntegrationCapabilityManifest } from '../protocol/src/integration.js';
import type { IntegrationConnector } from '@anyvia/connector-api/integration';
const vectors = JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json', import.meta.url), 'utf8'));
test('Host2 FULL journal deduplicates handoff across restart, encrypts payload and only reconciles unknown', async () => {
  const raw = new Database(':memory:'), key = randomBytes(32), signer = generateKeyPairSync('ed25519');
  const command = structuredClone(vectors.requests.find((c: IntegrationCommand) => c.operation === 'task.create')) as IntegrationCommand;
  const now = 1792648800000; command.deadline = now + 60000; command.payloadDigest = integrationPayloadDigest(command);
  const ticket = { format: 'anyvia.host.ticket/2' as const, effectId: 'effect-a', origin: { kind: 'personal_dispatch' as const, id: 'dispatch-a' }, tenantId: command.tenantId, actorId: command.actorId, deviceId: command.deviceId, hostId: command.hostId, connectionId: command.connectionId, connectionEpoch: command.connectionEpoch, octodeskInstanceId: command.octodeskInstanceId, workspaceId: command.workspaceId, operationId: command.operationId, grantRef: command.grantRef, authorityEpoch: command.authorityEpoch, commandDigest: integrationDigest(command), bindingDigest: integrationBindingDigest(command), issuedAt: now, expiresAt: now + 10000 };
  const signed = signHost2Ticket(ticket, 'issuer', signer.privateKey);
  let writes = 0, queries = 0, fail = true;
  const receipt = { ...vectors.receipt, operationId: command.operationId, operation: command.operation, payloadDigest: command.payloadDigest } as IntegrationReceipt;
  const connector: IntegrationConnector = { id: command.octodeskInstanceId, binding: { connectionId: command.connectionId, tenantId: command.tenantId, actorId: command.actorId, deviceId: command.deviceId, hostId: command.hostId, instanceId: command.octodeskInstanceId, instanceFingerprint: command.schemaDigest, connectionEpoch: command.connectionEpoch, authorityEpoch: command.authorityEpoch, workspaceIdentities: {} }, probe: async () => vectors.capabilities as IntegrationCapabilityManifest,
    prepare: async () => ({ writeNow: async check => { check(); writes++; if (fail) throw new Error('native accepted, response lost'); return receipt; }, discard: () => {} }),
    queryOperation: async () => { queries++; return fail ? null : receipt; }, events: async () => [], snapshot: async () => vectors.snapshot, close: async () => {} };
  const context = { tenantId: command.tenantId, hostId: command.hostId, bootId: 'boot-a', trustedKeys: new Map([['issuer', signer.publicKey]]), now: () => now, revoked: () => false, connector: () => connector };
  const journal = new IntegrationHostJournal(raw, key), supervisor = new IntegrationHostSupervisor(journal, context);
  expect(await supervisor.execute('effect-a', signed, command)).toBeNull(); expect(writes).toBe(1);
  expect(await supervisor.execute('effect-a', signed, command)).toBeNull(); expect(writes).toBe(1); expect(queries).toBe(1);
  const restarted = new IntegrationHostSupervisor(new IntegrationHostJournal(raw, key), { ...context, bootId: 'boot-b' });
  fail = false; expect(await restarted.execute('effect-a', signed, command)).toEqual(receipt); expect(writes).toBe(1);
  expect(journal.pending()).toHaveLength(1); journal.acknowledge(journal.pending()[0]!.position); expect(journal.pending()).toEqual([]);
  const stored = raw.prepare('SELECT data FROM integration_inbox').get() as { data: string };
  expect(stored.data).not.toContain('fixture-text');
  const changed = { ...command, workspaceId: 'other' }; changed.payloadDigest = integrationPayloadDigest(changed);
  await expect(restarted.execute('effect-a', signed, changed)).rejects.toMatchObject({ code: 'TARGET_CHANGED' });
  expect(() => new IntegrationHostJournal(raw, randomBytes(32)).get('effect-a')).toThrow('RESTORE_QUARANTINED');
  const result={kind:'list' as const,items:[],cursor:null},full={...receipt,revision:'2',result,resultDigest:integrationDigest(result)};journal.record('effect-a',full);journal.record('effect-a',integrationMinimalReceipt(full));
  expect(journal.pending()).toHaveLength(1);expect(()=>journal.record('effect-a',{...full,result:{...result,cursor:'forged'}})).toThrow('RECEIPT_CONFLICT');
  raw.close();
});
