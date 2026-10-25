import {Buffer} from 'node:buffer';
import {readFileSync} from 'node:fs';
import {createPrivateKey,createPublicKey,createHash,generateKeyPairSync} from 'node:crypto';
import {expect,it} from 'vitest';
import {decodeIntegrationPairingDisposition,signIntegrationPairingDisposition,verifyIntegrationPairingDisposition,verifyIntegrationPairingInviteForDisposition,type IntegrationPairingFenceFacts} from '../protocol/src/integration-pairing-disposition.js';

const vectors=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const p=vectors.pairing,v=vectors.pairingDisposition;
const key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),createHash('sha256').update('PUBLIC SYNTHETIC FIXTURE ONLY:instance').digest()]),format:'der',type:'pkcs8'});
const facts:IntegrationPairingFenceFacts={fenceId:'PUBLIC/native/fence/😀',fenceRevision:'1',fencedAt:v.current.fencedAt,reason:'invite_expired',nativeManifestDigest:v.current.nativeManifestDigest};
it('strictly verifies a no-approval fence under the original pinned Native key after invite expiry',()=>{
 const result=verifyIntegrationPairingDisposition(v.current,p.invite,createPublicKey(p.pinnedInstanceKey),v.verifyAt);
 expect(result).toEqual(v.current);expect(result.status).toBe('not_approved_fenced');expect(result.maxGrantExpiresAt).toBe(p.invite.maxGrantExpiresAt);expect(result).not.toHaveProperty('approvedAt');
});
it('reads exact SDK42 N-1 double signatures for a denial without inventing a valid admission time',()=>{
 const old=v.previous,original=verifyIntegrationPairingInviteForDisposition(old.originalInvite,new Map([['golden-gateway',createPublicKey(old.pinnedGatewayKey)]]),createPublicKey(old.pinnedHostKey),createPublicKey(old.pinnedInstanceKey));
 expect(original.contractVersion).toBe('1.23.0');expect(original).toEqual(old.originalInvite);
 expect(verifyIntegrationPairingDisposition(old.disposition,old.originalInvite,createPublicKey(old.pinnedInstanceKey),v.verifyAt)).toEqual(old.disposition);
 expect(()=>verifyIntegrationPairingInviteForDisposition({...old.originalInvite,hostProof:'A'.repeat(86)},new Map([['golden-gateway',createPublicKey(old.pinnedGatewayKey)]]),createPublicKey(old.pinnedHostKey),createPublicKey(old.pinnedInstanceKey))).toThrow('AUTH_REVOKED');
});
it.each(v.negative as Array<{reason:string;value:unknown}>)('rejects $reason rather than treating it as approval or expanded work',({value})=>{
 expect(()=>verifyIntegrationPairingDisposition(value,p.invite,createPublicKey(p.pinnedInstanceKey),v.verifyAt)).toThrow();
});
it('rejects injected signer claims, wrong Native keys and premature/future expiry facts',()=>{
 expect(()=>signIntegrationPairingDisposition(p.invite,{...facts,connectionId:'PUBLIC-injected'}as unknown as IntegrationPairingFenceFacts,key)).toThrow('INVALID_REQUEST');
 expect(()=>signIntegrationPairingDisposition(p.invite,facts,generateKeyPairSync('ed25519').privateKey)).toThrow('TARGET_CHANGED');
 expect(()=>signIntegrationPairingDisposition(p.invite,{...facts,fencedAt:p.invite.expiresAt-1},key)).toThrow('AUTH_REVOKED');
 const future=signIntegrationPairingDisposition(p.invite,{...facts,fencedAt:v.verifyAt+10000},key);
 expect(()=>verifyIntegrationPairingDisposition(future,p.invite,createPublicKey(p.pinnedInstanceKey),v.verifyAt)).toThrow('AUTH_REVOKED');
 expect(()=>decodeIntegrationPairingDisposition({...v.current,status:'approved'})).toThrow('INVALID_REQUEST');
});
it('preserves opaque Native fence IDs and counts protocol Unicode characters',()=>{
 const fenceId='😀'.repeat(256),value=signIntegrationPairingDisposition(p.invite,{...facts,fenceId},key);
 expect(verifyIntegrationPairingDisposition(value,p.invite,createPublicKey(p.pinnedInstanceKey),v.verifyAt).fenceId).toBe(fenceId);
 expect(()=>signIntegrationPairingDisposition(p.invite,{...facts,fenceId:'😀'.repeat(257)},key)).toThrow('INVALID_REQUEST');
});
