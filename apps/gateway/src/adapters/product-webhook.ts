import {productWebhookAddresses, type ProductWebhookDnsMode} from './product-webhook-dns.js';
import {request} from 'node:https';
import type {RequestOptions} from 'node:https';
import type {TLSSocket} from 'node:tls';
import {publicRelayAddress} from './opencode-model-relay.js';
import {productWebhookUrl, type ProductWebhookTransport} from '../modules/shared/product-webhook.js';

/** DNS is checked on every connection, then pinned; TLS still verifies the original hostname. */
export class HttpsProductWebhook implements ProductWebhookTransport {
  constructor(private readonly dnsMode: ProductWebhookDnsMode = 'system') {}
  protected async destination(url: URL): Promise<RequestOptions> {
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = await productWebhookAddresses(hostname, this.dnsMode);
    if (!addresses.length || addresses.some(a => !publicRelayAddress(a.address))) throw Error('product_webhook_address');
    const chosen = addresses[0]!;
    return {hostname, port: 443, servername: hostname, rejectUnauthorized: true,
      lookup: (_host, options, done) => options.all ? done(null, [chosen]) : done(null, chosen.address, chosen.family)};
  }
  async post(value: string, body: string, headers: Record<string, string>, write: (send: () => void) => void, signal: AbortSignal) {
    const url = productWebhookUrl(value);
    if (Buffer.byteLength(body) > 32768) throw Error('product_webhook_body');
    const abort = new AbortController(), cancel = () => abort.abort();
    signal.addEventListener('abort', cancel, {once: true});
    if (signal.aborted) cancel();
    const timer = setTimeout(cancel, 10000);
    let upstream: ReturnType<typeof request> | undefined;
    let stopResolution: (() => void) | undefined;
    try {
      abort.signal.throwIfAborted();
      const cancelled = new Promise<never>((_resolve, reject) => {stopResolution = () => reject(Error('product_webhook_aborted')); abort.signal.addEventListener('abort', stopResolution, {once: true});});
      const destination = await Promise.race([this.destination(url), cancelled]);
      abort.signal.removeEventListener('abort', stopResolution!);
      abort.signal.throwIfAborted();
      return await new Promise<{status: number; body: string}>((resolve, reject) => {
        upstream = request({...destination, path: url.pathname + url.search, method: 'POST', agent: false,
          signal: abort.signal, headers: {...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body)}}, response => {
          const chunks: Buffer[] = []; let bytes = 0;
          response.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > 16384) response.destroy(Error('product_webhook_response_bound')); else chunks.push(chunk);
          });
          response.once('error', reject);
          response.once('end', () => resolve({status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8')}));
        });
        upstream.once('error', reject);
        upstream.once('socket', socket => {
          const tls = socket as TLSSocket;
          tls.once('secureConnect', () => {
            try {
              abort.signal.throwIfAborted();
              if (!tls.authorized) throw Error('product_webhook_tls');
              let sent = false;
              write(() => {if (sent) throw Error('product_webhook_duplicate'); sent = true; abort.signal.throwIfAborted(); upstream!.end(body);});
              if (!sent) throw Error('product_webhook_not_written');
            } catch (error) {upstream!.destroy(); reject(error);}
          });
        });
      });
    } finally {clearTimeout(timer); signal.removeEventListener('abort', cancel); if (stopResolution) abort.signal.removeEventListener('abort', stopResolution); upstream?.destroy();}
  }
}
