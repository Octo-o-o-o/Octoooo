import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync, writeFileSync, lstatSync, openSync, closeSync, statSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { createRequire } from 'node:module';

const root = resolve(import.meta.dirname, '..');
const run = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const fileHash = name => existsSync(name) && lstatSync(name).isFile() ? hash(readFileSync(name)) : null;
// Binary diffs can exceed execFileSync's output buffer in an in-progress checkout.
// Stream them to new evidence files; never truncate or replace an older capture.
const captureDiff = (path, ...args) => {
  const fd = openSync(path, 'wx');
  try { execFileSync('git', args, { cwd: root, stdio: ['ignore', fd, 'pipe'] }); }
  finally { closeSync(fd); }
  return { sha256: fileHash(path), bytes: statSync(path).size };
};
const target = resolve(process.argv[2] ?? join(root, 'artifacts/anyvia-octodesk-integration/baseline', new Date().toISOString().replaceAll(':', '-')));
if (existsSync(target)) throw new Error('Evidence directory already exists');
mkdirSync(target, { recursive: true });
const status = run('status', '--porcelain=v2', '--branch');
const files = [...new Set(run('ls-files', '-m', '-o', '--exclude-standard', '-z').split('\0').filter(Boolean))].sort();
const dirtyManifest = Object.fromEntries(files.map(name => [name, fileHash(join(root, name))]));
const dependencyManifests = {};
for (const name of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.node-version', 'protocol/package.json', 'packages/connector-api/package.json', 'apps/gateway/package.json', 'apps/agent-host/package.json', 'apps/web/package.json']) {
  dependencyManifests[name] = { sha256: fileHash(join(root, name)), ...(name.endsWith('package.json') ? { manifest: JSON.parse(readFileSync(join(root, name), 'utf8')) } : {}) };
}
const require = createRequire(join(root, 'package.json'));
const installed = {};
for (const name of ['better-sqlite3', '@agentclientprotocol/sdk', '@anthropic-ai/claude-agent-sdk', '@modelcontextprotocol/client', '@modelcontextprotocol/sdk', '@modelcontextprotocol/server', '@openclaw/gateway-client', 'typescript', '@typescript/native', 'vitest', 'tsx']) {
  try {
    let path;
    try { path = require.resolve(name + '/package.json'); }
    catch { path = require.resolve(name).replace(/(?:\\|\/)dist(?:\\|\/).*$/, '/package.json'); }
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    installed[name] = { version: manifest.version, path: relative(root, path).replaceAll('\\', '/'), sha256: fileHash(path) };
  } catch { installed[name] = { status: 'UNRESOLVED' }; }
}
const indexSha256 = fileHash(join(root, '.git/index'));
const staged = captureDiff(join(target, 'staged.patch'), 'diff', '--cached', '--binary');
const workingTree = captureDiff(join(target, 'working-tree.patch'), 'diff', '--binary');
const afterFiles = [...new Set(run('ls-files', '-m', '-o', '--exclude-standard', '-z').split('\0').filter(Boolean))].sort();
const afterManifest = Object.fromEntries(afterFiles.map(name => [name, fileHash(join(root, name))]));
if (JSON.stringify(afterManifest) !== JSON.stringify(dirtyManifest) || fileHash(join(root, '.git/index')) !== indexSha256) {
  throw new Error('Source or index changed during baseline capture; partial evidence retained without a completed manifest');
}
const baseline = { format: 'anyvia.integration.baseline/1', capturedAt: new Date().toISOString(), root, sourceCommit: run('rev-parse', 'HEAD').trim(), branch: run('branch', '--show-current').trim(), indexSha256, stagedDiffSha256: staged.sha256, patchFiles: { staged, workingTree }, status, dirtyManifest, dirtyManifestDigest: hash(JSON.stringify(dirtyManifest)), dependencyManifests, installed, runtime: { executable: process.execPath, sha256: fileHash(process.execPath), version: process.version, abi: process.versions.modules, platform: process.platform, arch: process.arch }, existingFailures: [{ status: 'FAIL', evidence: 'docs/review/2026-10-12-multi-device-cloud-execution.md', description: 'Full four-topology SLO remains FAIL. Public gates and fixture conformance do not replace it.' }, { status: 'NOT_RUN', description: 'Current baseline checks recorded separately; earlier reports are not this candidate evidence.' }] };
writeFileSync(join(target, 'baseline-manifest.json'), JSON.stringify(baseline, null, 2) + '\n');
console.log(JSON.stringify({ target, sourceCommit: baseline.sourceCommit, dirtyFiles: files.length, dirtyManifestDigest: baseline.dirtyManifestDigest, indexSha256: baseline.indexSha256 }));
