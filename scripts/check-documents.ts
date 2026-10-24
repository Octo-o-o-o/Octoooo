import { readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface DocumentFinding { file: string; line: number; rule: string; target: string }
const protectedDocumentPath = (path: string) => /(?:^|\/)(?:private|data|backups|artifacts|\.git|\.codex|\.env[^/]*)(?:\/|$)|\.local\./i.test(path.replaceAll('\\', '/'));
export function outside(root: string, target: string): boolean {
  const path = relative(root, target); return isAbsolute(path) || path === '..' || path.startsWith('../') || path.startsWith('..\\');
}
export function withoutFences(text: string): string {
  let fence = '', length = 0;
  return text.split('\n').map(line => {
    const match = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (match && (!fence || match[1]![0] === fence && match[1]!.length >= length)) {
      if (fence) fence = ''; else { fence = match[1]![0]!; length = match[1]!.length; }
      return ' '.repeat(line.length);
    }
    return fence ? ' '.repeat(line.length) : line;
  }).join('\n');
}
function anchors(text: string): Set<string> {
  const ids = new Set<string>(), counts = new Map<string, number>();
  for (const line of withoutFences(text).split('\n')) {
    const match = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (match) {
      const base = match[1]!.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').toLowerCase().replace(/[^\p{L}\p{N}_\-\s]/gu, '').replace(/\s/g, '-');
      const count = counts.get(base) ?? 0; counts.set(base, count + 1); ids.add(base + (count ? '-' + count : ''));
    }
    for (const explicit of line.matchAll(/\b(?:id|name)=["']([^"']+)["']/g)) ids.add(explicit[1]!);
  }
  return ids;
}
export function checkDocument(root: string, file: string, text: string, scripts: Set<string>): DocumentFinding[] {
  const findings: DocumentFinding[] = [], body = withoutFences(text), refs = new Map<string, string>();
  const lines = body.split('\n');
  for (const line of lines) {
    const match = line.match(/^\s{0,3}\[([^\]]+)\]:\s*(?:<([^>]+)>|(\S+))/);
    if (match) refs.set(match[1]!.toLowerCase(), match[2] ?? match[3]!);
  }
  function check(target: string, line: number) {
    const report = (rule: string) => findings.push({ file, line, rule, target });
    if (/^(?:https?:|mailto:)/i.test(target)) return;
    if (/^(?:file:|[A-Za-z]:[\\/]|\/?(?:Users|home)\/|\\\\)/.test(target)) { report('machine-absolute-link'); return; }
    if (/^[a-z][a-z\d+.-]*:/i.test(target) && !/^[^/#]+:\d+(?::\d+)?(?:#.*)?$/.test(target)) { report('unsupported-link-scheme'); return; }
    let decoded: string;
    try { decoded = decodeURIComponent(target.replace(/\\([()])/g, '$1')); } catch { report('invalid-url-escape'); return; }
    const [rawPath, fragment] = decoded.split('#', 2);
    const path = (rawPath ?? '').replace(/:\d+(?::\d+)?$/, '');
    if (path.startsWith('/')) { report('absolute-repository-link'); return; }
    const destination = path ? resolve(root, dirname(file), path) : resolve(root, file);
    if (outside(resolve(root), destination)) { report('cross-repository-link'); return; }
    if (protectedDocumentPath(relative(root, destination))) { report('protected-link-target'); return; }
    try {
      const canonical = realpathSync(destination), canonicalRoot = realpathSync(root);
      if (outside(canonicalRoot, canonical)) { report('link-escapes-checkout'); return; }
      if (protectedDocumentPath(relative(canonicalRoot, canonical))) { report('protected-link-target'); return; }
      if (fragment && destination.endsWith('.md') && !anchors(readFileSync(destination, 'utf8')).has(fragment)) report('missing-anchor');
    } catch { report('missing-local-target'); }
  }
  lines.forEach((raw, i) => {
    const line = raw.replace(/(`+)[\s\S]*?\1/g, match => ' '.repeat(match.length));
    // Balanced one-level parentheses and escaped parentheses cover repository
    // Markdown destinations. HTML/embedded visualization URLs are out of scope.
    for (const match of line.matchAll(/\]\(\s*(?:<([^>]+)>|((?:\\.|[^\s()]|\((?:\\.|[^()])*\))+))(?:\s+["'][^"']*["'])?\s*\)/g)) check(match[1] ?? match[2]!, i + 1);
    for (const match of line.matchAll(/\[([^\]]+)\]\[([^\]]*)\]/g)) {
      const ref = (match[2] || match[1]!).toLowerCase(); const target = refs.get(ref);
      if (target) check(target, i + 1); else findings.push({ file, line: i + 1, rule: 'missing-reference', target: ref });
    }
    const definition = raw.match(/^\s{0,3}\[([^\]]+)\]:\s*(?:<([^>]+)>|(\S+))/);
    if (definition) check(definition[2] ?? definition[3]!, i + 1);
  });
  // Commands are inspected in prose and code examples, unlike links in code.
  text.split('\n').forEach((line, i) => {
    for (const match of line.matchAll(/\bpnpm\s+(?:run\s+)?([a-z][\w:-]*)/g)) {
      const command = match[1]!;
      if (!scripts.has(command) && !['install', 'exec', 'audit', 'run', 'add', 'remove', 'update', 'why', 'list', 'store', 'fetch', 'outdated'].includes(command)) findings.push({ file, line: i + 1, rule: 'unknown-pnpm-command', target: command });
    }
  });
  return findings;
}
export function checkDocuments(root: string, files?: string[]): DocumentFinding[] {
  const config = JSON.parse(readFileSync(resolve(root, '.github/document-checks.json'), 'utf8')) as { files: string[]; baseline: Array<{ file: string; rule: string; targetDigest: string; reason: string; count: number }> };
  const metadata = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  const selected = files ?? config.files, findings: DocumentFinding[] = [];
  for (const entry of config.baseline) if (!Number.isSafeInteger(entry.count) || entry.count < 1 || !/^[a-f0-9]{64}$/.test(entry.targetDigest) || !entry.reason?.trim() || !entry.file?.trim() || !entry.rule?.trim()) throw Error('Invalid document baseline; require exact target digest, positive count, file/rule and reason');
  for (const file of selected) {
    const normalized = file.replaceAll('\\', '/');
    const denied = protectedDocumentPath;
    if (outside(resolve(root), resolve(root, file)) || isAbsolute(file) || denied(normalized)) throw Error('Document scope must be non-private checkout-relative files');
    const canonical = realpathSync(resolve(root, file));
    if (outside(realpathSync(root), canonical) || denied(relative(realpathSync(root), canonical).replaceAll('\\', '/'))) throw Error('Document source resolves outside allowed scope');
    findings.push(...checkDocument(root, file, readFileSync(resolve(root, file), 'utf8'), new Set(Object.keys(metadata.scripts))));
  }
  const used = new Map<number, number>();
  return findings.filter(finding => {
    const index = config.baseline.findIndex(old => old.file === finding.file && old.rule === finding.rule && old.targetDigest === createHash('sha256').update(finding.target).digest('hex') && !!old.reason.trim());
    if (index < 0) return true;
    const count = (used.get(index) ?? 0) + 1; used.set(index, count);
    return count > config.baseline[index]!.count;
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const findings = checkDocuments(resolve(import.meta.dirname, '..'), process.argv.length > 2 ? process.argv.slice(2) : undefined);
  for (const finding of findings) console.error(`${finding.file}:${finding.line} ${finding.rule}: ${finding.target}`);
  if (findings.length) process.exitCode = 1; else console.log('Scoped documentation links, anchors and pnpm command names checked.');
}
