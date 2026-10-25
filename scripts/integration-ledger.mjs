import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
const root = resolve(import.meta.dirname, '..'), directory = join(root, 'docs/implementation/2026-10-22-anyvia-octodesk-integration');
const path = join(directory, 'acceptance-ledger.json');
const existing = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { gates: [] };
const contract = readFileSync(join(root, 'docs/plan/2026-10-22-octodesk-full-integration/00-INTEGRATION-CONTRACT.md'), 'utf8');
const research = readFileSync(join(root, 'docs/plan/2026-10-22-octodesk-full-integration/01-PROTOCOL-RESEARCH.md'), 'utf8');
const requirements = [...contract.matchAll(/^\| (J\d{2}) \| (.+?) \|$/gm)].map(m => [m[1], m[2]]);
requirements.push(...[...research.matchAll(/^(P0[1-8]) (.+)$/gm)].map(m => [m[1], m[2]]));
if (requirements.length !== 30 || new Set(requirements.map(r => r[0])).size !== 30) throw new Error('Authority denominator changed; inspect rather than silently shrink');
const gates = requirements.map(([id, requirement]) => {
  const prior = existing.gates.find(g => g.id === id);
  if (prior && prior.requirement !== requirement) throw new Error('Authoritative requirement changed: ' + id);
  return prior ?? { id, requirement, status: 'NOT_RUN', evidence: [], blockers: ['Local engineering and real peer product path are still in progress; no joint result asserted'] };
});
const ledger = { format: 'anyvia.integration.acceptance/1', overall: existing.overall??'IN_PROGRESS', gates,
  authorization: { nodes: ['current local OctoDesk', 'MacBook Pro OctoDesk'], modelRoute: 'existing DeepSeek', userCostCap: null, finiteOperationalBudgetsRequired: true, recoveryFaultDomain: 'Mac mini', observationWindow: 'authorized now; start only after prerequisites verified', credentials: 'not recorded' },
  soak: { actualStartedAt: null, elapsedVerifiedHours: 0, status: 'NOT_RUN', requiredHours: 72, minimumFullClients: 3, minimumOctoDeskNodes: 2, enabledSchedulesPerWorkspace: 20, queuedOrRunningTasks: 8, projectionP95Ms: 2000, receiptP95Ms: 1000, reachableReconnectMs: 10000 },
  retainedFailures: [{ status: 'FAIL', source: 'docs/review/2026-10-12-multi-device-cloud-execution.md', description: 'Existing full four-topology SLO failures retained; new target-load impact not yet established' }, { status: 'FAIL', source: 'artifacts/anyvia-octodesk-integration/baseline/2026-10-22T05-50-19.916Z/typecheck-5.log', description: 'Concurrent product-navigation UI test declaration errors; baseline typecheck had passed; no existing source overwritten' }],
  partialEvidence: [{ status: 'PASS', source: 'docs/implementation/2026-10-22-anyvia-octodesk-integration/review-closure.md', scope: 'Contract 1.2.1 targeted independent review only' }, { status: 'PASS', source: 'artifacts/anyvia-octodesk-integration/baseline/2026-10-22T05-50-19.916Z/integration-tests-7.log', scope: 'Protocol socket / Execution SQLite / snapshot unit regressions only' }],
};
// Regeneration reconciles authority text; it must never erase an ongoing real
// observation, its blockers, stricter limits or previously captured evidence.
if(existing.soak)ledger.soak={...ledger.soak,...existing.soak};
if(existing.authorization)ledger.authorization={...ledger.authorization,...existing.authorization,credentials:'not recorded'};
for(const key of ['retainedFailures','partialEvidence']){const entries=[...(existing[key]??[]),...ledger[key]],seen=new Set();ledger[key]=entries.filter(item=>{const id=JSON.stringify(item);if(seen.has(id))return false;seen.add(id);return true;});}
mkdirSync(directory, { recursive: true }); writeFileSync(path, JSON.stringify(ledger, null, 2) + '\n');
console.log(JSON.stringify({ gates: gates.length, statuses: Object.fromEntries(['PASS','FAIL','BLOCKED','NOT_RUN'].map(s => [s, gates.filter(g => g.status === s).length])), overall: ledger.overall }));
