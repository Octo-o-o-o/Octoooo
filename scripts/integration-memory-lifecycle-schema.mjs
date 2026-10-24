/** Authoring helper only. Published checked-in JSON schemas are wire authority. */
import {integrationMemoryNativeScopeDefinitions} from './integration-memory-native-scope-schema.mjs';
export function integrationMemoryLifecycleSchemas({contractVersion,base,defs,id,digest,decimal,time,bool,en,arr,nullable,obj,ref}) {
  const nonempty=(items,max=100)=>({...arr(items,max),minItems:1});
  const uses=en('query','read','host_transfer','model_send','capture','review','apply','forget');
  const revision={...decimal,pattern:'^[1-9][0-9]{0,18}$'};
  const positive={type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER};
  const clientRequestId={type:'string',minLength:1,maxLength:128,pattern:'^[A-Za-z0-9][A-Za-z0-9_.:-]*$'};
  const signature={type:'string',pattern:'^[A-Za-z0-9_-]{86}$'};
  const pin={contractVersion:{const:contractVersion},schemaDigest:digest};
  const cloudSubject=obj({kind:{const:'cloud'},serviceInstanceId:id,orgId:id,userId:id,namespace:ref('scope')});
  const nativeSubject=obj({kind:{const:'native'},instanceId:id,instanceFingerprint:digest,principal:{oneOf:[
    obj({kind:{const:'local_user'},localVaultId:id}),
    obj({kind:{const:'account_user'},serviceInstanceId:id,orgId:id,userId:id}),
  ]},workspace:ref('workspace'),scopeAuthorizationId:id,scopeAuthorizationRevision:revision});
  // Original native fingerprint is an opaque composite string. Its endpoint
  // binding is a raw 64-hex SHA256, not the shared sha256: digest encoding.
  const exactModel=obj({engine:en('direct','proxy'),modelId:id,provider:id,model:id,revision:time,fingerprint:{type:'string',minLength:1,maxLength:8192},routingSource:id,agentId:id,endpointBinding:{type:'string',pattern:'^[a-f0-9]{64}$'},credentialRef:id,credentialRevision:time});
  const receiver=obj({format:{const:'anyvia.integration.memory-receiver/1'},registeredRecipientId:id,revision,configurationEpoch:revision,
    subject:ref('memoryLcSubject'),binding:{oneOf:[
      obj({kind:{const:'native_host'},installationId:id,hostId:id,deviceId:id,connectionId:id,connectionEpoch:revision,hostPublicKeyFingerprint:digest,octodeskInstanceId:id}),
      obj({kind:{const:'native_model'},target:exactModel}),
      obj({kind:{const:'native_cloud_memory'},serviceInstanceId:id,orgId:id,userId:id,namespace:ref('scope')}),
      obj({kind:{const:'native_user'},instanceId:id,instanceFingerprint:digest}),
    ]},processingLocation:id,locationPolicyRevision:revision,purposes:{...nonempty(id,32),uniqueItems:true},uses:{...nonempty(uses,8),uniqueItems:true},expiresAt:positive,enabled:bool});
  const keys=nonempty(obj({kid:id,publicKey:{type:'string',minLength:80,maxLength:4096,pattern:'^-----BEGIN PUBLIC KEY-----\\r?\\n[A-Za-z0-9+/=\\r\\n]+-----END PUBLIC KEY-----\\r?\\n?$'},fingerprint:digest,notBefore:time,notAfter:positive,revokedAt:nullable(time)}),8);
  const compilerRegistration=obj({format:{const:'anyvia.integration.memory-compiler-registration/1'},registrationId:id,revision,subject:ref('memoryLcNativeSubject'),keys,targetRecipientIds:{...nonempty(id,100),uniqueItems:true},purposes:{...nonempty(id,32),uniqueItems:true},maximumCompilationLifetimeMs:{type:'integer',minimum:1,maximum:86400000}});
  const authorityPolicy={...pin,registrationId:id,revision,issuerAuthorityId:id,keys,sourceNamespaces:nonempty(ref('scope'),32),receiverRegistrations:nonempty(ref('memoryLcReceiver'),100),purposes:{...nonempty(id,32),uniqueItems:true},uses:{...nonempty(uses,8),uniqueItems:true},maximumProofLifetimeMs:{type:'integer',minimum:1,maximum:300000},maximumStatusLifetimeMs:{const:30000}};
  const statusTransport={oneOf:[obj({kind:{const:'https'},endpoint:{type:'string',format:'uri',maxLength:2048}}),obj({kind:{const:'host_outbox'},connectionId:id,connectionEpoch:revision})]};
  const authorityRegistration={oneOf:[obj({format:{const:'anyvia.integration.memory-authority-registration/2'},...authorityPolicy,statusEndpoint:{type:'string',format:'uri',maxLength:2048}}),obj({format:{const:'anyvia.integration.memory-authority-registration/3'},...authorityPolicy,statusTransport})]};
  const action=en('CREATE','CORROBORATE','REFINE','CORRECT','SUPERSEDE','NOOP');
  const claims=obj({target:ref('memoryLcCloudSubject'),registeredRecipientId:id,recipientRevision:revision,configurationEpoch:revision,clientRequestId,action,targetRecordId:nullable(id),expectedRevision:nullable(positive),contentDigest:digest,sourceSetDigest:digest,preparedPayloadDigest:digest,expiresAt:positive});
  const edge=obj({sourceId:id,edgeDigest:digest,source:nullable(ref('record'))});
  const compilation=obj({compilationRef:id,nativePendingProposalId:id,subject:ref('memoryLcNativeSubject'),purpose:id,preparation:ref('memoryLcClaims'),edges:nonempty(edge,100)});
  const attestation=obj({format:{const:'anyvia.integration.memory-compilation/1'},...pin,compilerRegistrationId:id,compilerRegistrationRevision:revision,kid:id,compilation:ref('memoryLcCompilation'),compilationBindingDigest:digest,issuedAt:time,expiresAt:positive,signature});
  const sourceSignature={...pin,issuerAuthorityId:id,sourceRegistrationId:id,sourceRegistrationRevision:revision,kid:id,issuedAt:time,expiresAt:positive,signature};
  const preflight=obj({format:{const:'anyvia.integration.memory-source-preflight/1'},...sourceSignature,preflightId:id,requestId:id,nonce:id,compilationRef:id,compilationBindingDigest:digest,compilationAttestationDigest:digest,preparationClaimsDigest:digest,receiverBindingDigest:digest,purpose:id,metadataDisclosure:{const:'digest_only'}});
  const privatePreflight=obj({format:{const:'anyvia.integration.memory-source-preflight/2'},...sourceSignature,preflightId:id,requestId:id,nonce:{type:'string',pattern:'^[A-Za-z0-9_-]{43}$'},compilationRef:id,closedSnapshotDigest:digest,authorityProjectionDigest:digest,compilerProjectionDigest:digest,preparationClaimsDigest:digest,receiverBindingDigest:digest,purpose:id,metadataDisclosure:{const:'digest_only'}});
  const authorization={authorityId:id,grantId:id,revision,expiresAt:positive,evidenceDigest:digest};
  const processorAuthorization=obj({...authorization,kind:{const:'processor_read'},integrationUse:{type:'null'}});
  const useAuthorization=obj({...authorization,kind:{const:'recipient_disclosure'},integrationUse:uses});
  const target=obj({serviceInstanceId:id,orgId:id,userId:id,namespace:ref('scope'),registeredRecipientId:id,proposalId:id,proposalRevision:{const:'1'},clientRequestId,preparedPayloadDigest:digest,proposalContentDigest:digest,sourceSetDigest:digest});
  const watermark=obj({namespace:ref('scope'),deletionEpoch:decimal,permissionEpoch:decimal,authorityId:id,authorityEpoch:revision,observedAt:time,evidenceDigest:digest});
  const recovery=obj({authorityFingerprint:digest,sequence:decimal,recordsDigest:digest,observedAt:time,complete:{const:true}});
  const useProof=obj({format:{const:'anyvia.integration.memory-source-use-proof/2'},...sourceSignature,proofId:id,revision,
    immutablePreparation:nullable(ref('memoryLcPreparedTarget')),useOperationId:id,nativeEntity:obj({kind:en('proposal','record','packet','compilation','provider_attempt','run','iteration','approval'),id,revision}),
    nativeSource:obj({sourceId:id,edgeDigest:digest}),originalSource:ref('record'),source:ref('record'),originalSourceRefDigest:digest,sourceRefDigest:digest,
    use:uses,subject:ref('memoryLcSubject'),registeredRecipientId:id,recipientRevision:revision,configurationEpoch:revision,receiverBindingDigest:digest,purpose:id,processingLocation:id,
    disclosure:obj({mode:en('metadata_only','whole_dependency'),fields:{...nonempty(en('text','kind','semanticKey','validUntil'),4),uniqueItems:true},contentDigest:digest}),
    authorizations:obj({processorRead:processorAuthorization,recipientDisclosure:useAuthorization,use:useAuthorization}),sourceWatermark:watermark,recovery});
  const statusRequest=obj({format:{const:'anyvia.integration.memory-authorization-status-request/2'},requestId:id,nonce:id,proofDigest:digest,proof:{oneOf:[ref('memoryLcPreflight'),ref('memoryLcPrivatePreflight'),ref('memoryLcUseProof')]}});
  const statusBase={format:{const:'anyvia.integration.memory-authorization-status/2'},...sourceSignature,requestId:id,nonce:id,proofDigest:digest,checkStartedAt:time};
  const status={oneOf:[obj({...statusBase,authorized:{const:false},reasonCode:{const:'not_authorized'}}),obj({...statusBase,authorized:{const:true},authorizationBindingDigest:digest,sourceWatermarks:nonempty(watermark,32),recovery})]};
  const preparedView=obj({proposalId:id,revision:positive,preparedRevision:{const:1},clientRequestId,preparedPayloadDigest:digest,contentDigest:digest,sourceSetDigest:digest,
    target:obj({serviceInstanceId:id,orgId:id,userId:id,namespaceId:id}),status:en('prepared','pending','accepted','applied','rejected','reverted','expired','conflict'),expiresAt:positive,expired:bool,
    preparationKind:{const:'source_digest_only_v1'},bodyState:en('absent','present','purged'),compilationRef:id,compilationBindingDigest:digest});
  const preparation=obj({mode:{const:'source_digest_only_v1'},clientRequestId,action,targetRecordId:nullable(id),expectedRevision:nullable(positive),contentDigest:digest,sourceSetDigest:digest,preparedPayloadDigest:digest,expiresAt:positive,compilationRef:id,compilationBindingDigest:digest,sourcePreflight:ref('memoryLcPreflight')});
  const submissionAuthorization=obj({mode:{const:'source_body_authorization_v1'},clientRequestId,revision:{const:1},preparedPayloadDigest:digest,compilationRef:id,compilationBindingDigest:digest,sourceProofs:nonempty(ref('memoryLcUseProof'),100),freshSourceStatuses:nonempty(obj({request:ref('memoryLcStatusRequest'),status:ref('memoryLcStatus')}),100),nativeCompilationAttestation:ref('memoryLcAttestation')});
  const permit=obj({submissionAuthorizationId:id,submissionAuthorizationDigest:digest,proposalId:id,clientRequestId,preparedRevision:{const:1},preparedPayloadDigest:digest,compilationRef:id,compilationBindingDigest:digest,issuedAt:time,expiresAt:positive});
  Object.assign(defs,{
    memoryLcCloudSubject:cloudSubject,memoryLcNativeSubject:nativeSubject,memoryLcSubject:{oneOf:[cloudSubject,nativeSubject]},memoryLcReceiver:receiver,
    memoryLcCompilerRegistration:compilerRegistration,memoryLcAuthorityRegistration:authorityRegistration,memoryLcClaims:claims,memoryLcCompilation:compilation,memoryLcAttestation:attestation,
    memoryLcPreflight:preflight,memoryLcPrivatePreflight:privatePreflight,memoryLcKeys:keys,memoryLcStatusTransport:statusTransport,memoryLcPreparedTarget:target,memoryLcUseProof:useProof,memoryLcStatusRequest:statusRequest,memoryLcStatus:status,
    memoryLcPreparedView:preparedView,memoryLcPreparation:preparation,memoryLcSubmissionAuthorization:submissionAuthorization,memoryLcPermit:permit,
  });
  const {legacyLifecycleDefs}=integrationMemoryNativeScopeDefinitions({defs,obj,ref,id,digest});
  const payloads={
    'memory.resolveRecipients':obj({use:uses,cursor:nullable(id),limit:{type:'integer',minimum:1,maximum:100}}),
    'memory.resolveProposalTarget':obj({namespace:ref('scope')}),
    'memory.compileProposal':obj({resolvedTargetRef:id,clientRequestId,expiresAt:positive,source:{oneOf:[
      obj({kind:{const:'native_pending_proposal'},nativeProposalId:id,expectedNativeRevision:positive,expectedDiffDigest:digest}),
      obj({kind:{const:'native_run_artifact'},nativeRunId:id,artifact:obj({artifactId:id,revision, digest})}),
    ]}}),
    'memory.prepareProposal':obj({compilationRef:id,compilationBindingDigest:digest}),
    'memory.submitPreparedProposal':obj({compilationRef:id,compilationBindingDigest:digest,proposalId:id,preparedPayloadDigest:digest}),
    'memory.getPreparedProposal':obj({compilationRef:id,compilationBindingDigest:digest,proposalId:nullable(id),clientRequestId}),
  };
  const results=[
    obj({kind:{const:'memory_recipients'},receivers:arr(ref('memoryLcReceiver'),100),cursor:nullable(id)}),
    obj({kind:{const:'memory_proposal_target'},resolvedTargetRef:id,localNamespace:ref('scope'),receiver:ref('memoryLcReceiver'),expiresAt:positive}),
    obj({kind:{const:'memory_compilation'},compilationRef:id,compilationBindingDigest:digest,nativePendingProposalId:id,clientRequestId,preparedPayloadDigest:digest,expiresAt:positive}),
    obj({kind:{const:'memory_prepared_proposal'},prepared:ref('memoryLcPreparedView')}),
  ];
  const sharedDefs={scope:defs.scope,record:defs.record,workspace:defs.workspace,...Object.fromEntries(Object.entries(defs).filter(([name])=>name.startsWith('memoryLc')))};
  const schemas=Object.fromEntries(Object.entries({
    'memory-receiver':receiver,'memory-compiler-registration':defs.memoryLcCompilerRegistration,'memory-authority-registration':authorityRegistration,
    'memory-native-namespace-subject':defs.memoryLcNativeMemorySubject,
    'memory-compilation':attestation,'memory-source-preflight':preflight,'memory-private-preflight':privatePreflight,'memory-source-use-proof':defs.memoryLcUseProof,
    'memory-authorization-status-request':statusRequest,'memory-authorization-status':status,'memory-source-preparation':preparation,
    'memory-prepared-source-view':preparedView,'memory-source-submission-authorization':submissionAuthorization,'memory-submission-permit':permit,
  }).map(([name,schema])=>[name,{$schema:'https://json-schema.org/draft/2020-12/schema',$id:base+'/'+name,...schema,$defs:sharedDefs}]));
  return{payloads,results,schemas,legacyLifecycleDefs};
}
