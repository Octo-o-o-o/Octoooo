import { afterEach, expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, chmodSync, rmSync, existsSync } from '../src/test-support/fs-fixtures.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { Gateway } from '../src/gateway.js';
import { request as tlsRequest } from 'node:https';
import { WebSocket } from 'ws';
import { deviceHttpAllowed, deviceIngressConfig, deviceSocketAllowed, deviceTlsOptions } from '../src/device-ingress.js';
import { r6Gateway, owner, source, Inbox } from './helpers/r6-gateway.js';
const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn(); });
test('device ingress opt-in and exact operation allowlist', () => {
  expect(deviceIngressConfig({ OCTO_DEVICE_TLS_KEY_FILE: '/nonexistent' })).toBeUndefined();
  expect(() => deviceIngressConfig({ OCTO_DEVICE_TLS_ENABLED: 'true' })).toThrow();
  expect(() => deviceTlsOptions({ host: '0.0.0.0', port: 443, keyFile: '', certFile: '' }, '0.0.0.0')).toThrow('loopback');
  for (const path of ['/v1/events', '/v1/owner/activities', '/v2/owner/usage', '/v1/pairings', '/v1/replies', '/v1/context', '/', '/v2/usage/../owner/usage', '/v2/agent-control/unknown', '/v2/agent-control/projects']) expect(deviceHttpAllowed('GET', path)).toBe(false);
  for (const path of ['/v2/agent-input/catalog', '/v2/agent-input/queue', '/v2/agent-input/request']) expect(deviceHttpAllowed('GET', path)).toBe(true);
  for (const path of ['/v2/agent-input/requests', '/v2/agent-input/actions']) expect(deviceHttpAllowed('POST', path)).toBe(true);
  expect(deviceHttpAllowed('POST', '/v2/agent-control/projects')).toBe(false);
  expect(deviceHttpAllowed('GET', '/v3/device/personal/artifacts')).toBe(true);
  expect(deviceHttpAllowed('GET', '/v3/device/personal/artifacts?grantId=synthetic&content=1')).toBe(true);
  expect(deviceHttpAllowed('POST', '/v3/device/personal/artifacts')).toBe(false);
  expect(deviceHttpAllowed('GET', '/v3/owner/personal/device-artifacts')).toBe(false);
  expect(deviceHttpAllowed('GET', '/v3/device/personal/artifacts/extra')).toBe(false);
  expect(deviceHttpAllowed('GET', '/v2/presentation/bootstrap')).toBe(true);
  expect(deviceHttpAllowed('POST', '/v2/presentation/speech-jobs')).toBe(true);
  expect(deviceHttpAllowed('GET', '/v2/owner/presentation/profiles')).toBe(false);
  expect(deviceHttpAllowed('POST', '/v2/owner/presentation/profiles')).toBe(false);
  expect(deviceHttpAllowed('GET', '/v2/presentation/bootstrap/extra')).toBe(false);
  for (const type of ['reply.submit', 'audio.begin', 'owner.auth', 'assistant.status', 'assistant.turn', 'assistant.confirm']) expect(deviceSocketAllowed(type)).toBe(false);
  for (const type of ['agent-input.audio.begin', 'audio.chunk', 'audio.end', 'audio.cancel', 'assistant.cancel']) expect(deviceSocketAllowed(type)).toBe(true);
});
test('TLS device listener denies owner/source credentials and forbidden WS operations', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'octoooo-tls-fixture-')); cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const keyFile = join(dir, 'key.pem'), certFile = join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  chmodSync(keyFile, 0o600); chmodSync(certFile, 0o600);
  const f = await r6Gateway(undefined, { allowedOrigins: ['https://web.example.test'], ingress: { host: '127.0.0.1', port: 0, keyFile, certFile } }); cleanup.push(f.close);
  const device = await f.pair('tls-native');
  const address = f.gateway.deviceAddress()!;
  async function request(path: string, token: string, method = 'GET', extra: Record<string, string> = {}) {
    return new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = tlsRequest(address.url + path, { method, rejectUnauthorized: false, headers: { Authorization: `Bearer ${token}`, 'x-octo-device-id': device.id, 'Octoooo-Protocol-Version': '1.1.0', ...extra } }, res => {
        let body = ''; res.on('data', chunk => { body += String(chunk); }); res.on('end', () => resolve({ status: res.statusCode!, body }));
      }); req.on('error', reject); req.end();
    });
  }
  const preflight = { origin: 'https://web.example.test', 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization,x-octo-device-id,octoooo-protocol-version' };
  expect((await request('/v2/sync/snapshot', '', 'OPTIONS', preflight)).status).toBe(204);
  expect((await request('/v2/device/push', '', 'OPTIONS', { ...preflight, 'access-control-request-method': 'DELETE' })).status).toBe(204);
  expect((await request('/v1/owner/activities', '', 'OPTIONS', preflight)).status).toBe(404);
  expect((await request('/v2/sync/snapshot', '', 'OPTIONS', { ...preflight, 'access-control-request-method': 'POST' })).status).toBe(404);
  expect((await request('/v2/sync/snapshot', '', 'OPTIONS', { ...preflight, origin: 'https://untrusted.example.test' })).status).toBe(403);
  expect((await request('/v2/sync/snapshot', '', 'OPTIONS', { ...preflight, 'access-control-request-headers': 'x-owner-only' })).status).toBe(403);
  for (const token of [owner, source, 'wrong']) for (const path of ['/v2/sync/snapshot', '/v1/quota', '/v2/device/push']) expect((await request(path, token)).status).toBe(401);
  for (const path of ['/v1/owner/activities', '/v1/context', '/v1/events', '/v1/replies', '/v2/aindle/usage', '/v1/pairings']) expect((await request(path, owner, 'POST')).status).toBe(404);
  expect((await request('/v2/sync/snapshot?limit=50', device.token)).status).toBe(200);
  const socket = new WebSocket(address.url.replace('https:', 'wss:') + '/ws', { rejectUnauthorized: false }); cleanup.push(() => socket.terminate()); const inbox = new Inbox(socket);
  await inbox.next('hello'); socket.send(JSON.stringify({ type: 'auth', device_id: device.id, token: owner }));
  expect((await inbox.next('error')).code).toBe('auth_failed');
  const good = new WebSocket(address.url.replace('https:', 'wss:') + '/ws', { rejectUnauthorized: false }); cleanup.push(() => good.terminate()); const messages = new Inbox(good);
  await messages.next('hello'); good.send(JSON.stringify({ type: 'auth', device_id: device.id, token: device.token, protocol_version: '1.1.0', capabilities: ['device_profile', 'presentation_tiers'] }));
  await messages.next('auth.ok'); await messages.next('sync');
  good.send(JSON.stringify({ type: 'reply.submit', text: 'must not execute' }));
  expect((await messages.next('error')).error).toContain('仅支持');
  const revoked = await f.request(`/v1/devices/${device.id}/revoke`, owner, 'POST'); expect(revoked.status).toBe(200);
  expect((await request('/v2/sync/snapshot', device.token)).status).toBe(401);
}, 20000);


test('failed TLS bind releases the main listener without persistence and permits an explicit retry', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'octoooo-tls-bind-')); cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const keyFile = join(dir, 'key.pem'), certFile = join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyFile, '-out', certFile, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  chmodSync(keyFile, 0o600); chmodSync(certFile, 0o600);
  const blocker = createServer(); await new Promise<void>(done => blocker.listen(0, '127.0.0.1', done));
  cleanup.push(async () => { if (blocker.listening) await new Promise<void>(done => blocker.close(() => done())); });
  const databasePath = join(dir, 'state.sqlite'), eventLogPath = join(dir, 'events.jsonl');
  const gateway = new Gateway({ host: '127.0.0.1', port: 0, databasePath, eventLogPath, providerInventoryPath: join(process.cwd(), 'devices.yaml'),
    sourceToken: source, ownerToken: owner, pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null,
    deviceIngress: { host: '127.0.0.1', port: (blocker.address() as { port: number }).port, keyFile, certFile } });
  cleanup.push(() => gateway.stop());
  await expect(gateway.start()).rejects.toMatchObject({ code: 'EADDRINUSE' });
  expect(() => gateway.address()).toThrow('尚未监听'); expect(gateway.deviceAddress()).toBeNull();
  expect(existsSync(databasePath)).toBe(false); expect(existsSync(eventLogPath)).toBe(false);
  await new Promise<void>(done => blocker.close(() => done()));
  const address = await gateway.start(); expect((await fetch(address.url + '/health')).status).toBe(200);
  expect(gateway.deviceAddress()).not.toBeNull();
});
