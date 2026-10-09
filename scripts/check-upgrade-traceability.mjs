import { readFileSync, existsSync, realpathSync, readdirSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const directory = 'docs/implementation/2026-10-09';
const input = 'docs/plan/2026-10-09-complete-implementation';
export const implementationStates = ['not_started', 'in_progress', 'implemented_unverified', 'blocked_external', 'passed'];
export const testResults = ['not_run', 'skip', 'block', 'fail', 'pass'];
const range = (prefix, first, last) => Array.from({ length: last - first + 1 }, (_, i) => `${prefix}${String(i + first).padStart(2, '0')}`);
export const requiredProfiles = 'AG-CX-W AG-CX-M AG-CX-L AG-CL-L AG-GM-L AG-CU-L AG-OC-L AG-OW-L AG-HE-A AG-HE-T AG-SD-W DATA-MCP-M DATA-MCP-L AG-DOT AG-GROK AG-MUSE AG-OCTODESK DATA-ACP NODE-W-X64 NODE-M-ARM64 NODE-M-X64 NODE-L-X64 NODE-L-ARM64 WEB-CHROMIUM WEB-FIREFOX WEB-WEBKIT IOS-PWA ANDROID-PWA NATIVE-WINDOWS NATIVE-MACOS NATIVE-IOS NATIVE-ANDROID NATIVE-WATCH NATIVE-WEAR NATIVE-HARMONY SURFACE-GM800 SURFACE-TAB5 SURFACE-PASSPORT SURFACE-LINUX BACKUP-DIRECTORY BACKUP-ONEDRIVE BACKUP-GDRIVE'.split(' ');
const increments = 'ADD-DOT ADD-GROK ADD-MUSE ADD-OCTODESK ADD-ONBOARDING ADD-LIFECYCLE ADD-CONNECTOR-SDK'.split(' ');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const hash = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;

export function readLedgers(root) {
  return Object.fromEntries(['requirements', 'support-matrix', 'evidence-index'].map((name) => [name, JSON.parse(readFileSync(resolve(root, directory, `${name}.json`), 'utf8'))]));
}

// This checks provenance consistency, never certifies that the product works.
// Reviewers must inspect the bound evidence and independently verify its oracle.
export function validateTraceability(root, ledgers = readLedgers(root), options = {}) {
  const errors = [];
  const fail = (message) => errors.push(message);
  const safePath = (path) => {
    if (typeof path !== 'string' || !path || isAbsolute(path)) return null;
    const target = resolve(root, path);
    const rel = relative(root, target);
    if (rel.startsWith('..') || isAbsolute(rel) || !existsSync(target)) return null;
    const real = relative(realpathSync(root), realpathSync(target));
    return real.startsWith('..') || isAbsolute(real) ? null : target;
  };
  const read = (path) => { const target = safePath(path); return target ? readFileSync(target) : null; };
  const requirements = ledgers.requirements;
  const support = ledgers['support-matrix'];
  const index = ledgers['evidence-index'];
  for (const [name, ledger] of Object.entries(ledgers)) if (ledger.schemaVersion !== 1) fail(`${name}: unsupported schemaVersion`);
  const sources = new Map();
  for (const source of requirements.sources ?? []) {
    if (sources.has(source.path)) fail(`duplicate source ${source.path}`);
    const bytes = read(source.path);
    if (!bytes || sha256(bytes) !== source.sha256) fail(`source digest mismatch/missing: ${source.path}`);
    sources.set(source.path, bytes?.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/) ?? []);
  }
  const requiredIds = [...range('R', 1, 22), ...range('W', 0, 17), ...range('T', 1, 16), ...range('SEC-', 1, 10), ...'ABCDEFGHIJKLMNO'.split('').map((letter) => `09-${letter}`), ...increments];
  // Derive section IDs from source files on disk, not editable ledger declarations.
  for (const [path, prefix] of [[`${input}/START-HERE.md`, 'START'], ...readdirSync(resolve(root, input, 'experience')).filter((name) => /^1[0-5].*\.md$/.test(name)).sort().map((name) => [`${input}/experience/${name}`, `EXP${name.slice(0, 2)}`])]) {
    const lines = read(path)?.toString('utf8').split(/\r?\n/) ?? [];
    if (!sources.has(path)) fail(`required input source missing: ${path}`);
    lines.filter((line) => line.startsWith('## ')).forEach((_, i) => requiredIds.push(`${prefix}-${String(i + 1).padStart(2, '0')}`));
  }
  for (const name of readdirSync(resolve(root, input, 'baseline')).filter((name) => /^(?:0[0-9].*|README)\.md$/.test(name))) {
    if (!sources.has(`${input}/baseline/${name}`)) fail(`required baseline source missing: ${name}`);
  }
  for (const name of readdirSync(resolve(root, input, 'baseline/reviews')).filter((name) => name.endsWith('复核.md'))) {
    if (!sources.has(`${input}/baseline/reviews/${name}`)) fail(`required final review source missing: ${name}`);
  }
  if (!sources.has(`${input}/接入研究核对.md`)) fail('required integration research missing');
  const evidence = new Map();
  for (const record of index.records ?? []) {
    if (!record.id || evidence.has(record.id)) fail(`duplicate/missing evidence id: ${record.id}`);
    evidence.set(record.id, record);
    if (!testResults.includes(record.result)) fail(`${record.id}: invalid test result`);
    if (!['unit', 'contract', 'integration', 'browser', 'real_provider', 'real_device', 'real_backup', 'manual', 'inventory', 'tooling'].includes(record.kind)) fail(`${record.id}: invalid evidence kind`);
    if (!record.command && !record.manualSteps?.length) fail(`${record.id}: command/manualSteps missing`);
    if (!record.platform || !record.runtime || !record.requirements?.length) fail(`${record.id}: platform/runtime/requirements missing`);
    if (!Number.isFinite(Date.parse(record.startedAt)) || !Number.isFinite(Date.parse(record.endedAt)) || Date.parse(record.startedAt) > Date.parse(record.endedAt)) fail(`${record.id}: invalid observation times`);
    if (record.result === 'pass' && record.command && record.exitCode !== 0) fail(`${record.id}: passing command requires exitCode 0`);
    if (!record.files?.length) fail(`${record.id}: evidence files missing`);
    for (const file of record.files ?? []) {
      const bytes = read(file.path);
      if (!bytes || !hash.test(file.sha256) || sha256(bytes) !== file.sha256) fail(`${record.id}: evidence artifact missing/hash mismatch: ${file.path}`);
    }
  }
  const validateRows = (rows, ids, key) => {
    const byId = new Map();
    for (const row of rows ?? []) {
      const id = row[key];
      if (!id || byId.has(id)) fail(`duplicate/missing ${key}: ${id}`);
      byId.set(id, row);
      if (!implementationStates.includes(row.state)) fail(`${id}: invalid implementation state`);
      if (row.required !== true && row.required !== false) fail(`${id}: required must be boolean`);
      if (options.acceptance && row.required && row.state !== 'passed') fail(`${id}: required scope not accepted (${row.state})`);
      for (const field of ['code', 'composition', 'tests', 'platform', 'evidence', 'blockers', 'source']) if (!Array.isArray(row[field])) fail(`${id}: ${field} must be an array`);
      for (const field of ['candidate', 'configVersion', 'artifactHash']) if (!(field in row)) fail(`${id}: missing ${field}`);
      if (!row.source?.length) fail(`${id}: missing source binding`);
      for (const source of row.source ?? []) {
        const lines = sources.get(source.path);
        if (!lines || !Number.isInteger(source.line) || !Number.isInteger(source.endLine) || source.line < 1 || source.endLine < source.line || source.endLine > lines.length || lines[source.line - 1] !== source.quote) fail(`${id}: invalid source reference ${source.path}:${source.line}`);
      }
      for (const field of ['code', 'composition']) for (const file of row[field] ?? []) if (!safePath(file)) fail(`${id}: ${field} file missing: ${file}`);
      for (const test of row.tests ?? []) {
        if (!/^UPGRADE\.T\d{2}\.\d{3}$/.test(test.id) || !testResults.includes(test.result)) fail(`${id}: invalid test id/result`);
        if (!test.path || !safePath(test.path)) fail(`${id}: test file missing`);
        for (const field of ['fixture', 'precondition', 'action', 'expectedLocalState', 'expectedRemoteEffect', 'evidenceType']) if (!test[field]) fail(`${id}: test ${test.id} missing ${field}`);
        if (!('faultPoint' in test)) fail(`${id}: test ${test.id} missing faultPoint`);
      }
      for (const eid of row.evidence ?? []) if (!evidence.has(eid)) fail(`${id}: evidence not found: ${eid}`);
      if (row.state === 'blocked_external' && !row.blockers?.length) fail(`${id}: blocked_external requires blocker references`);
      for (const blocker of row.blockers ?? []) {
        const prerequisites = read(`${directory}/external-prerequisites.md`)?.toString('utf8') ?? '';
        if (typeof blocker !== 'string' || !/^EXT-[A-Z-]+$/.test(blocker) || !prerequisites.includes(`| ${blocker} |`)) fail(`${id}: external blocker not registered: ${blocker}`);
      }
      if (row.state === 'passed') {
        if (!commit.test(row.candidate) || !row.configVersion || !hash.test(row.artifactHash) || !row.platform?.length || !row.code?.length || !row.composition?.length || !row.tests?.length || !row.evidence?.length) fail(`${id}: passed requires complete implementation/evidence binding`);
        for (const field of ['candidate', 'configVersion', 'artifactHash']) if (row[field] !== requirements[field] || row[field] !== index[field]) fail(`${id}: stale ${field} binding`);
        if (row.blockers?.length || row.tests?.some((test) => test.result !== 'pass')) fail(`${id}: passed contains blocked/unpassed work`);
        const proof = (row.evidence ?? []).map((eid) => evidence.get(eid));
        for (const record of proof) {
          if (!record || record.result !== 'pass' || record.historical !== false || record.invalidated !== false || !record.requirements?.includes(id)) { fail(`${id}: invalid/current evidence required`); continue; }
          for (const field of ['candidate', 'configVersion', 'artifactHash']) if (record[field] !== row[field]) fail(`${id}: evidence ${record.id} has stale ${field}`);
          if (!row.platform.includes(record.platform)) fail(`${id}: evidence platform mismatch`);
        }
        for (const test of row.tests ?? []) if (!proof.some((record) => record?.tests?.includes(test.id))) fail(`${id}: test ${test.id} has no bound execution evidence`);
        if (key === 'profileId') {
          const kind = id.startsWith('BACKUP-') ? 'real_backup' : id.startsWith('AG-') || id.startsWith('DATA-') ? 'real_provider' : 'real_device';
          if (!proof.some((record) => record?.kind === kind && record.realEnvironment === true)) fail(`${id}: ${kind} evidence required`);
        }
      }
      if (key === 'profileId') {
        if (!['supported', 'unsupported', 'unverified', 'blocked_external'].includes(row.capabilityState)) fail(`${id}: invalid capabilityState`);
        if (row.capabilityState === 'unsupported' && !row.upstreamLimit?.length) fail(`${id}: unsupported requires official evidence`);
        if (row.state === 'passed' && (!row.runtimeVersion || !row.protocolVersion || !hash.test(row.schemaDigest))) fail(`${id}: exact runtime/protocol/schema required`);
        if (id.startsWith('AG-') || id.startsWith('DATA-')) for (const direction of ['agent_to_anyvia', 'anyvia_to_agent']) {
          if (!row.operations?.[direction]) fail(`${id}: missing independent direction ${direction}`);
          const operations = direction === 'agent_to_anyvia' ? ['contextRead', 'candidatePropose', 'receiptWrite'] : ['identity', 'create', 'stream', 'list', 'resume', 'humanQuestion', 'approval', 'cancel', 'reconcile', 'artifacts', 'usage', 'multimodal', 'delete', 'revoke'];
          for (const operation of operations) if (!(operation in (row.operations?.[direction] ?? {}))) fail(`${id}: missing operation ${direction}.${operation}`);
          for (const state of Object.values(row.operations?.[direction] ?? {})) if (!['supported', 'unsupported', 'unverified', 'blocked_external'].includes(state)) fail(`${id}: invalid operation capability`);
        }
      }
    }
    for (const id of ids) if (!byId.has(id) || byId.get(id).required !== true) fail(`required ${id} missing or downgraded`);
    return byId;
  };
  const requirementsById = validateRows(requirements.requirements, requiredIds, 'id');
  validateRows(support.profiles, requiredProfiles, 'profileId');
  for (const row of requirements.requirements ?? []) for (const field of ['workPackages', 'testGroups', 'dependsOn']) for (const id of row[field] ?? []) if (!requirementsById.has(id)) fail(`${row.id}: unknown ${field} reference ${id}`);
  return errors;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv.slice(2).find((argument) => !argument.startsWith('--')) ?? '.');
  try {
    const errors = validateTraceability(root, undefined, { acceptance: process.argv.includes('--acceptance') });
    if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
    else console.log('Traceability structure and evidence bindings valid. This is not product acceptance.');
  } catch (error) { console.error(`Traceability validation failed: ${error.message}`); process.exitCode = 1; }
}
