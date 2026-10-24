/** Exact original Native compiler observation, versioned independently of
 * sourceAuthorityGet. No source permission/confirmation is created here. */
export function integrationMemoryCompilerSchemas({contractVersion,base,defs,id,digest,decimal,time,obj,ref,nullable,en}) {
  const revision={...decimal,pattern:'^[1-9][0-9]{0,18}$'};
  const properties={format:{const:'octodesk.native.memory-compiler-state/1'},contractVersion:{const:contractVersion},schemaDigest:digest,state:en('active','revoked'),instanceId:id,instanceFingerprint:digest,sourceAuthorityId:id,sourceRegistrationId:id,sourceRegistrationRevision:revision,connectionId:id,connectionEpoch:revision,compilerRegistrationId:id,compilerRegistrationRevision:revision,requestNonce:{type:'string',pattern:'^[A-Za-z0-9_-]{43}$'},registration:nullable(ref('memoryLcCompilerRegistration')),registeredRecipientId:id,recipientBindingDigest:nullable(digest),observedAt:time,expiresAt:time,signature:{type:'string',pattern:'^[A-Za-z0-9_-]{86}$'}};
  const state={...obj(properties),allOf:[{if:{properties:{state:{const:'active'}},required:['state']},then:{properties:{registration:ref('memoryLcCompilerRegistration'),recipientBindingDigest:digest}},else:{properties:{registration:{type:'null'},recipientBindingDigest:{type:'null'}}}}]};
  defs.memoryCompilerState=state;
  const sharedDefs=Object.fromEntries(Object.entries(defs).filter(([name])=>['scope','record','workspace'].includes(name)||name.startsWith('memoryLc')));
  return{state,result:obj({kind:{const:'memory_compiler'},compiler:ref('memoryCompilerState')}),schemas:{'memory-compiler-state':{$schema:'https://json-schema.org/draft/2020-12/schema',$id:base+'/memory-compiler-state',...state,$defs:sharedDefs}}};
}
