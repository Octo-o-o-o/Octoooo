import {readFileSync} from 'node:fs';
import type {KeyObject} from 'node:crypto';
import type {IntegrationPairingInvite} from '../protocol/src/integration.js';
import {integrationDigest} from '../protocol/src/integration-digest.js';
import {signIntegrationPairingDisposition} from '../protocol/src/integration-pairing-disposition.js';

/** Public protocol vectors only: no actual Native fence, installation,
 * user confirmation, model invocation or granting/renewing of a scope. */
export function integrationPairingDispositionFixtures(invite:IntegrationPairingInvite,instanceKey:KeyObject){
 const old=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.23.0/golden.json',import.meta.url),'utf8')).pairing;
 const facts={fenceId:'PUBLIC/native/fence/😀',fenceRevision:'1',fencedAt:invite.expiresAt+1000,reason:'invite_expired' as const,nativeManifestDigest:integrationDigest('PUBLIC synthetic current Native directory')};
 const current=signIntegrationPairingDisposition(invite,facts,instanceKey);
 const previous=signIntegrationPairingDisposition(old.invite,{...facts,fenceId:'PUBLIC/native/N-1/fence',fencedAt:old.invite.expiresAt+1000},instanceKey);
 return{meaning:'PUBLIC_SYNTHETIC_NO_ORIGINAL_NATIVE_FENCE_OR_APPROVAL',current,previous:{originalInvite:old.invite,pinnedGatewayKey:old.pinnedGatewayKey,pinnedHostKey:old.pinnedHostKey,pinnedInstanceKey:old.pinnedInstanceKey,disposition:previous},verifyAt:Math.max(current.fencedAt,previous.fencedAt)+1000,negative:[
  {reason:'changed_connection',value:{...current,connectionId:'PUBLIC-different-connection'}},
  {reason:'extended_grant',value:{...current,maxGrantExpiresAt:current.maxGrantExpiresAt+1}},
  {reason:'different_invite',value:{...current,inviteDigest:integrationDigest('PUBLIC different invite')}},
  {reason:'premature_expiry',value:{...current,fencedAt:current.inviteExpiresAt-1}},
  {reason:'approval_masquerade',value:{...current,status:'approved'}},
  {reason:'extra_field',value:{...current,approvedAt:current.fencedAt}},
  {reason:'bad_signature',value:{...current,proof:'A'.repeat(86)}},
 ]};
}
