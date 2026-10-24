import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';

const prefix='integration-memory-identity:';
interface LinkSnapshot {revision:number;value:unknown}
interface IdentityFence {format:'anyvia.personal.integration-identity-fence/1';revision:number;linkRevision:number;linkDigest:string}
function objectId(linkId:string){if(!/^integration-owner-link:[a-f0-9]{64}$/.test(linkId))throw new HostError('AUTH_REVOKED');return prefix+linkId.slice('integration-owner-link:'.length);}
/** An immutable Recovery watermark for the ORIGINAL encrypted link. This
 * companion contains no independent permission and cannot replace that link.
 * Its own revision starts at one, including an explicit strong re-link of a
 * pre-Source8 link whose original revision must be retained unchanged. */
export function captureOriginalIdentityFence(vault:PersonalVault,linkId:string,link:LinkSnapshot,expected:PersonalWriteBoundary):void {
  const id=objectId(linkId),old=vault.readServiceObject<IdentityFence>('integration',id);
  if(old)vault.assertIntegrationMemoryMetadata(id,old.revision,old.value);
  const revision=(old?.revision??0)+1,value:IdentityFence={format:'anyvia.personal.integration-identity-fence/1',revision,linkRevision:link.revision,linkDigest:integrationDigest(link)};
  vault.writeServiceObject('integration',id,revision,value);vault.recordIntegrationMemoryMetadata(id,expected);
}
export function assertOriginalIdentityFence(vault:PersonalVault,linkId:string,link:LinkSnapshot):void {
  const id=objectId(linkId),item=vault.readServiceObject<IdentityFence>('integration',id),value=item?.value;
  if(!item||value?.format!=='anyvia.personal.integration-identity-fence/1'||value.revision!==item.revision||value.linkRevision!==link.revision||value.linkDigest!==integrationDigest(link))throw new HostError('AUTH_REVOKED');
  vault.assertIntegrationMemoryMetadata(id,item.revision,value);
}
