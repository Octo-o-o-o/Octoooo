import {createServer} from 'node:https';
import type {RequestOptions} from 'node:https';
import {expect, it} from 'vitest';
import {HttpsProductWebhook} from '../apps/gateway/src/adapters/product-webhook.js';
import {publicTlsFixture} from './w13-public-tls-fixture.js';

it('product webhook refuses local destinations and invalid schemes before any write', async () => {
  const transport = new HttpsProductWebhook(); let writes = 0;
  for (const url of ['http://public.example/', 'https://u:p@public.example/', 'https://public.example:8443/', 'https://127.0.0.1/', 'https://[::1]/', 'https://169.254.169.254/']) {
    await expect(transport.post(url, '{}', {}, send => {writes++; send();}, new AbortController().signal)).rejects.toThrow();
  }
  expect(writes).toBe(0);
});

it('real TLS transport invokes authority guard after handshake, never follows redirects, bounds response and honors abort', async () => {
  const {cert, key} = publicTlsFixture('localhost'); let requests = 0, mode: 'redirect' | 'large' = 'redirect';
  const server = createServer({cert, key}, (req, res) => {requests++; req.resume(); req.on('end', () => {
    if (mode === 'redirect') {res.writeHead(302, {location: 'https://127.0.0.1/private'}); res.end('redirect');}
    else {res.end('x'.repeat(20000));}
  });});
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  class TestTransport extends HttpsProductWebhook {
    protected override async destination(): Promise<RequestOptions> {return {hostname: '127.0.0.1', port: (server.address() as {port: number}).port, servername: 'localhost', ca: cert, rejectUnauthorized: true};}
  }
  const transport = new TestTransport(), signal = new AbortController().signal;
  try {
    await expect(transport.post('https://fixture.example/', '{}', {}, () => {throw Error('authority revoked');}, signal)).rejects.toThrow('authority revoked'); expect(requests).toBe(0);
    expect(await transport.post('https://fixture.example/', '{}', {}, send => send(), signal)).toMatchObject({status: 302}); expect(requests).toBe(1);
    mode = 'large'; await expect(transport.post('https://fixture.example/', '{}', {}, send => send(), signal)).rejects.toThrow('response_bound');
    const aborted = new AbortController(); aborted.abort();
    await expect(transport.post('https://fixture.example/', '{}', {}, send => send(), aborted.signal)).rejects.toThrow(); expect(requests).toBe(2);
  } finally {server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));}
}, 20000);
