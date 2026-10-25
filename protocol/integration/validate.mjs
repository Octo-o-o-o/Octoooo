import { createHash, createPublicKey, createPrivateKey } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import {Buffer} from 'node:buffer';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';
const { structuredClone, console } = globalThis;
const directory = fileURLToPath(new URL('.', import.meta.url));
const m = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(join(directory, 'runtime.mjs')), m.runtimeSha256);
assert.equal(sha(join(directory, m.tarball)), m.tarballSha256);
if(m.dependencyLockSha256){
  assert.equal(sha(join(directory,'package.json')),m.packageJsonSha256);assert.equal(sha(join(directory,'package-lock.json')),m.dependencyLockSha256);
  const lock=JSON.parse(readFileSync(join(directory,'package-lock.json'),'utf8')),require=createRequire(import.meta.url);
  for(const [name,path,expected]of [['@anyvia/contracts',m.tarball,m.packageVersion],['@anyvia/contracts-previous','previous/'+m.previousCandidate.version+'/'+JSON.parse(readFileSync(join(directory,'previous',m.previousCandidate.version,'manifest.json'),'utf8')).tarball,null]]){
    const pkg=JSON.parse(readFileSync(join(dirname(require.resolve(name+'/manifest.json')),'package.json'),'utf8'));assert.equal(pkg.name,'@anyvia/contracts');if(expected)assert.equal(pkg.version,expected);
    const installed=lock.packages['node_modules/'+name];assert.equal(installed.resolved,'file:'+path);assert.equal(installed.integrity,'sha512-'+createHash('sha512').update(readFileSync(join(directory,path))).digest('base64'));
  }
  assert.equal(lock.packages['node_modules/ajv'].version,'8.20.0');assert.equal(lock.packages['node_modules/ajv-formats'].version,'3.0.1');
}
for (const [file, expected] of Object.entries(m.schemaHashes)) assert.equal(sha(join(directory, 'schemas', file)), expected);
for (const [file, expected] of Object.entries(m.fixtureHashes)) assert.equal(sha(join(directory, 'fixtures', file)), expected);
for (const [file, expected] of Object.entries(m.supplementaryDocuments??{})) assert.equal(sha(join(directory,file)),expected);
const r = await import('./runtime.mjs');
assert.equal(r.integrationDigest(m.schemaHashes), m.schemaDigest);
assert.equal(r.integrationFixturesDigest(Object.fromEntries(Object.keys(m.fixtureHashes).map(name => [name, JSON.parse(readFileSync(join(directory, 'fixtures', name), 'utf8'))]))), m.fixturesDigest);
const f = JSON.parse(readFileSync(join(directory, 'fixtures/golden.json'), 'utf8'));
assert.equal(f.capabilities.fixturesDigest, m.fixturesDigest);
for (const c of f.requests) {
  r.decodeIntegrationCommand(c); r.assertIntegrationDigest(c);
  assert.throws(() => r.decodeIntegrationCommand({ ...c, operation: 'arbitrary.rpc' }));
  assert.throws(() => r.decodeIntegrationCommand({ ...c, protocolVersion: 'anyvia.integration/999' }));
  assert.throws(() => r.decodeIntegrationCommand({ ...c, payload: { ...c.payload, unexpected: true } }));
}
r.decodeIntegrationReceipt(f.receipt); r.decodeIntegrationEvent(f.event); r.decodeIntegrationSnapshot(f.snapshot); r.decodeIntegrationCapabilities(f.capabilities);
r.decodeIntegrationReceipt(f.catalogReceipt);
assert.ok(f.planLease,'Required current Plan lease vectors');
{for(const receipt of [f.planLease.unstarted,f.planLease.running])r.decodeIntegrationReceipt(receipt);const missing=structuredClone(f.planLease.running);delete missing.result.entity.lease;assert.throws(()=>r.decodeIntegrationReceipt(missing));assert.equal(f.planLease.unstarted.result.entity.lease,null);assert.notEqual(f.planLease.running.result.entity.revision,f.planLease.running.result.entity.lease.revision);}

assert.equal(r.integrationReceiptDigest(f.receiptIdentity.full),f.receiptIdentity.digest);
assert.equal(r.integrationReceiptDigest(f.receiptIdentity.minimal),f.receiptIdentity.digest);
assert.throws(()=>r.integrationReceiptDigest({...f.receiptIdentity.full,result:{kind:'list',items:[],cursor:null}}));
const noOperationUsage=structuredClone(f.receipt);delete noOperationUsage.operationUsage;assert.throws(()=>r.decodeIntegrationReceipt(noOperationUsage));
const falseFinal=structuredClone(f.receipt);falseFinal.operationUsage.billingFinal=true;assert.throws(()=>r.decodeIntegrationReceipt(falseFinal));
for (const receipt of [f.receipt, f.catalogReceipt]) {
  const request = f.requests.find(c => c.operationId === receipt.operationId);
  assert.ok(request); assert.equal(request.operation, receipt.operation); assert.equal(request.payloadDigest, receipt.payloadDigest);
}
const contradictoryCatalog = structuredClone(f.catalogReceipt); contradictoryCatalog.result.agents[0].availability.ready = true;
assert.throws(() => r.decodeIntegrationReceipt(contradictoryCatalog));
r.verifyIntegrationPairingInvite(f.pairing.invite, new Map([['golden-gateway', createPublicKey(f.pairing.pinnedGatewayKey)]]), createPublicKey(f.pairing.pinnedHostKey), f.pairing.now);
r.verifyIntegrationPairingApproval(f.pairing.approval, f.pairing.invite, createPublicKey(f.pairing.pinnedInstanceKey), f.pairing.originalGrantExpiresAt, f.pairing.now);
for (const n of f.pairing.negative) assert.throws(() => r.verifyIntegrationPairingApproval(n.approval, f.pairing.invite, createPublicKey(f.pairing.pinnedInstanceKey), f.pairing.originalGrantExpiresAt, f.pairing.now), n.reason);
if(f.namespaceTarget){
  const n=f.namespaceTarget;
  assert.deepEqual(r.integrationNamespaceIdentities(n.namespaces),n.identities);assert.deepEqual(r.integrationNamespaceIdentities([...n.namespaces].reverse()),n.identities);
  assert.equal(r.integrationNamespaceSetDigest(n.namespaces),n.namespaceSetDigest);assert.notEqual(n.changedOwnerKindDigest,n.namespaceSetDigest);
  assert.throws(()=>r.integrationNamespaceIdentities([...n.namespaces,n.namespaces[0]]));assert.throws(()=>r.integrationNamespaceIdentities([...n.namespaces,n.sourceNamespace]));
  r.verifyIntegrationPairingInvite(n.invite,new Map([['golden-gateway',createPublicKey(f.pairing.pinnedGatewayKey)]]),createPublicKey(f.pairing.pinnedHostKey),f.pairing.now);
  r.verifyIntegrationPairingApproval(n.approval,n.invite,createPublicKey(f.pairing.pinnedInstanceKey),f.pairing.originalGrantExpiresAt,f.pairing.now);
  const ticket=r.verifyHost2Ticket(n.signedTicket,new Map([['golden-gateway',createPublicKey(f.pairing.pinnedGatewayKey)]]));r.assertIntegrationNamespaceTicket(ticket,n.invite);
  for(const command of n.commands){r.decodeIntegrationCommand(command);r.assertIntegrationDigest(command);assert.equal(command.workspaceId,null);}
  for(const negative of n.negativeCommands)assert.throws(()=>r.decodeIntegrationCommand(negative.command),negative.reason);
  for(const negative of n.negativeTickets)assert.throws(()=>r.assertIntegrationNamespaceTicket(negative.ticket,n.invite),negative.reason);
  assert.throws(()=>r.decodeHost2Ticket({...ticket,workspaceId:'legacy-workspace'}));
  const withoutTarget=structuredClone(ticket);delete withoutTarget.namespaceTarget;assert.throws(()=>r.decodeHost2Ticket(withoutTarget));
}
assert.equal(r.integrationScheduleFenceDigest(f.scheduleTransfer.fence), f.scheduleTransfer.fenceReceiptDigest);
assert.equal(r.integrationScheduleRegistryDigest(f.scheduleTransfer.fence, f.scheduleTransfer.fenceReceiptDigest), f.scheduleTransfer.registryReceiptDigest);
for (const negative of f.scheduleTransfer.negative) assert.throws(() => r.integrationScheduleRegistryDigest(negative, f.scheduleTransfer.fenceReceiptDigest));
for(const command of Object.values(f.scheduleEvents)){r.decodeIntegrationCommand(command);r.assertIntegrationDigest(command);}
const noTemplate=structuredClone(f.scheduleEvents.definition);noTemplate.payload.schedule.template.trustedTemplateId=null;assert.throws(()=>r.decodeIntegrationCommand(noTemplate));
const noSourceWatermark=structuredClone(f.scheduleEvents.occurrence);delete noSourceWatermark.payload.cause.sourceWatermark;assert.throws(()=>r.decodeIntegrationCommand(noSourceWatermark));
assert.equal(readdirSync(join(directory, 'schemas')).length, Object.keys(m.schemaHashes).length);
if(f.memorySource){
  const v=f.memorySource,trust={registration:v.registration,keys:new Map(v.registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]))};
  r.assertIntegrationMemorySourceRegistration(v.registration);r.verifyIntegrationMemorySourceProof(v.proof,trust,v.target,v.verifyAt);r.assertIntegrationMemorySourceCoverage([v.proof],v.expectedNativeSources,v.target);
  r.verifyIntegrationMemorySourceStatus(v.status,trust,v.request,v.observation);r.verifyIntegrationMemorySourceStatus(v.denied,trust,v.request,v.observation);
  for(const observation of v.independentClockObservations)r.verifyIntegrationMemorySourceStatus(v.status,trust,v.request,observation);
  for(const negative of v.negativeObservations)assert.throws(()=>r.verifyIntegrationMemorySourceStatus(v.status,trust,v.request,negative.observation),negative.reason);
  if(v.notYetActiveProofKey){const n=v.notYetActiveProofKey,t={registration:n.registration,keys:new Map(n.registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]))};assert.throws(()=>r.verifyIntegrationMemorySourceStatus(n.status,t,n.request,n.observation),n.reason);}
  assert.equal(r.integrationDigest(v.nativeDigestDomains.content),v.target.proposalContentDigest);assert.equal(r.integrationDigest(v.nativeDigestDomains.sources),v.target.sourceSetDigest);assert.equal(r.integrationDigest(v.nativeDigestDomains.prepared),v.target.preparedPayloadDigest);
  for(const negative of v.negativeProofs)assert.throws(()=>r.verifyIntegrationMemorySourceProof(negative.proof,{...trust,registration:negative.registration},negative.target,v.verifyAt),negative.reason);
  for(const negative of v.negativeStatuses)assert.throws(()=>r.verifyIntegrationMemorySourceStatus(negative.status,trust,v.request,v.observation),negative.reason);
  assert.throws(()=>r.assertIntegrationMemorySourceCoverage([],v.expectedNativeSources,v.target));assert.throws(()=>r.assertIntegrationMemorySourceCoverage([v.proof,v.proof],v.expectedNativeSources,v.target));
  assert.throws(()=>r.assertIntegrationMemorySourceCoverage([v.proof],[{...v.expectedNativeSources[0],edgeDigest:r.integrationDigest('changed native edge')}],v.target));
}
if(f.memoryLifecycle){
  const v=f.memoryLifecycle,trust={registration:v.registration,keys:new Map(v.registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]))},compilerTrust={registration:v.compilerRegistration,keys:new Map(v.compilerRegistration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]))};
  r.assertIntegrationMemoryAuthorityRegistration(v.registration);
  for(const receiver of v.registration.receiverRegistrations)r.assertIntegrationMemoryReceiver(receiver,v.verifyAt);
  r.verifyIntegrationMemoryCompilation(v.attestation,compilerTrust,v.cloudReceiver,v.verifyAt);
  r.verifyIntegrationMemorySourcePreflight(v.preflight,trust,v.attestation,compilerTrust,v.cloudReceiver,v.verifyAt);
  r.verifyIntegrationMemorySourcePreparation(v.preparation,trust,v.cloudReceiver,v.verifyAt);
  r.assertIntegrationMemoryPreparedSourceView(v.prepared,v.attestation);
  for(const value of v.uses){
    r.verifyIntegrationMemorySourceUseProof(value.proof,trust,value.boundary,v.verifyAt);
    for(const other of v.uses.filter(item=>item.use!==value.use))assert.throws(()=>r.verifyIntegrationMemorySourceUseProof(value.proof,trust,other.boundary,v.verifyAt));
  }
  for(const negative of v.negativeUses)assert.throws(()=>r.verifyIntegrationMemorySourceUseProof(negative.proof,{...trust,registration:negative.registration},negative.boundary,v.verifyAt),negative.reason);
  r.assertIntegrationMemoryCompilationCoverage(v.captureProofs,v.attestation,compilerTrust,v.cloudReceiver,v.immutablePreparation,v.verifyAt);
  assert.throws(()=>r.assertIntegrationMemoryCompilationCoverage(v.captureProofs.slice(0,1),v.attestation,compilerTrust,v.cloudReceiver,v.immutablePreparation,v.verifyAt));
  r.verifyIntegrationMemoryAuthorizationStatus(v.status,trust,v.request,v.observation);r.verifyIntegrationMemoryAuthorizationStatus(v.denied,trust,v.request,v.observation);
  for(const negative of v.negativeStatuses)assert.throws(()=>r.verifyIntegrationMemoryAuthorizationStatus(negative.status,trust,v.request,v.observation),negative.reason);
  for(const field of ['diff','body','subject','title','sources','snippet','packet','messages'])assert.throws(()=>r.decodeIntegrationMemorySourcePreparation({...v.preparation,[field]:'PUBLIC forbidden source body'}));
  assert.equal(r.integrationMemoryProposalDigest(v.nativeContent),v.claims.contentDigest);assert.equal(r.integrationMemoryProposalDigest(v.nativeSources),v.claims.sourceSetDigest);assert.equal(r.integrationMemoryPreparedPayloadDigest(v.claims),v.claims.preparedPayloadDigest);
}
if(f.memoryTransport){
  const v=f.memoryTransport,keys=registration=>new Map(registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)])),source={registration:v.registration,keys:keys(v.registration)},compiler={registration:v.compilerRegistration,keys:keys(v.compilerRegistration)},instance=createPublicKey(v.approval.publicKey);
  const requestTrust=receiver=>({approval:v.approval,instanceKey:instance,sourceAuthorityId:v.registration.issuerAuthorityId,receiver,cloudProcessor:{registration:v.cloudProcessor,keys:keys(v.cloudProcessor)}});
  r.verifyIntegrationMemorySourceRequest(v.preflightRequest,requestTrust(v.preflightReceiver),v.verifyAt);
  r.verifyIntegrationMemorySourceResponse(v.preflightResponse,v.preflightRequest,source,v.preflightReceiver,v.verifyAt,compiler);
  for(const current of v.uses){r.verifyIntegrationMemorySourceRequest(current.request,requestTrust(current.receiver),v.verifyAt);r.verifyIntegrationMemorySourceResponse(current.response,current.request,source,current.receiver,v.verifyAt);assert.throws(()=>r.verifyIntegrationMemorySourceRequest({...current.request,connectionEpoch:'6'},requestTrust(current.receiver),v.verifyAt));}
  r.verifyIntegrationMemorySourcePage(v.page,v.poll,v.approval,instance,v.verifyAt);
  const model=v.uses.find(value=>value.use==='model_send');r.verifyIntegrationMemorySourceAck(v.ack,model.request,model.response,v.approval,instance);
  assert.throws(()=>r.verifyIntegrationMemorySourcePage({...v.page,entries:v.page.entries.slice(1)},v.poll,v.approval,instance,v.verifyAt));
  assert.throws(()=>r.verifyIntegrationMemorySourceResponse({...model.response,requestDigest:r.integrationDigest('other input')},model.request,source,model.receiver,v.verifyAt));
}
if(f.memoryPrivate){
  const v=f.memoryPrivate,keys=registration=>new Map(registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]));
  const trust=(index,receiver)=>({approval:v.authorities[index].approval,instanceKey:createPublicKey(v.authorities[index].approval.publicKey),authority:{registration:v.authorities[index].registration,keys:keys(v.authorities[index].registration)},receiver,compiler:{registration:v.compilerRegistration,keys:keys(v.compilerRegistration)},cloudProcessor:{registration:v.cloudProcessor,keys:keys(v.cloudProcessor)},acceptedExchange:digest=>[...v.uses.flatMap(use=>use.bundles),...v.preflight.bundles].find(bundle=>bundle.request.payloadDigest===digest)??null});
  for(const group of v.uses){
    r.assertIntegrationMemoryProjectionCoverage(group.snapshot,group.bundles.map(bundle=>bundle.request.payload.projection));
    for(const [index,bundle]of group.bundles.entries()){
      const t=trust(index,group.receiver);r.verifyIntegrationMemoryPrivateRequest(bundle.request,t,v.verifyAt);r.verifyIntegrationMemoryPrivateResponse(bundle.response,bundle.request,t,v.verifyAt);
      assert.throws(()=>r.verifyIntegrationMemoryPrivateRequest({...bundle.request,connectionEpoch:'999'},t,v.verifyAt));
      assert.throws(()=>r.decodeIntegrationMemoryPrivateRequest({...bundle.request,unexpected:true}));
    }
    assert.throws(()=>r.assertIntegrationMemoryProjectionCoverage(group.snapshot,group.bundles.slice(0,1).map(bundle=>bundle.request.payload.projection)));
    const changed=structuredClone(group.snapshot);changed.useBoundaryDigest=r.integrationDigest('PUBLIC wrong actual purpose/recipient');assert.throws(()=>r.assertIntegrationMemoryProjectionCoverage(changed,group.bundles.map(bundle=>bundle.request.payload.projection)));
  }
  r.assertIntegrationMemoryProjectionCoverage(v.preflight.snapshot,v.preflight.bundles.map(bundle=>bundle.request.payload.projection));
  for(const [index,bundle]of v.preflight.bundles.entries())r.verifyIntegrationMemoryPrivateResponse(bundle.response,bundle.request,trust(index,v.preflight.receiver),v.verifyAt);
  r.verifyIntegrationMemoryPrivatePreparationEnvelope(v.preflight.preparation,trust(0,v.preflight.receiver).compiler,v.preflight.receiver,v.verifyAt);
  const model=v.uses.find(use=>use.use==='model_send'),capture=v.uses.find(use=>use.use==='capture');
  r.verifyIntegrationMemoryPrivateAck(v.nativeAck,model.bundles[0].request,model.bundles[0].response,trust(0,model.receiver),v.verifyAt);
  r.verifyIntegrationMemoryPrivateAck(v.cloudAck,capture.bundles[0].request,capture.bundles[0].response,trust(0,capture.receiver),v.verifyAt);
  assert.throws(()=>r.verifyIntegrationMemoryPrivateAck({...v.cloudAck,signer:v.nativeAck.signer},capture.bundles[0].request,capture.bundles[0].response,trust(0,capture.receiver),v.verifyAt));
  r.verifyIntegrationMemoryPrivatePage(v.page,v.poll,trust(0,model.receiver),v.verifyAt);
  assert.throws(()=>r.verifyIntegrationMemoryPrivatePage({...v.page,entries:v.page.entries.slice(1)},v.poll,trust(0,model.receiver),v.verifyAt));
  for(const status of v.statuses){r.verifyIntegrationMemoryPrivateResponse(status.response,status.request,trust(0,status.receiver),v.verifyAt,status.observation);assert.throws(()=>r.verifyIntegrationMemoryPrivateResponse(status.response,status.request,trust(0,status.receiver),v.verifyAt));}
  const visible=r.canonicalHost(model.bundles[0].request);assert.ok(!visible.includes('PUBLIC-private-second-original-namespace'));assert.ok(!visible.includes('PUBLIC-private-native-owned'));assert.ok(!visible.includes('commitmentNonce'));
  if(f.memoryPrivateCompatibility){
    const c=f.memoryPrivateCompatibility;
    for(const sample of c.receiverCases){
      const t={...trust(sample.separate?1:0,sample.receiver),approval:sample.approval,authority:{registration:sample.registration,keys:keys(sample.registration)}};
      assert.ok(!sample.approval.receivers.includes(sample.receiver.registeredRecipientId));
      r.verifyIntegrationMemoryPrivateRequest(sample.request,t,v.verifyAt);
      assert.ok(!Object.hasOwn(sample.request,'authorityEpoch'));
      assert.throws(()=>r.decodeIntegrationMemoryPrivateRequest({...sample.request,authorityEpoch:'2'}));
      const removed={...t,authority:{...t.authority,registration:{...sample.registration,receiverRegistrations:[{...sample.receiver,registeredRecipientId:'98caeb6a-5576-4b11-959d-7d6cddbbbe8b'}]}}};
      assert.throws(()=>r.verifyIntegrationMemoryPrivateRequest(sample.request,removed,v.verifyAt));
    }
    r.verifyIntegrationMemoryPrivateRequest(c.planLeaseRequest,trust(0,model.receiver),v.verifyAt);
    for(const sample of c.clockCases){
      r.verifyIntegrationMemoryPrivateResponse(sample.response,sample.request,trust(0,model.receiver),v.verifyAt);
      r.verifyIntegrationMemoryPrivateAck(sample.ack,sample.request,sample.response,trust(0,model.receiver),v.verifyAt);
      r.verifyIntegrationMemoryPrivateCleanupAck(sample.ack,{request:sample.request,response:sample.response,acceptedSignerKey:createPublicKey(c.nativePublicKey)},v.verifyAt);
    }
  }
}
if(f.memoryNativeScope){
  const v=f.memoryNativeScope,keys=registration=>new Map(registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]));
  for(const sample of [...v.cases,v.preflight]){
    const trust={approval:v.approval,instanceKey:createPublicKey(v.approval.publicKey),authority:{registration:sample.registration,keys:keys(sample.registration)},receiver:sample.receiver,...(sample.compilerRegistration?{compiler:{registration:sample.compilerRegistration,keys:keys(sample.compilerRegistration)}}:{})};
    r.decodeIntegrationCommand(sample.command);r.verifyIntegrationMemoryPrivateRequest(sample.request,trust,v.verifyAt);r.verifyIntegrationMemoryPrivateResponse(sample.response,sample.request,trust,v.verifyAt);
    r.assertIntegrationMemoryProjectionCoverage(sample.snapshot,[sample.request.payload.projection]);
    assert.equal(sample.snapshot.controller.root.kind,'memory_operation');assert.equal(sample.snapshot.controller.lease,null);assert.equal(Object.hasOwn(sample.snapshot.controller,'workspace'),false);assert.equal(Object.hasOwn(v.subject,'workspace'),false);
    assert.throws(()=>r.decodeIntegrationMemoryPrivateRequest({...sample.request,payload:{...sample.request.payload,projection:{...sample.request.payload.projection,controller:{...sample.snapshot.controller,workspace:f.memoryPrivate.parentCommand.payload.target}}}}));
  }
  const legacy=structuredClone(f.memoryTransport.uses.find(sample=>sample.use==='model_send').request);
  legacy.payload.subject=v.subject;assert.throws(()=>r.decodeIntegrationMemorySourceRequest(legacy));
  const entity=structuredClone(f.memoryTransport.uses.find(sample=>sample.use==='model_send').request);entity.payload.nativeEntity={kind:'memory_operation',id:'PUBLIC-old-source-new-entity',revision:'1'};entity.payload.completeNativeLineage.nativeEntity=entity.payload.nativeEntity;assert.throws(()=>r.decodeIntegrationMemorySourceRequest(entity));
}
if(f.memoryCompiler){
  const v=f.memoryCompiler,key=createPublicKey(v.publicKey);
  const command=f.requests.find(value=>value.operation==='memory.compilerGet');
  assert.ok(command);
  for(const compiler of [v.active,v.revoked]){
    const result={kind:'memory_compiler',compiler};
    const receipt={...f.receipt,operation:command.operation,operationId:command.operationId,payloadDigest:command.payloadDigest,executionState:'succeeded',nativeIds:Object.fromEntries(Object.keys(f.receipt.nativeIds).map(name=>[name,null])),result,resultDigest:r.integrationDigest(result)};
    assert.deepEqual(r.decodeIntegrationReceipt(receipt),receipt);
    assert.throws(()=>r.decodeIntegrationReceipt({...receipt,resultDigest:null}));
  }
  assert.deepEqual(r.verifyIntegrationMemoryCompilerState(v.active,v.expected,key,v.observation),v.active);
  assert.deepEqual(r.verifyIntegrationMemoryCompilerState(v.revoked,v.expected,key,v.observation),v.revoked);
  for(const negative of v.negativeStates)assert.throws(()=>r.verifyIntegrationMemoryCompilerState(negative.state,v.expected,key,v.observation),negative.reason);
  assert.throws(()=>r.decodeIntegrationMemoryCompilerState({...v.revoked,registration:v.active.registration}));
  assert.throws(()=>r.verifyIntegrationMemoryCompilerState(v.active,v.expected,key,{...v.observation,monotonicElapsedMs:30000}));
}
if(f.modelRoute){
  const v=f.modelRoute,expected={instanceId:v.ready.instanceId,instanceFingerprint:v.ready.instanceFingerprint,target:v.ready.target};
  r.verifyIntegrationModelRoute(v.ready,expected,v.verifyAt);r.verifyIntegrationModelRoute(v.unavailable,expected,v.verifyAt);
  assert.throws(()=>r.verifyIntegrationModelRoute(v.ready,{...expected,target:{...expected.target,modelId:'PUBLIC-other-native-model'}},v.verifyAt));
  assert.throws(()=>r.verifyIntegrationModelRoute({...v.ready,observedAt:v.verifyAt-30001},expected,v.verifyAt));
  assert.throws(()=>r.verifyIntegrationModelRoute({...v.ready,familyEvidence:{...v.ready.familyEvidence,hostname:'api.deepseek.com.invalid'}},expected,v.verifyAt));
}
if(f.memoryAuthority){
  const v=f.memoryAuthority,a=v.receipts[0],expected={instanceId:a.instanceId,instanceFingerprint:a.instanceFingerprint,connectionId:a.connectionId,connectionEpoch:a.connectionEpoch,sourceAuthorityId:a.registration.issuerAuthorityId},key=createPublicKey(f.memoryPrivate.authorities[0].approval.publicKey);
  for(const receipt of v.receipts)r.verifyIntegrationMemoryAuthorityReceipt(receipt,expected,key);
  r.verifyIntegrationMemoryAuthorityState(v.state,expected,key,v.verifyAt);r.verifyIntegrationMemoryAuthorityState(v.notRegistered,expected,key,v.verifyAt);
  assert.throws(()=>r.verifyIntegrationMemoryAuthorityReceipt({...a,policyDigest:r.integrationDigest('PUBLIC wrong policy')},expected,key));
  assert.throws(()=>r.verifyIntegrationMemoryAuthorityState({...v.state,observedAt:v.verifyAt-30001},expected,key,v.verifyAt));
}
if(f.strongAuthentication){
 const v=f.strongAuthentication,native=createPublicKey(v.nativePublic),issuer={kid:'PUBLIC-Gateway-issuer',key:createPublicKey(v.issuerPublic),enabled:true,revokedAt:null};
 assert.equal(v.cases.length,14);
 for(const c of v.cases){
  r.verifyIntegrationOwnerMapping(c.mapping,c.approval,native,v.observation.requestStartedAt);
  r.verifyIntegrationStrongRequest(c.request,{command:c.command,approval:c.approval,instanceKey:native,nativeBootId:v.observation.nativeBootId},v.observation.requestStartedAt);
  r.verifyIntegrationStrongResponse(c.response,{request:c.request,binding:c.binding,issuer},v.observation);
  const command=c.command,ticket={format:'anyvia.host.ticket/2',effectId:'PUBLIC-consumer-effect',origin:{kind:'personal_dispatch',id:c.binding.dispatchId},...Object.fromEntries(['tenantId','actorId','deviceId','hostId','connectionId','connectionEpoch','octodeskInstanceId','workspaceId','operationId','grantRef','authorityEpoch'].map(k=>[k,command[k]])),commandDigest:r.integrationDigest(command),bindingDigest:r.integrationBindingDigest(command),issuedAt:v.observation.requestStartedAt,expiresAt:v.observation.requestStartedAt+10000};
  const nativeExpected={request:c.request,command,ticket,approval:c.approval,instanceKey:native,issuer,recoveryFloor:c.proof.recovery,recoveryVerifiedAt:v.observation.requestStartedAt};
  r.verifyIntegrationStrongResponseForNative(c.response,nativeExpected,v.observation);
  assert.throws(()=>r.verifyIntegrationStrongResponseForNative(c.response,{...nativeExpected,ticket:{...ticket,origin:{kind:'personal_dispatch',id:'PUBLIC-other'}}},v.observation));
  assert.throws(()=>r.verifyIntegrationStrongResponseForNative(c.response,{...nativeExpected,recoveryFloor:{...nativeExpected.recoveryFloor,recordsDigest:r.integrationDigest('PUBLIC-fork')}},v.observation));
 }
 const c=v.cases[0];
 for(const n of v.negativeRequests)assert.throws(()=>r.verifyIntegrationStrongRequest(n.request,{command:c.command,approval:c.approval,instanceKey:native,nativeBootId:v.observation.nativeBootId},v.observation.requestStartedAt),n.reason);
 for(const n of v.negativeResponses)assert.throws(()=>r.verifyIntegrationStrongResponse(n.response,{request:c.request,binding:c.binding,issuer},v.observation),n.reason);
 assert.throws(()=>r.verifyIntegrationStrongResponse(c.response,{request:c.request,binding:c.binding,issuer:{...issuer,enabled:false}},v.observation));
}
if(f.memoryWorkspaceRead){
 const v=f.memoryWorkspaceRead,t={approval:v.approval,instanceKey:createPublicKey(v.approval.publicKey),authority:{registration:v.registration,keys:new Map(v.registration.keys.map(k=>[k.kid,createPublicKey(k.publicKey)]))},receiver:v.receiver};
 r.assertIntegrationMemoryReceiver(v.receiver,v.verifyAt);
 r.verifyIntegrationMemoryPrivateRequest(v.request,t,v.verifyAt);
 r.verifyIntegrationMemoryPrivateResponse(v.response,v.request,t,v.verifyAt);
 assert.throws(()=>r.verifyIntegrationMemoryPrivateRequest(v.negative.modelSendWithReadReceiver,t,v.verifyAt));
}
assert.ok(f.artifactSource,'Required artifact Source vectors');
{
 const v=f.artifactSource;assert.equal(v.cases.length,4);r.decodeIntegrationCommand(v.command);
 for(const c of v.cases){
  r.assertIntegrationMemoryProjectionCoverage(c.snapshot,c.bundles.map(b=>b.request.payload.projection));
  for(const [i,b]of c.bundles.entries()){
   const a=c.authorities[i],t={approval:a.approval,instanceKey:createPublicKey(a.approval.publicKey),authority:{registration:a.registration,keys:new Map(a.registration.keys.map(k=>[k.kid,createPublicKey(k.publicKey)]))},receiver:c.receiver,acceptedExchange:digest=>c.bundles.find(b=>b.request.payloadDigest===digest)??null};
   r.verifyIntegrationMemoryPrivateRequest(b.request,t,v.verifyAt);r.verifyIntegrationMemoryPrivateResponse(b.response,b.request,t,v.verifyAt);
   r.verifyIntegrationMemoryPrivateRequest(b.statusQuery,t,v.verifyAt);r.verifyIntegrationMemoryPrivateResponse(b.statusResponse,b.statusQuery,t,v.verifyAt,b.statusObservation);
   for(const negative of v.negativeRequests.filter(n=>n.caseIndex===v.cases.indexOf(c)))if(i===0)assert.throws(()=>r.verifyIntegrationMemoryPrivateRequest(negative.request,t,v.verifyAt),negative.reason);
   const changed=structuredClone(b.request);changed.payload.projection.controller.artifact.digest=r.integrationDigest('PUBLIC changed artifact');assert.throws(()=>r.verifyIntegrationMemoryPrivateRequest(changed,t,v.verifyAt));
   assert.throws(()=>r.verifyIntegrationMemoryPrivateRequest(b.request,{...t,authority:{...t.authority,registration:{...a.registration,receiverRegistrations:[]}}},v.verifyAt));
  }
 }
 const host=v.cases.find(c=>c.name==='host_transfer-original_dispatch');assert.equal(host.bundles.length,2);assert.throws(()=>r.assertIntegrationMemoryProjectionCoverage(host.snapshot,host.bundles.slice(0,1).map(b=>b.request.payload.projection)));
}
if(m.previousCandidate){
  const previous=join(directory,'previous',m.previousCandidate.version),pm=JSON.parse(readFileSync(join(previous,'manifest.json'),'utf8'));
  assert.equal(sha(join(previous,'manifest.json')),m.previousCandidate.manifestSha256);
  assert.equal(sha(join(previous,'runtime.mjs')),m.previousCandidate.decoder==='ORIGINAL_TARBALL_ALIAS'?m.previousCandidate.runtimeSha256:pm.runtimeSha256);assert.equal(sha(join(previous,pm.tarball)),pm.tarballSha256);
  for(const [file,digest]of Object.entries(pm.schemaHashes))assert.equal(sha(join(previous,'schemas',file)),digest);
  for(const [file,digest]of Object.entries(pm.fixtureHashes))assert.equal(sha(join(previous,'fixtures',file)),digest);
  if(m.previousCandidate.decoder==='ORIGINAL_TARBALL_ALIAS'){
    assert.equal(m.previousCandidate.originalRuntimeSha256,pm.runtimeSha256,'Previous original runtime must match the frozen original manifest');
    const original=readFileSync(join(previous,'runtime.original.mjs'),'utf8');
    assert.equal(sha(join(previous,'runtime.original.mjs')),m.previousCandidate.originalRuntimeSha256);
    const adapted=original.replaceAll("from '@anyvia/contracts/","from '@anyvia/contracts-previous/").replaceAll("require.resolve('@anyvia/contracts/","require.resolve('@anyvia/contracts-previous/");
    assert.equal(readFileSync(join(previous,'runtime.mjs'),'utf8'),adapted);
  }
  const old=await import('./previous/'+m.previousCandidate.version+'/runtime.mjs'),of=JSON.parse(readFileSync(join(previous,'fixtures/golden.json'),'utf8'));
  for(const command of of.requests){old.decodeIntegrationCommand(command);old.assertIntegrationDigest(command);assert.throws(()=>r.decodeIntegrationCommand(command));}
  if(of.namespaceTarget){
    for(const command of of.namespaceTarget.commands){old.decodeIntegrationCommand(command);old.assertIntegrationDigest(command);assert.throws(()=>r.decodeIntegrationCommand(command));}
    for(const item of of.namespaceTarget.negativeCommands)assert.throws(()=>old.decodeIntegrationCommand(item.command),item.reason);
  }else if(f.namespaceTarget){const memory=of.requests.find(command=>command.operation==='memory.get');assert.ok(memory);assert.throws(()=>old.decodeIntegrationCommand({...memory,workspaceId:null}));}
  old.decodeIntegrationReceipt(of.receipt);assert.throws(()=>old.decodeIntegrationCommand(f.requests[0]));
  // Strict original SDK39 Plan lease is preserved; an absent lease is not null.
  assert.ok(of.planLease,'Required previous Plan lease vectors');
  for(const original of [of.planLease.unstarted,of.planLease.running]){
   old.decodeIntegrationReceipt(original);r.decodeIntegrationHistoryReceipt(original);assert.throws(()=>r.decodeIntegrationReceipt(original));
   const missing=structuredClone(original);delete missing.result.entity.lease;missing.resultDigest=old.integrationDigest(missing.result);assert.throws(()=>old.decodeIntegrationReceipt(missing));assert.throws(()=>r.decodeIntegrationHistoryReceipt(missing));
  }
  for(const c of f.artifactSource.cases)assert.throws(()=>old.decodeIntegrationMemoryPrivateRequest(c.bundles[0].request));
  assert.ok(of.strongAuthentication,'Required previous strong-authentication vectors');
  {
   const v=of.strongAuthentication,native=createPublicKey(v.nativePublic),issuer={kid:'PUBLIC-Gateway-issuer',key:createPublicKey(v.issuerPublic),enabled:true,revokedAt:null};
   assert.equal(v.cases.length,14);
   for(const c of v.cases){
    old.verifyIntegrationOwnerMapping(c.mapping,c.approval,native,v.observation.requestStartedAt);
    old.verifyIntegrationStrongRequest(c.request,{command:c.command,approval:c.approval,instanceKey:native,nativeBootId:v.observation.nativeBootId},v.observation.requestStartedAt);
    old.verifyIntegrationStrongResponse(c.response,{request:c.request,binding:c.binding,issuer},v.observation);
    const command=c.command,ticket={format:'anyvia.host.ticket/2',effectId:'PUBLIC-consumer-effect',origin:{kind:'personal_dispatch',id:c.binding.dispatchId},...Object.fromEntries(['tenantId','actorId','deviceId','hostId','connectionId','connectionEpoch','octodeskInstanceId','workspaceId','operationId','grantRef','authorityEpoch'].map(k=>[k,command[k]])),commandDigest:old.integrationDigest(command),bindingDigest:old.integrationBindingDigest(command),issuedAt:v.observation.requestStartedAt,expiresAt:v.observation.requestStartedAt+10000};
    old.verifyIntegrationStrongResponseForNative(c.response,{request:c.request,command,ticket,approval:c.approval,instanceKey:native,issuer,recoveryFloor:c.proof.recovery,recoveryVerifiedAt:v.observation.requestStartedAt},v.observation);
    assert.throws(()=>r.decodeIntegrationStrongRequest(c.request));assert.throws(()=>r.decodeIntegrationStrongResponse(c.response));
   }
   const c=v.cases[0];
   for(const n of v.negativeRequests)assert.throws(()=>old.verifyIntegrationStrongRequest(n.request,{command:c.command,approval:c.approval,instanceKey:native,nativeBootId:v.observation.nativeBootId},v.observation.requestStartedAt),n.reason);
   for(const n of v.negativeResponses)assert.throws(()=>old.verifyIntegrationStrongResponse(n.response,{request:c.request,binding:c.binding,issuer},v.observation),n.reason);
  }

  if(of.memoryPrivate){
    const v=of.memoryPrivate,group=v.uses.find(use=>use.use==='model_send'),b=group.bundles[0];
    old.decodeIntegrationMemoryPrivateRequest(b.request);assert.throws(()=>r.decodeIntegrationMemoryPrivateRequest(b.request));
    const original={request:b.request,response:b.response,acceptedSignerKey:createPublicKey(v.authorities[0].approval.publicKey)};
    assert.deepEqual(r.verifyIntegrationMemoryPrivateCleanupAck(v.nativeAck,original,v.verifyAt+86400000),v.nativeAck);
    assert.throws(()=>r.verifyIntegrationMemoryPrivateCleanupAck({...v.nativeAck,contractVersion:m.contractVersion,schemaDigest:m.schemaDigest},original,v.verifyAt));
  }
  if(of.memorySource){
    const v=of.memorySource,trust={registration:v.registration,keys:new Map(v.registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]))};
    old.verifyIntegrationMemorySourceProof(v.proof,trust,v.target,v.verifyAt);
    const verifyStatus=status=>v.observation?old.verifyIntegrationMemorySourceStatus(status,trust,v.request,v.observation):old.verifyIntegrationMemorySourceStatus(status,trust,v.request,v.requestIssuedAt,v.verifyAt);
    verifyStatus(v.status);verifyStatus(v.denied);for(const negative of v.negativeStatuses)assert.throws(()=>verifyStatus(negative.status),negative.reason);
    for(const negative of v.negativeProofs)assert.throws(()=>old.verifyIntegrationMemorySourceProof(negative.proof,{...trust,registration:negative.registration},negative.target,v.verifyAt),negative.reason);
    assert.throws(()=>r.decodeIntegrationMemorySourceStatus(v.status));assert.throws(()=>old.decodeIntegrationMemorySourceStatus(f.memorySource.status));
  }
}
if(f.sourceWriters){
 const v=f.sourceWriters,pub=createPublicKey(v.groups[0].authorities[0].approval.publicKey),g=v.groups[0];
 const expected={...v.pin,intent:g.prepared.intent,originalPrepareParentDigest:g.prepared.originalPrepareParentDigest};
 const trust=(group,index=0)=>{const a=group.authorities[index];return{approval:a.approval,instanceKey:createPublicKey(a.approval.publicKey),authority:{registration:a.registration,keys:new Map(a.registration.keys.map(k=>[k.kid,createPublicKey(k.publicKey)]))},receiver:group.receiver,acceptedExchange:d=>group.bundles.find(b=>b.request.payloadDigest===d)??null};};
 for(const group of v.groups){
  r.assertIntegrationMemoryReceiver(group.receiver,v.verifyAt);
  r.assertIntegrationMemoryProjectionCoverage(group.snapshot,group.bundles.map(b=>b.request.payload.projection));
  group.bundles.forEach((b,index)=>{r.verifyIntegrationMemoryPrivateRequest(b.request,trust(group,index),v.verifyAt);r.verifyIntegrationMemoryPrivateResponse(b.response,b.request,trust(group,index),v.verifyAt);});
 }
 r.verifyIntegrationResultExportPrepared(g.prepared,expected,pub,v.finalObservation.requestStartedAt);
 r.verifyIntegrationResultExportBody(g.receipt,g.prepared,g.bodyBase64,expected,pub);
 r.verifyIntegrationResultExportFinal(g.final,g.prepared,g.receipt,g.final.challenge,v.finalObservation,expected,pub);
 for(const n of v.negativePreparations)assert.throws(()=>r.verifyIntegrationResultExportPrepared(n.prepared,expected,pub,v.finalObservation.requestStartedAt),n.reason);
 for(const n of v.negativeRequests)assert.throws(()=>r.verifyIntegrationMemoryPrivateRequest(n.request,trust(v.groups[n.groupIndex]),v.verifyAt),n.reason);
 for(const group of v.groups.slice(1))r.verifyIntegrationNativeWriterCommitment(group.commitment,group.intent,group.admission,Buffer.from(group.bodyBase64,'base64'),v.pin,pub);
 const message=v.groups[2].snapshot.controller.intent;
 assert.equal(message.producerRunId,null);assert.equal(message.conversationBodyRevision,'0');
 assert.throws(()=>r.decodeIntegrationMessagePersistenceIntent({...message,role:'assistant'}));
 assert.throws(()=>r.decodeIntegrationMessagePersistenceIntent({...message,closedSnapshotDigest:r.integrationDigest('PUBLIC recursive field')}));
}
if(f.pairingDisposition){
 const v=f.pairingDisposition,p=f.pairing,native=createPublicKey(p.pinnedInstanceKey);
 const gateway=new Map([['golden-gateway',createPublicKey(p.pinnedGatewayKey)]]);
 assert.deepEqual(r.verifyIntegrationPairingInviteForDisposition(p.invite,gateway,createPublicKey(p.pinnedHostKey),native),p.invite);
 assert.deepEqual(r.decodeIntegrationPairingDisposition(v.current),v.current);
 assert.deepEqual(r.verifyIntegrationPairingDisposition(v.current,p.invite,native,v.verifyAt),v.current);
 const old=v.previous;
 assert.deepEqual(r.verifyIntegrationPairingInviteForDisposition(old.originalInvite,new Map([['golden-gateway',createPublicKey(old.pinnedGatewayKey)]]),createPublicKey(old.pinnedHostKey),createPublicKey(old.pinnedInstanceKey)),old.originalInvite);
 assert.deepEqual(r.verifyIntegrationPairingDisposition(old.disposition,old.originalInvite,createPublicKey(old.pinnedInstanceKey),v.verifyAt),old.disposition);
 assert.throws(()=>r.verifyIntegrationPairingInviteForDisposition({...old.originalInvite,hostProof:'A'.repeat(86)},new Map([['golden-gateway',createPublicKey(old.pinnedGatewayKey)]]),createPublicKey(old.pinnedHostKey),createPublicKey(old.pinnedInstanceKey)));
 for(const n of v.negative)assert.throws(()=>r.verifyIntegrationPairingDisposition(n.value,p.invite,native,v.verifyAt),n.reason);
 const seed=createHash('sha256').update('PUBLIC SYNTHETIC FIXTURE ONLY:instance').digest();
 const key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed]),format:'der',type:'pkcs8'});
 const facts=Object.fromEntries(['fenceId','fenceRevision','fencedAt','reason','nativeManifestDigest'].map(k=>[k,v.current[k]]));
 assert.deepEqual(r.signIntegrationPairingDisposition(p.invite,facts,key),v.current);
 assert.throws(()=>r.signIntegrationPairingDisposition(p.invite,{...facts,connectionId:'PUBLIC-injected-claim'},key));
}
if(m.hostPairingRecoveryProfile){
 const h=JSON.parse(readFileSync(join(directory,'host-pairing-fixtures.json'),'utf8')),issuer=h.invite.gatewayIssuers[0],trust={gatewayKeys:new Map([[issuer.kid,createPublicKey(issuer.publicKey)]]),hostPublicKey:createPublicKey(h.invite.hostPublicKey),instancePublicKey:createPublicKey(f.pairing.pinnedInstanceKey)},at=h.dispositionFile.disposition.fencedAt;
 assert.deepEqual(r.verifyRetainedHostIntegrationPairingFile(h.file,h.invite,trust),h.file);
 assert.deepEqual(r.verifyHostIntegrationPairingDispositionFile(h.dispositionFile,trust,at),h.dispositionFile);
 assert.throws(()=>r.verifyHostIntegrationPairingDispositionFile({...h.dispositionFile,command:'task.create'},trust,at));
 assert.throws(()=>r.verifyHostIntegrationPairingDispositionFile({...h.dispositionFile,publicManifest:{...h.dispositionFile.publicManifest,providerBuild:'PUBLIC-foreign-directory'}},trust,at));
 assert.throws(()=>r.verifyRetainedHostIntegrationPairingFile({...h.file,placement:{...h.file.placement,checkoutId:'PUBLIC-foreign-checkout'}},h.invite,trust));
}
console.log(JSON.stringify({ status: 'PASS', meaning: 'independent artifact integrity and wire conformance only', contractVersion: m.contractVersion, schemaDigest: m.schemaDigest, operations: f.requests.length, pairingDisposition:f.pairingDisposition?'CURRENT_AND_N_MINUS_1_VERIFIED':'NOT_INCLUDED', previousIntegrationStatus: m.compatibility.previousIntegrationStatus, nativeExecution: 'NOT_RUN' }));
