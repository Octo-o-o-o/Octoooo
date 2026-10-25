import { expect, it } from 'vitest';
import { resolve } from 'node:path';
import { checkTestCoverage, testConditions, validateConditions, validateTestLayout } from '../scripts/check-test-coverage.js';
it('keeps current tests covered and conditions explicitly classified', () => expect(checkTestCoverage(resolve(import.meta.dirname, '..'))).toEqual([]));
it('rejects a test excluded from every suite or registered twice', () => {
  const node = [{ test: { name: 'node', include: ['tests/**/*.test.ts'], exclude: ['tests/a.test.ts'] } }];
  const browser = ['chromium', 'firefox', 'webkit'].map(name => ({ test: { name, include: [] as string[] } }));
  expect(validateTestLayout(['tests/a.test.ts'], node, browser).some(error => error.includes('exactly one'))).toBe(true);
  node[0]!.test.exclude = []; browser[0]!.test.include = ['tests/a.test.ts'];
  expect(validateTestLayout(['tests/a.test.ts'], node, browser).some(error => error.includes('exactly one'))).toBe(true);
});
it('detects new conditional skips and rejects focused tests without parsing comments as code', () => {
  const rows = testConditions('tests/x.test.ts', '// it.skip()\nit.skipIf(true)("x",()=>{}); test.only("y",()=>{});');
  expect(rows).toHaveLength(2); expect(validateConditions(rows, [])).toHaveLength(3);
});
it('requires quarantine restoration and unexpired technical expiry', () => {
  const row = { file: 'tests/x.test.ts', mode: 'skip', condition: '', count: 1 };
  expect(validateConditions([row], [{ ...row, classification: 'quarantine', reason: 'known failure', owner: 'test maintenance', restoreWhen: 'fixture repaired', expires: '2020-01-01' }]).length).toBeGreaterThan(0);
});
it('rejects glob exclusions and preserves string-literal whitespace in predicates', () => {
  const node = [{ test: { name: 'node', include: ['tests/**/*.test.ts'], exclude: ['tests/**'] } }];
  expect(validateTestLayout(['tests/a.test.ts'], node, []).some(error => error.includes('exclusions'))).toBe(true);
  const normal = testConditions('x', 'test.runIf(process.platform === "win32")');
  const never = testConditions('x', 'test.runIf(process.platform === " win32")');
  expect(normal[0]?.condition).not.toBe(never[0]?.condition);
  expect(testConditions('x', 'test.runIf(typeof process)')[0]?.condition).not.toBe(testConditions('x', 'test.runIf(typeofprocess)')[0]?.condition);
});
it('rejects removing an existing shared case from Firefox or WebKit', () => {
  const file = 'tests/a.test.ts';
  const node = [{ test: { name: 'node', include: ['tests/**/*.test.ts'], exclude: [file] } }];
  const browser = ['chromium', 'firefox', 'webkit'].map(name => ({ test: { name, include: [file] } }));
  expect(validateTestLayout([file], node, browser)).toEqual([]);
  browser[1]!.test.include = [];
  expect(validateTestLayout([file], node, browser).some(error => error.includes('missing from firefox'))).toBe(true);
});
