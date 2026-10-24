import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface SecretFinding { file: string; line: number; rule: string; fingerprint: string }
export interface SecretException extends SecretFinding { reason: string; reviewTrigger: string }
export function privateCandidatePath(file: string): boolean {
  const path = file.replace(/\\/g, '/');
  return /(?:^|\/)(?:data\/|backups\/|docs\/private\/|\.git\/|\.codex\/)|\.local\./i.test(path)
    || /(?:^|\/)\.env(?:\.|$)/i.test(path) && !/(?:^|\/)\.env\.example$/i.test(path);
}
export function decodeCandidateText(file: string, bytes: Buffer): { text: string | null; wholeFile: boolean } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: bytes.subarray(2).toString('utf16le'), wholeFile: true };
  if (bytes[0] === 0xfe && bytes[1] === 0xff && bytes.length % 2 === 0) return { text: Buffer.from(bytes.subarray(2)).swap16().toString('utf16le'), wholeFile: true };
  if (bytes.includes(0)) {
    if (/\.(?:[cm]?[jt]sx?|ps1|py|sh|json|ya?ml|md|txt|pem|env|toml|ini|config|xml|cs)$/i.test(file)) throw Error('Unsupported text encoding; candidate not scanned: ' + file);
    return { text: null, wholeFile: false };
  }
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), wholeFile: false }; }
  catch { if (/\.(?:ps1|txt|md|json|ya?ml|[cm]?[jt]sx?)$/i.test(file)) throw Error('Unsupported text encoding; candidate not scanned: ' + file); return { text: null, wholeFile: false }; }
}
const patterns: Array<[string, RegExp]> = [
  // Require PEM payload characters, including escaped newlines in source/JSON.
  // Header/footer string concatenation around a runtime expression is not a key.
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----(?:\s|\\[rn])*(?:(?:Proc-Type: 4,ENCRYPTED|DEK-Info: [A-Z0-9-]+,[A-Fa-f0-9]+)(?:\s|\\[rn])+)*(?:[A-Za-z0-9+/=\s]|\\[rn]){32,}-----END (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,255}|github_pat_[A-Za-z0-9_]{40,255})\b/g],
  ['aws-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['provider-token', /\bsk-(?:proj-|svcacct-|ant-api\d+-)[A-Za-z0-9_-]{24,255}\b/g],
];
export function scanSecrets(file: string, content: string, addedLines?: Set<number>): SecretFinding[] {
  const result: SecretFinding[] = [];
  // Join only adjacent string literals for PEM detection, never evaluate code.
  // Keep offsets/newlines intact so findings and exception hashes use the source.
  const pemContent = content.replace(/['"`]\s*\+\s*['"`]/g, separator => separator.replace(/[^\r\n]/g, ' '));
  for (const [rule, pattern] of patterns) {
    for (const match of (rule === 'private-key' ? pemContent : content).matchAll(pattern)) {
      const line = content.slice(0, match.index).split('\n').length;
      const end = line + match[0].split('\n').length - 1;
      if (addedLines && ![...addedLines].some(value => value >= line && value <= end)) continue;
      result.push({ file, line, rule, fingerprint: createHash('sha256').update(content.slice(match.index, match.index + match[0].length)).digest('hex') });
    }
  }
  return result;
}
export function addedLineNumbers(diff: string): Set<number> {
  const lines = new Set<number>(); let current: number | null = null;
  for (const line of diff.split('\n')) {
    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) { current = Number(hunk[1]); continue; }
    if (current === null || line.startsWith('\\')) continue;
    if (line.startsWith('+')) { lines.add(current); current++; }
    else if (!line.startsWith('-')) current++;
  }
  return lines;
}
export function applySecretExceptions(findings: SecretFinding[], exceptions: SecretException[]): SecretFinding[] {
  for (const entry of exceptions) if (!entry.reason?.trim() || !entry.reviewTrigger?.trim() || !/^[a-f0-9]{64}$/.test(entry.fingerprint)) throw Error('Secret scan exception requires exact fingerprint, reason and review trigger');
  return findings.filter(finding => !exceptions.some(entry => entry.file === finding.file && entry.rule === finding.rule && entry.fingerprint === finding.fingerprint));
}
export function checkSecrets(root: string, mode: 'staged' | 'changed', base?: string): { findings: SecretFinding[]; files: number } {
  const gitBytes = (...args: string[]) => {
    try { return execFileSync('git', args, { cwd: root, maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { throw Error('Credential scan Git operation failed: ' + args[0] + '; contents suppressed'); }
  };
  const git = (...args: string[]) => gitBytes(...args).toString('utf8');
  if (base && (!/^[\w/.-]+$/.test(base) || base.startsWith('-'))) throw Error('Invalid comparison ref');
  const revisions = base ? [git('merge-base', base, 'HEAD').trim(), 'HEAD'] : mode === 'staged' ? ['--cached'] : ['HEAD'];
  const changed = git('diff', ...revisions, '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
  const untracked = mode === 'changed' && !base ? git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean) : [];
  const files = [...new Set([...changed, ...untracked])], findings: SecretFinding[] = [];
  for (const file of files) {
    if (privateCandidatePath(file)) {
      findings.push({ file, line: 1, rule: 'private-artifact', fingerprint: createHash('sha256').update(file).digest('hex') }); continue;
    }
    if (!base && mode === 'changed') {
      const child = relative(realpathSync(root), realpathSync(resolve(root, file)));
      if (isAbsolute(child) || child === '..' || child.startsWith('../') || child.startsWith('..\\')) throw Error('Candidate path escapes checkout: ' + file);
      if (privateCandidatePath(child)) throw Error('Candidate aliases protected storage: ' + file);
    }
    const bytes = base ? gitBytes('show', `HEAD:${file}`) : mode === 'staged' ? gitBytes('show', `:${file}`) : readFileSync(resolve(root, file));
    const decoded = decodeCandidateText(file, bytes);
    if (decoded.text === null) continue;
    // Git treats UTF-16 as binary: scan the complete changed text, not an empty
    // line set. This can surface an old credential and never silently skips it.
    const additions = untracked.includes(file) || decoded.wholeFile ? undefined : addedLineNumbers(git('diff', ...revisions, '--text', '--no-ext-diff', '--no-textconv', '--unified=0', '--', file));
    findings.push(...scanSecrets(file, decoded.text, additions));
  }
  const exceptionPath = '.github/secret-scan-exceptions.json';
  let exceptionText: string;
  if (base || mode === 'staged') {
    const present = base ? git('ls-tree', 'HEAD', '--', exceptionPath) : git('ls-files', '--stage', '--', exceptionPath);
    exceptionText = present.trim() ? git('show', `${base ? 'HEAD' : ''}:${exceptionPath}`) : '[]';
  } else exceptionText = readFileSync(resolve(root, exceptionPath), 'utf8');
  const exceptions = JSON.parse(exceptionText) as SecretException[];
  return { findings: applySecretExceptions(findings, exceptions), files: files.length };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2); const mode = args[0] ?? '--staged';
  if (!['--staged', '--changed', '--base'].includes(mode) || args.length > (mode === '--base' ? 2 : 1) || mode === '--base' && !args[1]) throw Error('Use --staged, --changed, or --base <ref>');
  const result = checkSecrets(resolve(import.meta.dirname, '..'), mode === '--staged' ? 'staged' : 'changed', mode === '--base' ? args[1] : undefined);
  for (const finding of result.findings) console.error(`${finding.file}:${finding.line} ${finding.rule}`);
  console.log(`Scanned ${result.files} candidate files for high-confidence credential patterns; not a complete secret or history audit.`);
  if (result.findings.length) process.exitCode = 1;
}
