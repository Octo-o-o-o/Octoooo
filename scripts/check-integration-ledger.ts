import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const ledgerPath = 'docs/implementation/2026-10-22-anyvia-octodesk-integration/acceptance-ledger.json';
const authorityRoot = 'docs/plan/2026-10-22-octodesk-full-integration';
const requiredIds = [...Array.from({ length: 22 }, (_, i) => `J${String(i + 1).padStart(2, '0')}`), ...Array.from({ length: 8 }, (_, i) => `P0${i + 1}`)];
const statuses = ['NOT_RUN', 'PASS', 'FAIL', 'BLOCKED', 'UNKNOWN'];
const retainedSources = ['docs/review/2026-10-12-multi-device-cloud-execution.md', 'artifacts/anyvia-octodesk-integration/baseline/2026-10-22T05-50-19.916Z/typecheck-5.log'];
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

export function readIntegrationRequirements(root: string): Map<string, string> {
  const contract = readFileSync(resolve(root, authorityRoot, '00-INTEGRATION-CONTRACT.md'), 'utf8');
  const research = readFileSync(resolve(root, authorityRoot, '01-PROTOCOL-RESEARCH.md'), 'utf8');
  const entries: Array<[string, string]> = [
    ...[...contract.matchAll(/^\| (J\d{2}) \| (.+?) \|\r?$/gm)].map(m => [m[1]!, m[2]!] as [string, string]),
    ...[...research.matchAll(/^(P0[1-8]) (.+)\r?$/gm)].map(m => [m[1]!, m[2]!.trim()] as [string, string]),
  ];
  if (entries.length !== 30 || new Set(entries.map(([id]) => id)).size !== 30 || requiredIds.some(id => !entries.some(([key]) => key === id))) throw Error('Integration authority denominator changed; review explicitly');
  return new Map(entries);
}

// Structural/provenance validation cannot certify a real peer or long-running
// service. It prevents missing scope and unsupported promotion of ledger status.
export function validateIntegrationLedger(root: string, value: unknown, requirements = readIntegrationRequirements(root)): string[] {
  const ledger = object(value), errors: string[] = [];
  const fail = (message: string) => errors.push(message);
  if (ledger.format !== 'anyvia.integration.acceptance/1') fail('Unsupported ledger format');
  if (!['IN_PROGRESS', 'PASS', 'FAIL', 'BLOCKED'].includes(String(ledger.overall))) fail('Invalid overall status');
  const gates = list(ledger.gates).map(object);
  if (gates.length !== 30 || new Set(gates.map(g => g.id)).size !== 30) fail('Gate denominator must remain exactly J01–J22/P01–P08');
  function evidence(record: unknown, requirement: string, real: boolean): boolean {
    const item = object(record);
    const denied = (path: string) => /^(?:[A-Za-z]:|\\)|(?:^|\/)(?:\.env[^/]*|private|data|backups|\.git|\.codex)(?:\/|$)|\.local\./i.test(path.replaceAll('\\', '/'));
    if (!nonempty(item.path) || isAbsolute(item.path) || denied(item.path)) return false;
    try {
      const target = realpathSync(resolve(root, item.path));
      const child = relative(realpathSync(root), target);
      if (isAbsolute(child) || child === '..' || child.startsWith('../') || child.startsWith('..\\') || denied(child)) return false;
      if (item.sha256 !== sha256(readFileSync(target))) return false;
    } catch { return false; }
    return item.result === 'PASS' && list(item.requirements).includes(requirement)
      && nonempty(item.candidate) && /^[a-f0-9]{40,64}$/.test(item.candidate)
      && nonempty(item.command) && nonempty(item.observedAt) && Number.isFinite(Date.parse(item.observedAt))
      && (real ? ['real_peer', 'real_device', 'real_service', 'soak'].includes(String(item.kind)) : ['contract', 'independent_review', 'real_peer'].includes(String(item.kind)));
  }
  for (const id of requiredIds) {
    const gate = gates.find(g => g.id === id);
    if (!gate) { fail(`Missing requirement ${id}`); continue; }
    if (gate.requirement !== requirements.get(id)) fail(`${id}: authoritative requirement changed`);
    if (!statuses.includes(String(gate.status))) fail(`${id}: invalid status`);
    if (!Array.isArray(gate.evidence) || !Array.isArray(gate.blockers)) fail(`${id}: evidence/blockers must be arrays`);
    if (gate.status === 'PASS') {
      if (list(gate.blockers).length) fail(`${id}: PASS retains blockers`);
      const records = list(gate.evidence);
      // Only schema/manifest compatibility P04/P08 may use contract evidence.
      // Other protocol gates explicitly require actual peer/account operations.
      if (!records.length || records.some(record => !evidence(record, id, !['P04', 'P08'].includes(id)))) fail(`${id}: PASS requires bound, matching evidence of the applicable kind`);
    } else if (!list(gate.blockers).some(nonempty)) fail(`${id}: unverified result needs an explanation`);
  }
  const failures = list(ledger.retainedFailures).map(object);
  for (const source of retainedSources) if (!failures.some(row => row.source === source && row.status === 'FAIL' && nonempty(row.description))) fail(`Historical failure removed or relabelled: ${source}`);
  const soak = object(ledger.soak);
  for (const [field, minimum] of Object.entries({ requiredHours: 72, minimumFullClients: 3, minimumOctoDeskNodes: 2, enabledSchedulesPerWorkspace: 20, queuedOrRunningTasks: 8 })) {
    if (typeof soak[field] !== 'number' || !Number.isFinite(soak[field]) || soak[field] < minimum) fail(`Soak requirement weakened: ${field}`);
  }
  for (const [field, maximum] of Object.entries({ projectionP95Ms: 2000, receiptP95Ms: 1000, reachableReconnectMs: 10000 })) {
    if (typeof soak[field] !== 'number' || !(soak[field] > 0 && soak[field] <= maximum)) fail(`Soak requirement weakened: ${field}`);
  }
  if (!statuses.includes(String(soak.status)) || typeof soak.elapsedVerifiedHours !== 'number' || !Number.isFinite(soak.elapsedVerifiedHours) || soak.elapsedVerifiedHours < 0) fail('Invalid soak state');
  if (soak.status === 'NOT_RUN' && (soak.actualStartedAt !== null || soak.elapsedVerifiedHours !== 0)) fail('NOT_RUN soak cannot claim observations');
  if (soak.status === 'PASS') {
    const start = nonempty(soak.actualStartedAt) ? Date.parse(soak.actualStartedAt) : NaN;
    if (!Number.isFinite(start) || Number(soak.elapsedVerifiedHours) < Number(soak.requiredHours) || !list(soak.evidence).length || list(soak.evidence).some(row => {
      const item = object(row), end = nonempty(item.observedAt) ? Date.parse(item.observedAt) : NaN;
      return !evidence(row, 'SOAK', true) || item.kind !== 'soak' || !Number.isFinite(end) || end - start < Number(soak.elapsedVerifiedHours) * 3600000;
    })) fail('Soak PASS requires duration and bound real observations');
  }
  if (ledger.overall === 'PASS' && (gates.some(g => g.status !== 'PASS') || soak.status !== 'PASS' || failures.some(f => !evidence(f.resolution, 'RESOLUTION', true)))) fail('Overall PASS has unresolved gates, soak or retained failures');
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(import.meta.dirname, '..');
  const errors = validateIntegrationLedger(root, JSON.parse(readFileSync(resolve(root, ledgerPath), 'utf8')));
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  else console.log('Integration ledger structure/provenance valid; real-peer acceptance is not asserted.');
}
