/** Closed denial/fence fact. Pins deliberately refer to the ORIGINAL invite,
 * rather than retagging an N-1 invite as the current admission contract. */
export function integrationPairingDispositionSchema({base,id,digest,decimal,time,obj,en}){
 const revision={...decimal,pattern:'^[1-9][0-9]{0,18}$'};
 return{$schema:'https://json-schema.org/draft/2020-12/schema',$id:base+'/pairing-disposition',...obj({
  format:{const:'anyvia.integration.pairing-disposition/1'},contractVersion:{type:'string',pattern:'^1\\.[0-9]+\\.[0-9]+$'},schemaDigest:digest,fixturesDigest:digest,
  status:{const:'not_approved_fenced'},inviteId:id,inviteDigest:digest,connectionId:id,connectionEpoch:decimal,tenantId:id,actorId:id,deviceId:id,hostId:id,hostFingerprint:digest,grantRef:id,authorityEpoch:decimal,octodeskInstanceId:id,instanceFingerprint:digest,
  inviteExpiresAt:time,maxGrantExpiresAt:time,fenceId:id,fenceRevision:revision,fencedAt:time,reason:en('precondition_rejected','invite_expired'),nativeManifestDigest:digest,proof:{type:'string',pattern:'^[A-Za-z0-9_-]{86}$'}
 })};
}
