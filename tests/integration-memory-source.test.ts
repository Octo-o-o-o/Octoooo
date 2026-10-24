import {it,expect,vi,afterEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey,generateKeyPairSync,createHash,createPrivateKey} from 'node:crypto';
import {assertIntegrationMemorySourceRegistration,assertIntegrationMemorySourceCoverage,verifyIntegrationMemorySourceProof,verifyIntegrationMemorySourceStatus,integrationMemoryRecordSetDigest,decodeIntegrationMemorySourceProof,IntegrationMemorySourceStatusExchange,signIntegrationMemorySourceStatus} from '@anyvia/contracts/integration-memory-source';
import {integrationDigest,integrationContentDigest} from '@anyvia/contracts/integration-digest';
import {memorySourceFixtures} from '../scripts/integration-memory-source-fixtures.js';
const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')).memorySource;
const trust=()=>({registration:structuredClone(f.registration),keys:new Map<string,ReturnType<typeof createPublicKey>>(f.registration.keys.map((key:{kid:string;publicKey:string})=>[key.kid,createPublicKey(key.publicKey)]))});
afterEach(()=>vi.restoreAllMocks());

it('binds native prepare values, original source records and current operator trust without inventing proposal IDs or digest domains',()=>{
  const t=trust();expect(assertIntegrationMemorySourceRegistration(t.registration)).toEqual(f.registration);expect(verifyIntegrationMemorySourceProof(f.proof,t,f.target,f.verifyAt)).toEqual(f.proof);
  expect(integrationDigest(f.nativeDigestDomains.content)).toBe(f.target.proposalContentDigest);expect(integrationDigest(f.nativeDigestDomains.sources)).toBe(f.target.sourceSetDigest);expect(integrationDigest(f.nativeDigestDomains.prepared)).toBe(f.target.preparedPayloadDigest);
  expect(integrationContentDigest(f.nativeDigestDomains.content.body)).not.toBe(f.target.proposalContentDigest);expect(integrationMemoryRecordSetDigest([f.proof.source])).not.toBe(f.target.sourceSetDigest);
  expect(()=>verifyIntegrationMemorySourceProof(f.proof,{...t,keys:new Map([[f.proof.kid,generateKeyPairSync('ed25519').publicKey]])},f.target,f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>decodeIntegrationMemorySourceProof({...f.proof,unregisteredEndpoint:'https://caller.invalid/'})).toThrow('INVALID_REQUEST');
  for(const negative of f.negativeProofs)expect(()=>verifyIntegrationMemorySourceProof(negative.proof,{...t,registration:negative.registration},negative.target,f.verifyAt),negative.reason).toThrow();
  expect(f.negativeProofs).toHaveLength(27);
});
it('requires a fresh response bound to the exact nonce, proof, source head and independent recovery head without leaking denied metadata',()=>{
  const t=trust();expect(verifyIntegrationMemorySourceStatus(f.status,t,f.request,f.observation)).toEqual(f.status);expect(verifyIntegrationMemorySourceStatus(f.denied,t,f.request,f.observation)).toEqual(f.denied);expect(f.denied).not.toHaveProperty('sourceWatermark');expect(f.denied).not.toHaveProperty('recovery');
  for(const negative of f.negativeStatuses)expect(()=>verifyIntegrationMemorySourceStatus(negative.status,t,f.request,f.observation),negative.reason).toThrow();
  for(const observation of f.independentClockObservations)expect(verifyIntegrationMemorySourceStatus(f.status,t,f.request,observation)).toEqual(f.status);
  for(const negative of f.negativeObservations)expect(()=>verifyIntegrationMemorySourceStatus(f.status,t,f.request,negative.observation),negative.reason).toThrow('AUTH_REVOKED');
  for(const elapsed of [NaN,Infinity,-Infinity])expect(()=>verifyIntegrationMemorySourceStatus(f.status,t,f.request,{...f.observation,monotonicElapsedMs:elapsed})).toThrow('AUTH_REVOKED');
  expect(()=>Reflect.apply(verifyIntegrationMemorySourceStatus,undefined,[f.status,t,f.request,f.now+999,f.verifyAt])).toThrow('AUTH_REVOKED');expect(f.negativeStatuses).toHaveLength(12);
});
it('captures its own clocks, binds an unpredictable immutable request and consumes every response attempt once',()=>{
  const wall=vi.spyOn(Date,'now').mockReturnValue(f.observation.requestStartedAt),monotonic=vi.spyOn(performance,'now').mockReturnValue(100),key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),createHash('sha256').update('PUBLIC Anyvia Memory source wire fixtures 1').digest()]),format:'der',type:'pkcs8'});
  const statusUnsigned={...f.status};delete statusUnsigned.signature;
  const exchange=new IntegrationMemorySourceStatusExchange(f.proof),request=exchange.request,other=new IntegrationMemorySourceStatusExchange(f.proof);
  expect(request.nonce).not.toBe(other.request.nonce);expect(request.requestId).not.toBe(other.request.requestId);expect(Buffer.from(request.nonce,'base64url')).toHaveLength(32);
  const status=signIntegrationMemorySourceStatus({...statusUnsigned,requestId:request.requestId,nonce:request.nonce,proofDigest:request.proofDigest},key);
  request.nonce='mutated-copy';request.proof.source.recordId='mutated-copy';expect(exchange.request.proof).toEqual(f.proof);
  wall.mockReturnValue(f.observation.responseReceivedAt);monotonic.mockReturnValue(103);expect(exchange.verify(status,trust())).toEqual(status);expect(()=>exchange.verify(status,trust())).toThrow('AUTH_REVOKED');
  expect(()=>other.verify(status,trust())).toThrow('AUTH_REVOKED');expect(()=>other.verify(status,trust())).toThrow('AUTH_REVOKED');
  const suspended=new IntegrationMemorySourceStatusExchange(f.proof),pending=suspended.request,oldStatus=signIntegrationMemorySourceStatus({...statusUnsigned,requestId:pending.requestId,nonce:pending.nonce,proofDigest:pending.proofDigest},key);
  wall.mockReturnValue(f.observation.responseReceivedAt+600000);monotonic.mockReturnValue(104);expect(()=>suspended.verify(oldStatus,trust())).toThrow('AUTH_REVOKED');
  // A new unpredictable nonce does not revive a signature key or grant whose
  // absolute validity ended. This uses real local clocks, without a fake now.
  vi.restoreAllMocks();const old=memorySourceFixtures(f.registration.schemaDigest,Date.now()-86400000),expired=new IntegrationMemorySourceStatusExchange(old.proof),expiredRequest=expired.request,oldUnsigned={...old.status} as Partial<typeof old.status>;delete oldUnsigned.signature;
  const backdated=signIntegrationMemorySourceStatus({...oldUnsigned,requestId:expiredRequest.requestId,nonce:expiredRequest.nonce,proofDigest:expiredRequest.proofDigest} as Parameters<typeof signIntegrationMemorySourceStatus>[0],key);
  const expiredTrust={registration:old.registration,keys:new Map([[old.proof.kid,createPublicKey(old.registration.keys[0]!.publicKey)]])};expiredTrust.registration.keys[0]!.notAfter=old.now+600000;expect(()=>expired.verify(backdated,expiredTrust)).toThrow('AUTH_REVOKED');
});
it('requires one-to-one original native edge coverage and rejects omitted, extra, duplicate and substituted edges',()=>{
  expect(()=>assertIntegrationMemorySourceCoverage([f.proof],f.expectedNativeSources,f.target)).not.toThrow();
  for(const proofs of [[],[f.proof,f.proof],[{...f.proof,nativeSource:{...f.proof.nativeSource,sourceId:'different-original-edge'}}],[{...f.proof,nativeSource:{...f.proof.nativeSource,edgeDigest:integrationDigest('different full native edge')}}]])expect(()=>assertIntegrationMemorySourceCoverage(proofs,f.expectedNativeSources,f.target)).toThrow('AUTH_REVOKED');
  expect(()=>assertIntegrationMemorySourceCoverage([f.proof],[],f.target)).toThrow('AUTH_REVOKED');expect(()=>integrationMemoryRecordSetDigest([f.proof.source,f.proof.source])).toThrow('INVALID_REQUEST');
});
it('checks every participating key at the conservative notBefore boundary using real exchange clocks',()=>{
  const current=memorySourceFixtures(f.registration.schemaDigest,Date.now()),v=current.notYetActiveProofKey,t={registration:v.registration,keys:new Map(v.registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]))},key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),createHash('sha256').update('PUBLIC Anyvia Memory source wire fixtures 1').digest()]),format:'der',type:'pkcs8'});
  const exchange=new IntegrationMemorySourceStatusExchange(v.request.proof),request=exchange.request,unsigned={...v.status} as Partial<typeof v.status>;delete unsigned.signature;
  const status=signIntegrationMemorySourceStatus({...unsigned,requestId:request.requestId,nonce:request.nonce,proofDigest:request.proofDigest} as Parameters<typeof signIntegrationMemorySourceStatus>[0],key);
  expect(()=>exchange.verify(status,t)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemorySourceStatus(v.status,t,v.request,v.observation)).toThrow('AUTH_REVOKED');
});
