import{expect,it}from'vitest';import{readFileSync}from'node:fs';
import{integrationDigest}from'../protocol/src/integration-canonical.js';
import{projectIntegrationMemoryAuthority,assertIntegrationMemoryProjectionCoverage,assertIntegrationMemoryStatusTransport,type IntegrationMemoryClosedSnapshot,type IntegrationMemoryProjectionRoute,type IntegrationMemoryOriginalCommandParent}from'../protocol/src/integration-memory-projection.js';
import type{IntegrationCommand,MemoryRecordRef}from'../protocol/src/integration.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
/** Synthetic original-reader input. This does not establish real Native DB,
 * operator registration, proof/nonce status or engine injection evidence. */
function snapshotFixture(){
  const command=golden.requests.find((c:IntegrationCommand)=>c.operation==='task.create') as IntegrationCommand<'task.create'>,source=structuredClone(golden.requests.find((c:IntegrationCommand)=>c.operation==='memory.get').payload.record) as MemoryRecordRef;
  if(command.workspaceId===null)throw Error('Expected the actual task workspace fixture');
  const binding=Object.fromEntries(['contractVersion','schemaDigest','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','workspaceId','operationId','operation','payloadDigest','grantRef','authorityEpoch'].map(k=>[k,command[k as keyof typeof command]])) as IntegrationMemoryOriginalCommandParent['commandBinding'];
  const parent:IntegrationMemoryOriginalCommandParent={effectId:'PUBLIC-actual-parent-effect',origin:{kind:'personal_dispatch',id:'PUBLIC-original-dispatch'},operationId:binding.operationId,grantRef:binding.grantRef,authorityEpoch:binding.authorityEpoch,commandDigest:integrationDigest(command),bindingDigest:integrationDigest('PUBLIC actual verified binding fixture'),commandBinding:binding};
  const route=(label:string):IntegrationMemoryProjectionRoute=>({sourceAuthorityId:'PUBLIC-source-authority-'+label,sourceRegistrationId:'PUBLIC-native-registration-'+label,sourceRegistrationRevision:'1',transport:{connectionId:'PUBLIC-source-transport-'+label,connectionEpoch:'1'}}),a=route('a'),b=route('private-b');
  const edge=(label:string,route:IntegrationMemoryProjectionRoute)=>({kind:'source_authority' as const,nativeSource:{sourceId:'PUBLIC-native-source-'+label,edgeDigest:integrationDigest(label)},route,sourceAccessRef:'PUBLIC-original-source-context-'+label,packetId:'PUBLIC-original-packet-'+label,deliveryId:'PUBLIC-original-delivery-'+label,originalSource:{...structuredClone(source),ownerSystem:'anyvia' as const,namespace:{...source.namespace,ownerSystem:'anyvia' as const,namespaceId:'PUBLIC-original-namespace-'+label},recordId:'PUBLIC-original-record-'+label}});
  const snapshot:IntegrationMemoryClosedSnapshot={format:'anyvia.integration.memory-closed-snapshot/1',snapshotId:'PUBLIC-original-snapshot',useBoundaryDigest:integrationDigest('PUBLIC actual intended use boundary'),commitmentNonce:Buffer.alloc(32,1).toString('base64url'),useOperationId:'PUBLIC-actual-provider-attempt-operation',nativeEntity:{kind:'provider_attempt',id:'PUBLIC-actual-provider-attempt',revision:'1'},controller:{kind:'anyvia_operation',parent,root:{kind:'task',id:'PUBLIC-native-root',revision:'7',fence:'3'},lease:null,workspace:{...command.payload.target,id:command.workspaceId},nativeEnvironmentDigest:integrationDigest('PUBLIC actual environment fixture'),budgetSnapshotDigest:integrationDigest('PUBLIC actual budget fixture'),approvalSnapshotDigest:integrationDigest('PUBLIC actual approval fixture')},edges:[edge('a',a),{kind:'native_owned',nativeSource:{sourceId:'PUBLIC-native-owned',edgeDigest:integrationDigest('PUBLIC native owned')},namespace:{ownerSystem:'octodesk',ownerKind:'local_user',scopeLabel:'local',namespaceId:'PUBLIC-private-native-namespace'}},edge('private-b',b)]};
  return{snapshot,a,b};
}

it('keeps actual controller parent A while projecting only B data over its original B transport',()=>{
  const f=snapshotFixture(),a=projectIntegrationMemoryAuthority(f.snapshot,f.a),b=projectIntegrationMemoryAuthority(f.snapshot,f.b);
  expect(()=>assertIntegrationMemoryProjectionCoverage(f.snapshot,[a,b])).not.toThrow();
  expect(b.route.transport.connectionId).toBe(f.b.transport.connectionId);expect(b.controller).toEqual(f.snapshot.controller);
  if(b.controller.kind!=='anyvia_operation')throw Error('PUBLIC expected original parent');
  expect(b.controller.parent.commandBinding.connectionId).not.toBe(b.route.transport.connectionId);
  const visible=JSON.stringify(a);expect(visible).not.toContain('private-b');expect(visible).not.toContain('PUBLIC-private-native-namespace');expect(visible).not.toContain(f.snapshot.commitmentNonce);
  expect(Object.keys(a).sort()).toEqual(['closedSnapshotDigest','controller','dependencies','format','nativeEntity','route','snapshotId','useBoundaryDigest','useOperationId']);
  expect(a.dependencies).toHaveLength(1);expect(a.closedSnapshotDigest).toBe(b.closedSnapshotDigest);
});

it.each(['missing','duplicate','changed_graph','changed_context','changed_epoch','changed_nonce','trimmed_own_edges']as const)('rejects %s against the complete actual snapshot rather than redefining coverage',change=>{
  const f=snapshotFixture(),a=projectIntegrationMemoryAuthority(f.snapshot,f.a),b=projectIntegrationMemoryAuthority(f.snapshot,f.b),projections=[a,b];
  if(change==='missing')projections.pop();if(change==='duplicate')projections[1]=structuredClone(a);
  if(change==='changed_graph')f.snapshot.edges.pop();
  if(change==='changed_context'&&f.snapshot.controller.kind!=='cloud_memory')f.snapshot.controller.nativeEnvironmentDigest=integrationDigest('PUBLIC changed actual environment');
  if(change==='changed_epoch')b.route.transport.connectionEpoch='2';
  if(change==='changed_nonce')f.snapshot.commitmentNonce=Buffer.alloc(32,2).toString('base64url');
  if(change==='trimmed_own_edges')a.dependencies=[];
  expect(()=>assertIntegrationMemoryProjectionCoverage(f.snapshot,projections)).toThrow('AUTH_REVOKED');
});

it('does not accept duplicate actual edges, Anyvia namespaces relabeled native-owned or conflicting retained parent IDs',()=>{
  const f=snapshotFixture();f.snapshot.edges.push(structuredClone(f.snapshot.edges[0]!));expect(()=>projectIntegrationMemoryAuthority(f.snapshot,f.a)).toThrow('AUTH_REVOKED');
  f.snapshot.edges.pop();f.snapshot.edges[1]={kind:'native_owned',nativeSource:f.snapshot.edges[1]!.nativeSource,namespace:{ownerSystem:'anyvia',ownerKind:'local_user',scopeLabel:'local',namespaceId:'PUBLIC-not-native-owned'}};expect(()=>projectIntegrationMemoryAuthority(f.snapshot,f.a)).toThrow('AUTH_REVOKED');
  const other=snapshotFixture();if(other.snapshot.controller.kind!=='anyvia_operation')throw Error('PUBLIC parent');other.snapshot.controller.parent.grantRef='wrong-current-B-grant';expect(()=>projectIntegrationMemoryAuthority(other.snapshot,other.a)).toThrow('AUTH_REVOKED');
});

it('requires an explicit fixed Host outbox route or the original strict real HTTPS endpoint shape',()=>{
  expect(()=>assertIntegrationMemoryStatusTransport({kind:'host_outbox',connectionId:'PUBLIC-registered-source-connection',connectionEpoch:'1'})).not.toThrow();
  expect(()=>assertIntegrationMemoryStatusTransport({kind:'https',endpoint:'https://source.invalid/memory/status'})).not.toThrow();
  for(const endpoint of ['http://localhost/status','https://source.invalid/','https://name:password@source.invalid/status','https://source.invalid/status?token=PUBLIC','https://source.invalid/status#PUBLIC'])expect(()=>assertIntegrationMemoryStatusTransport({kind:'https',endpoint})).toThrow();
  expect(()=>assertIntegrationMemoryStatusTransport({kind:'host_outbox',connectionId:'PUBLIC-source',connectionEpoch:'0'})).toThrow('AUTH_REVOKED');
});
