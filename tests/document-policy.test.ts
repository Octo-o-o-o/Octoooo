import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { it, expect } from 'vitest';
import { checkDocument, checkDocuments } from '../scripts/check-documents.js';

it('checks links, Unicode/duplicate anchors, references and line suffixes without treating code samples as links', () => {
  const root = mkdtempSync(join(tmpdir(), 'anyvia-doc-check-'));
  try {
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, 'docs/target.md'), '# 标题\n## Repeated\n## Repeated\n<a id="explicit"></a>\n');
    const text = '[one](target.md#标题) [two](target.md:12#repeated-1) [three][ref]\n[ref]: target.md#explicit\n```md\n[ignored](missing.md)\n```\n`[ignored](missing.md)`\n`pnpm gate`';
    expect(checkDocument(root, 'docs/source.md', text, new Set(['gate']))).toEqual([]);
    const errors = checkDocument(root, 'docs/source.md', '[x](missing.md) [x](target.md#absent) [x](/Users/example/project.md) [x](../../escape.md)\n`pnpm missing:script`', new Set());
    expect(errors.map(item => item.rule)).toEqual(['missing-local-target', 'missing-anchor', 'machine-absolute-link', 'cross-repository-link', 'unknown-pnpm-command']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
it('fails closed for malformed baselines and Windows private source paths', () => {
  const root = mkdtempSync(join(tmpdir(), 'anyvia-doc-scope-'));
  try {
    mkdirSync(join(root, '.github')); mkdirSync(join(root, 'docs/private'), { recursive: true });
    writeFileSync(join(root, 'docs/private/synthetic.md'), '# Synthetic');
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: {} }));
    const config = join(root, '.github/document-checks.json');
    writeFileSync(config, JSON.stringify({ files: [], baseline: [{ file: 'a', rule: 'missing-local-target', targetDigest: '0'.repeat(64), reason: 'synthetic' }] }));
    expect(() => checkDocuments(root)).toThrow(/baseline/);
    writeFileSync(config, JSON.stringify({ files: [], baseline: [] }));
    expect(() => checkDocuments(root, ['docs\\private\\synthetic.md'])).toThrow(/scope/i);
    expect(checkDocument(root, 'docs/source.md', '[private](private/synthetic.md#synthetic)', new Set()).map(row => row.rule)).toEqual(['protected-link-target']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
