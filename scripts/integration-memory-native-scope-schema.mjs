/** Authoring for independent Native Memory. The original namespace/Layered
 * ACL and durable action journal are facts supplied by Native, never inferred
 * from an unrelated task or from a Host transport's workspace. */
export function integrationMemoryNativeScopeDefinitions({defs,obj,ref,id,digest}) {
  // Source/1 is a separately retained strict decoder. Its nested receiver,
  // compiler, proof subject and entity domains must not grow with Private/2.
  const legacyLifecycleDefs=globalThis.structuredClone(Object.fromEntries(Object.entries(defs).filter(([name])=>name.startsWith('memoryLc'))));
  const namespace={...defs.scope,properties:{...defs.scope.properties,ownerSystem:{const:'octodesk'}}};
  const subject=obj({kind:{const:'native_memory'},instanceId:id,instanceFingerprint:digest,
    principal:globalThis.structuredClone(defs.memoryLcNativeSubject.properties.principal),namespace});
  defs.memoryLcNativeMemorySubject=subject;
  defs.memoryLcReaderSubject={oneOf:[ref('memoryLcNativeSubject'),ref('memoryLcNativeMemorySubject')]};
  defs.memoryLcSubject={oneOf:[ref('memoryLcCloudSubject'),ref('memoryLcNativeSubject'),ref('memoryLcNativeMemorySubject')]};
  defs.memoryLcCompilerRegistration={...defs.memoryLcCompilerRegistration,properties:{...defs.memoryLcCompilerRegistration.properties,subject:ref('memoryLcReaderSubject')}};
  const proof=defs.memoryLcUseProof,entity=proof.properties.nativeEntity;
  defs.memoryLcUseProof={...proof,properties:{...proof.properties,nativeEntity:{...entity,properties:{...entity.properties,kind:{enum:[...entity.properties.kind.enum,'memory_operation','artifact_operation']}}}}};
  return{legacyLifecycleDefs};
}
