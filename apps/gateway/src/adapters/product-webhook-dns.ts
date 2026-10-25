import {lookup} from 'node:dns/promises';
import type {LookupAddress} from 'node:dns';
import {isIP} from 'node:net';

export type ProductWebhookDnsMode = 'system' | 'cloudflare-doh';

export function productWebhookDnsMode(value: string | undefined): ProductWebhookDnsMode {
  if (value === undefined || value === 'system') return 'system';
  if (value === 'cloudflare-doh') return value;
  throw Error('OCTO_PRODUCT_WEBHOOK_DNS must be system or cloudflare-doh');
}

/** Explicit process-local alternative for networks using synthetic DNS addresses.
 * Only the hostname is disclosed to the fixed resolver, never the webhook URL/key.
 * Results still pass the transport's public-address check and TLS hostname check. */
export async function productWebhookAddresses(hostname: string, mode: ProductWebhookDnsMode): Promise<LookupAddress[]> {
  if (mode === 'system') return lookup(hostname, {all: true, verbatim: true});
  if (mode !== 'cloudflare-doh') throw Error('product_webhook_dns_mode');
  // Literal IPs must not be turned into resolver names or evade address validation.
  const family = isIP(hostname);
  if (family) return [{address: hostname, family}];
  const url = new URL('https://cloudflare-dns.com/dns-query');
  url.search = new URLSearchParams({name: hostname, type: 'A'}).toString();
  const response = await fetch(url, {headers: {accept: 'application/dns-json'}, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5000)});
  if (response.status !== 200 || !response.body) {await response.body?.cancel(); throw Error('product_webhook_dns_response');}
  const reader = response.body.getReader(), chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read(); if (done) break;
      size += value.byteLength; if (size > 16384) throw Error('product_webhook_dns_bound');
      chunks.push(value);
    }
  } finally {await reader.cancel(); reader.releaseLock();}
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {Status?: number; Question?: Array<{name?: string; type?: number}>; Answer?: Array<{type?: number; data?: string}>};
  const question = data.Question?.[0];
  if (data.Status !== 0 || data.Question?.length !== 1 || question?.type !== 1 || question.name?.replace(/\.$/, '').toLowerCase() !== hostname.replace(/\.$/, '').toLowerCase() || !Array.isArray(data.Answer) || data.Answer.length > 64) throw Error('product_webhook_dns_response');
  const answers = data.Answer.filter(a => a.type === 1);
  if (!answers.length || answers.some(a => typeof a.data !== 'string' || isIP(a.data) !== 4)) throw Error('product_webhook_dns_response');
  return answers.map(a => ({address: a.data!, family: 4}));
}
