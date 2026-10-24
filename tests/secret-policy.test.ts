import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { addedLineNumbers, applySecretExceptions, scanSecrets, decodeCandidateText, privateCandidatePath, checkSecrets } from '../scripts/check-secrets.js';
it.each(['DATA/x.txt', 'docs\\PRIVATE\\x.txt', '.GIT/x', 'settings.LOCAL.md', 'docs/private/.env.example', 'data/.env.example'])('rejects protected candidate %s', file => expect(privateCandidatePath(file)).toBe(true));
const token = 'gh' + 'p_' + 'A'.repeat(36);
it.each(['utf8-binary-attribute', 'utf16'])('scans actual staged Git contents for %s', encoding => {
  const root = mkdtempSync(join(tmpdir(), 'anyvia-secret-git-'));
  try {
    execFileSync('git', ['init', '-q', root], { stdio: 'pipe' });
    mkdirSync(join(root, '.github')); writeFileSync(join(root, '.github/secret-scan-exceptions.json'), '[]');
    writeFileSync(join(root, '.gitattributes'), '*.txt -diff\n');
    const content = 'credential=' + token;
    writeFileSync(join(root, 'synthetic.txt'), encoding === 'utf16' ? Buffer.concat([Buffer.from([255, 254]), Buffer.from(content, 'utf16le')]) : content);
    execFileSync('git', ['add', '.'], { cwd: root, stdio: 'pipe' });
    writeFileSync(join(root, 'synthetic.txt'), 'working tree has no token');
    const result = checkSecrets(root, 'staged');
    expect(result.findings).toHaveLength(1); expect(JSON.stringify(result)).not.toContain(token);
    writeFileSync(join(root, '.github/secret-scan-exceptions.json'), JSON.stringify([{ ...result.findings[0], reason: 'unstaged synthetic exception', reviewTrigger: 'fixture change' }]));
    expect(checkSecrets(root, 'staged').findings).toHaveLength(1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
it.each(['le', 'be'])('decodes UTF-16%s and scans the whole changed file despite binary Git diffs', endian => {
  const text = Buffer.from('credential=' + token, 'utf16le');
  const bytes = Buffer.concat([Buffer.from(endian === 'le' ? [255, 254] : [254, 255]), endian === 'le' ? text : text.swap16()]);
  const decoded = decodeCandidateText('candidate.ps1', bytes);
  expect(decoded.wholeFile).toBe(true);
  expect(scanSecrets('candidate.ps1', decoded.text!)).toHaveLength(1);
});
it('detects new credentials without returning their contents and ignores unchanged lines', () => {
  const text = 'old\ncredential=' + token + '\n';
  expect(scanSecrets('source.ts', text, new Set([1]))).toEqual([]);
  const found = scanSecrets('source.ts', text, new Set([2]));
  expect(found).toHaveLength(1); expect(found[0]?.line).toBe(2);
  expect(JSON.stringify(found)).not.toContain(token);
});
it('checks a private key when an added line falls inside the block', () => {
  const text = '-----BEGIN ' + 'PRIVATE KEY-----\n' + 'A'.repeat(80) + '\n-----END ' + 'PRIVATE KEY-----';
  expect(scanSecrets('fixture.txt', text, new Set([2]))).toHaveLength(1);
});
it.each(['\n', '\r\n', '\\n', '\\r\\n'])('detects embedded PEM payloads with newline representation %j', newline => {
  const key = '-----BEGIN ' + 'PRIVATE KEY-----' + newline + 'A'.repeat(80) + newline + '-----END ' + 'PRIVATE KEY-----';
  const result = scanSecrets('candidate.ts', 'const key = "' + key + '";');
  expect(result).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain('A'.repeat(80));
});
it.each(['RSA ', 'EC ', 'OPENSSH ', 'DSA ', 'ENCRYPTED '])('detects %sprivate key payloads', kind => {
  const headers = kind === 'RSA ' ? 'Proc-Type: 4,ENCRYPTED\nDEK-Info: AES-256-CBC,0123456789ABCDEF\n\n' : '';
  const key = '-----BEGIN ' + kind + 'PRIVATE KEY-----\n' + headers + 'A'.repeat(80) + '\n-----END ' + kind + 'PRIVATE KEY-----';
  expect(scanSecrets('candidate.pem', key)).toHaveLength(1);
});
it('ignores runtime PEM construction but still detects a following literal payload', () => {
  const start = '-----BEGIN ' + 'PRIVATE KEY-----', end = '-----END ' + 'PRIVATE KEY-----';
  const dynamic = "const pem = '" + start + "\\n' + Buffer.from(bytes).toString('base64') + '\\n" + end + "\\n';";
  expect(scanSecrets('candidate.ts', dynamic)).toEqual([]);
  const literal = start + '\n' + 'A'.repeat(80) + '\n' + end;
  const result = scanSecrets('candidate.ts', dynamic + '\n' + literal);
  expect(result).toHaveLength(1);
  expect(result[0]?.line).toBe(2);
});
it.each(["'", '"', '`'])('detects statically concatenated PEM literals using %s quotes', quote => {
  const start = '-----BEGIN ' + 'PRIVATE KEY-----', end = '-----END ' + 'PRIVATE KEY-----';
  const source = 'const key = ' + quote + start + '\\n' + quote + ' +\n' + quote + 'A'.repeat(80) + '\\n' + quote + ' + ' + quote + end + quote + ';';
  const result = scanSecrets('candidate.ts', source, new Set([2]));
  expect(result).toHaveLength(1);
  expect(result[0]?.line).toBe(1);
  expect(JSON.stringify(result)).not.toContain('A'.repeat(80));
  expect(applySecretExceptions(result, [{ ...result[0]!, reason: 'synthetic', reviewTrigger: 'fixture change' }])).toEqual([]);
});
it('derives additions from multiple diff hunks', () => {
  expect([...addedLineNumbers('@@ -1,0 +2,2 @@\n+a\n+b\n@@ -8 +10 @@\n-old\n+new')]).toEqual([2, 3, 10]);
});
it('requires scoped reviewed exceptions and does not suppress a different token', () => {
  const finding = scanSecrets('fixture.ts', token)[0]!;
  const exception = { ...finding, reason: 'synthetic test', reviewTrigger: 'fixture content change' };
  expect(applySecretExceptions([finding], [exception])).toEqual([]);
  expect(applySecretExceptions(scanSecrets('fixture.ts', token + 'B'), [exception])).toHaveLength(1);
  expect(() => applySecretExceptions([finding], [{ ...exception, reason: '' }])).toThrow();
});
