import { readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { ledgerPath, readIntegrationRequirements, validateIntegrationLedger } from '../scripts/check-integration-ledger.js';

const root = resolve(import.meta.dirname, '..');
const load = () => JSON.parse(readFileSync(resolve(root, ledgerPath), 'utf8'));
it('preserves a complete unverified ledger without certifying acceptance', () => expect(validateIntegrationLedger(root, load())).toEqual([]));
it.each(['J01', 'J22', 'P01', 'P08'])('rejects removing %s', id => {
  const value = load(); value.gates = value.gates.filter((gate: { id: string }) => gate.id !== id);
  expect(validateIntegrationLedger(root, value).length).toBeGreaterThan(0);
});
it.each(['PASS', 'made-up'])('rejects unsupported status promotion to %s', status => {
  const value = load(); value.gates[0].status = status; value.gates[0].blockers = [];
  expect(validateIntegrationLedger(root, value).length).toBeGreaterThan(0);
});
it('retains failure history and the 72-hour denominator', () => {
  const value = load(); value.retainedFailures = []; value.soak.requiredHours = 1; value.overall = 'PASS';
  const errors = validateIntegrationLedger(root, value);
  expect(errors.some(error => error.includes('Historical failure'))).toBe(true);
  expect(errors.some(error => error.includes('Soak requirement'))).toBe(true);
  expect(errors.some(error => error.includes('Overall PASS'))).toBe(true);
});
it('accepts bound real-peer metadata but rejects fixture promotion, digest drift and path escape', () => {
  const folder = mkdtempSync(join(tmpdir(), 'anyvia-ledger-'));
  try {
    const bytes = 'public synthetic validator fixture; not actual acceptance';
    writeFileSync(join(folder, 'evidence.txt'), bytes);
    mkdirSync(join(folder, 'data')); writeFileSync(join(folder, 'data', 'evidence.txt'), bytes);
    const value = load(); const gate = value.gates[0]; gate.status = 'PASS'; gate.blockers = [];
    const evidence = { path: 'evidence.txt', sha256: createHash('sha256').update(bytes).digest('hex'), result: 'PASS', requirements: ['J01'], candidate: 'a'.repeat(40), command: 'synthetic validator test', observedAt: '2026-10-22T00:00:00Z', kind: 'real_peer' };
    gate.evidence = [evidence]; const requirements = readIntegrationRequirements(root);
    expect(validateIntegrationLedger(folder, value, requirements)).toEqual([]);
    for (const patch of [{ kind: 'unit' }, { sha256: '0'.repeat(64) }, { path: '../escape.txt' }, { path: 'data\\evidence.txt' }, { path: 'DATA/evidence.txt' }, { requirements: ['J02'] }]) {
      gate.evidence = [{ ...evidence, ...patch }];
      expect(validateIntegrationLedger(folder, value, requirements).some(error => error.startsWith('J01:'))).toBe(true);
    }
    gate.status = 'NOT_RUN'; gate.blockers = ['Unverified']; gate.evidence = [];
    const protocolGate = value.gates.find((row: { id: string }) => row.id === 'P06');
    protocolGate.status = 'PASS'; protocolGate.blockers = []; protocolGate.evidence = [{ ...evidence, kind: 'contract', requirements: ['P06'] }];
    expect(validateIntegrationLedger(folder, value, requirements).some(error => error.startsWith('P06:'))).toBe(true);
    protocolGate.status = 'NOT_RUN'; protocolGate.blockers = ['Unverified']; protocolGate.evidence = [];
    value.soak.status = 'PASS'; value.soak.elapsedVerifiedHours = 72; value.soak.actualStartedAt = evidence.observedAt;
    value.soak.evidence = [{ ...evidence, kind: 'soak', requirements: ['SOAK'] }];
    expect(validateIntegrationLedger(folder, value, requirements).some(error => error.startsWith('Soak PASS'))).toBe(true);
  } finally { rmSync(folder, { recursive: true, force: true }); }
});
