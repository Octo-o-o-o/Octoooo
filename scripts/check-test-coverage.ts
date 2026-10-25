import { readdirSync, readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import nodeConfig from '../vitest.config.js';
import browserConfig from '../vitest.browser.config.js';

type Project = { test: { name: string; include: string[]; exclude?: string[] } };
export interface TestCondition { file: string; mode: string; condition: string; count: number }
function expressionTokens(text: string): string {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const tokens: string[] = [];
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) tokens.push(scanner.getTokenText());
  return tokens.join(' ');
}
export function testConditions(file: string, text: string): TestCondition[] {
  const result = new Map<string, TestCondition>();
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node): void {
    if (ts.isPropertyAccessExpression(node) && ['skip', 'skipIf', 'runIf', 'todo', 'only'].includes(node.name.text)) {
      const mode = node.name.text;
      const condition = ['skipIf', 'runIf'].includes(mode) && ts.isCallExpression(node.parent) ? expressionTokens(node.parent.arguments[0]?.getText(source) ?? '') : '';
      const key = mode + ':' + condition; const entry = result.get(key);
      if (entry) entry.count++; else result.set(key, { file, mode, condition, count: 1 });
    }
    ts.forEachChild(node, visit);
  }
  visit(source); return [...result.values()];
}
export function validateTestLayout(files: string[], node: Project[], browser: Project[]): string[] {
  const errors: string[] = [];
  const standard = node.find(project => project.test.name === 'node');
  if (JSON.stringify(standard?.test.include) !== JSON.stringify(['tests/**/*.test.ts'])) errors.push('Node catch-all must cover tests/**/*.test.ts');
  for (const file of standard?.test.exclude ?? []) if (!files.includes(file)) errors.push('Node exclusions must name existing exact tests: ' + file);
  for (const project of [...node.filter(project => project !== standard), ...browser]) if (project.test.exclude?.length) errors.push('Explicit suites cannot silently exclude registered tests: ' + project.test.name);
  const explicit = node.filter(project => project !== standard).flatMap(project => project.test.include);
  const browserFiles = [...new Set(browser.flatMap(project => project.test.include))];
  for (const file of [...explicit, ...browserFiles]) if (!files.includes(file)) errors.push('Missing registered test: ' + file);
  for (const file of files) {
    const groups = (standard && !standard.test.exclude?.includes(file) ? 1 : 0) + explicit.filter(value => value === file).length + (browserFiles.includes(file) ? 1 : 0);
    if (groups !== 1) errors.push('Test must belong to exactly one category: ' + file);
  }
  const chromium = browser.find(project => project.test.name === 'chromium');
  for (const file of browserFiles) if (!chromium?.test.include.includes(file)) errors.push('Browser test lacks Windows/macOS Chromium entry: ' + file);
  for (const project of browser.filter(value => value.test.name !== 'chromium')) {
    for (const file of browserFiles.filter(value => value !== 'tests/web-products.test.ts')) if (!project.test.include.includes(file)) errors.push('Shared browser test missing from ' + project.test.name + ': ' + file);
  }
  if (browser.map(project => project.test.name).sort().join(',') !== 'chromium,firefox,webkit') errors.push('Three browser engines must remain registered');
  return errors;
}
export function readTestInventory(root: string): { files: string[]; conditions: TestCondition[] } {
  const files: string[] = [];
  function walk(folder: string): void {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = resolve(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && entry.name.endsWith('.test.ts')) files.push(relative(root, path).replace(/\\/g, '/'));
    }
  }
  walk(resolve(root, 'tests')); files.sort();
  return { files, conditions: files.flatMap(file => testConditions(file, readFileSync(resolve(root, file), 'utf8'))) };
}
interface ConditionPolicy extends TestCondition { classification: 'platform-capability' | 'external-prerequisite' | 'quarantine'; reason: string; owner: string; restoreWhen?: string; expires?: string }
export function validateConditions(actual: TestCondition[], registered: ConditionPolicy[], now = Date.now(), dependencies: Record<string, string> = {}): string[] {
  const errors: string[] = [];
  const key = (entry: TestCondition) => JSON.stringify([entry.file, entry.mode, entry.condition, entry.count]);
  for (const entry of actual) {
    if (entry.mode === 'only') errors.push('Focused test forbidden: ' + entry.file);
    if (!registered.some(row => key(row) === key(entry))) errors.push('Unreviewed test condition: ' + entry.file + ' ' + entry.mode + '(' + entry.condition + ')');
  }
  for (const entry of registered) {
    if (!actual.some(row => key(row) === key(entry))) errors.push('Stale test condition: ' + entry.file);
    if (!entry.reason?.trim() || !entry.owner?.trim() || !['platform-capability', 'external-prerequisite', 'quarantine'].includes(entry.classification)) errors.push('Incomplete condition policy: ' + entry.file);
    if (['skip', 'todo'].includes(entry.mode) && entry.classification !== 'quarantine') errors.push('Unconditional skip requires quarantine: ' + entry.file);
    const expiry = entry.expires ?? '';
    const dependencyExpiry = expiry.match(/^dependency:([^@]+)@(.+)$/);
    const validExpiry = dependencyExpiry ? dependencies[dependencyExpiry[1]!] === dependencyExpiry[2] : Number.isFinite(Date.parse(expiry)) && Date.parse(expiry) > now;
    if (entry.classification === 'quarantine' && (!entry.restoreWhen?.trim() || !validExpiry)) errors.push('Quarantine requires restoration and unexpired date or exact dependency pin: ' + entry.file);
  }
  return errors;
}
export function checkTestCoverage(root: string): string[] {
  const inventory = readTestInventory(root);
  const policy = JSON.parse(readFileSync(resolve(root, '.github/test-conditions.json'), 'utf8')) as { conditions: ConditionPolicy[] };
  const packages = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
  return [...validateTestLayout(inventory.files, nodeConfig.test!.projects as Project[], browserConfig.test!.projects as Project[]), ...validateConditions(inventory.conditions, policy.conditions, Date.now(), { ...packages.dependencies, ...packages.devDependencies })];
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const errors = checkTestCoverage(resolve(import.meta.dirname, '..'));
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
  else console.log('Test categories and registered conditions match; dynamic aliases, runtime prerequisites and hosted results still require review.');
}
