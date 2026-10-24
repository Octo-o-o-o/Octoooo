import {afterEach, expect, it, vi} from 'vitest';
import {productWebhookAddresses, productWebhookDnsMode} from '../apps/gateway/src/adapters/product-webhook-dns.js';
import {HttpsProductWebhook} from '../apps/gateway/src/adapters/product-webhook.js';

afterEach(() => vi.unstubAllGlobals());
const answer = (addresses = ['1.1.1.1']) => ({Status: 0, Question: [{name: 'hooks.example.', type: 1}], Answer: addresses.map(data => ({type: 1, data}))});

it('DoH is explicit, fixed to the trusted HTTPS resolver, bounded, and does not receive a webhook path or key', async () => {
  expect(productWebhookDnsMode(undefined)).toBe('system');
  expect(productWebhookDnsMode('cloudflare-doh')).toBe('cloudflare-doh');
  expect(() => productWebhookDnsMode('https://attacker.example')).toThrow();
  const fetcher = vi.fn(async () => new Response(JSON.stringify(answer()))); vi.stubGlobal('fetch', fetcher);
  expect(await productWebhookAddresses('hooks.example', 'cloudflare-doh')).toEqual([{address: '1.1.1.1', family: 4}]);
  const [url, options] = fetcher.mock.calls[0]! as unknown as [URL, RequestInit];
  expect(url.origin + url.pathname).toBe('https://cloudflare-dns.com/dns-query');
  expect([...url.searchParams]).toEqual([['name', 'hooks.example'], ['type', 'A']]);
  expect(options).toMatchObject({redirect: 'error', cache: 'no-store', headers: {accept: 'application/dns-json'}});
  expect(options.signal).toBeInstanceOf(AbortSignal);
});

it('DoH rejects empty, malformed, mismatched, failed and oversized replies without system-DNS fallback', async () => {
  for (const body of [answer([]), {...answer(), Status: 3}, {...answer(), Question: [{name: 'other.example', type: 1}]}, answer(['not-an-ip']), answer(['::1']), 'x'.repeat(16385)]) {
    const fetcher = vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body))); vi.stubGlobal('fetch', fetcher);
    await expect(productWebhookAddresses('hooks.example', 'cloudflare-doh')).rejects.toThrow(); expect(fetcher).toHaveBeenCalledTimes(1);
  }
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', {status: 302})));
  await expect(productWebhookAddresses('hooks.example', 'cloudflare-doh')).rejects.toThrow();
});

it('DoH never admits private, benchmark or mixed DNS results and never reaches the write guard', async () => {
  for (const addresses of [['127.0.0.1'], ['198.18.0.1'], ['1.1.1.1', '10.0.0.1']]) {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(answer(addresses)))));
    const write = vi.fn();
    await expect(new HttpsProductWebhook('cloudflare-doh').post('https://hooks.example/private-route', '{}', {Authorization: 'Bearer fixture-only'}, write, new AbortController().signal)).rejects.toThrow('product_webhook_address');
    expect(write).not.toHaveBeenCalled();
  }
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  await expect(new HttpsProductWebhook('cloudflare-doh').post('https://127.0.0.1/', '{}', {}, vi.fn(), new AbortController().signal)).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});

it('pins each lookup shape used by Node 22 to the same checked IP and verifies the original TLS hostname', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(answer()))));
  class InspectTransport extends HttpsProductWebhook { inspect() {return this.destination(new URL('https://hooks.example/'));} }
  const destination = await new InspectTransport('cloudflare-doh').inspect();
  expect(destination).toMatchObject({hostname: 'hooks.example', servername: 'hooks.example', port: 443, rejectUnauthorized: true});
  const single=vi.fn(),all=vi.fn();
  destination.lookup!('hooks.example', {all: false}, single); destination.lookup!('hooks.example', {all: true}, all);
  expect(single).toHaveBeenCalledWith(null, '1.1.1.1', 4); expect(all).toHaveBeenCalledWith(null, [{address: '1.1.1.1', family: 4}]);
});
