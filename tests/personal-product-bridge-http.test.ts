import {expect, it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {mcpIdentityGateway} from './helpers/mcp-identity-gateway.js';
import {productBoundary, publicProductFamily} from './helpers/product-connections-http-helper.js';
import {source} from './helpers/r6-gateway.js';
import type {PersonalVaultStatus, PersonalProductConnectionView} from '@anyvia/contracts/types';

it.each(['node', 'fastify'] as const)('product questions on actual %s gateway reject weak callers, preserve owner boundary and never fabricate Duet triggering', async transport => {
  const f = await mcpIdentityGateway(transport), path = '/v3/owner/personal/product-connections';
  try {
    const initialized = await f.request('/v3/owner/personal/vault', 'POST', {action: 'initialize', passphrase: 'public-product-bridge-http-test'});
    const expected = productBoundary(await initialized.json() as PersonalVaultStatus);
    const family = await publicProductFamily(f, expected, 'Offline Duet fixture', 'data:read product:respond');
    const linked = await f.request(path, 'POST', {action: 'link', expected, input: {clientId: randomUUID(), spaceId: 'unified', profileId: 'claude-duet-connector', familyId: family.id, label: 'Offline only'}});
    expect(linked.status).toBe(201); const connection = await linked.json() as PersonalProductConnectionView;
    const config = {action: 'bridge-configure', expected, id: randomUUID(), spaceId: 'unified', connectionId: connection.connection.id, target: 'Duet offline'};
    expect((await f.request(path, 'POST', config, source)).status).toBe(401);
    expect((await f.request(path, 'POST', {...config, expected: {...expected, nodeId: randomUUID()}})).status).toBe(409);
    const configured = await f.request(path, 'POST', config); expect(configured.status).toBe(200);
    expect(await configured.json()).toMatchObject({mode: 'manual', available: true, officialIdentity: 'unverified'});
    const question = {action: 'bridge-ask', expected, spaceId: 'unified', routeId: config.id, id: randomUUID(), question: 'Offline fixture question', expiresAt: Date.now() + 60000};
    expect((await f.request(path, 'POST', question, source)).status).toBe(401);
    const asked = await f.request(path, 'POST', question); expect(asked.status).toBe(200); expect(await asked.json()).toMatchObject({delivery: 'manual', result: null});
    const listed = await f.request(path, 'POST', {action: 'bridge-list', expected, spaceId: 'unified'}); expect(listed.headers.get('cache-control')).toContain('no-store');
    expect(await listed.json()).toMatchObject({requests: [{id: question.id, delivery: 'manual'}]});
    const stopped = await f.request(path, 'POST', {action: 'bridge-stop', expected, spaceId: 'unified', id: question.id}); expect(stopped.status).toBe(200); expect(await stopped.json()).toMatchObject({stopped: true, remoteCancel: 'unsupported'});
  } finally {await f.close();}
}, 30000);
