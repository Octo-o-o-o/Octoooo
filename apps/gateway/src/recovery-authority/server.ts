import { createServer, type Server } from 'node:https';
import { TLSSocket } from 'node:tls';
import { closedObject, HostError, identifier, parseHostBytes } from '@anyvia/contracts/host';
import type { RecoveryAuthorityStore } from './store.js';
export interface RecoveryAuthorityTls { key: string | Buffer; cert: string | Buffer; ca: string | Buffer; clients: Array<{ tenant: string; fingerprint: string; administrator: boolean }> }
export class RecoveryAuthorityServer {
  private readonly server: Server;
  constructor(private readonly store: RecoveryAuthorityStore, private readonly config: RecoveryAuthorityTls) {
    this.server = createServer({ key: config.key, cert: config.cert, ca: config.ca, requestCert: true, rejectUnauthorized: true, minVersion: 'TLSv1.3' }, (req, res) => {
      const reply = (status: number, value: unknown) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(value)); };
      if (!(req.socket instanceof TLSSocket) || !req.socket.authorized) { reply(403, { error: 'AUTH_REVOKED' }); return; }
      const fingerprint = req.socket.getPeerCertificate().fingerprint256;
      if (req.method === 'GET' && req.url === '/v1/recovery/health') { if (!config.clients.some(c => c.fingerprint === fingerprint)) { reply(403, { error: 'AUTH_REVOKED' }); return; } reply(200, store.health()); return; }
      if (req.method !== 'POST' || !['/v1/recovery/read', '/v1/recovery/append', '/v1/recovery/client','/v1/recovery/enroll','/v1/recovery/retire'].includes(req.url ?? '') || req.headers.origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) { reply(400, { error: 'INVALID_REQUEST' }); return; }
      const chunks: Buffer[] = []; let size = 0, finished = false;
      req.setTimeout(10000, () => req.destroy());
      req.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 65536) req.destroy(); else chunks.push(chunk); });
      req.once('end', () => {
        if (finished) return; finished = true;
        try {
          const body = parseHostBytes(Buffer.concat(chunks)) as Record<string, unknown>, tenant = identifier(body?.tenant);
          if(req.url==='/v1/recovery/enroll'||req.url==='/v1/recovery/retire'){
            if(req.url!=='/v1/recovery/'+String(body.operation))throw new HostError('INVALID_REQUEST');
            reply(200,store.pair(body,fingerprint));return;
          }
          const client = config.clients.find(c => c.fingerprint === fingerprint && c.tenant === tenant);
          store.authorize(tenant, fingerprint, !!client);
          if (req.url === '/v1/recovery/client') {
            if (!client?.administrator) throw new HostError('AUTH_REVOKED');
            const input = closedObject(body, ['tenant', 'fingerprint', 'state', 'expectedRevision']);
            if (!['active', 'revoked'].includes(String(input.state)) || !Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 0) throw new HostError('INVALID_REQUEST');
            reply(200, { revision: store.client(tenant, String(input.fingerprint), input.state as 'active' | 'revoked', Number(input.expectedRevision)) }); return;
          }
          if (req.url !== '/v1/recovery/' + String(body.operation)) throw new HostError('INVALID_REQUEST');
          reply(200, store.exchange(body));
        } catch (error) { reply(error instanceof HostError && error.code === 'AUTH_REVOKED' ? 403 : 409, { error: error instanceof HostError ? error.code : 'RESTORE_QUARANTINED' }); }
      });
    });
    this.server.maxConnections = 32; this.server.headersTimeout = 10000; this.server.requestTimeout = 15000;
  }
  async start(bind: string, port: number): Promise<{ host: string; port: number }> {
    await new Promise<void>((resolve, reject) => { this.server.once('error', reject); this.server.listen(port, bind, resolve); });
    return { host: bind, port: (this.server.address() as { port: number }).port };
  }
  async stop(): Promise<void> { this.server.closeAllConnections(); await new Promise<void>(resolve => this.server.close(() => resolve())); }
}
