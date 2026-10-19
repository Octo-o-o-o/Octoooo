/* global require, process, Buffer, setInterval, clearInterval */
/* eslint-disable @typescript-eslint/no-require-imports */
/* Synthetic provider, separate OS process and durable store. No cloud API. */
const fs = require('node:fs'), https = require('node:https'), crypto = require('node:crypto'), path = require('node:path');
const config = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const canonical = value => value === null || typeof value !== 'object' ? JSON.stringify(value) : Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']' : '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
const digest = value => 'sha256:' + crypto.createHash('sha256').update(canonical(value)).digest('hex');
const start = Date.now(), now = () => config.time + Date.now() - start;
let resources = fs.existsSync(config.store) ? JSON.parse(fs.readFileSync(config.store, 'utf8')) : {};
function persist() { const temporary = config.store + '.tmp', fd = fs.openSync(temporary, 'w', 0o600); try { fs.writeFileSync(fd, JSON.stringify(resources)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } fs.renameSync(temporary, config.store); if(process.platform!=='win32'){const directory = fs.openSync(path.dirname(config.store), 'r'); try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }} }
function expire() { for (const value of Object.values(resources)) if (value.create.state === 'running' && value.create.native_expiry.hard_stop_at <= now()) { value.create.state = 'stopped'; value.create.billing_stopped = true; value.create.evidence_digest = digest({ kind: 'provider-native-expiry', incarnation: value.create.incarnation }); value.expired = true; persist(); process.send?.({ kind: 'expired', id: value.create.native_expiry.allocation_id }); } }
const timer = setInterval(expire, 25); expire();
const server = https.createServer({ key: fs.readFileSync(config.key), cert: fs.readFileSync(config.cert), ca: fs.readFileSync(config.ca), requestCert: true, rejectUnauthorized: true }, (request, response) => {
  let body = ''; request.on('data', chunk => { body += chunk; if (body.length > 65536) request.destroy(); }); request.on('end', () => {
    try {
      const input = JSON.parse(body); expire();
      if (request.url === '/bridge/query') { const item = resources[input.requestId]; if (!item || item.create.incarnation !== input.incarnation) { response.writeHead(404); response.end(); return; } response.writeHead(200); response.end(JSON.stringify(item.create)); return; }
      if (request.url !== '/bridge/create') throw new Error('unsupported');
      const [header, payload, signature] = input.ticket.split('.'), ticket = JSON.parse(Buffer.from(payload, 'base64url'));
      if (!crypto.verify(null, Buffer.from(header + '.' + payload), config.signing_key, Buffer.from(signature, 'base64url')) || ticket.operation !== 'vm_create' || ticket.expires_at <= now() || ticket.origin.id !== input.requestId || ticket.payload_digest !== digest(input.payload) || ticket.target.resource_incarnation !== input.allocation.incarnation) throw new Error('unauthorized');
      if (resources[input.requestId]) throw new Error('no replay');
      const expiry = input.payload.native_expiry; if (!expiry || expiry.hard_stop_at <= now()) throw new Error('missing expiry');
      const statement = { format: 'anyvia.iaas.native-expiry/1', allocation_id: input.allocation.id, incarnation: input.allocation.incarnation, ...expiry, non_extendable: true, billing_stop_enforced: true };
      const create = { resource_id: 'synthetic-' + input.allocation.id, incarnation: input.allocation.incarnation, state: 'running', billing_stopped: false, volumes_processed: false, credentials_erased: false, evidence_digest: digest({ kind: 'atomic-create-with-expiry', incarnation: input.allocation.incarnation }), native_expiry: { ...statement, evidence_digest: digest(statement) } };
      resources[input.requestId] = { create, create_count: 1, expired: false }; persist(); response.writeHead(200); response.end(JSON.stringify(create));
    } catch { response.writeHead(403); response.end('{"error":"provider_fixture_denied"}'); }
  });
});
server.listen(0, '127.0.0.1', () => process.send?.({ kind: 'ready', port: server.address().port }));
process.on('SIGTERM', () => { clearInterval(timer); server.close(() => process.exit(0)); });
