import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import {assertPersonalIntegrationAuthSchema} from './personal-integration-auth-schema.js';

interface Fence {format:'anyvia.original.integration-auth-credential/1';credentialId:string;credentialRevision:number;credentialDigest:string;integrationEligible:boolean}
const object=(id:string)=>'integration-auth-credential:'+integrationDigest(id).slice(7);
function original(db:Database.Database,vault:PersonalVault,id:string){
  if(!db.inTransaction||!vault.usesDatabase(db))throw new HostError('AUTH_REVOKED');assertPersonalIntegrationAuthSchema(db);
  const row=db.prepare('SELECT object_id,revision,active FROM personal_auth_credentials WHERE id=?').get(id)as {object_id:string;revision:number;active:number}|undefined;
  const value=row?vault.readCaseObject<{id:string;active:boolean}>('unified',row.object_id):null;
  if(!row||!value||row.object_id!=='human-credential:'+id||value.revision!==row.revision||value.value.id!==id||value.value.active!==!!row.active)throw new HostError('RESTORE_QUARANTINED');
  return{row,value};
}
/** An antirollback companion to the ORIGINAL WebAuthn credential, not a new
 * authenticator or permission. Captured in the credential's same transaction.
 * A pre-Source9 credential is retained but never silently made eligible for a
 * new integration proof by merely using it for an older Human/Mandate action. */
export function captureIntegrationAuthCredential(db:Database.Database,vault:PersonalVault,id:string,expected:PersonalWriteBoundary,explicitEnrollment=false):void{
  const current=original(db,vault,id),key=object(id),old=vault.readServiceObject<Fence>('integration',key);
  if(old){vault.assertIntegrationMemoryMetadata(key,old.revision,old.value);if(old.value.format!=='anyvia.original.integration-auth-credential/1'||old.value.credentialId!==id||old.value.credentialRevision!==current.row.revision-1)throw new HostError('RESTORE_QUARANTINED');}
  const value:Fence={format:'anyvia.original.integration-auth-credential/1',credentialId:id,credentialRevision:current.row.revision,credentialDigest:integrationDigest(current.value),integrationEligible:!!current.row.active&&(explicitEnrollment||old?.value.integrationEligible===true)};
  vault.writeServiceObject('integration',key,(old?.revision??0)+1,value);vault.recordIntegrationMemoryMetadata(key,expected);
}
export function integrationAuthCredentialEligible(db:Database.Database,vault:PersonalVault,id:string):boolean{
  const current=original(db,vault,id),key=object(id),item=vault.readServiceObject<Fence>('integration',key),value=item?.value;
  if(!item)return false;
  if(!value||value.format!=='anyvia.original.integration-auth-credential/1'||value.credentialId!==id||value.credentialRevision!==current.row.revision||value.credentialDigest!==integrationDigest(current.value))throw new HostError('RESTORE_QUARANTINED');
  vault.assertIntegrationMemoryMetadata(key,item.revision,value);return value.integrationEligible&&current.row.active===1;
}
export function assertIntegrationAuthCredential(db:Database.Database,vault:PersonalVault,id:string):void{
  if(!integrationAuthCredentialEligible(db,vault,id))throw new HostError('AUTH_REVOKED');
}
