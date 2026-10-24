import {expect,it} from 'vitest';
import {createServer} from 'node:net';
import {createPublicKey,generateKeyPairSync,randomUUID,sign,verify} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonicalHost,HostError} from '@anyvia/contracts/host';
import {decodeIntegrationIpcRequest} from '@anyvia/contracts/integration';
import {integrationDigest,integrationKeyFingerprint} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationStrongPoll,decodeIntegrationStrongResponse,signIntegrationStrongPage,signIntegrationStrongAck} from '@anyvia/contracts/integration-strong-auth';
import {strongHostFixture} from './integration-strong-host-fixture.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {OctoDeskIntegrationConnector} from '../apps/agent-host/src/octodesk-connector.js';

it('relays strong UV pages and responses on a separately authenticated socket and treats ACK only as persisted',async()=>{
  const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')),now=Date.now(),f=strongHostFixture(now),request=f.request;
  const directory=mkdtempSync(join(tmpdir(),'anyvia-strong-relay-'));ensurePrivateDirectory(directory);
  const native=memorySourceTransportFixtureKey('native'),nativePublic=createPublicKey(native),host=generateKeyPairSync('ed25519'),fingerprint=integrationKeyFingerprint(nativePublic),endpoint=process.platform==='win32'?'\\\\.\\pipe\\anyvia-strong-relay-'+randomUUID():join(directory,'profile.sock'),credentialFile=join(directory,'credential.json'),instancePublicKeyFile=join(directory,'instance.pub');
  writePrivateFileExclusive(credentialFile,JSON.stringify({format:'anyvia.integration.credential/1',credentialId:'PUBLIC-private-relay-credential',privateKey:host.privateKey.export({format:'pem',type:'pkcs8'}),expiresAt:now+60000,connectionEpoch:request.connectionEpoch,connectionId:request.connectionId,hostId:request.ownerMapping.remote.hostId}));
  writePrivateFileExclusive(instancePublicKeyFile,nativePublic.export({format:'pem',type:'spki'}));
  const binding=f.binding,workspace={...golden.requests.find((c:{operation:string})=>c.operation==='task.create').payload.target,id:'PUBLIC-only-workspace',canonicalIdentity:integrationDigest('PUBLIC workspace identity')},poll={...f.poll,limit:1};
  let mode='normal',polls=0,responses=0,probes=0,commands=0;
  const server=createServer(socket=>{
    let pending=Buffer.alloc(0),probed=false;socket.on('error',()=>{});socket.on('data',chunk=>{
      pending=Buffer.concat([pending,chunk]);let end:number;
      while((end=pending.indexOf(10))>=0){
        try{
          const incoming=decodeIntegrationIpcRequest(JSON.parse(pending.subarray(0,end).toString('utf8')));pending=pending.subarray(end+1);const{proof,...unsigned}=incoming;
          expect(incoming.credentialId).toBe('PUBLIC-private-relay-credential');expect(verify(null,Buffer.from(canonicalHost(unsigned)),host.publicKey,Buffer.from(proof,'base64url'))).toBe(true);
          let result:unknown;
          if(incoming.method==='probe'){
            probes++;probed=true;result={...golden.capabilities,instanceId:binding.instanceId,instanceFingerprint:fingerprint,workspaces:[workspace]};
          }else if(incoming.method==='strongRequests'){
            expect(probed).toBe(true);polls++;expect(decodeIntegrationStrongPoll(incoming.body)).toEqual(poll);
            const page={format:'octodesk.native.strong-page/1' as const,contractVersion:request.contractVersion,schemaDigest:request.schemaDigest,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,pollId:poll.pollId,nonce:poll.nonce,streamId:'PUBLIC-Native-journal',streamEpoch:'1',from:mode==='gap'?'1':'0',through:mode==='gap'?'2':'1',entries:[{kind:'request' as const,sequence:mode==='gap'?'2':'1',request}],more:false,instanceId:binding.instanceId,instanceFingerprint:binding.instanceFingerprint,issuedAt:now,expiresAt:now+25000};
            result=signIntegrationStrongPage(page,mode==='wrong_page_key'?generateKeyPairSync('ed25519').privateKey:native);
          }else if(incoming.method==='strongResponse'){
            expect(probed).toBe(true);responses++;expect(decodeIntegrationStrongResponse(incoming.body)).toEqual(f.response);expect(Object.hasOwn(incoming.body as object,'request')).toBe(false);
            result=signIntegrationStrongAck({format:'octodesk.native.strong-ack/1',contractVersion:request.contractVersion,schemaDigest:request.schemaDigest,connectionId:binding.connectionId,connectionEpoch:binding.connectionEpoch,nativeChallengeId:request.nativeChallengeId,requestDigest:integrationDigest(request),responseDigest:mode==='wrong_ack'?integrationDigest('PUBLIC wrong response'):integrationDigest(f.response),instanceId:binding.instanceId,instanceFingerprint:binding.instanceFingerprint,persistedAt:now+2000},native);
          }else{commands++;throw Error('Private relay must not execute a command');}
          const response={protocol:'anyvia.integration.ipc/1',requestId:incoming.requestId,requestNonce:mode==='wrong_probe_nonce'&&incoming.method==='probe'?'PUBLIC-wrong-nonce':incoming.nonce,result,error:null};
          socket.write(canonicalHost({...response,proof:sign(null,Buffer.from(canonicalHost(response)),native).toString('base64url')})+'\n');
        }catch{socket.destroy();}
      }
    });
  });
  await new Promise<void>(resolve=>server.listen(endpoint,resolve));if(process.platform!=='win32')chmodSync(endpoint,0o600);
  const connector=new OctoDeskIntegrationConnector({provider:'octodesk',instance_id:binding.instanceId,connector_revision:'PUBLIC-private-relay',checkout_id:'PUBLIC-checkout',runtime_home:directory,control_scope:{tenant_id:binding.tenantId},endpoint,credentialFile,instancePublicKeyFile,schemaDigest:request.schemaDigest,fixturesDigest:golden.capabilities.fixturesDigest,binding},()=>now+3000);
  try{
    const page=await connector.strongRequests(poll,()=>{});expect(page.entries[0]).toEqual({kind:'request',sequence:'1',request});
    const ack=await connector.strongResponse(f.response,()=>{});expect(ack.responseDigest).toBe(integrationDigest(f.response));expect(Object.hasOwn(ack,'used')).toBe(false);
    const beforeAsync=responses;let asyncChecks=0;
    await expect(connector.strongResponse(f.response,async()=>{asyncChecks++;})).rejects.toThrow('AUTH_REVOKED');
    expect(asyncChecks).toBe(0);expect(responses).toBe(beforeAsync);
    await expect(connector.strongResponse(f.response,()=>Promise.resolve())).rejects.toThrow('AUTH_REVOKED');expect(responses).toBe(beforeAsync);
    const beforeAsyncPoll=polls;await expect(connector.strongRequests(poll,async()=>{})).rejects.toThrow('AUTH_REVOKED');expect(polls).toBe(beforeAsyncPoll);
    mode='gap';await expect(connector.strongRequests(poll,()=>{})).rejects.toThrow('FENCE_STALE');
    mode='wrong_page_key';await expect(connector.strongRequests(poll,()=>{})).rejects.toThrow('AUTH_REVOKED');
    mode='wrong_ack';await expect(connector.strongResponse(f.response,()=>{})).rejects.toThrow('RECEIPT_CONFLICT');
    mode='wrong_probe_nonce';const sent=responses;await expect(connector.strongResponse(f.response,()=>{})).rejects.toThrow('AUTH_REVOKED');expect(responses).toBe(sent);
    mode='normal';await expect(connector.strongResponse(f.response,()=>{throw new HostError('AUTH_REVOKED');})).rejects.toThrow('AUTH_REVOKED');expect(responses).toBe(sent);
    const observed=probes;await expect(connector.strongRequests({...poll,connectionEpoch:'99'},()=>{})).rejects.toThrow('TARGET_CHANGED');expect(probes).toBe(observed);expect(commands).toBe(0);expect(polls).toBe(3);
  }finally{await connector.close();await new Promise<void>(resolve=>server.close(()=>resolve()));rmSync(directory,{recursive:true,force:true});}
});
