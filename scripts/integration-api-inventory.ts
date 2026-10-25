import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { executionRoutes } from '../protocol/src/execution-routes.js';
const root = resolve(import.meta.dirname, '..'), path = join(root, 'docs/api-entrypoints.json'), document = JSON.parse(readFileSync(path, 'utf8'));
for (const [method, entry, useCase, actor, tables] of executionRoutes.filter(r => r[2].startsWith('execution.integration'))) {
  const value = { id: useCase, transport: 'HTTP', method, entry, actor, useCase, authority: 'apps/gateway/src/modules/execution/application/integration-transactions.ts', handler: 'apps/gateway/src/adapters/host-transport/server.ts', writes: tables.map(t => 'collaboration.' + t), sideEffects: method === 'GET' && !tables.length ? ['authorized read/projection'] : ['original Execution effect / original Personal final-admission boundary'] };
  const i = document.entries.findIndex((e: { id: string }) => e.id === value.id); if (i >= 0) document.entries[i] = value; else document.entries.push(value);
}
writeFileSync(path, JSON.stringify(document, null, 2) + '\n');
