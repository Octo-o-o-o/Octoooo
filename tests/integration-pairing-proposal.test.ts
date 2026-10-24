import {readFileSync} from 'node:fs';
import {generateKeyPairSync} from 'node:crypto';
import {expect,it} from 'vitest';
import {prepareHostIntegrationPairingProposal,counterSignHostIntegrationPairingProposal,decodeHostIntegrationPairingProposal} from '../protocol/src/host-integration-pairing.js';
import {integrationKeyFingerprint,integrationNamespaceSetDigest,verifyIntegrationPairingInvite} from '../protocol/src/integration-digest.js';
import type {IntegrationPairingInvite} from '../protocol/src/integration.js';

const time=1900000000000,pem=(key:ReturnType<typeof generateKeyPairSync>['publicKey'])=>key.export({type:'spki',format:'pem'}).toString();
function fixture(namespace=false){
  const vector=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')),gateway=generateKeyPairSync('ed25519'),host=generateKeyPairSync('ed25519'),{gatewayProof:_g,hostProof:_h,...original}=vector.pairing.invite as IntegrationPairingInvite;void _g;void _h;
  const body={...original,hostPublicKey:pem(host.publicKey),hostFingerprint:integrationKeyFingerprint(host.publicKey),gatewayIssuers:[{kid:'PUBLIC-enrolled-gateway',publicKey:pem(gateway.publicKey),fingerprint:integrationKeyFingerprint(gateway.publicKey)}],expiresAt:time+60000,maxGrantExpiresAt:time+3600000};
  if(namespace){const namespaces=[{ownerSystem:'octodesk' as const,namespaceId:'opaque:PUBLIC/local/namespace',ownerKind:'local_user' as const,scopeLabel:'local' as const}];body.workspaces=[];body.namespaces=namespaces;body.namespaceTarget={kind:'native_memory_namespace_set',targetId:'PUBLIC-actual-target-resource',namespaceSetDigest:integrationNamespaceSetDigest(namespaces)};body.operations=['connection.probe','memory.query'];}
  const trust={tenantId:body.tenantId,actorId:body.actorId,deviceId:body.deviceId,hostId:body.hostId,authorityEpoch:body.authorityEpoch,instanceId:body.octodeskInstanceId,instanceFingerprint:body.instanceFingerprint,gatewayKeys:new Map([['PUBLIC-enrolled-gateway',gateway.publicKey]])};
  return{gateway,host,body,trust};
}

it.each([false,true])('completes the existing exact signed invite with a Host-local key, namespace=%s',namespace=>{
  const f=fixture(namespace),proposal=prepareHostIntegrationPairingProposal(f.body,f.gateway.privateKey);expect(Object.hasOwn(proposal,'hostProof')).toBe(false);expect(JSON.stringify(proposal)).not.toContain('PRIVATE KEY');
  const invite=counterSignHostIntegrationPairingProposal(proposal,f.trust,f.host.privateKey,time);expect(verifyIntegrationPairingInvite(invite,f.trust.gatewayKeys,f.host.publicKey,time)).toEqual(invite);const{gatewayProof,hostProof,...body}=invite;expect(body).toEqual(f.body);expect(gatewayProof).toBe(proposal.gatewayProof);expect(hostProof).not.toBe('');
});
it('never trusts issuer keys carried by a file or changes exact Host/Native/actor bindings',()=>{
  const f=fixture(true),proposal=prepareHostIntegrationPairingProposal(f.body,f.gateway.privateKey),foreign=generateKeyPairSync('ed25519');
  for(const trust of [{...f.trust,hostId:'PUBLIC-other-host'},{...f.trust,actorId:'PUBLIC-other-actor'},{...f.trust,deviceId:'PUBLIC-other-device'},{...f.trust,instanceFingerprint:'sha256:'+'a'.repeat(64)},{...f.trust,gatewayKeys:new Map([['PUBLIC-enrolled-gateway',foreign.publicKey]])}])expect(()=>counterSignHostIntegrationPairingProposal(proposal,trust,f.host.privateKey,time)).toThrow();
  expect(()=>counterSignHostIntegrationPairingProposal(proposal,f.trust,foreign.privateKey,time)).toThrow();expect(()=>counterSignHostIntegrationPairingProposal({...proposal,body:{...proposal.body,grantRef:'PUBLIC-other-scope'}},f.trust,f.host.privateKey,time)).toThrow('AUTH_REVOKED');
  expect(()=>counterSignHostIntegrationPairingProposal(proposal,f.trust,f.host.privateKey,time+60001)).toThrow('AUTH_REVOKED');
  expect(()=>decodeHostIntegrationPairingProposal({...proposal,hostProof:'PUBLIC-do-not-accept-completed-as-proposal'})).toThrow();
});
