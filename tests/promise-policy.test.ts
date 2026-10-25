import { resolve } from 'node:path';
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';
it('rejects dropped promises and async predicates in the typed scheduler pilot', async () => {
  const eslint = new ESLint({ cwd: resolve(import.meta.dirname, '..') });
  const filePath = resolve(import.meta.dirname, '../apps/gateway/src/modules/execution/application/scheduler-coordinator.ts');
  const [negative] = await eslint.lintText('export function bad() { Promise.resolve(1); [1].filter(async value => value > 0); }', { filePath });
  expect(negative!.messages.some(message => message.ruleId === '@typescript-eslint/no-floating-promises')).toBe(true);
  expect(negative!.messages.some(message => message.ruleId === '@typescript-eslint/no-misused-promises')).toBe(true);
  const [positive] = await eslint.lintText('export async function good() { await Promise.resolve(1); return [1].filter(value => value > 0); }', { filePath });
  expect(positive!.errorCount).toBe(0);
}, 30000);
