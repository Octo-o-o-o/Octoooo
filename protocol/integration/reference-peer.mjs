// Protocol-only peer: no Agent engine and no native execution claims.
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { createServer } from 'node:net';
import { readFileSync, appendFileSync, openSync, fsyncSync, closeSync } from 'node:fs';
import { createPublicKey, createPrivateKey, verify, sign } from 'node:crypto';
import { canonicalHost, parseHostBytes, decodeIntegrationIpcRequest, decodeIntegrationCommand, assertIntegrationDigest, integrationDigest } from './runtime.mjs';
const [endpoint, configPath, journalPath] = process.argv.slice(2);
if (!endpoint || !configPath || !journalPath) throw new Error('Usage: node reference-peer.mjs <local-pipe-or-socket> <private-config.json> <journal.jsonl>');
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const key = createPublicKey(config.hostPublicKey), instanceKey = createPrivateKey(readFileSync(config.instanceSigningKeyFile));
const operations = new Map(), nonces = new Set();
const identity = command => canonicalHost([command.tenantId, command.actorId, command.connectionId, command.operationId]);
try { for (const line of readFileSync(journalPath, 'utf8').split('\n').filter(Boolean)) { const row = JSON.parse(line); if (row.nonce) nonces.add(row.nonce); if (row.command) operations.set(identity(row.command), row); } } catch (e) { if (e.code !== 'ENOENT') throw e; }
const durable = value => { appendFileSync(journalPath, JSON.stringify(value) + '\n', { mode: 0o600 }); const fd = openSync(journalPath, 'r+'); try { fsyncSync(fd); } finally { closeSync(fd); } };
const server = createServer(socket => {
  let buffer = Buffer.alloc(0), requests = 0;
  socket.setTimeout(10000, () => socket.destroy()); socket.on('error', () => socket.destroy());
  socket.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]); if (buffer.length > 1048576) return socket.destroy();
    let end;
    while ((end = buffer.indexOf(10)) >= 0) {
    if (++requests > 100) return socket.destroy();
    const line = buffer.subarray(0, end); buffer = buffer.subarray(end + 1);
    let request;
    const reply = (result, error) => {
      if (!request) return socket.destroy();
      const body = { protocol: 'anyvia.integration.ipc/1', requestId: request.requestId, requestNonce: request.nonce, result, error };
      socket.write(canonicalHost({ ...body, proof: sign(null, Buffer.from(canonicalHost(body)), instanceKey).toString('base64url') }) + '\n');
    };
    try {
      request = decodeIntegrationIpcRequest(parseHostBytes(line));
      const { proof, ...signed } = request, nonce = canonicalHost([request.credentialId, request.nonce]);
      if (request.credentialId !== config.credentialId || nonces.has(nonce) || Math.abs(Date.now() - request.issuedAt) > 10000 || !verify(null, Buffer.from(canonicalHost(signed)), key, Buffer.from(proof, 'base64url'))) throw new Error('AUTH_REVOKED');
      durable({ nonce }); nonces.add(nonce);
      let result;
      if (request.method === 'probe') result = config.manifest;
      else if (request.method === 'queryOperation') {
        const prior = operations.get(identity(request.body));
        if (prior && prior.command.payloadDigest !== request.body.payloadDigest) throw new Error('IDEMPOTENCY_CONFLICT');
        result = prior?.receipt ?? null;
      } else if (request.method === 'command') {
        const command = decodeIntegrationCommand(request.body.command); assertIntegrationDigest(command);
        if (command.schemaDigest !== config.manifest.schemaDigest || command.connectionId !== config.connectionId || command.hostId !== config.hostId || command.octodeskInstanceId !== config.manifest.instanceId) throw new Error('TARGET_CHANGED');
        const prior = operations.get(identity(command));
        if (prior && prior.command.payloadDigest !== command.payloadDigest) throw new Error('IDEMPOTENCY_CONFLICT');
        if (prior) result = prior.receipt;
        else {
          result = { protocolVersion: command.protocolVersion, contractVersion: command.contractVersion, schemaDigest: command.schemaDigest, connectionId: command.connectionId, connectionEpoch: command.connectionEpoch, tenantId: command.tenantId, actorId: command.actorId, operationId: command.operationId, operation: command.operation, payloadDigest: command.payloadDigest, deliveryState: 'rejected', executionState: null, revision: '1', nativeIds: Object.fromEntries(['taskId','sessionId','runId','attemptId','planId','loopId','iterationId','approvalId','scheduleId'].map(k => [k,null])), evidenceDigest: integrationDigest({ reference: true, operationId: command.operationId }), reason: 'REFERENCE_PEER_NO_NATIVE_EXECUTION', receivedAt: Date.now(), operationUsage: {costState:'observed',tokens:'0',estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest({reference:true,operationId:command.operationId,noExecution:true})}, resultDigest:null,result: null };
          const row = { command, receipt: result }; durable(row); operations.set(identity(command), row);
        }
      } else throw new Error('REFERENCE_PEER_NO_NATIVE_EXECUTION');
      reply(result, null);
    } catch (error) { reply(null, { code: error.message, message: 'Protocol-only reference peer rejected request' }); }
    }
  });
});
server.listen(endpoint, () => process.stdout.write(JSON.stringify({ status: 'reference-peer-listening', endpoint, nativeExecution: false }) + '\n'));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
