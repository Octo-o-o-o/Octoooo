import { expect, it } from 'vitest';
import { createServer } from 'node:net';
import { generateKeyPairSync, createHash, sign, verify,randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalHost } from '../protocol/src/host.js';
import { requiredIntegrationExtensions, type IntegrationCommand } from '../protocol/src/integration.js';
import { OctoDeskIntegrationConnector } from '../apps/agent-host/src/octodesk-connector.js';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {integrationDigest,integrationPayloadDigest} from '../protocol/src/integration-digest.js';
const f = JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json', import.meta.url), 'utf8'));
it('authenticates the prepared socket and rejects cross-scope, missing extensions and mismatched native receipts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'anyvia-profile-test-')), peer = generateKeyPairSync('ed25519'), host = generateKeyPairSync('ed25519');
  ensurePrivateDirectory(directory);
  const fingerprint = 'sha256:' + createHash('sha256').update(peer.publicKey.export({ format: 'der', type: 'spki' })).digest('hex');
  const c: IntegrationCommand = f.requests.find((v: IntegrationCommand) => v.operation === 'task.create');
  if(c.workspaceId===null)throw Error('Expected the actual task workspace fixture');
  const endpoint = process.platform === 'win32' ? '\\\\.\\pipe\\anyvia-integration-test-' + randomUUID() : join(directory, 'profile.sock');
  const credentialFile = join(directory, 'credential.json'), instancePublicKeyFile = join(directory, 'instance.pub');
  writePrivateFileExclusive(credentialFile, JSON.stringify({ format: 'anyvia.integration.credential/1', credentialId: 'scoped-credential', privateKey: host.privateKey.export({ format: 'pem', type: 'pkcs8' }), expiresAt: Date.now() + 60000, connectionEpoch: c.connectionEpoch, connectionId: c.connectionId, hostId: c.hostId }));
  writePrivateFileExclusive(instancePublicKeyFile, peer.publicKey.export({ format: 'pem', type: 'spki' }));
  let mode = 'normal', commands = 0, sameSocket = false;
  const server = createServer(socket => {
    let pending = Buffer.alloc(0), probed = false;
    socket.on('error', () => {});
    socket.on('data', chunk => {
      pending = Buffer.concat([pending, chunk]); let end;
      while ((end = pending.indexOf(10)) >= 0) {
        const request = JSON.parse(pending.subarray(0, end).toString()); pending = pending.subarray(end + 1);
        let result;
        if (request.method === 'probe') { probed = true; result = { ...f.capabilities, instanceId: c.octodeskInstanceId, instanceFingerprint: fingerprint,workspaces:[{...(c.payload as {target:object}).target,id:c.workspaceId}], capabilities: { ...f.capabilities.capabilities, execute: [c.operation] }, extensionUris: mode === 'no_extensions' ? [] : requiredIntegrationExtensions(c) }; }
        else if (request.method === 'command') { commands++; sameSocket = probed; result = { ...f.receipt, operation: mode === 'wrong_operation' ? 'memory.forget' : c.operation }; }
        else if (request.method === 'events') result = [{ ...f.event, tenantId: 'other-tenant', connectionId: 'other-connection' }];
        else if (request.method === 'snapshot') result = { ...f.snapshot, tenantId: 'other-tenant', connectionId: 'other-connection' };
        else result = null;
        const response = { protocol: 'anyvia.integration.ipc/1', requestId: request.requestId, requestNonce: mode === 'wrong_nonce' ? 'another-nonce' : request.nonce, result, error: null };
        socket.write(canonicalHost({ ...response, proof: sign(null, Buffer.from(canonicalHost(response)), peer.privateKey).toString('base64url') }) + '\n');
      }
    });
  });
  await new Promise<void>(resolve => server.listen(endpoint, resolve));
  if (process.platform !== 'win32') { const fs = await import('node:fs'); fs.chmodSync(endpoint, 0o600); }
  const connector = new OctoDeskIntegrationConnector({ provider: 'octodesk', instance_id: c.octodeskInstanceId, connector_revision: '1', checkout_id: 'checkout', runtime_home: directory, control_scope: { tenant_id: c.tenantId }, endpoint, credentialFile, instancePublicKeyFile, schemaDigest: c.schemaDigest, fixturesDigest: f.capabilities.fixturesDigest, binding: { tenantId: c.tenantId, actorId: c.actorId, deviceId: c.deviceId, hostId: c.hostId, connectionId: c.connectionId, instanceId: c.octodeskInstanceId, instanceFingerprint: fingerprint, connectionEpoch: c.connectionEpoch, authorityEpoch: c.authorityEpoch, workspaceIdentities: { [c.workspaceId]: f.capabilities.instanceFingerprint } } });
  try {
    const prepared = await connector.prepare(c, 'protocol-test-ticket'); await prepared.writeNow(() => {}); prepared.discard(); expect(sameSocket).toBe(true);
    mode = 'no_extensions'; await expect(connector.prepare(c, 'ticket')).rejects.toThrow('PROTOCOL_INCOMPATIBLE'); expect(commands).toBe(1);
    mode = 'wrong_nonce'; await expect(connector.prepare(c, 'ticket')).rejects.toThrow('AUTH_REVOKED'); expect(commands).toBe(1);
    mode = 'wrong_operation'; const wrong = await connector.prepare(c, 'ticket'); await expect(wrong.writeNow(() => {})).rejects.toThrow('RECEIPT_CONFLICT'); wrong.discard();
    mode = 'normal'; await expect(connector.events({ streamId: f.event.streamId, streamEpoch: '1', afterSequence: '0' })).rejects.toThrow('TENANT_MISMATCH');
    await expect(connector.snapshot({ snapshotId: null, page: 0, cursor: null })).rejects.toThrow('TENANT_MISMATCH');
  } finally { await connector.close(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(directory, { recursive: true, force: true }); }
});

it('uses a retained expired credential only for signed minimal queries of the same original operation and older epochs',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'anyvia-retained-receipt-')),peer=generateKeyPairSync('ed25519'),host=generateKeyPairSync('ed25519');ensurePrivateDirectory(directory);
  const old=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.11.1/golden.json',import.meta.url),'utf8')),command=old.requests.find((v:{operation:string})=>v.operation==='task.create');
  const fingerprint='sha256:'+createHash('sha256').update(peer.publicKey.export({format:'der',type:'spki'})).digest('hex'),endpoint=process.platform==='win32'?'\\\\.\\pipe\\anyvia-retained-'+randomUUID():join(directory,'profile.sock'),credentialFile=join(directory,'credential.json'),instancePublicKeyFile=join(directory,'instance.pub');
  writePrivateFileExclusive(credentialFile,JSON.stringify({format:'anyvia.integration.credential/1',credentialId:'PUBLIC-retained-key',privateKey:host.privateKey.export({format:'pem',type:'pkcs8'}),expiresAt:Date.now()-1,connectionEpoch:'2',connectionId:command.connectionId,hostId:command.hostId}));
  writePrivateFileExclusive(instancePublicKeyFile,peer.publicKey.export({format:'pem',type:'spki'}));
  const requests:Array<{requestId:string;nonce:string;method:string;body:Record<string,unknown>}>=[],result={kind:'list',items:[],cursor:'PUBLIC-original-private-cursor'},receipt={...old.receipt,result,resultDigest:integrationDigest(result)};
  const server=createServer(socket=>{
    let pending=Buffer.alloc(0);socket.on('error',()=>{});socket.on('data',chunk=>{
      pending=Buffer.concat([pending,chunk]);const end=pending.indexOf(10);if(end<0)return;
      const request=JSON.parse(pending.subarray(0,end).toString('utf8')),{proof,...unsigned}=request;
      expect(verify(null,Buffer.from(canonicalHost(unsigned)),host.publicKey,Buffer.from(proof,'base64url'))).toBe(true);requests.push(request);
      const body={protocol:'anyvia.integration.ipc/1',requestId:request.requestId,requestNonce:request.nonce,result:receipt,error:null};
      socket.end(canonicalHost({...body,proof:sign(null,Buffer.from(canonicalHost(body)),peer.privateKey).toString('base64url')})+'\n');
    });
  });
  await new Promise<void>(resolve=>server.listen(endpoint,resolve));if(process.platform!=='win32'){const fs=await import('node:fs');fs.chmodSync(endpoint,0o600);}
  const connector=new OctoDeskIntegrationConnector({provider:'octodesk',instance_id:command.octodeskInstanceId,connector_revision:'1',checkout_id:'PUBLIC-checkout',runtime_home:directory,control_scope:{tenant_id:command.tenantId},endpoint,credentialFile,instancePublicKeyFile,schemaDigest:f.schemaDigest,fixturesDigest:f.capabilities.fixturesDigest,binding:{tenantId:command.tenantId,actorId:command.actorId,deviceId:command.deviceId,hostId:command.hostId,connectionId:command.connectionId,instanceId:command.octodeskInstanceId,instanceFingerprint:fingerprint,connectionEpoch:'2',authorityEpoch:'2',workspaceIdentities:{[command.workspaceId]:command.payload.target.canonicalIdentity}}});
  try{
    const value=await connector.queryOperation(command);expect(value).toMatchObject({contractVersion:'1.11.1',result:null,reason:'',resultDigest:receipt.resultDigest});
    expect((await connector.queryOperation(command))?.operationId).toBe(command.operationId);expect(requests).toHaveLength(2);
    expect(requests.map(r=>r.method)).toEqual(['queryOperation','queryOperation']);expect(requests[0]!.nonce).not.toBe(requests[1]!.nonce);expect(requests[0]!.requestId).not.toBe(requests[1]!.requestId);expect(requests[0]!.body).toEqual(requests[1]!.body);
    expect(Object.keys(requests[0]!.body).sort()).toEqual(['actorId','connectionEpoch','connectionId','operationId','payloadDigest','tenantId'].sort());
    await expect(connector.probe()).rejects.toThrow('AUTH_REVOKED');await expect(connector.events({streamId:'stream',streamEpoch:'1',afterSequence:'0'})).rejects.toThrow('AUTH_REVOKED');
    const current={...f.requests.find((v:IntegrationCommand)=>v.operation==='task.create'),connectionEpoch:'2',authorityEpoch:'2'};current.payloadDigest=integrationPayloadDigest(current);
    await expect(connector.prepare(current,'PUBLIC-unused-ticket')).rejects.toThrow('AUTH_REVOKED');
    await expect(connector.queryOperation({...command,connectionEpoch:'3'})).rejects.toThrow('TARGET_CHANGED');await expect(connector.queryOperation({...command,contractVersion:'2.0.0'})).rejects.toThrow('PROTOCOL_INCOMPATIBLE');expect(requests).toHaveLength(2);
  }finally{await connector.close();await new Promise<void>(resolve=>server.close(()=>resolve()));rmSync(directory,{recursive:true,force:true});}
});
