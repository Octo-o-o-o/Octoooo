/** Transport performs no retries. The synchronous guard owns the final byte handoff. */
export interface ProductWebhookTransport {
  post(url: string, body: string, headers: Record<string, string>, write: (send: () => void) => void, signal: AbortSignal): Promise<{status: number; body: string}>;
}
export function productWebhookUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.port && url.port !== '443' || value.length > 2048)
    throw Error('product_webhook_url');
  return url;
}
