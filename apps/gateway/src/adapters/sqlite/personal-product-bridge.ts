import {createHash, createHmac, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import type Database from 'better-sqlite3';
import type {PersonalWriteBoundary, PersonalDispatchBinding, PersonalProductQuestionView} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalProductConnections} from './personal-product-connections.js';
import {dispatchEffectDigest, type PersonalDispatch} from './personal-dispatch.js';
import type {PersonalMcpIdentity} from './personal-mcp-identity.js';
import type {McpAuthHandle} from '../../modules/shared/mcp-identity.js';
import {productWebhookUrl, type ProductWebhookTransport} from '../../modules/shared/product-webhook.js';
import {ClientError} from '../../modules/shared/client-error.js';

type Boundary = PersonalWriteBoundary;
type Route = {id: string; spaceId: string; connectionId: string; epoch: number; familyId: string; target: string; mode: 'grok' | 'dot' | 'manual'; expected: Boundary; stopped: boolean; url?: string; key?: string};
type Subscription = {id: string; spaceId: string; routeId: string; familyId: string; url: string; secret: string; expiresAt: number; stopped: boolean; verifiedAt: number; previousSecret?: string; rotateUntil?: number};
type Question = {id: string; spaceId: string; routeId: string; expected: Boundary; expiresAt: number; fingerprint: string; nonceHash: string; triggerId: string; delivery: 'pending' | 'accepted' | 'rejected' | 'unknown' | 'manual'; stopped: boolean; claimed: boolean; result: null | {text: string; outcome: 'answered' | 'failed'; receivedAt: number; evidence: 'authenticated_principal_report'}; subscriptionId?: string; subscriptionDigest?: string};
type Stored = Route | Subscription | Question;
const fail = () => new ClientError('产品请求的权限、目标、版本或期限已变化', 409);
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const same = (a: string, b: string) => Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/;
const bounded = (v: unknown, max: number): v is string => typeof v === 'string' && !!v.trim() && Buffer.byteLength(v) <= max;
function signingKey(secret: string) {
  if (!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret)) throw fail();
  const bytes = Buffer.from(secret.slice(6), 'base64');
  if (bytes.length < 24 || bytes.length > 64 || bytes.toString('base64') !== secret.slice(6)) throw fail();
  return bytes;
}
export function productEventHeaders(secret: string, id: string, body: string, now: number, subscriptionId: string) {
  const timestamp = String(Math.floor(now / 1000));
  return {'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': 'v1,' + createHmac('sha256', signingKey(secret)).update(`${id}.${timestamp}.${body}`).digest('base64'), 'X-MCP-Subscription-Id': subscriptionId};
}

/** Encrypted product projections over the existing Dispatch authority, never a second execution queue. */
export class PersonalProductBridge {
  private readonly pending = new Set<AbortController>();
  private readonly unsubscribe: () => void;
  private closed = false;
  private readonly claims = new Map<string, {handle: McpAuthHandle; binding: PersonalDispatchBinding; spaceId: string; requestId: string}>();
  constructor(private db: Database.Database, private vault: PersonalVault, private products: PersonalProductConnections,
    private identity: PersonalMcpIdentity, private dispatch: PersonalDispatch, private transport: ProductWebhookTransport) {
    if (![vault, products, identity, dispatch].every(s => s.usesDatabase(db))) throw Error('Product bridge database mismatch');
    this.unsubscribe = identity.onInvalidated(() => {for (const p of this.pending) p.abort(); this.claims.clear();});
  }
  dispose() {this.closed = true; this.unsubscribe(); for (const p of this.pending) p.abort(); this.claims.clear();}
  private atomic<T>(action: () => T): T {
    return this.vault.withObservedTime((time, wall) => {
      if (wall < time || this.closed) throw fail();
      return this.db.transaction(action).immediate();
    });
  }
  private time() {return this.vault.withObservedTime((time, wall) => {if (wall < time || this.closed) throw fail(); return time;});}
  private boundary(expected: Boundary) {this.vault.assertOwnerWriteBoundary(expected); if (this.vault.status().restoreQuarantined || this.closed) throw fail();}
  private read<T extends Stored>(spaceId: string, id: string, kind: string) {
    if (!idPattern.test(id)) throw fail();
    const row = this.db.prepare('SELECT revision FROM personal_product_bridge_objects WHERE id=? AND space_id=? AND kind=?').get(id, spaceId, kind) as {revision: number} | undefined;
    const body = this.vault.readCaseObject<T>(spaceId, 'product-bridge:' + id);
    if (!row || !body || body.revision !== row.revision || body.value.id !== id || body.value.spaceId !== spaceId) throw fail();
    return body;
  }
  private save(kind: string, value: Stored) {
    const old = this.db.prepare('SELECT revision,space_id,kind FROM personal_product_bridge_objects WHERE id=?').get(value.id) as {revision: number; space_id: string; kind: string} | undefined;
    if (old && (old.space_id !== value.spaceId || old.kind !== kind)) throw fail();
    if (!old && (this.db.prepare('SELECT count(*) n FROM personal_product_bridge_objects').get() as {n: number}).n >= 2048) throw new ClientError('产品请求存储容量已满', 429);
    const revision = (old?.revision ?? 0) + 1;
    this.vault.writeCaseObject(value.spaceId, 'product-bridge:' + value.id, revision, value);
    this.db.prepare('INSERT INTO personal_product_bridge_objects VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision').run(value.id, value.spaceId, kind, revision);
    this.db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run('product_bridge.' + kind, value.id, revision, this.time());
  }
  private route(spaceId: string, id: string) {
    return this.atomic(() => {
    const r = this.read<Route>(spaceId, id, 'route').value;
    this.boundary(r.expected);
    const c = this.products.authorized(spaceId, r.connectionId, r.expected);
    if (r.stopped || c.epoch !== r.epoch || c.familyId !== r.familyId) throw fail();
    return r;
    });
  }
  private principal(handle: McpAuthHandle, route: Route, scope: 'product:respond' | 'events:subscribe' | 'data:read') {
    const auth = this.identity.assertScope(handle, scope);
    if (auth.principal.sessionId !== route.familyId) throw fail();
    return auth;
  }
  configure(input: {id: string; spaceId: string; connectionId: string; target: string; url?: string; key?: string}, expected: Boundary) {
    this.time();
    if (!idPattern.test(input.id) || !bounded(input.target, 200)) throw fail();
    return this.atomic(() => {
      this.boundary(expected);
      const c = this.products.authorized(input.spaceId, input.connectionId, expected);
      const mode = c.profileId === 'chatgpt-dot-plugin' ? 'dot' : c.profileId.startsWith('grok-') ? 'grok' : 'manual';
      const scopes = this.identity.ownerConnectionBinding(c.familyId, expected).scope.split(' ');
      if (!scopes.includes('product:respond') || mode === 'dot' && !scopes.includes('events:subscribe')) throw new ClientError('请先为该安装明确授权回答回流；dot 另需事件订阅权限', 409);
      if (mode === 'grok') {if (!bounded(input.url, 2048) || !bounded(input.key, 4096) || /\s/.test(input.key)) throw fail(); productWebhookUrl(input.url);}
      else if (input.url !== undefined || input.key !== undefined) throw fail();
      if (this.db.prepare('SELECT id FROM personal_product_bridge_objects WHERE id=?').get(input.id)) throw fail();
      const route: Route = {...input, target: input.target.trim(), epoch: c.epoch, familyId: c.familyId, mode, expected: structuredClone(expected), stopped: false};
      this.save('route', route);
      return this.routeView(route);
    });
  }
  private routeView(r: Route) {
    let available = false;
    try {this.route(r.spaceId, r.id); available = true;} catch { /* Historical route, never renewed implicitly. */ }
    return {id: r.id, connectionId: r.connectionId, target: r.target, mode: r.mode, stopped: r.stopped, available, officialIdentity: 'unverified' as const, remoteCancel: 'unsupported' as const};
  }
  list(spaceId: string, expected: Boundary) {
    return this.atomic(() => {
    this.time(); this.boundary(expected); this.vault.attachmentScope(spaceId);
    const rows = this.db.prepare("SELECT id FROM personal_product_bridge_objects WHERE space_id=? AND kind='route' ORDER BY rowid DESC LIMIT 100").all(spaceId) as {id: string}[];
    const requests = this.db.prepare("SELECT id FROM personal_product_bridge_objects WHERE space_id=? AND kind='request' ORDER BY rowid DESC LIMIT 20").all(spaceId) as {id: string}[];
    return {routes: rows.map(row => this.routeView(this.read<Route>(spaceId, row.id, 'route').value)), requests: requests.map(row => this.inspect(spaceId, row.id, expected))};
    });
  }
  private host(route: Route) {return {hostId: 'product:' + route.id, connectionId: route.connectionId};}
  private prepareDispatch(id: string, route: Route, payload: unknown, expiresAt: number) {
    const host = this.host(route);
    return {grant: {...host, sessionId: route.familyId, nativeRequestId: null, spaceId: route.spaceId,
      purpose: 'product-question', recordIds: [], parameterDigest: dispatchEffectDigest(payload), expiresAt, maxCalls: 1, maxCostMicros: 0, costUnit: 'unknown'},
      intent: {id, ...host, sessionId: route.familyId, nativeRequestId: null, recordRevisions: {}, expiresAt, maxCostMicros: 0, payload}};
  }
  async ask(input: {id: string; spaceId: string; routeId: string; question: string; expiresAt: number}, expected: Boundary, signal: AbortSignal) {
    const time = this.time();
    if (this.pending.size >= 16) throw new ClientError('当前产品请求过多，请稍后明确发起新请求', 429);
    if (!idPattern.test(input.id) || input.id.length > 100 || !bounded(input.question, 12000) || !Number.isSafeInteger(input.expiresAt) || input.expiresAt <= time || input.expiresAt > time + 86400000) throw fail();
    const fingerprint = dispatchEffectDigest(input);
    const created = this.dispatch.createEnqueueBatchAtomic(() => {
      this.boundary(expected);
      const route = this.route(input.spaceId, input.routeId);
      if (this.db.prepare('SELECT id FROM personal_product_bridge_objects WHERE id=?').get(input.id)) {
        const prior = this.read<Question>(input.spaceId, input.id, 'request').value;
        if (prior.fingerprint !== fingerprint) throw fail();
        return []; // Never replay a trigger, including after a lost response or restart.
      }
      const nonce = randomBytes(32).toString('base64url');
      const q: Question = {id: input.id, spaceId: input.spaceId, routeId: route.id, expected: structuredClone(expected), expiresAt: input.expiresAt,
        fingerprint, nonceHash: hash(nonce), triggerId: 'trigger:' + input.id, delivery: route.mode === 'manual' ? 'manual' : 'pending', stopped: false, claimed: false, result: null};
      if (route.mode === 'dot') {
        const subscriptions = this.db.prepare("SELECT id FROM personal_product_bridge_objects WHERE space_id=? AND kind='subscription'").all(route.spaceId) as {id: string}[];
        const active = subscriptions.map(row => this.read<Subscription>(route.spaceId, row.id, 'subscription').value).filter(s => s.routeId === route.id && s.familyId === route.familyId && !s.stopped && s.expiresAt > time);
        if (active.length !== 1) throw new ClientError('请先让目标 dot 订阅此路由；一条路由只能有一个当前订阅', 409);
        q.subscriptionId = active[0]!.id; q.subscriptionDigest = dispatchEffectDigest({url: active[0]!.url, secret: active[0]!.secret});
      }
      const dispatches = [this.prepareDispatch(q.id, route, {requestId: q.id, spaceId: q.spaceId, question: input.question, resultNonce: nonce}, q.expiresAt)];
      if (route.mode !== 'manual') dispatches.push(this.prepareDispatch(q.triggerId, route, {requestId: q.id, spaceId: q.spaceId, routeId: route.id}, q.expiresAt));
      this.save('request', q);
      return dispatches;
    });
    if (created.length) await this.deliver(input.spaceId, input.id, signal);
    return this.inspect(input.spaceId, input.id, expected);
  }
  private current(spaceId: string, id: string) {
    return this.atomic(() => {
    const q = this.read<Question>(spaceId, id, 'request').value;
    this.boundary(q.expected);
    if (q.stopped || q.expiresAt <= this.time()) throw fail();
    return {q, route: this.route(spaceId, q.routeId)};
    });
  }
  private async deliver(spaceId: string, id: string, signal: AbortSignal) {
    const initial = this.current(spaceId, id);
    if (initial.route.mode === 'manual') return;
    const controller = new AbortController(), abort = () => controller.abort();
    this.pending.add(controller); signal.addEventListener('abort', abort, {once: true}); if (signal.aborted) abort();
    let state: Question['delivery'] = 'unknown';
    try {
      let url: string, body: string, headers: Record<string, string>;
      if (initial.route.mode === 'grok') {
        url = initial.route.url!; body = JSON.stringify({requestId: id, spaceId, routeId: initial.route.id}); headers = {Authorization: 'Bearer ' + initial.route.key!};
      } else {
        const s = this.read<Subscription>(spaceId, initial.q.subscriptionId!, 'subscription').value;
        this.assertSubscription(initial.q, s);
        url = s.url; body = JSON.stringify({eventId: id, name: 'anyvia.question.created', timestamp: new Date(this.time()).toISOString(), data: {requestId: id, spaceId, routeId: s.routeId}, cursor: null});
        const signedAt = this.time();
        headers = productEventHeaders(s.secret, id, body, signedAt, s.id);
        if (s.previousSecret && (s.rotateUntil ?? 0) > signedAt) headers['webhook-signature'] += ' ' + productEventHeaders(s.previousSecret, id, body, signedAt, s.id)['webhook-signature'];
      }
      const response = await this.transport.post(url, body, headers, send => {
        const {q, route} = this.current(spaceId, id);
        if (q.delivery !== 'pending') throw fail();
        if (route.mode === 'dot') this.assertSubscription(q, this.read<Subscription>(spaceId, q.subscriptionId!, 'subscription').value);
        const consumed = this.dispatch.consumeQueuedAtomic(() => ({dispatchId: q.triggerId, host: this.host(route)}));
        this.dispatch.withConsumedDelivery(q.triggerId, this.host(route), consumed.binding, send);
      }, controller.signal);
      state = initial.route.mode === 'grok' ? response.status === 200 ? 'accepted' : 'rejected' : response.status >= 200 && response.status < 300 ? 'accepted' : 'rejected';
    } catch { /* Unknown is retained, including cancellation after the socket handoff. */ }
    finally {signal.removeEventListener('abort', abort); this.pending.delete(controller);}
    try {this.atomic(() => {const q = this.read<Question>(spaceId, id, 'request').value; this.boundary(q.expected); q.delivery = state; this.save('request', q);});} catch { /* Revoked/locked authority never writes through a stale boundary. */ }
  }
  private assertSubscription(q: Question, s: Subscription) {
    if (s.stopped || s.expiresAt <= this.time() || s.routeId !== q.routeId || dispatchEffectDigest({url: s.url, secret: s.secret}) !== q.subscriptionDigest) throw fail();
  }
  take(handle: McpAuthHandle, input: {spaceId: string; requestId: string}) {
    const consumed = this.identity.withAuthenticated(handle, () => this.dispatch.consumeQueuedAtomic(() => {
      const {q, route} = this.current(input.spaceId, input.requestId); this.principal(handle, route, 'data:read');
      if (q.claimed || q.result || this.claims.size >= 128) throw fail();
      q.claimed = true; this.save('request', q);
      return {dispatchId: q.id, host: this.host(route)};
    }));
    const ticket = randomUUID(); this.claims.set(ticket, {handle, binding: consumed.binding, spaceId: input.spaceId, requestId: input.requestId});
    return {payload: consumed.payload, ticket};
  }
  beforeWrite(handle: McpAuthHandle, tickets: string[]) {
    this.identity.assertCurrent(handle);
    for (const ticket of tickets) {
      const claim = this.claims.get(ticket); if (!claim || claim.handle !== handle) throw fail();
      const {q, route} = this.current(claim.spaceId, claim.requestId); this.principal(handle, route, 'data:read');
      this.dispatch.withConsumedDelivery(q.id, this.host(route), claim.binding, () => {});
    }
  }
  discard(tickets: string[]) {for (const ticket of tickets) this.claims.delete(ticket);}
  report(handle: McpAuthHandle, input: {spaceId: string; requestId: string; resultNonce: string; text: string; outcome: 'answered' | 'failed'}) {
    if (!bounded(input.text, 16000) || !/^[A-Za-z0-9_-]{43}$/.test(input.resultNonce) || !['answered', 'failed'].includes(input.outcome)) throw fail();
    return this.identity.withAuthenticated(handle, () => this.atomic(() => {
      const {q, route} = this.current(input.spaceId, input.requestId); this.principal(handle, route, 'product:respond');
      if (!q.claimed || !same(q.nonceHash, hash(input.resultNonce))) throw fail();
      if (q.result) {if (q.result.text !== input.text || q.result.outcome !== input.outcome) throw fail();}
      else {q.result = {text: input.text, outcome: input.outcome, receivedAt: this.time(), evidence: 'authenticated_principal_report'}; this.save('request', q);}
      // Self-reports never reconcile Dispatch, refund unknown budget, or mark a Case complete.
      return {requestId: q.id, received: true, businessCompletion: 'not_attested'};
    }));
  }
  inspect(spaceId: string, id: string, expected: Boundary): PersonalProductQuestionView {
    return this.atomic((): PersonalProductQuestionView => {
    this.time(); this.boundary(expected);
    const q = this.read<Question>(spaceId, id, 'request').value;
    return {id: q.id, routeId: q.routeId, delivery: q.delivery, claimed: q.claimed, stopped: q.stopped, expiresAt: q.expiresAt,
      result: q.result, officialIdentity: 'unverified', businessCompletion: 'not_attested', remoteCancel: 'unsupported'};
    });
  }
  stop(spaceId: string, id: string, expected: Boundary) {
    this.time();
    const q = this.atomic(() => {
      this.boundary(expected);
      const q = this.read<Question>(spaceId, id, 'request').value; q.stopped = true; this.save('request', q);
      return q;
    });
    // Restrict the product projection first; interrupted cancellation cannot re-enable delivery.
    for (const dispatchId of [q.id, q.triggerId]) {if (!this.db.prepare('SELECT id FROM personal_dispatches WHERE id=?').get(dispatchId)) continue; const d = this.dispatch.inspect(dispatchId); if (d.state === 'pending') this.dispatch.cancelOwner(d.id, d.revision, expected);}
    return this.inspect(spaceId, id, expected);
  }
  disableRoute(spaceId: string, id: string, expected: Boundary) {
    return this.atomic(() => {
      this.boundary(expected);
      const route = this.read<Route>(spaceId, id, 'route').value;
      route.stopped = true; this.save('route', route);
      return this.routeView(route);
    });
  }
  async subscribe(handle: McpAuthHandle, input: {name: string; arguments: {spaceId: string; routeId: string}; delivery: {mode: string; url: string; secret: string}; cursor?: string | null | undefined; ttlMs?: number | null | undefined}, signal: AbortSignal) {
    if (input.name !== 'anyvia.question.created' || input.delivery.mode !== 'webhook' || input.cursor != null) throw fail();
    const route = this.route(input.arguments.spaceId, input.arguments.routeId); const auth = this.principal(handle, route, 'events:subscribe');
    if (route.mode !== 'dot') throw fail();
    const url = productWebhookUrl(input.delivery.url).href; signingKey(input.delivery.secret);
    const id = 'sub_' + hash(JSON.stringify([auth.principal.id, url, input.name, input.arguments.spaceId, input.arguments.routeId]));
    const now = this.time();
    if (input.ttlMs != null && (!Number.isSafeInteger(input.ttlMs) || input.ttlMs <= 0)) throw fail();
    const old = this.db.prepare("SELECT id FROM personal_product_bridge_objects WHERE id=? AND kind='subscription'").get(id) ? this.read<Subscription>(route.spaceId, id, 'subscription').value : undefined;
    const needsVerification = !old || old.stopped || old.secret !== input.delivery.secret || now - old.verifiedAt >= 300000;
    if (needsVerification) {
    const challenge = randomBytes(32).toString('base64url'), eventId = 'verify_' + randomUUID(), body = JSON.stringify({type: 'verification', challenge});
    const response = await this.transport.post(url, body, productEventHeaders(input.delivery.secret, eventId, body, this.time(), id), send => {
      this.principal(handle, this.route(route.spaceId, route.id), 'events:subscribe'); signal.throwIfAborted(); send();
    }, signal);
    let echoed: unknown; try {echoed = JSON.parse(response.body).challenge;} catch {throw fail();}
    if (response.status < 200 || response.status >= 300 || typeof echoed !== 'string' || !same(echoed, challenge)) throw fail();
    }
    return this.identity.withAuthenticated(handle, () => this.atomic(() => {
      this.principal(handle, this.route(route.spaceId, route.id), 'events:subscribe');
      signal.throwIfAborted();
      const expiresAt = Math.min(this.time() + Math.min(input.ttlMs ?? 3600000, 3600000), this.identity.ownerConnectionBinding(route.familyId, route.expected).expiresAt);
      this.save('subscription', {id, spaceId: route.spaceId, routeId: route.id, familyId: route.familyId, url, secret: input.delivery.secret, expiresAt, stopped: false, verifiedAt: needsVerification ? now : old!.verifiedAt,
        ...(old && old.secret !== input.delivery.secret && !old.stopped ? {previousSecret: old.secret, rotateUntil: now + 60000} : old?.previousSecret && (old.rotateUntil ?? 0) > now ? {previousSecret: old.previousSecret, rotateUntil: old.rotateUntil!} : {})});
      return {id, refreshBefore: new Date(expiresAt).toISOString(), cursor: null, truncated: false};
    }));
  }
  unsubscribeEvent(handle: McpAuthHandle, input: {name: string; arguments: {spaceId: string; routeId: string}; delivery: {mode: string; url: string}}) {
    return this.identity.withAuthenticated(handle, () => this.atomic(() => {
      if (input.name !== 'anyvia.question.created' || input.delivery.mode !== 'webhook') throw fail();
      const route = this.route(input.arguments.spaceId, input.arguments.routeId), auth = this.principal(handle, route, 'events:subscribe');
      const id = 'sub_' + hash(JSON.stringify([auth.principal.id, productWebhookUrl(input.delivery.url).href, input.name, input.arguments.spaceId, input.arguments.routeId]));
      const row = this.db.prepare("SELECT space_id FROM personal_product_bridge_objects WHERE id=? AND kind='subscription'").get(id) as {space_id: string} | undefined;
      if (!row) return {};
      const sub = this.read<Subscription>(row.space_id, id, 'subscription').value;
      this.principal(handle, this.route(sub.spaceId, sub.routeId), 'events:subscribe'); sub.stopped = true; this.save('subscription', sub); return {};
    }));
  }
}
