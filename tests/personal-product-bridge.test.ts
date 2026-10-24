import {expect, it} from 'vitest';
import {createHmac, randomUUID} from 'node:crypto';
import {productMcpFixture} from './helpers/product-connections-mcp-helper.js';
import {PersonalProductBridge} from '../apps/gateway/src/adapters/sqlite/personal-product-bridge.js';
import type {ProductWebhookTransport} from '../apps/gateway/src/modules/shared/product-webhook.js';
import type {ProductProfileId} from '@anyvia/contracts/types';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';
import {Client as LegacyClient} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport as LegacyTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import Database from 'better-sqlite3';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalMcpIdentity} from '../apps/gateway/src/adapters/sqlite/personal-mcp-identity.js';
import {PersonalProductConnections} from '../apps/gateway/src/adapters/sqlite/personal-product-connections.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';

const secret = 'whsec_' + Buffer.alloc(32, 7).toString('base64');
class SoftwareWebhook implements ProductWebhookTransport {
  sent: Array<{url: string; body: string; headers: Record<string, string>}> = [];
  timeout = false; invalidChallenge = false; beforeSend = () => {};
  async post(url: string, body: string, headers: Record<string, string>, write: (send: () => void) => void, signal: AbortSignal) {
    this.beforeSend(); signal.throwIfAborted();
    write(() => this.sent.push({url, body, headers}));
    if (this.timeout) throw Error('software timeout after socket handoff');
    return {status: 200, body: JSON.stringify({challenge: this.invalidChallenge ? 'wrong' : JSON.parse(body).challenge})};
  }
}
async function fixture(profile: ProductProfileId = 'grok-personal-bot-mcp', scope = 'data:read product:respond events:subscribe') {
  const transport = new SoftwareWebhook(), f = await productMcpFixture(scope, undefined, transport);
  const connection = f.products.link({clientId: randomUUID(), spaceId: 'unified', profileId: profile, familyId: f.first.auth.snapshot.principal.sessionId, label: 'Software fixture, not a real product'}, f.boundary());
  const configure = () => f.bridge!.configure({id: randomUUID(), spaceId: 'unified', connectionId: connection.connection.id, target: 'Test destination', ...(profile.startsWith('grok-') ? {url: 'https://public.example/routine', key: 'TEST-ONLY-NOT-A-CREDENTIAL'} : {})}, f.boundary());
  return {...f, transport, connection, configure};
}
const input = (routeId: string) => ({id: randomUUID(), spaceId: 'unified', routeId, question: 'PRIVATE-QUESTION-MARKER', expiresAt: 1_900_000_060_000});
const signal = () => new AbortController().signal;
const result = (payload: unknown) => ({...(payload as {requestId: string; spaceId: string; resultNonce: string}), text: '<script>inert answer</script>', outcome: 'answered' as const});
async function rpc(f: Awaited<ReturnType<typeof fixture>>, method: string, params: Record<string, unknown>) {
  const response = await f.call(method, params, method === 'tools/call' ? {'Mcp-Name': String(params.name)} : {}); expect(response.status).toBe(200);
  return await response.json() as {result: {content: Array<{text: string}>; isError?: boolean; [key: string]: unknown}; error?: unknown};
}

it.each(['grok-personal-bot-mcp', 'grok-team-bot-mcp'] as const)('product bridge %s uses a single minimal trigger, exact OAuth claimant, encrypted answers and no business completion', async profile => {
  const f = await fixture(profile);
  try {
    const route = f.configure(), q = input(route.id), accepted = await f.bridge!.ask(q, f.boundary(), signal());
    for (const value of [route, accepted, f.bridge!.list('unified', f.boundary())]) expect(validOwnerHttpContract('personal-product-connections', value)).toBe(true);
    expect(validOwnerHttpContract('personal-product-connections', {...route, key: 'must-not-be-exposed'})).toBe(false);
    expect(validOwnerHttpContract('personal-product-connections', {...accepted, officialIdentity: 'verified'})).toBe(false);
    expect(accepted).toMatchObject({delivery: 'accepted', claimed: false, result: null});
    expect(f.transport.sent).toHaveLength(1); expect(f.transport.sent[0]!.body).not.toContain(q.question);
    expect(f.transport.sent[0]!.headers.Authorization).toBe('Bearer TEST-ONLY-NOT-A-CREDENTIAL');
    expect(await f.bridge!.ask(q, f.boundary(), signal())).toEqual(accepted); expect(f.transport.sent).toHaveLength(1);
    const other = f.authorize(); expect(() => f.bridge!.take(other.auth.handle, {spaceId: q.spaceId, requestId: q.id})).toThrow();
    const tool = await rpc(f, 'tools/call', {name: 'anyvia_take_question', arguments: {spaceId: q.spaceId, requestId: q.id}});
    expect(tool.result.isError).not.toBe(true); const payload = JSON.parse(tool.result.content[0]!.text); expect(payload.question).toBe(q.question);
    expect((await rpc(f, 'tools/call', {name: 'anyvia_take_question', arguments: {spaceId: q.spaceId, requestId: q.id}})).result.isError).toBe(true);
    expect(() => f.bridge!.report(other.auth.handle, result(payload))).toThrow();
    expect(() => f.bridge!.report(f.first.auth.handle, {...result(payload), resultNonce: 'a'.repeat(43)})).toThrow();
    const answer = await rpc(f, 'tools/call', {name: 'anyvia_report_answer', arguments: {spaceId: q.spaceId, requestId: q.id, resultNonce: payload.resultNonce, text: 'Answer from software fixture', outcome: 'answered'}});
    expect(answer.result.isError).not.toBe(true);
    expect(f.bridge!.inspect(q.spaceId, q.id, f.boundary()).result?.text).toBe('Answer from software fixture');
    expect(f.dispatch.inspect(q.id).state).toBe('unknown'); expect(f.dispatch.inspect('trigger:' + q.id).state).toBe('unknown');
    const bytes = f.db.serialize().toString('utf8');
    for (const text of [q.question, 'TEST-ONLY-NOT-A-CREDENTIAL', 'Answer from software fixture', payload.resultNonce]) expect(bytes).not.toContain(text);
  } finally {await f.close();}
}, 30000);

it('product bridge retains unknown handoff across restart; stop and final authority revocation prevent later disclosure', async () => {
  const f = await fixture();
  try {
    const route = f.configure(), q = input(route.id); f.transport.timeout = true;
    expect(await f.bridge!.ask(q, f.boundary(), signal())).toMatchObject({delivery: 'unknown'});
    const restarted = new PersonalProductBridge(f.db, f.vault, f.products, f.identity, f.dispatch, f.transport);
    try {expect(await restarted.ask(q, f.boundary(), signal())).toMatchObject({delivery: 'unknown'}); expect(f.transport.sent).toHaveLength(1);} finally {restarted.dispose();}
    f.bridge!.stop(q.spaceId, q.id, f.boundary()); expect(() => f.bridge!.take(f.first.auth.handle, {spaceId: q.spaceId, requestId: q.id})).toThrow();
    expect(f.dispatch.inspect('trigger:' + q.id).state).toBe('unknown');
    f.transport.beforeSend = () => {f.products.restrict('unified', f.connection.connection.id, 1, 'pause', f.boundary());};
    await expect(f.bridge!.ask(input(route.id), f.boundary(), signal())).rejects.toThrow(); expect(f.transport.sent).toHaveLength(1);
    expect(f.bridge!.list('unified', f.boundary()).routes[0]?.available).toBe(false);
  } finally {await f.close();}
}, 30000);

it('dot MCP wire discovery, signed verification, stable refresh, events and idempotent unsubscribe follow official shape', async () => {
  const f = await fixture('chatgpt-dot-plugin');
  try {
    const route = f.configure(), q = input(route.id);
    const discovery = await rpc(f, 'server/discover', {}); expect(discovery.result.capabilities).toMatchObject({events: {}});
    expect((await rpc(f, 'events/list', {})).result.events).toMatchObject([{name: 'anyvia.question.created'}]);
    const args = {name: 'anyvia.question.created', arguments: {spaceId: 'unified', routeId: route.id}, delivery: {mode: 'webhook', url: 'https://receiver.example/callback', secret}, ttlMs: 30000};
    await expect(f.bridge!.ask(q, f.boundary(), signal())).rejects.toThrow('订阅');
    f.transport.invalidChallenge = true; expect((await rpc(f, 'events/subscribe', args)).error).toMatchObject({code: -32015});
    f.transport.invalidChallenge = false;
    const sub = await rpc(f, 'events/subscribe', args); expect(sub.error).toBeUndefined(); expect(sub.result.refreshBefore).toBe(new Date(1_900_000_030_000).toISOString());
    const challengeCount = f.transport.sent.length;
    expect((await rpc(f, 'events/subscribe', args)).result.id).toBe(sub.result.id); expect(f.transport.sent).toHaveLength(challengeCount);
    await f.bridge!.ask(q, f.boundary(), signal());
    const event = f.transport.sent.at(-1)!; expect(JSON.parse(event.body)).toMatchObject({eventId: q.id, name: args.name, data: {requestId: q.id}, cursor: null});
    expect(event.body).not.toContain(q.question);
    const signed = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${q.id}.${event.headers['webhook-timestamp']}.${event.body}`).digest('base64');
    expect(event.headers['webhook-signature']).toBe('v1,' + signed); expect(event.headers['X-MCP-Subscription-Id']).toBe(sub.result.id);
    const unsub = {...args, delivery: {mode: 'webhook', url: args.delivery.url}}; delete (unsub as {ttlMs?: number}).ttlMs;
    expect((await rpc(f, 'events/unsubscribe', unsub)).error).toBeUndefined(); expect((await rpc(f, 'events/unsubscribe', unsub)).error).toBeUndefined();
    await expect(f.bridge!.ask(input(route.id), f.boundary(), signal())).rejects.toThrow('订阅');
  } finally {await f.close();}
}, 30000);

it.each(['meta-muse-connector', 'claude-duet-connector'] as const)('%s is an offline-capable manual MCP handoff without invented remote triggering', async profile => {
  const f = await fixture(profile);
  try {
    const q = input(f.configure().id); expect(await f.bridge!.ask(q, f.boundary(), signal())).toMatchObject({delivery: 'manual', officialIdentity: 'unverified'});
    expect(f.transport.sent).toHaveLength(0);
    const claim = f.bridge!.take(f.first.auth.handle, {spaceId: q.spaceId, requestId: q.id}); f.bridge!.beforeWrite(f.first.auth.handle, [claim.ticket]); f.bridge!.discard([claim.ticket]);
    const answer = result(claim.payload); expect(f.bridge!.report(f.first.auth.handle, answer)).toMatchObject({businessCompletion: 'not_attested'});
    expect(f.bridge!.report(f.first.auth.handle, answer)).toMatchObject({received: true});
    expect(() => f.bridge!.report(f.first.auth.handle, {...answer, text: 'conflicting duplicate'})).toThrow();
    expect(f.bridge!.list('unified', f.boundary()).requests[0]?.result?.text).toBe(answer.text);
  } finally {await f.close();}
}, 30000);

it('legacy data-only OAuth cannot silently gain result or event authority', async () => {
  const f = await fixture('grok-personal-bot-mcp', 'data:read');
  try {expect(f.configure).toThrow('授权回答'); expect(f.transport.sent).toHaveLength(0);} finally {await f.close();}
}, 30000);

it('offline Duet candidate supports an actual legacy MCP SDK roundtrip without attesting Duet account compatibility', async () => {
  const f = await fixture('claude-duet-connector'), client = new LegacyClient({name: 'offline-candidate', version: '1'});
  try {
    const q = input(f.configure().id); await f.bridge!.ask(q, f.boundary(), signal());
    const transport = new LegacyTransport(new URL(f.config.resource), {requestInit: {headers: {Authorization: 'Bearer ' + f.first.token.access_token}}});
    await client.connect(transport as unknown as Parameters<LegacyClient['connect']>[0]);
    const take = await client.callTool({name: 'anyvia_take_question', arguments: {spaceId: q.spaceId, requestId: q.id}});
    expect(take.isError).not.toBe(true); const content = take.content as Array<{text: string}>, payload = JSON.parse(content[0]!.text);
    const answer = await client.callTool({name: 'anyvia_report_answer', arguments: {spaceId: q.spaceId, requestId: q.id, resultNonce: payload.resultNonce, text: 'Legacy SDK answer only', outcome: 'answered'}});
    expect(answer.isError).not.toBe(true); expect(f.bridge!.inspect(q.spaceId, q.id, f.boundary()).officialIdentity).toBe('unverified');
  } finally {await client.close(); await f.close();}
}, 30000);

it('question and trigger intents roll back with projection audit failure and cannot leave an orphan trigger', async () => {
  const f = await fixture();
  try {
    const q = input(f.configure().id), before = f.db.prepare('SELECT count(*) n FROM personal_dispatches').get();
    // Fail the second intent after the first was created, not just the projection preparation.
    f.db.exec("CREATE TRIGGER fail_product_trigger BEFORE INSERT ON personal_dispatches WHEN NEW.id LIKE 'trigger:%' BEGIN SELECT RAISE(ABORT,'test batch rollback');END;");
    await expect(f.bridge!.ask(q, f.boundary(), signal())).rejects.toThrow('test batch rollback');
    expect(f.db.prepare('SELECT count(*) n FROM personal_dispatches').get()).toEqual(before);
    expect(f.db.prepare("SELECT id FROM personal_product_bridge_objects WHERE kind='request'").all()).toHaveLength(0);
    expect(f.transport.sent).toHaveLength(0);
  } finally {await f.close();}
}, 30000);

it('a claimed reply expires and a revoked family cannot pass the final MCP socket guard', async () => {
  const f = await fixture('claude-duet-connector');
  try {
    const q = input(f.configure().id); await f.bridge!.ask(q, f.boundary(), signal());
    const claim = f.bridge!.take(f.first.auth.handle, {spaceId: q.spaceId, requestId: q.id});
    f.advance(61000); expect(() => f.bridge!.report(f.first.auth.handle, result(claim.payload))).toThrow();
    expect(() => f.bridge!.beforeWrite(f.first.auth.handle, [claim.ticket])).toThrow();
    f.products.restrict('unified', f.connection.connection.id, 1, 'pause', f.boundary());
    expect(() => f.bridge!.beforeWrite(f.first.auth.handle, [claim.ticket])).toThrow();
    expect(f.bridge!.inspect(q.spaceId, q.id, f.boundary()).result).toBeNull();
    expect(f.dispatch.inspect(q.id).state).toBe('unknown');
  } finally {await f.close();}
}, 30000);

it('dot subscription survives bridge restart, rotates signatures and stops new events at its granted expiry', async () => {
  const f = await fixture('chatgpt-dot-plugin');
  try {
    const route = f.configure(), args = {name: 'anyvia.question.created', arguments: {spaceId: 'unified', routeId: route.id}, delivery: {mode: 'webhook', url: 'https://receiver.example/callback', secret}, ttlMs: 30000};
    await f.bridge!.subscribe(f.first.auth.handle, args, signal());
    const next = 'whsec_' + Buffer.alloc(32, 8).toString('base64');
    await f.bridge!.subscribe(f.first.auth.handle, {...args, delivery: {...args.delivery, secret: next}}, signal());
    const restarted = new PersonalProductBridge(f.db, f.vault, f.products, f.identity, f.dispatch, f.transport);
    try {
      await restarted.ask(input(route.id), f.boundary(), signal());
      const event = f.transport.sent.at(-1)!; expect(event.headers['webhook-signature']!.split(' ')).toHaveLength(2);
      f.advance(30001); await expect(restarted.ask({...input(route.id), expiresAt: 1_900_000_090_000}, f.boundary(), signal())).rejects.toThrow('订阅');
    } finally {restarted.dispose();}
  } finally {await f.close();}
}, 30000);

it('reopening the persisted vault preserves receipts but requires fresh authority after gateway generation changes', async () => {
  const f = await fixture();
  try {
    const q = input(f.configure().id); f.transport.timeout = true; await f.bridge!.ask(q, f.boundary(), signal());
    const db = new Database(f.db.serialize()), vault = new PersonalVault(db, () => 1_900_000_000_000);
    const identity = new PersonalMcpIdentity(db, vault, f.config, () => 'public-owner-digest');
    const products = new PersonalProductConnections(db, vault, identity), dispatch = new PersonalDispatch(db, vault, () => 1_900_000_000_000);
    const bridge = new PersonalProductBridge(db, vault, products, identity, dispatch, f.transport);
    try {
      await vault.unlock('public-mcp-consumer-fixture');
      const s = vault.status(), expected = {nodeId: s.nodeId!, authorityEpoch: s.authorityEpoch, vaultGeneration: s.vaultGeneration, restrictionSequence: s.restrictionSequence};
      expect(expected.vaultGeneration).toBeGreaterThan(f.boundary().vaultGeneration);
      expect(bridge.inspect(q.spaceId, q.id, expected).delivery).toBe('unknown');
      expect(bridge.list(q.spaceId, expected).routes[0]?.available).toBe(false);
      await expect(bridge.ask(q, expected, signal())).rejects.toThrow();
      expect(() => identity.authenticateBearer('Bearer ' + f.first.token.access_token, f.config.resource, 'data:read')).toThrow();
      expect(f.transport.sent).toHaveLength(1);
    } finally {bridge.dispose(); identity.dispose(); vault.dispose(); db.close();}
  } finally {await f.close();}
}, 30000);
