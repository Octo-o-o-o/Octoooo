import {createHash,createPrivateKey,createPublicKey} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {prepareHostIntegrationPairingProposal,counterSignHostIntegrationPairingProposal} from '../protocol/src/host-integration-pairing.js';
import {prepareHostIntegrationPairingFile} from '../protocol/src/host-integration-pairing-file.js';
import {integrationDigest,integrationKeyFingerprint} from '../protocol/src/integration-digest.js';
import {signIntegrationPairingDisposition} from '../protocol/src/integration-pairing-disposition.js';
import {verifyHostIntegrationPairingDispositionFile,verifyRetainedHostIntegrationPairingFile} from '../protocol/src/host-integration-pairing-disposition.js';
import type {IntegrationPairingInvite} from '../protocol/src/integration.js';
// Deterministic PUBLIC TEST ONLY keys; never installation credentials.
const key=(byte:string)=>createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+byte.repeat(32),'hex'),format:'der',type:'pkcs8'}),gateway=key('21'),host=key('22'),pem=(k:typeof gateway)=>createPublicKey(k).export({format:'pem',type:'spki'}).toString();
const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')),original=vectors.pairing.invite as IntegrationPairingInvite,{gatewayProof:_g,hostProof:_h,...originalBody}=original;void _g;void _h;
const time=1900000000000,body={...originalBody,hostPublicKey:pem(host),hostFingerprint:integrationKeyFingerprint(createPublicKey(host)),gatewayIssuers:[{kid:'PUBLIC-pairing-file-gateway',publicKey:pem(gateway),fingerprint:integrationKeyFingerprint(createPublicKey(gateway))}],expiresAt:time+60000,maxGrantExpiresAt:time+3600000};
const proposal=prepareHostIntegrationPairingProposal(body,gateway),file=prepareHostIntegrationPairingFile(proposal,{connectionId:body.connectionId,checkoutId:'PUBLIC-actual-pairing-checkout',profileId:'PUBLIC-actual-pairing-profile',spaceId:'default',connectorRevision:'PUBLIC-native-build',nodeGeneration:'1',resourceFence:'0',authorityId:'PUBLIC-actual-authority'},body.gatewayIssuers[0]!.kid,gateway),invite=counterSignHostIntegrationPairingProposal(proposal,{tenantId:body.tenantId,actorId:body.actorId,deviceId:body.deviceId,hostId:body.hostId,authorityEpoch:body.authorityEpoch,instanceId:body.octodeskInstanceId,instanceFingerprint:body.instanceFingerprint,gatewayKeys:new Map([[body.gatewayIssuers[0]!.kid,createPublicKey(gateway)]])},host,time);
const native=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),createHash('sha256').update('PUBLIC SYNTHETIC FIXTURE ONLY:instance').digest()]),format:'der',type:'pkcs8'}),trust={gatewayKeys:new Map([[body.gatewayIssuers[0]!.kid,createPublicKey(gateway)]]),hostPublicKey:createPublicKey(host),instancePublicKey:createPublicKey(native)};
verifyRetainedHostIntegrationPairingFile(file,invite,trust);
const publicManifest={...vectors.capabilities,instanceId:invite.octodeskInstanceId,instanceFingerprint:invite.instanceFingerprint};
const disposition=signIntegrationPairingDisposition(invite,{fenceId:'PUBLIC/native/host-file-fence',fenceRevision:'1',fencedAt:time+60001,reason:'invite_expired',nativeManifestDigest:integrationDigest(publicManifest)},native),dispositionFile=verifyHostIntegrationPairingDispositionFile({format:'anyvia.host.integration-pairing-disposition/1',invite,disposition,publicManifest},trust,time+60001);
const output=new URL('../protocol/fixtures/host-integration-pairing-file.json',import.meta.url),expected=JSON.stringify({format:'anyvia.public-test-host-pairing-vectors/1',time,proposal,file,invite,dispositionFile},null,2)+'\n';
if(process.argv.includes('--check')){
  if(readFileSync(output,'utf8')!==expected)throw new Error('Public Host pairing vectors are stale; run tsx scripts/host-pairing-fixtures.ts');
}else writeFileSync(output,expected);
console.log('Verified deterministic public Host setup-file vectors; no live credentials or Native effects.');
