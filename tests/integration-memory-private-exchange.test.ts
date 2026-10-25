import {expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {canonicalHost} from '../protocol/src/host.js';
import {decodeIntegrationCommand,decodeIntegrationIpcRequest} from '../protocol/src/integration.js';
import {integrationDigest} from '../protocol/src/integration-canonical.js';
import {signIntegrationPairingApproval} from '../protocol/src/integration-digest.js';
import {memoryPrivateFixtures,memoryPrivateAuthorityTrust,memoryPrivateFixtureKey} from '../scripts/integration-memory-private-fixtures.js';
import {memoryLifecycleFixtureKey} from '../scripts/integration-memory-lifecycle-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {projectIntegrationMemoryAuthority,type IntegrationMemoryAuthorityProjection} from '../protocol/src/integration-memory-projection.js';
import {signIntegrationMemoryAuthorizationStatus,signIntegrationMemorySourceUseProof,integrationMemoryReceiverBindingDigest,exchangeIntegrationMemoryStatus,type IntegrationMemoryAuthorizationStatusRequest,type IntegrationMemoryReceiverRegistration} from '../protocol/src/integration-memory-lifecycle.js';
import {integrationMemoryPrivateBoundaryDigest,decodeIntegrationMemoryPrivateRequest,decodeIntegrationMemoryPrivateResponse,verifyIntegrationMemoryPrivateRequest,verifyIntegrationMemoryPrivateResponse,verifyIntegrationMemoryPrivateAck,verifyIntegrationMemoryPrivateCleanupAck,verifyIntegrationMemoryPrivatePage,signIntegrationMemoryPrivateRequest,signIntegrationMemoryPrivateResponse,signIntegrationMemoryPrivateAck,signIntegrationMemoryPrivatePage,signIntegrationMemoryCompilerProjection,authorizeIntegrationMemoryClosedUse,authorizeIntegrationMemoryClosedPreflight,authorizeIntegrationMemoryPrivatePreparation,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateResponse,type IntegrationMemoryPrivateTrust} from '../protocol/src/integration-memory-private-exchange.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const f=memoryPrivateFixtures(golden.schemaDigest,1792648800000),model=f.uses.find(v=>v.use==='model_send')!,capture=f.uses.find(v=>v.use==='capture')!;
const unsigned=<T extends {signature:string}>(value:T)=>{const {signature,...rest}=value;void signature;return rest;};
const keys=(r:{keys:Array<{kid:string;publicKey:string}>})=>new Map(r.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]));
const trust=(index:number,receiver:IntegrationMemoryReceiverRegistration):IntegrationMemoryPrivateTrust=>({approval:f.authorities[index]!.approval,instanceKey:createPublicKey(memorySourceTransportFixtureKey('native')),authority:memoryPrivateAuthorityTrust(f.authorities[index]!.registration),receiver,compiler:{registration:f.compilerRegistration,keys:keys(f.compilerRegistration)},cloudProcessor:{registration:f.cloudProcessor,keys:keys(f.cloudProcessor)},acceptedExchange:digest=>[...f.uses.flatMap(use=>use.bundles),...f.preflight.bundles].find(bundle=>bundle.request.payloadDigest===digest)??null});
const requestSign=(value:IntegrationMemoryPrivateRequest)=>{const {payloadDigest,...body}=unsigned(value);void payloadDigest;return signIntegrationMemoryPrivateRequest(body,memorySourceTransportFixtureKey(value.signer.kind==='native_instance'?'native':'cloud'));};
const responseSign=(value:IntegrationMemoryPrivateResponse,index=0)=>signIntegrationMemoryPrivateResponse(unsigned(value),index?memoryPrivateFixtureKey():memoryLifecycleFixtureKey('source'));

it.each([false,true])('accepts a post-approval Native receiver UUID from current Original Source policy, separate transport workspace=%s',separate=>{
  const index=separate?1:0,b=structuredClone(model.bundles[index]!),receiver=structuredClone(model.receiver),t=trust(index,receiver);
  receiver.registeredRecipientId='f5893e82-6de2-4262-81f6-878bb328c000';
  if(receiver.subject.kind!=='native'||receiver.binding.kind!=='native_model'||b.request.payload.kind!=='use')throw Error('Actual model fixture required');
  const {bindingDigest,scopeDigest,proof,...approval}=t.approval;void bindingDigest;void scopeDigest;void proof;
  // Pairing approves a model. The Original Native owner subsequently assigns
  // a distinct receiver UUID and SourceRegistry policy; B is only transport.
  t.approval=signIntegrationPairingApproval({...approval,receivers:[receiver.binding.target.modelId],workspaces:separate?[{...receiver.subject.workspace,id:'PUBLIC-transport-B-workspace',canonicalIdentity:integrationDigest('PUBLIC-B-only')}]:approval.workspaces},memorySourceTransportFixtureKey('native'));
  t.authority={...t.authority,registration:{...structuredClone(t.authority.registration),receiverRegistrations:[receiver]}};
  expect(t.approval.receivers).not.toContain(receiver.registeredRecipientId);
  const payload=b.request.payload;payload.receiver={registeredRecipientId:receiver.registeredRecipientId,revision:receiver.revision,configurationEpoch:receiver.configurationEpoch,bindingDigest:integrationMemoryReceiverBindingDigest(receiver)};
  const snapshot=structuredClone(model.snapshot);snapshot.useBoundaryDigest=integrationMemoryPrivateBoundaryDigest({kind:'use',subject:payload.subject,receiver:payload.receiver,purpose:payload.purpose,use:payload.use,processingLocation:payload.processingLocation,immutablePreparation:payload.immutablePreparation});
  payload.projection=projectIntegrationMemoryAuthority(snapshot,payload.projection.route);
  const request=requestSign(b.request);expect(verifyIntegrationMemoryPrivateRequest(request,t,f.verifyAt)).toEqual(request);
  const unregistered={...t,authority:{...t.authority,registration:{...t.authority.registration,receiverRegistrations:[{...receiver,registeredRecipientId:'98caeb6a-5576-4b11-959d-7d6cddbbbe8b'}]}}};
  expect(()=>verifyIntegrationMemoryPrivateRequest(request,unregistered,f.verifyAt)).toThrow('AUTH_REVOKED');
  for(const mutate of [
    (r:IntegrationMemoryPrivateRequest)=>{r.connectionEpoch='8';},
    (r:IntegrationMemoryPrivateRequest)=>{r.payload.receiver.revision='8';},
    (r:IntegrationMemoryPrivateRequest)=>{const c=r.payload.projection.controller;if(c.kind==='anyvia_operation'||c.kind==='native_local')c.workspace.id='PUBLIC-not-original-A';},
    (r:IntegrationMemoryPrivateRequest)=>{const c=r.payload.projection.controller;if(c.kind==='anyvia_operation')c.parent.commandBinding.workspaceId='PUBLIC-not-original-parent';}
  ]){const changed=structuredClone(request);mutate(changed);expect(()=>verifyIntegrationMemoryPrivateRequest(requestSign(changed),t,f.verifyAt)).toThrow('AUTH_REVOKED');}
});

it('preserves an actual Native plan lease while rejecting task leases and changed plan lease boundaries',()=>{
  const b=structuredClone(model.bundles[0]!),snapshot=structuredClone(model.snapshot),t=trust(0,model.receiver),subject=model.receiver.subject;
  if(subject.kind!=='native')throw Error('Actual Native subject required');
  const root={kind:'plan' as const,id:'PUBLIC-original-native-plan',revision:'9',fence:'4'},lease={...structuredClone(golden.requests.find((r:{operation:string})=>r.operation==='loop.create').payload.lease),rootId:root.id,workspace:subject.workspace,issuedAt:b.request.issuedAt-1000,expiresAt:b.request.expiresAt+1000,authorityEpoch:model.snapshot.controller.kind==='anyvia_operation'?model.snapshot.controller.parent.authorityEpoch:'INVALID_FIXTURE'};
  snapshot.controller={kind:'native_local',localOperationId:'PUBLIC-original-plan-run',nativeAuthorizationId:subject.scopeAuthorizationId,nativeAuthorizationRevision:subject.scopeAuthorizationRevision,root,lease,workspace:subject.workspace,nativeEnvironmentDigest:integrationDigest('PUBLIC original plan environment'),budgetSnapshotDigest:integrationDigest('PUBLIC original plan budget'),approvalSnapshotDigest:integrationDigest('PUBLIC original plan approvals')};
  b.request.payload.projection=projectIntegrationMemoryAuthority(snapshot,b.request.payload.projection.route);
  const request=requestSign(b.request);expect(verifyIntegrationMemoryPrivateRequest(request,t,f.verifyAt)).toEqual(request);
  for(const mutate of [
    (r:IntegrationMemoryPrivateRequest)=>{const c=r.payload.projection.controller;if(c.kind!=='cloud_memory')c.root.kind='task';},
    (r:IntegrationMemoryPrivateRequest)=>{const c=r.payload.projection.controller;if(c.kind!=='cloud_memory'&&c.lease)c.lease.rootId='PUBLIC-other-plan';},
    (r:IntegrationMemoryPrivateRequest)=>{const c=r.payload.projection.controller;if(c.kind!=='cloud_memory'&&c.lease)c.lease.expiresAt=r.expiresAt-1;},
    (r:IntegrationMemoryPrivateRequest)=>{const c=r.payload.projection.controller;if(c.kind!=='cloud_memory'&&c.lease)c.lease.workspace={...c.workspace,id:'PUBLIC-other-workspace'};}
  ]){const changed=structuredClone(request);mutate(changed);expect(()=>verifyIntegrationMemoryPrivateRequest(requestSign(changed),t,f.verifyAt)).toThrow('AUTH_REVOKED');}
});

it.each([-100,100])('keeps independent Source and Native signed clock values with %sms skew for response, ACK and retained cleanup',skew=>{
  const b=structuredClone(model.bundles[0]!),t=trust(0,model.receiver),response=responseSign({...b.response,issuedAt:b.request.issuedAt+skew,decision:{kind:'denied',reasonCode:'not_authorized'}});
  expect(verifyIntegrationMemoryPrivateResponse(response,b.request,t,f.verifyAt)).toEqual(response);
  const ack=signIntegrationMemoryPrivateAck({...unsigned(f.nativeAck),sourceRequestId:b.request.sourceRequestId,requestDigest:b.request.payloadDigest,responseDigest:integrationDigest(response),persistedAt:b.request.issuedAt+20},memorySourceTransportFixtureKey('native'));
  expect(verifyIntegrationMemoryPrivateAck(ack,b.request,response,t,f.verifyAt)).toEqual(ack);
  expect(verifyIntegrationMemoryPrivateCleanupAck(ack,{request:b.request,response,acceptedSignerKey:t.instanceKey},f.verifyAt)).toEqual(ack);
});

it('rejects signed cross-clock order beyond existing uncertainty and never extends the request expiry',()=>{
  const b=structuredClone(model.bundles[0]!),t=trust(0,model.receiver),early=responseSign({...b.response,issuedAt:b.request.issuedAt-5001,decision:{kind:'denied',reasonCode:'not_authorized'}});
  expect(()=>verifyIntegrationMemoryPrivateResponse(early,b.request,t,f.verifyAt)).toThrow('AUTH_REVOKED');
  const extended=responseSign({...b.response,expiresAt:b.request.expiresAt+1,decision:{kind:'denied',reasonCode:'not_authorized'}});
  expect(()=>verifyIntegrationMemoryPrivateResponse(extended,b.request,t,f.verifyAt)).toThrow('AUTH_REVOKED');
  const response=responseSign({...b.response,decision:{kind:'denied',reasonCode:'not_authorized'}}),ack=signIntegrationMemoryPrivateAck({...unsigned(f.nativeAck),sourceRequestId:b.request.sourceRequestId,requestDigest:b.request.payloadDigest,responseDigest:integrationDigest(response),persistedAt:response.issuedAt-5001},memorySourceTransportFixtureKey('native'));
  expect(()=>verifyIntegrationMemoryPrivateAck(ack,b.request,response,t,f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemoryPrivateCleanupAck(ack,{request:b.request,response,acceptedSignerKey:t.instanceKey},f.verifyAt)).toThrow('AUTH_REVOKED');
});

it('keeps original strict SDK25 private cleanup after expiry without enabling historical admission or retagging',()=>{
  const old=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.15.0/golden.json',import.meta.url),'utf8')).memoryPrivate,group=old.uses.find((use:{use:string})=>use.use==='model_send'),bundle=group.bundles[0],original={request:bundle.request,response:bundle.response,acceptedSignerKey:createPublicKey(memorySourceTransportFixtureKey('native'))};
  expect(verifyIntegrationMemoryPrivateCleanupAck(old.nativeAck,original,old.verifyAt+86400000)).toEqual(old.nativeAck);
  expect(()=>decodeIntegrationMemoryPrivateRequest(bundle.request)).toThrow('INVALID_REQUEST');
  for(const input of [{...old.nativeAck,contractVersion:'1.99.0'},{...old.nativeAck,schemaDigest:integrationDigest('PUBLIC other schema')},{...old.nativeAck,contractVersion:golden.capabilities.contractVersion,schemaDigest:golden.schemaDigest}])expect(()=>verifyIntegrationMemoryPrivateCleanupAck(input,original,old.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemoryPrivateCleanupAck(old.nativeAck,{...original,request:{...bundle.request,unexpected:true}},old.verifyAt)).toThrow('INVALID_REQUEST');
});

it('strictly round-trips both authorities, eight uses and private preflight with the actual 15+7 parent tuple',()=>{
  expect(decodeIntegrationCommand(f.parentCommand)).toEqual(f.parentCommand);
  for(const use of f.uses)for(const [index,b]of use.bundles.entries()){
    expect(verifyIntegrationMemoryPrivateRequest(b.request,trust(index,use.receiver),f.verifyAt)).toEqual(b.request);
    expect(verifyIntegrationMemoryPrivateResponse(b.response,b.request,trust(index,use.receiver),f.verifyAt)).toEqual(b.response);
  }
  for(const [index,b]of f.preflight.bundles.entries())expect(verifyIntegrationMemoryPrivateResponse(b.response,b.request,trust(index,f.preflight.receiver),f.verifyAt)).toEqual(b.response);
  const b=model.bundles[1]!.request.payload.projection;
  expect(b.controller.kind).toBe('anyvia_operation');if(b.controller.kind!=='anyvia_operation')throw Error('PUBLIC parent');
  expect(b.controller.parent.commandBinding.connectionId).toBe(f.parentCommand.connectionId);
  expect(b.route.transport.connectionId).not.toBe(f.parentCommand.connectionId);
  expect(Object.keys(b.controller.parent.commandBinding)).toHaveLength(15);expect(Object.keys(b.controller.parent)).toHaveLength(8);
});
it('sends no other source refs, Native owned refs, total count, global positions or private nonce to either authority',()=>{
  const [a,b]=model.bundles;
  expect(canonicalHost(a!.request)).not.toContain('private-B');expect(canonicalHost(a!.request)).not.toContain('PUBLIC-private-second-original-namespace');
  for(const request of [a!.request,b!.request,...f.preflight.bundles.map(v=>v.request)]){
    const text=canonicalHost(request);expect(text).not.toContain('PUBLIC-private-native-owned');expect(text).not.toContain('commitmentNonce');expect(text).not.toContain(model.snapshot.commitmentNonce);
    expect(Object.keys(request.payload.projection).sort()).toEqual(['closedSnapshotDigest','controller','dependencies','format','nativeEntity','route','snapshotId','useBoundaryDigest','useOperationId']);
  }
});
it('rejects extra fields, historical/full-graph request shapes and the wrong operator route without fallback',()=>{
  const b=model.bundles[0]!;
  for(const mutate of [(r:IntegrationMemoryPrivateRequest)=>Reflect.set(r.payload.projection,'completeNativeLineage',{}),(r:IntegrationMemoryPrivateRequest)=>Reflect.set(r,'unexpected',true),(r:IntegrationMemoryPrivateRequest)=>Reflect.set(r,'format','anyvia.integration.memory-source-request/1')]){
    const r=structuredClone(b.request);mutate(r);expect(()=>decodeIntegrationMemoryPrivateRequest(r)).toThrow('INVALID_REQUEST');
  }
  const r=structuredClone(b.request);r.payload.projection.route.transport.connectionEpoch='8';expect(()=>verifyIntegrationMemoryPrivateRequest(requestSign(r),trust(0,model.receiver),f.verifyAt)).toThrow('AUTH_REVOKED');
  const wrong=trust(0,model.receiver);wrong.authority=memoryPrivateAuthorityTrust(f.authorities[1]!.registration);expect(()=>verifyIntegrationMemoryPrivateRequest(b.request,wrong,f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>decodeIntegrationMemoryPrivateResponse({...b.response,extraProof:true})).toThrow('INVALID_REQUEST');
});
it('requires the actual compiler signature on the own preflight projection, not just a Native request signature',()=>{
  const b=structuredClone(f.preflight.bundles[0]!);if(b.request.payload.kind!=='preflight')throw Error('PUBLIC preflight');
  b.request.payload.compilerProjection.projection.dependencies.pop();b.request.payload.projection.dependencies.pop();
  expect(()=>verifyIntegrationMemoryPrivateRequest(requestSign(b.request),trust(0,f.preflight.receiver),f.verifyAt)).toThrow('AUTH_REVOKED');
  b.request.payload.compilerProjection=signIntegrationMemoryCompilerProjection(unsigned(b.request.payload.compilerProjection),memoryLifecycleFixtureKey('compiler'));
  const r=requestSign(b.request);expect(()=>verifyIntegrationMemoryPrivateResponse(responseSign({...b.response,requestDigest:r.payloadDigest}),r,trust(0,f.preflight.receiver),f.verifyAt)).toThrow('AUTH_REVOKED');
});
it('accepts cloud-owned durable ACK and refuses the Host/Native key impersonating the cloud owner',()=>{
  const b=capture.bundles[0]!,t=trust(0,capture.receiver);
  expect(verifyIntegrationMemoryPrivateAck(f.cloudAck,b.request,b.response,t,f.verifyAt)).toEqual(f.cloudAck);
  const forged=signIntegrationMemoryPrivateAck(unsigned(f.cloudAck),memorySourceTransportFixtureKey('native'));
  expect(()=>verifyIntegrationMemoryPrivateAck(forged,b.request,b.response,t,f.verifyAt)).toThrow('AUTH_REVOKED');
  const native=signIntegrationMemoryPrivateAck({...unsigned(f.cloudAck),signer:{kind:'native_instance',instanceFingerprint:t.approval.instanceFingerprint}},memorySourceTransportFixtureKey('native'));
  expect(()=>verifyIntegrationMemoryPrivateAck(native,b.request,b.response,t,f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(verifyIntegrationMemoryPrivateAck(f.nativeAck,model.bundles[0]!.request,model.bundles[0]!.response,trust(0,model.receiver),f.verifyAt)).toEqual(f.nativeAck);
});
it('keeps a signed contiguous outbox page and cannot advance over a dropped source request or change producer',()=>{
  const t=trust(0,model.receiver);expect(verifyIntegrationMemoryPrivatePage(f.page,f.poll,t,f.verifyAt)).toEqual(f.page);
  const page=structuredClone(f.page);page.entries.pop();const changed=signIntegrationMemoryPrivatePage(unsigned(page),memorySourceTransportFixtureKey('native'));
  expect(()=>verifyIntegrationMemoryPrivatePage(changed,f.poll,t,f.verifyAt)).toThrow('AUTH_REVOKED');
  const ipc={protocol:'anyvia.integration.ipc/1',profile:'anyvia-integration',requestId:'PUBLIC-private-ipc',credentialId:'PUBLIC-private-credential',nonce:'PUBLIC-nonce',issuedAt:f.now,proof:'A'.repeat(86)};
  expect(decodeIntegrationIpcRequest({...ipc,method:'privateSourceRequests',body:f.poll}).body).toEqual(f.poll);
  expect(decodeIntegrationIpcRequest({...ipc,method:'privateSourceResponse',body:model.bundles[0]!.response}).body).toEqual(model.bundles[0]!.response);
});
it('requires an accepting caller local nonce observation for Native and cloud relayed statuses',()=>{
  for(const status of f.statuses){
    const t=trust(0,status.receiver);expect(verifyIntegrationMemoryPrivateResponse(status.response,status.request,t,f.verifyAt,status.observation)).toEqual(status.response);
    expect(()=>verifyIntegrationMemoryPrivateResponse(status.response,status.request,t,f.verifyAt)).toThrow('AUTH_REVOKED');
    const request=structuredClone(status.request);if(request.payload.kind!=='status')throw Error('PUBLIC status');request.payload.statusRequest.nonce+='x';
    const signed=requestSign(request),response=responseSign({...status.response,requestDigest:signed.payloadDigest});expect(()=>verifyIntegrationMemoryPrivateResponse(response,signed,t,f.verifyAt,status.observation)).toThrow('AUTH_REVOKED');
  }
});
it('uses the operator fixed Host outbox transport and never invents a dummy HTTPS status endpoint',async()=>{
  const registration=f.authorities[0]!.registration,p=f.statuses[0]!.request.payload;if(p.kind!=='status')throw Error('PUBLIC status');
  const https=vi.fn(async()=>{throw Error('HTTPS must not be called');}),host=vi.fn(async()=>({PUBLIC:'relayed'}));
  expect(await exchangeIntegrationMemoryStatus(registration,{exchange:https,exchangeHostOutbox:host,assertCurrent(){}},p.statusRequest)).toEqual({PUBLIC:'relayed'});
  expect(host).toHaveBeenCalledWith(registration.statusTransport,p.statusRequest);expect(https).not.toHaveBeenCalled();
  expect(()=>exchangeIntegrationMemoryStatus(registration,{exchange:https,assertCurrent(){}},p.statusRequest)).toThrow('AUTH_REVOKED');
});
function freshStatus(request:IntegrationMemoryAuthorizationStatusRequest){
  const proof=request.proof,now=Date.now(),index=f.authorities.findIndex(a=>a.registration.issuerAuthorityId===proof.issuerAuthorityId),sample=model.bundles[index]!.response.decision;
  if(sample.kind!=='use')throw Error('PUBLIC source head');const source=proof.format==='anyvia.integration.memory-source-use-proof/2'?proof:sample.proofs[0]!;
  return signIntegrationMemoryAuthorizationStatus({format:'anyvia.integration.memory-authorization-status/2',contractVersion:proof.contractVersion,schemaDigest:proof.schemaDigest,issuerAuthorityId:proof.issuerAuthorityId,sourceRegistrationId:proof.sourceRegistrationId,sourceRegistrationRevision:proof.sourceRegistrationRevision,kid:proof.kid,requestId:request.requestId,nonce:request.nonce,proofDigest:request.proofDigest,checkStartedAt:now,issuedAt:now,expiresAt:now+15000,authorized:true,authorizationBindingDigest:integrationDigest(unsigned(proof)),sourceWatermarks:[{...source.sourceWatermark,observedAt:now}],recovery:{...source.recovery,observedAt:now}},index?memoryPrivateFixtureKey():memoryLifecycleFixtureKey('source'));
}
it('retains only an exact original receipt cleanup channel after expiry and cannot use it as new admission',()=>{
  const bundle=capture.bundles[0]!,late=f.now+86400000,key=createPublicKey(memorySourceTransportFixtureKey('cloud'));
  expect(()=>verifyIntegrationMemoryPrivateAck(f.cloudAck,bundle.request,bundle.response,trust(0,capture.receiver),late)).toThrow('AUTH_REVOKED');
  expect(verifyIntegrationMemoryPrivateCleanupAck(f.cloudAck,{...bundle,acceptedSignerKey:key},late)).toEqual(f.cloudAck);
  const changed=signIntegrationMemoryPrivateAck({...unsigned(f.cloudAck),responseDigest:integrationDigest('PUBLIC wrong original receipt')},memorySourceTransportFixtureKey('cloud'));
  expect(()=>verifyIntegrationMemoryPrivateCleanupAck(changed,{...bundle,acceptedSignerKey:key},late)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemoryPrivateCleanupAck(f.cloudAck,{...bundle,acceptedSignerKey:createPublicKey(memorySourceTransportFixtureKey('native'))},late)).toThrow('AUTH_REVOKED');
});
it('does not attach a real status proof to a different accepted use or to an HTTP-echoed journal',()=>{
  const status=f.statuses[0]!,request=structuredClone(status.request),t=trust(0,status.receiver);if(request.payload.kind!=='status')throw Error('PUBLIC status');
  request.payload.originalUseRequestDigest=capture.bundles[0]!.request.payloadDigest;
  expect(()=>verifyIntegrationMemoryPrivateRequest(requestSign(request),t,f.verifyAt)).toThrow('AUTH_REVOKED');
  Reflect.deleteProperty(t,'acceptedExchange');expect(()=>verifyIntegrationMemoryPrivateRequest(status.request,t,f.verifyAt)).toThrow('AUTH_REVOKED');
});
it('checks complete Native preflight and gives the original cloud a bodyless opaque preparation with its own nonce checks',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(f.verifyAt);
  try{
    const refresh={exchange:async()=>{throw Error('no dummy HTTPS');},exchangeHostOutbox:vi.fn(async(_route:unknown,request:IntegrationMemoryAuthorizationStatusRequest)=>freshStatus(request)),assertCurrent(){}},group=f.preflight;
    const native=await authorizeIntegrationMemoryClosedPreflight(group.bundles,{readCurrent:()=>group.snapshot,assertCurrent(){}},route=>trust(f.authorities.findIndex(a=>a.route.sourceAuthorityId===route.sourceAuthorityId),group.receiver),refresh);
    expect(native.preflights).toHaveLength(2);expect(native.statuses).toHaveLength(2);
    const cloud=await authorizeIntegrationMemoryPrivatePreparation(group.preparation,{compilerTrust:trust(0,group.receiver).compiler!,receiver:group.receiver,authorityFor:id=>memoryPrivateAuthorityTrust(f.authorities.find(a=>a.registration.issuerAuthorityId===id)!.registration),refresh});
    expect(cloud.preparation).toEqual(group.preparation.preparation);expect(cloud.statuses).toHaveLength(2);expect(refresh.exchangeHostOutbox).toHaveBeenCalledTimes(4);
    const metadata=canonicalHost(group.preparation);for(const edge of group.snapshot.edges)expect(metadata).not.toContain(edge.nativeSource.sourceId);expect(metadata).not.toContain('commitmentNonce');expect(metadata).not.toContain('PUBLIC-private-second-original-namespace');
    await expect(authorizeIntegrationMemoryPrivatePreparation(group.preparation,{compilerTrust:trust(0,group.receiver).compiler!,receiver:f.uses.find(use=>use.use==='read')!.receiver,authorityFor:id=>memoryPrivateAuthorityTrust(f.authorities.find(a=>a.registration.issuerAuthorityId===id)!.registration),refresh})).rejects.toThrow('AUTH_REVOKED');
  }finally{vi.useRealTimers();}
});
it('rechecks the original current registry after network awaits and refuses a late native key/policy revocation',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(f.verifyAt);
  try{
    let revoked=false;await expect(authorizeIntegrationMemoryClosedUse(model.bundles,{readCurrent:()=>model.snapshot,assertCurrent(){}},route=>{const t=trust(f.authorities.findIndex(a=>a.route.sourceAuthorityId===route.sourceAuthorityId),model.receiver);if(revoked)t.authority.registration={...structuredClone(t.authority.registration),revision:'4'};return t;},{exchange:async()=>{throw Error('no HTTPS');},exchangeHostOutbox:async(_route,request)=>{revoked=true;return freshStatus(request);},assertCurrent(){}})).rejects.toThrow('AUTH_REVOKED');
  }finally{vi.useRealTimers();}
});
it.each(['preflight-original','preflight-refresh','use-original','use-refresh'] as const)('rejects %s revocation during the last asynchronous full-graph read',async mode=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(f.verifyAt);
  try{
    const group=mode.startsWith('preflight')?f.preflight:model;let revoked=false,reads=0,exchanges=0;
    const reader={async readCurrent(){reads++;const snapshot=structuredClone(group.snapshot);if(reads===2){await Promise.resolve();revoked=true;}return snapshot;},assertCurrent(){if(revoked&&mode.endsWith('original'))throw Error('AUTH_REVOKED');}};
    const refresh={exchange:async()=>{throw Error('no HTTPS');},exchangeHostOutbox:async(_route:unknown,request:IntegrationMemoryAuthorizationStatusRequest)=>{exchanges++;return freshStatus(request);},assertCurrent(){if(revoked&&mode.endsWith('refresh'))throw Error('AUTH_REVOKED');}};
    const resolveTrust=(route:IntegrationMemoryAuthorityProjection['route'])=>trust(f.authorities.findIndex(a=>a.route.sourceAuthorityId===route.sourceAuthorityId),group.receiver);
    const authorize=mode.startsWith('preflight')?authorizeIntegrationMemoryClosedPreflight:authorizeIntegrationMemoryClosedUse;
    await expect(authorize(group.bundles,reader,resolveTrust,refresh)).rejects.toThrow('AUTH_REVOKED');
    expect(revoked).toBe(true);expect(reads).toBe(2);expect(exchanges).toBe(2);
  }finally{vi.useRealTimers();}
});
it.each(['preflight-original','preflight-refresh','use-original','use-refresh'] as const)('rejects %s revocation during the initial read before contacting a Source',async mode=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(f.verifyAt);
  try{
    const group=mode.startsWith('preflight')?f.preflight:model;let revoked=false,exchanges=0;
    const reader={async readCurrent(){await Promise.resolve();revoked=true;return structuredClone(group.snapshot);},assertCurrent(){if(revoked&&mode.endsWith('original'))throw Error('AUTH_REVOKED');}};
    const refresh={exchange:async()=>{throw Error('no HTTPS');},exchangeHostOutbox:async(_route:unknown,request:IntegrationMemoryAuthorizationStatusRequest)=>{exchanges++;return freshStatus(request);},assertCurrent(){if(revoked&&mode.endsWith('refresh'))throw Error('AUTH_REVOKED');}};
    const resolveTrust=(route:IntegrationMemoryAuthorityProjection['route'])=>trust(f.authorities.findIndex(a=>a.route.sourceAuthorityId===route.sourceAuthorityId),group.receiver);
    const authorize=mode.startsWith('preflight')?authorizeIntegrationMemoryClosedPreflight:authorizeIntegrationMemoryClosedUse;
    await expect(authorize(group.bundles,reader,resolveTrust,refresh)).rejects.toThrow('AUTH_REVOKED');expect(revoked).toBe(true);expect(exchanges).toBe(0);
  }finally{vi.useRealTimers();}
});
it('rejects otherwise valid host-transfer-granted A evidence mixed into the actual model-send boundary',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(f.verifyAt);
  try{
    const bundles=structuredClone(model.bundles),read=f.uses.find(use=>use.use==='host_transfer')!,receiver=read.receiver,b=bundles[0]!;
    if(b.request.payload.kind!=='use'||b.response.decision.kind!=='use'||read.bundles[0]!.response.decision.kind!=='use')throw Error('PUBLIC model/read fixtures');
    b.request.payload.use='host_transfer';b.request.payload.processingLocation=receiver.processingLocation;b.request.payload.receiver={registeredRecipientId:receiver.registeredRecipientId,revision:receiver.revision,configurationEpoch:receiver.configurationEpoch,bindingDigest:integrationMemoryReceiverBindingDigest(receiver)};
    const proof=b.response.decision.proofs[0]!,source={...proof.source,recipient:receiver.registeredRecipientId,processingLocation:receiver.processingLocation};
    b.response.decision.proofs=[signIntegrationMemorySourceUseProof({...unsigned(proof),use:'host_transfer',subject:receiver.subject,registeredRecipientId:receiver.registeredRecipientId,recipientRevision:receiver.revision,configurationEpoch:receiver.configurationEpoch,receiverBindingDigest:integrationMemoryReceiverBindingDigest(receiver),processingLocation:receiver.processingLocation,source,sourceRefDigest:integrationDigest(source),authorizations:read.bundles[0]!.response.decision.proofs[0]!.authorizations},memoryLifecycleFixtureKey('source'))];
    b.request.payload.projection.useBoundaryDigest=integrationMemoryPrivateBoundaryDigest({kind:'use',subject:b.request.payload.subject,receiver:b.request.payload.receiver,purpose:b.request.payload.purpose,use:b.request.payload.use,processingLocation:b.request.payload.processingLocation,immutablePreparation:b.request.payload.immutablePreparation});
    b.request=requestSign(b.request);b.response=responseSign({...b.response,requestDigest:b.request.payloadDigest,authorityProjectionDigest:integrationDigest(b.request.payload.projection)});
    expect(()=>verifyIntegrationMemoryPrivateResponse(b.response,b.request,trust(0,receiver),f.verifyAt)).not.toThrow();
    // Both current receiver registrations are real trusted fixture entries;
    // the actual original boundary is still the model-send snapshot.
    await expect(authorizeIntegrationMemoryClosedUse(bundles,{readCurrent:()=>model.snapshot,assertCurrent(){}},route=>{const index=f.authorities.findIndex(a=>a.route.sourceAuthorityId===route.sourceAuthorityId);return trust(index,index===0?receiver:model.receiver);},{exchange:async()=>{throw Error('no HTTPS');},exchangeHostOutbox:async(_route,request)=>freshStatus(request),assertCurrent(){}})).rejects.toThrow('AUTH_REVOKED');
  }finally{vi.useRealTimers();}
});
it('derives all-authority coverage from the trusted full reader, refreshes every source proof and checks the actual graph again',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(f.verifyAt);
  try{
    let reads=0;const actual=structuredClone(model.snapshot),reader={readCurrent(){reads++;return actual;},assertCurrent:vi.fn()},outbox=vi.fn(async(_transport:unknown,request:IntegrationMemoryAuthorizationStatusRequest)=>freshStatus(request));
    const result=await authorizeIntegrationMemoryClosedUse(model.bundles,reader,route=>trust(f.authorities.findIndex(a=>a.route.sourceAuthorityId===route.sourceAuthorityId),model.receiver),{exchange:async()=>{throw Error('no HTTPS');},exchangeHostOutbox:outbox,assertCurrent(){}});
    expect(reads).toBe(2);expect(result.authorizations).toHaveLength(2);expect(outbox).toHaveBeenCalledTimes(2);expect(result.snapshot).toEqual(actual);
    const incomplete=[model.bundles[0]!];await expect(authorizeIntegrationMemoryClosedUse(incomplete,reader,()=>trust(0,model.receiver),{exchange:async()=>{throw Error('no HTTPS');},assertCurrent(){}})).rejects.toThrow('AUTH_REVOKED');
  }finally{vi.useRealTimers();}
});
it('rejects a fully signed source subset, late current graph mutation and original authority revocation before final eligibility',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(f.verifyAt);
  try{
    for(const mode of ['signed-subset','late-graph','revoked']as const){
      const group=mode==='signed-subset'?capture:model,actual=structuredClone(group.snapshot),bundles=structuredClone(group.bundles);let calls=0;
      if(mode==='signed-subset'){
        const b=bundles[1]!;b.request.payload.projection.dependencies.pop();b.request=requestSign(b.request);
        b.response=responseSign({...b.response,requestDigest:b.request.payloadDigest,authorityProjectionDigest:integrationDigest(b.request.payload.projection)},1);
      }
      const reader={readCurrent(){return actual;},assertCurrent(){if(mode==='revoked'&&calls>0)throw Error('AUTH_REVOKED');}};
      await expect(authorizeIntegrationMemoryClosedUse(bundles,reader,route=>trust(f.authorities.findIndex(a=>a.route.sourceAuthorityId===route.sourceAuthorityId),group.receiver),{exchange:async()=>{throw Error('no HTTPS');},exchangeHostOutbox:async(_transport,request)=>{calls++;if(mode==='late-graph'&&calls===2)actual.edges.pop();return freshStatus(request);},assertCurrent(){}})).rejects.toThrow();
    }
    const own=projectIntegrationMemoryAuthority(model.snapshot,f.authorities[0]!.route);expect(own.dependencies).toHaveLength(1);
  }finally{vi.useRealTimers();}
});
