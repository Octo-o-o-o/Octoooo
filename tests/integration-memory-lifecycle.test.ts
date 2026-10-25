import {afterEach,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey,sign} from 'node:crypto';
import {canonicalHost} from '@anyvia/contracts/host';
import {decodeIntegrationCommand} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {
  assertIntegrationMemoryAuthorityRegistration,assertIntegrationMemoryReceiver,verifyIntegrationMemoryCompilation,
  verifyIntegrationMemorySourcePreflight,verifyIntegrationMemorySourcePreparation,verifyIntegrationMemorySourceUseProof,
  assertIntegrationMemoryCompilationCoverage,assertIntegrationMemoryPreparedSourceView,assertIntegrationMemorySubmissionPermit,
  verifyIntegrationMemoryAuthorizationStatus,IntegrationMemoryAuthorizationStatusExchange,signIntegrationMemoryAuthorizationStatus,
  verifyIntegrationMemorySourceSubmissionAuthorization,integrationMemoryProposalDigest,integrationMemoryPreparedPayloadDigest,
  canonicalIntegrationMemoryProposal,decodeIntegrationMemorySourcePreparation,
  type IntegrationMemoryAuthorityRegistration,type IntegrationMemoryAuthorizationStatusRequest,type IntegrationMemorySourceSubmissionAuthorization,
} from '@anyvia/contracts/integration-memory-lifecycle';
import {type memoryLifecycleFixtures,memoryLifecycleFixtureKey} from '../scripts/integration-memory-lifecycle-fixtures.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const f=golden.memoryLifecycle as ReturnType<typeof memoryLifecycleFixtures>;
const keys=(registration:{keys:Array<{kid:string;publicKey:string}>})=>new Map(registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]));
const sourceTrust=(registration:IntegrationMemoryAuthorityRegistration=f.registration)=>({registration:structuredClone(registration),keys:keys(registration)});
const compilerTrust=()=>({registration:structuredClone(f.compilerRegistration),keys:keys(f.compilerRegistration)});
const unsigned=<T extends {signature:string}>(input:T)=>Object.fromEntries(Object.entries(input).filter(([key])=>key!=='signature'));
const resign=<T extends {signature:string}>(input:T):T=>({...input,signature:sign(null,Buffer.from(canonicalHost(unsigned(input))),memoryLifecycleFixtureKey('source')).toString('base64url')});
afterEach(()=>vi.restoreAllMocks());

it('preserves original native digest domains, exact model encodings and separate local/compiler/cloud IDs',()=>{
  expect(assertIntegrationMemoryAuthorityRegistration(f.registration)).toEqual(f.registration);
  for(const receiver of f.registration.receiverRegistrations)expect(assertIntegrationMemoryReceiver(receiver,f.verifyAt)).toEqual(receiver);
  expect(f.modelReceiver.binding.kind).toBe('native_model');
  if(f.modelReceiver.binding.kind==='native_model'){
    expect(f.modelReceiver.binding.target.fingerprint).toContain('|engine=direct|');
    expect(f.modelReceiver.binding.target.endpointBinding).toMatch(/^[a-f0-9]{64}$/);
  }
  expect(verifyIntegrationMemoryCompilation(f.attestation,compilerTrust(),f.cloudReceiver,f.verifyAt)).toEqual(f.attestation);
  expect(integrationMemoryProposalDigest(f.nativeContent)).toBe(f.claims.contentDigest);
  expect(integrationMemoryProposalDigest(f.nativeSources)).toBe(f.claims.sourceSetDigest);
  expect(integrationMemoryPreparedPayloadDigest(f.claims)).toBe(f.claims.preparedPayloadDigest);
  expect(f.attestation.compilation.nativePendingProposalId).not.toBe(f.prepared.proposalId);
  expect(assertIntegrationMemoryPreparedSourceView(f.prepared,f.attestation)).toEqual(f.prepared);
  for(const changed of [{proposalId:f.attestation.compilation.nativePendingProposalId},{preparedRevision:2},{target:{...f.prepared.target,userId:'PUBLIC-other-user'}},{expiresAt:f.prepared.expiresAt+1},{bodyState:'present'},{revision:2}])expect(()=>assertIntegrationMemoryPreparedSourceView({...f.prepared,...changed},f.attestation)).toThrow();
  expect(assertIntegrationMemoryPreparedSourceView({...f.prepared,revision:5,status:'applied',bodyState:'present'},f.attestation).preparedRevision).toBe(1);
});
it('allows digest-only preparation only after source preflight for the exact trusted compilation and actual cloud recipient',()=>{
  expect(verifyIntegrationMemorySourcePreflight(f.preflight,sourceTrust(),f.attestation,compilerTrust(),f.cloudReceiver,f.verifyAt)).toEqual(f.preflight);
  expect(verifyIntegrationMemorySourcePreparation(f.preparation,sourceTrust(),f.cloudReceiver,f.verifyAt)).toEqual(f.preparation);
  for(const field of ['diff','body','subject','title','sources','snippet','packet','messages'])expect(()=>decodeIntegrationMemorySourcePreparation({...f.preparation,[field]:'PUBLIC forbidden body'}),field).toThrow('INVALID_REQUEST');
  for(const changed of [{compilationRef:'PUBLIC-other-compilation'},{preparedPayloadDigest:integrationDigest('other digest')},{expiresAt:f.preparation.expiresAt+1},{clientRequestId:'PUBLIC-rekeyed'}])expect(()=>verifyIntegrationMemorySourcePreparation({...f.preparation,...changed},sourceTrust(),f.cloudReceiver,f.verifyAt)).toThrow('AUTH_REVOKED');
  for(const changed of [{configurationEpoch:'5'},{processingLocation:'PUBLIC-other-location'},{registeredRecipientId:'PUBLIC-caller-recipient'}])expect(()=>verifyIntegrationMemorySourcePreflight(f.preflight,sourceTrust(),f.attestation,compilerTrust(),{...f.cloudReceiver,...changed},f.verifyAt)).toThrow('AUTH_REVOKED');
  const untrusted=structuredClone(f.attestation);untrusted.compilation.edges.pop();
  expect(()=>verifyIntegrationMemorySourcePreflight(f.preflight,sourceTrust(),untrusted,compilerTrust(),f.cloudReceiver,f.verifyAt)).toThrow('AUTH_REVOKED');
  const metadata=JSON.stringify(f.preflight);
  for(const forbidden of [f.attestation.compilation.edges[0]!.source!.recordId,f.nativeSources[0]!.title,'sourceRefs','processorRead','recordCount','nativeSources'])expect(metadata).not.toContain(forbidden);
});
it('requires a separate source use grant for every actual B use and never rewrites immutable preparation A',()=>{
  for(const current of f.uses){
    const proof=verifyIntegrationMemorySourceUseProof(current.proof,sourceTrust(),current.boundary,f.verifyAt);
    expect(proof.immutablePreparation!.userId).toBe(f.claims.target.userId);
    expect(proof.subject).toEqual(current.boundary.subject);
    for(const other of f.uses.filter(value=>value.use!==current.use))expect(()=>verifyIntegrationMemorySourceUseProof(current.proof,sourceTrust(),other.boundary,f.verifyAt),current.use+' cannot authorize '+other.use).toThrow('AUTH_REVOKED');
  }
  for(const negative of f.negativeUses)expect(()=>verifyIntegrationMemorySourceUseProof(negative.proof,sourceTrust(negative.registration),negative.boundary,f.verifyAt),negative.reason).toThrow();
  expect(f.negativeUses).toHaveLength(19);
  const model=f.uses.find(value=>value.use==='model_send')!;
  if(model.boundary.receiver.binding.kind!=='native_model')throw Error('fixture missing exact model');
  for(const field of ['modelId','provider','model','revision','fingerprint','routingSource','agentId','endpointBinding','credentialRef','credentialRevision'] as const){
    const boundary=structuredClone(model.boundary);if(boundary.receiver.binding.kind!=='native_model')throw Error('fixture');
    const target=boundary.receiver.binding.target;
    if(typeof target[field]==='number')Reflect.set(target,field,Number(target[field])+1);else Reflect.set(target,field,String(target[field])+'-changed');
    expect(()=>verifyIntegrationMemorySourceUseProof(model.proof,sourceTrust(),boundary,f.verifyAt),field).toThrow();
  }
});
it('checks complete native source coverage from the signed original compiler, never caller expectedEdges',()=>{
  const check=(proofs:typeof f.captureProofs,attestation=f.attestation)=>assertIntegrationMemoryCompilationCoverage(proofs,attestation,compilerTrust(),f.cloudReceiver,f.immutablePreparation,f.verifyAt);
  expect(()=>check(f.captureProofs)).not.toThrow();
  for(const proofs of [[],f.captureProofs.slice(0,1),[f.captureProofs[0]!,f.captureProofs[0]!],f.captureProofs.map(proof=>({...proof,nativeSource:{...proof.nativeSource,edgeDigest:integrationDigest('different source')}}))])expect(()=>check(proofs)).toThrow('AUTH_REVOKED');
  const subset=structuredClone(f.attestation);subset.compilation.edges.pop();expect(()=>check(f.captureProofs.slice(0,1),subset)).toThrow('AUTH_REVOKED');
  expect(()=>assertIntegrationMemoryCompilationCoverage(f.captureProofs,f.attestation,compilerTrust(),f.cloudReceiver,{...f.immutablePreparation,userId:'PUBLIC-rewrite-A-to-B'},f.verifyAt)).toThrow('AUTH_REVOKED');
});
it('keeps signed denied status content-free and rejects stale heads, nonce replay, rollback and changed recipient epochs',()=>{
  expect(verifyIntegrationMemoryAuthorizationStatus(f.status,sourceTrust(),f.request,f.observation)).toEqual(f.status);
  expect(verifyIntegrationMemoryAuthorizationStatus(f.denied,sourceTrust(),f.request,f.observation)).toEqual(f.denied);
  expect(f.denied).not.toHaveProperty('sourceWatermarks');expect(f.denied).not.toHaveProperty('recovery');
  expect(()=>verifyIntegrationMemoryAuthorizationStatus(resign({...f.denied,sourceWatermarks:[f.uses[0]!.proof.sourceWatermark]}),sourceTrust(),f.request,f.observation)).toThrow('INVALID_REQUEST');
  for(const negative of f.negativeStatuses)expect(()=>verifyIntegrationMemoryAuthorizationStatus(negative.status,sourceTrust(),f.request,f.observation),negative.reason).toThrow();
  for(const offset of [-3000,3000])expect(verifyIntegrationMemoryAuthorizationStatus(f.status,sourceTrust(),f.request,{...f.observation,requestStartedAt:f.observation.requestStartedAt+offset,responseReceivedAt:f.observation.responseReceivedAt+offset})).toEqual(f.status);
  for(const changed of [{responseReceivedAt:f.observation.requestStartedAt-1},{monotonicElapsedMs:-1},{monotonicElapsedMs:Infinity},{monotonicElapsedMs:NaN},{monotonicElapsedMs:30000},{responseReceivedAt:f.now+600000,monotonicElapsedMs:1}])expect(()=>verifyIntegrationMemoryAuthorizationStatus(f.status,sourceTrust(),f.request,{...f.observation,...changed})).toThrow('AUTH_REVOKED');
});
it('owns unpredictable nonce and both clocks, consumes attempts once, and checks the proof signer as well as status signer',()=>{
  const wall=vi.spyOn(Date,'now').mockReturnValue(f.now+999),monotonic=vi.spyOn(performance,'now').mockReturnValue(100);
  const proof=f.request.proof,exchange=new IntegrationMemoryAuthorizationStatusExchange(proof),other=new IntegrationMemoryAuthorizationStatusExchange(proof),request=exchange.request;
  expect(request.nonce).not.toBe(other.request.nonce);expect(Buffer.from(request.nonce,'base64url')).toHaveLength(32);
  request.proof.signature='mutated';expect(exchange.request.proof).toEqual(proof);
  const response=signIntegrationMemoryAuthorizationStatus({...unsigned(f.status),requestId:request.requestId,nonce:request.nonce,proofDigest:request.proofDigest} as Parameters<typeof signIntegrationMemoryAuthorizationStatus>[0],memoryLifecycleFixtureKey('source'));
  wall.mockReturnValue(f.now+1002);monotonic.mockReturnValue(103);
  expect(exchange.verifyUse(response,sourceTrust(),f.uses.find(value=>value.use==='read')!.boundary).proof).toEqual(proof);
  expect(()=>exchange.verify(response,sourceTrust())).toThrow('AUTH_REVOKED');expect(()=>other.verify(response,sourceTrust())).toThrow('AUTH_REVOKED');
  const future=sourceTrust();future.registration.keys[0]!.notBefore=f.now+1000;
  expect(()=>verifyIntegrationMemoryAuthorizationStatus(f.status,future,f.request,f.observation)).toThrow('AUTH_REVOKED');
});
it('accepts only original native references for compile; missing mode or raw diff/lineage cannot select a weaker branch',()=>{
  const command=golden.requests.find((value:{operation:string})=>value.operation==='memory.compileProposal');
  expect(decodeIntegrationCommand(command)).toEqual(command);
  for(const field of ['diff','content','action','sourceRunId','expectedEdges','sourceRefs'])expect(()=>decodeIntegrationCommand({...command,payload:{...command.payload,[field]:'PUBLIC caller value'}}),field).toThrow('INVALID_REQUEST');
  const legacy=golden.requests.find((value:{operation:string})=>value.operation==='memory.propose');
  expect(()=>decodeIntegrationCommand({...legacy,payload:{...legacy.payload,sourceRecords:[f.attestation.compilation.edges[0]!.source]}})).toThrow('INVALID_REQUEST');
  for(const source of [{...command.payload.source,content:'PUBLIC body'},{...command.payload.source,kind:'caller_diff'},{kind:'native_run_artifact',nativeRunId:'PUBLIC-run',artifact:{artifactId:'PUBLIC-artifact',revision:'1',digest:integrationDigest('original artifact')}}]){
    const decode=()=>decodeIntegrationCommand({...command,payload:{...command.payload,source}});
    if(source.kind==='native_run_artifact')expect(decode).not.toThrow();else expect(decode).toThrow('INVALID_REQUEST');
  }
});
it('limits body permit to original prepared row and 15 seconds without treating it as review or engine evidence',()=>{
  const permit={submissionAuthorizationId:'PUBLIC-original-native-permit',submissionAuthorizationDigest:integrationDigest('original permit binding'),proposalId:f.prepared.proposalId,clientRequestId:f.prepared.clientRequestId,preparedRevision:1,preparedPayloadDigest:f.prepared.preparedPayloadDigest,compilationRef:f.prepared.compilationRef,compilationBindingDigest:f.prepared.compilationBindingDigest,issuedAt:f.now+1000,expiresAt:f.now+16000};
  expect(assertIntegrationMemorySubmissionPermit(permit,f.prepared,f.now+1002)).toEqual(permit);
  for(const changed of [{expiresAt:f.now+16001},{proposalId:f.attestation.compilation.nativePendingProposalId},{compilationBindingDigest:integrationDigest('other compilation')},{clientRequestId:'PUBLIC-rekeyed'},{issuedAt:f.now+2000},{preparedRevision:2}])expect(()=>assertIntegrationMemorySubmissionPermit({...permit,...changed},f.prepared,f.now+1002)).toThrow();
  expect(()=>assertIntegrationMemorySubmissionPermit(permit,{...f.prepared,revision:2,status:'pending',bodyState:'present'},f.now+1002)).toThrow('AUTH_REVOKED');
});
it('performs its own source exchanges after client forwarded statuses and refuses native policy changes across awaits',async()=>{
  vi.spyOn(Date,'now').mockReturnValue(f.now+1002);vi.spyOn(performance,'now').mockReturnValue(100);
  const value:IntegrationMemorySourceSubmissionAuthorization={mode:'source_body_authorization_v1',clientRequestId:f.prepared.clientRequestId,revision:1,preparedPayloadDigest:f.prepared.preparedPayloadDigest,compilationRef:f.prepared.compilationRef,compilationBindingDigest:f.prepared.compilationBindingDigest,sourceProofs:f.captureProofs,freshSourceStatuses:[{request:f.request,status:f.status}],nativeCompilationAttestation:f.attestation};
  const statusFor=(request:IntegrationMemoryAuthorizationStatusRequest,authorized=true)=>{
    const base={...unsigned(f.status),requestId:request.requestId,nonce:request.nonce,proofDigest:request.proofDigest,checkStartedAt:f.now+1002,issuedAt:f.now+1002,expiresAt:f.now+25000};
    if(!authorized){for(const key of ['authorizationBindingDigest','sourceWatermarks','recovery'])Reflect.deleteProperty(base,key);return signIntegrationMemoryAuthorizationStatus({...base,authorized:false,reasonCode:'not_authorized'} as Parameters<typeof signIntegrationMemoryAuthorizationStatus>[0],memoryLifecycleFixtureKey('source'));}
    return signIntegrationMemoryAuthorizationStatus({...base,authorized:true,authorizationBindingDigest:integrationDigest(unsigned(request.proof)),sourceWatermarks:[{...f.uses[0]!.proof.sourceWatermark,observedAt:f.now+1002}],recovery:{...f.uses[0]!.proof.recovery,observedAt:f.now+1002}} as Parameters<typeof signIntegrationMemoryAuthorizationStatus>[0],memoryLifecycleFixtureKey('source'));
  };
  const exchange=vi.fn(async(endpoint:string,request:IntegrationMemoryAuthorizationStatusRequest)=>{expect(endpoint).toBe(f.registration.statusEndpoint);expect(request.nonce).not.toBe(f.request.nonce);return statusFor(request);}),assertCurrent=vi.fn();
  const options={compilerTrust:compilerTrust(),receiver:f.cloudReceiver,prepared:f.prepared,useOperationId:f.captureProofs[0]!.useOperationId,sourceAuthorities:new Map([[f.registration.issuerAuthorityId,sourceTrust()]]),refresh:{exchange,assertCurrent}};
  const result=await verifyIntegrationMemorySourceSubmissionAuthorization(value,options);
  expect(result.authorizations).toHaveLength(2);expect(result.notAfter).toBe(f.now+16002);expect(exchange).toHaveBeenCalledTimes(2);expect(assertCurrent).toHaveBeenCalledTimes(6);
  await expect(verifyIntegrationMemorySourceSubmissionAuthorization(value,{...options,refresh:{assertCurrent,exchange:async(_endpoint,request)=>statusFor(request,false)}})).rejects.toThrow('AUTH_REVOKED');
  let changed=false;
  await expect(verifyIntegrationMemorySourceSubmissionAuthorization(value,{...options,refresh:{assertCurrent(){if(changed)throw Error('original native policy changed');},async exchange(_endpoint,request){changed=true;return statusFor(request);}}})).rejects.toThrow('original native policy changed');
});
it('matches native JSON digest domains for JSON input and refuses undefined/nonfinite/custom/sparse payloads',()=>{
  expect(canonicalIntegrationMemoryProposal({z:[1,true,null],a:'PUBLIC'})).toBe('{"a":"PUBLIC","z":[1,true,null]}');
  for(const value of [undefined,{a:undefined},Infinity,{a:NaN},new Date(),new Array(1),Object.create(null)])expect(()=>canonicalIntegrationMemoryProposal(value)).toThrow('INVALID_REQUEST');
  let deep:unknown='PUBLIC';for(let i=0;i<33;i++)deep={next:deep};expect(()=>canonicalIntegrationMemoryProposal(deep)).toThrow('INVALID_REQUEST');
});
