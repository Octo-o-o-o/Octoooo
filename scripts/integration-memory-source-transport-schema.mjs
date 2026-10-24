/** Authoring helper. It does not register or publish a wire revision by itself. */
export function integrationMemorySourceTransportSchemas({contractVersion,base,defs,legacyLifecycleDefs,id,digest,decimal,time,bool,en,arr,nullable,obj,ref}) {
  const revision={...decimal,pattern:'^[1-9][0-9]{0,18}$'};
  const nonempty=(items,max=100)=>({...arr(items,max),minItems:1});
  const signature={type:'string',pattern:'^[A-Za-z0-9_-]{86}$'};
  const nonce={type:'string',pattern:'^[A-Za-z0-9_-]{43}$'};
  const pin={contractVersion:{const:contractVersion},schemaDigest:digest};
  const connection={connectionId:id,connectionEpoch:revision};
  const uses=en('query','read','host_transfer','model_send','capture','review','apply','forget');
  const nativeSnapshot={root:obj({kind:en('task','session','plan','loop'),id,revision:decimal,fence:decimal}),lease:nullable(ref('lease')),workspace:ref('workspace'),nativeEnvironmentDigest:digest,budgetSnapshotDigest:digest,approvalSnapshotDigest:digest};
  const origin={oneOf:[
    obj({kind:{const:'anyvia_operation'},...nativeSnapshot,operationId:id,payloadDigest:digest,effectId:id,grantRef:id}),
    obj({kind:{const:'native_local'},...nativeSnapshot,localOperationId:id,nativeAuthorizationId:id,nativeAuthorizationRevision:revision,sourceAccessRef:id}),
    obj({kind:{const:'cloud_memory'},operationId:id,sourceAccessRef:id,subject:ref('memoryLcCloudSubject'),sessionBindingDigest:digest,nativeAuthorizationDigest:digest}),
  ]};
  const receiver=obj({registeredRecipientId:id,revision,configurationEpoch:revision,bindingDigest:digest});
  const legacyUseProof=legacyLifecycleDefs.memoryLcUseProof;
  const nativeSource=legacyUseProof.properties.nativeSource;
  const dependency=obj({sourceAccessRef:id,packetId:id,deliveryId:id,nativeSource,originalSource:ref('record')});
  const lineage=obj({format:{const:'anyvia.integration.memory-native-lineage/1'},nativeEntity:legacyUseProof.properties.nativeEntity,edges:nonempty(obj({nativeSource,source:nullable(ref('record'))}),1024)});
  const payload={oneOf:[
    obj({kind:{const:'preflight'},subject:ref('memoryLcNativeSubject'),receiver,purpose:id,sourceAccessRefs:{...nonempty(id),uniqueItems:true},compilationAttestation:ref('memoryLcAttestation')}),
    obj({kind:{const:'use'},useOperationId:id,nativeEntity:legacyUseProof.properties.nativeEntity,use:uses,subject:ref('memoryLcSubject'),receiver,purpose:id,processingLocation:id,immutablePreparation:legacyUseProof.properties.immutablePreparation,dependencies:nonempty(dependency),completeNativeLineage:lineage,completeNativeLineageDigest:digest}),
  ]};
  const signer={oneOf:[obj({kind:{const:'native_instance'},instanceFingerprint:digest}),obj({kind:{const:'cloud_processor'},registrationId:id,registrationRevision:revision,kid:id})]};
  const request=obj({format:{const:'anyvia.integration.memory-source-request/1'},...pin,sourceRequestId:id,sourceAuthorityId:id,challenge:nonce,payloadDigest:digest,...connection,tenantId:id,actorId:id,deviceId:id,hostId:id,octodeskInstanceId:id,authorityEpoch:decimal,origin,payload,signer,issuedAt:time,expiresAt:time,signature});
  const cloudProcessor=obj({format:{const:'anyvia.integration.memory-cloud-processor/1'},registrationId:id,revision,serviceInstanceId:id,orgId:id,processorId:id,keys:ref('memoryLcKeys'),receiverIds:{...nonempty(id),uniqueItems:true},purposes:{...nonempty(id,32),uniqueItems:true},uses:{...nonempty(uses,8),uniqueItems:true},expiresAt:time,enabled:bool});
  const decision={oneOf:[
    obj({kind:{const:'preflight'},proof:ref('memoryLcPreflight')}),
    obj({kind:{const:'use'},proofs:nonempty(ref('memoryLcUseProof'))}),
    obj({kind:{const:'denied'},reasonCode:{const:'not_authorized'}}),
    obj({kind:{const:'unknown'},reasonCode:{const:'reconciliation_required'}}),
  ]};
  const response=obj({format:{const:'anyvia.integration.memory-source-response/1'},...pin,sourceRequestId:id,requestDigest:digest,sourceAuthorityId:id,challenge:nonce,...connection,tenantId:id,actorId:id,deviceId:id,hostId:id,octodeskInstanceId:id,responseId:id,revision,sourceRegistrationId:id,sourceRegistrationRevision:revision,kid:id,decision,issuedAt:time,expiresAt:time,signature});
  const ack=obj({format:{const:'anyvia.integration.memory-source-ack/1'},...pin,...connection,sourceRequestId:id,requestDigest:digest,responseDigest:digest,instanceFingerprint:digest,persistedAt:time,signature});
  const poll=obj({format:{const:'anyvia.integration.memory-source-poll/1'},...pin,...connection,pollId:id,nonce,cursor:nullable(obj({streamId:id,streamEpoch:revision,sequence:decimal})),limit:{type:'integer',minimum:1,maximum:100}});
  const entry={oneOf:[obj({kind:{const:'request'},sequence:decimal,request:ref('memoryStRequest')}),obj({kind:{const:'tombstone'},sequence:decimal,sourceRequestId:id,requestDigest:digest,reason:en('expired','acknowledged','revoked')})]};
  const page=obj({format:{const:'anyvia.integration.memory-source-page/1'},...pin,...connection,pollId:id,nonce,streamId:id,streamEpoch:revision,from:decimal,through:decimal,entries:arr(entry),more:bool,instanceFingerprint:digest,issuedAt:time,expiresAt:time,signature});
  Object.assign(defs,{memoryStOrigin:origin,memoryStReceiver:receiver,memoryStDependency:dependency,memoryStPayload:payload,memoryStRequest:request,memoryStCloudProcessor:cloudProcessor,memoryStResponse:response,memoryStAck:ack,memoryStPoll:poll,memoryStPage:page});
  const sharedDefs={...Object.fromEntries(Object.entries(defs).filter(([name])=>['scope','record','workspace','lease','budget','memoryPolicy'].includes(name)||name.startsWith('memoryLc')||name.startsWith('memorySt'))),...legacyLifecycleDefs};
  const schemas=Object.fromEntries(Object.entries({'memory-source-request':request,'memory-source-response':response,'memory-source-ack':ack,'memory-source-poll':poll,'memory-source-page':page,'memory-cloud-processor':cloudProcessor}).map(([name,schema])=>[name,{$schema:'https://json-schema.org/draft/2020-12/schema',$id:base+'/'+name,...schema,$defs:sharedDefs}]));
  return{schemas};
}
