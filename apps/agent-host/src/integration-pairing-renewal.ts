import Database from 'better-sqlite3';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {HostError,closedObject} from '@anyvia/contracts/host';
import type {IntegrationPairingInvite,IntegrationPairingApproval} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {readHostFile} from './private-file.js';
import {readIntegrationJournalEntry} from './integration-journal.js';
import {HostSuccessorRenewalFence} from './integration-successor-renewal.js';

export interface RetainedApprovedPairing {path:string;invite:IntegrationPairingInvite;approval:IntegrationPairingApproval}
export interface HostRenewalParent {format:'anyvia.host.integration-renewal-parent/1';inviteId:string;approvalDigest:string;grantRef:string}
export function assertSameApprovedScope(parent:RetainedApprovedPairing,invite:IntegrationPairingInvite):void{
  for(const k of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','hostPublicKey','hostFingerprint','gatewayIssuers','authorityEpoch','octodeskInstanceId','instanceFingerprint','namespaceTarget']as const)if(integrationDigest(parent.invite[k]??null)!==integrationDigest(invite[k]??null))throw new HostError('TARGET_CHANGED');
  for(const k of ['operations','workspaces','namespaces','receivers','purposes']as const)if(integrationDigest(parent.approval[k])!==integrationDigest(invite[k]))throw new HostError('AUTH_REVOKED');
  if(invite.inviteId===parent.invite.inviteId||invite.grantRef===parent.approval.grantRef)throw new HostError('TARGET_CHANGED');
}
export function retainedRenewalHead(rows:RetainedApprovedPairing[]):RetainedApprovedPairing{
  const superseded=new Set<string>();
  for(const row of rows){
    const path=join(row.path,'renewal-parent.json');if(!existsSync(path))continue;
    const link=closedObject(JSON.parse(readHostFile(path).toString('utf8')),['format','inviteId','approvalDigest','grantRef']);
    const parent=rows.find(p=>p.invite.inviteId===link.inviteId);
    if(link.format!=='anyvia.host.integration-renewal-parent/1'||!parent||link.approvalDigest!==integrationDigest(parent.approval)||link.grantRef!==parent.approval.grantRef||superseded.has(parent.invite.inviteId)||row.approval.approvedAt<parent.approval.grantExpiresAt)throw new HostError('RESTORE_QUARANTINED');
    assertSameApprovedScope(parent,row.invite);superseded.add(parent.invite.inviteId);
    for(const k of ['operations','workspaces','namespaces','receivers','purposes']as const)if(integrationDigest(parent.approval[k])!==integrationDigest(row.approval[k]))throw new HostError('AUTH_REVOKED');
  }
  if(rows.filter(r=>!existsSync(join(r.path,'renewal-parent.json'))).length!==1)throw new HostError('RESTORE_QUARANTINED');
  const leaves=rows.filter(r=>!superseded.has(r.invite.inviteId));if(leaves.length!==1)throw new HostError('RESTORE_QUARANTINED');return leaves[0]!;
}
/** Read only the original Host journal. A new invitation may be signed only
 * after its original receipts were durably returned to Gateway and ACKed. */
export function assertHostConnectionClosed(home:string,connectionId:string,successor?:HostSuccessorRenewalFence):void{
  if(successor)HostSuccessorRenewalFence.assertAuthentic(successor);
  successor?.assertScope(home,connectionId);
  const path=join(home,'journal.sqlite');if(!existsSync(path))throw new HostError('DELIVERY_UNKNOWN');
  const key=Buffer.from(readHostFile(join(home,'integration-journal.key')).toString('utf8').trim(),'base64'),db=new Database(path,{readonly:true,fileMustExist:true});
  try{
    for(const row of db.prepare('SELECT effect_id FROM integration_inbox').all()as Array<{effect_id:string}>){
      const e=readIntegrationJournalEntry(db,key,row.effect_id);if(!e)throw new HostError('RESTORE_QUARANTINED');if(e.command.connectionId!==connectionId)continue;
      if(successor?.retains(e))continue;
      const r=e.receipt;if(e.phase!=='receipt'||!r||r.deliveryState==='unknown'||!r.operationUsage.billingFinal||r.operationUsage.costState!=='observed'||r.operationUsage.observedCostMicros===null||r.evidenceDigest===null||r.deliveryState!=='rejected'&&!['succeeded','failed','cancelled'].includes(r.executionState??'')&&(!/\.(get|list|health|probe|discovery|modelRoute)$/.test(r.operation)||r.resultDigest===null)||db.prepare('SELECT 1 FROM integration_receipts WHERE effect_id=? AND acknowledged=0').get(e.effectId))throw new HostError('DELIVERY_UNKNOWN');
    }
    successor?.assertScope(home,connectionId);
  }finally{db.close();key.fill(0);}
}
