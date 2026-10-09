import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error JS validator deliberately remains independently executable by Node.
import { readLedgers, validateTraceability } from '../scripts/check-upgrade-traceability.mjs';

const root = resolve(import.meta.dirname, '..');
const load = () => readLedgers(root);

describe('upgrade traceability acceptance guard', () => {
  it('keeps the complete unverified scope valid without inventing evidence', () => {
    expect(validateTraceability(root, load())).toEqual([]);
  });

  it.each(['R22', 'W17', 'T16', '09-O', 'SEC-10', 'ADD-MUSE', 'ADD-ONBOARDING', 'EXP15-04'])('rejects disappearance of required %s', (id) => {
    const ledgers = load();
    ledgers.requirements.requirements = ledgers.requirements.requirements.filter((row: { id: string }) => row.id !== id);
    expect(validateTraceability(root, ledgers).join('\n')).toContain(`required ${id} missing`);
  });

  it.each(['AG-DOT', 'AG-GROK', 'AG-MUSE', 'AG-HE-T', 'BACKUP-GDRIVE', 'NATIVE-WATCH'])('rejects silent removal or downgrade of profile %s', (id) => {
    const ledgers = load();
    ledgers['support-matrix'].profiles.find((row: { profileId: string }) => row.profileId === id).required = false;
    expect(validateTraceability(root, ledgers).join('\n')).toContain(`required ${id} missing or downgraded`);
  });

  it('rejects fake completion, undocumented unsupported, and invalid state spellings', () => {
    const ledgers = load();
    ledgers.requirements.requirements[0].state = 'passed';
    ledgers.requirements.requirements[1].state = 'done';
    ledgers['support-matrix'].profiles[0].capabilityState = 'unsupported';
    const errors = validateTraceability(root, ledgers).join('\n');
    expect(errors).toContain('passed requires complete implementation/evidence binding');
    expect(errors).toContain('invalid implementation state');
    expect(errors).toContain('unsupported requires official evidence');
  });

  it('rejects altered source references and tampered input digest', () => {
    const ledgers = load();
    ledgers.requirements.requirements[0].source[0].quote = 'invented requirement';
    ledgers.requirements.sources[0].sha256 = '0'.repeat(64);
    const errors = validateTraceability(root, ledgers).join('\n');
    expect(errors).toContain('invalid source reference');
    expect(errors).toContain('source digest mismatch');
  });

  it('rejects historical and mismatched candidate evidence even with a real hash', () => {
    const ledgers = load();
    const row = ledgers.requirements.requirements[0];
    const path = 'tests/upgrade-traceability.test.ts';
    const digest = createHash('sha256').update(readFileSync(resolve(root, path))).digest('hex');
    const binding = { candidate: 'a'.repeat(40), configVersion: 'test-only', artifactHash: digest };
    Object.assign(ledgers.requirements, binding);
    Object.assign(ledgers['evidence-index'], binding);
    Object.assign(row, binding, { state: 'passed', platform: ['test'], code: [path], composition: [path], evidence: ['fake'] });
    row.tests = [{ id: 'UPGRADE.T12.999', path, result: 'pass', fixture: 'test', precondition: 'test', action: 'test', faultPoint: null, expectedLocalState: 'test', expectedRemoteEffect: 'test', evidenceType: 'unit' }];
    const record = { ...binding, id: 'fake', kind: 'unit', result: 'pass', command: 'test', exitCode: 0, startedAt: '2026-10-09T00:00:00Z', endedAt: '2026-10-09T00:00:01Z', platform: 'test', runtime: 'test', requirements: [row.id], historical: true, invalidated: false, files: [{ path, sha256: digest }] };
    ledgers['evidence-index'].records.push(record);
    expect(validateTraceability(root, ledgers).join('\n')).toContain('invalid/current evidence required');
    record.historical = false;
    record.candidate = 'b'.repeat(40);
    expect(validateTraceability(root, ledgers).join('\n')).toContain('has stale candidate');
    record.candidate = binding.candidate;
    record.files[0]!.sha256 = '0'.repeat(64);
    expect(validateTraceability(root, ledgers).join('\n')).toContain('evidence artifact missing/hash mismatch');
  });

  it('does not treat a mock integration as real provider acceptance', () => {
    const ledgers = load();
    ledgers['support-matrix'].profiles.find((row: { profileId: string }) => row.profileId === 'AG-DOT').state = 'passed';
    expect(validateTraceability(root, ledgers).join('\n')).toContain('AG-DOT: real_provider evidence required');
  });

  it('does not allow an empty directional capability matrix or an unknown blocker', () => {
    const ledgers = load();
    ledgers['support-matrix'].profiles[0].operations.agent_to_anyvia = {};
    ledgers.requirements.requirements[0].state = 'blocked_external';
    ledgers.requirements.requirements[0].blockers = ['EXT-INVENTED'];
    const errors = validateTraceability(root, ledgers).join('\n');
    expect(errors).toContain('missing operation agent_to_anyvia.contextRead');
    expect(errors).toContain('external blocker not registered');
  });

  it('keeps structural validation distinct from unified acceptance', () => {
    expect(validateTraceability(root, load(), { acceptance: true }).join('\n')).toContain('required scope not accepted');
  });
});
