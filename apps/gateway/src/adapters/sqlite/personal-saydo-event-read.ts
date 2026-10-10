import type Database from 'better-sqlite3';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalSaydoEventMapping as SaydoEventMapping,PersonalSaydoEventObservation as SaydoEventObservation} from '@anyvia/contracts/types';
import {eventEffectSchema} from '../saydo/event-contracts.js';
import {jcsDigest,jcsSerialize} from '../saydo/transport-contracts.js';
import {ClientError} from '../../modules/shared/client-error.js';
const equal=(a:unknown,b:unknown)=>jcsSerialize(a)===jcsSerialize(b);
function fail():never{throw new ClientError('事件历史原身份或回执损坏',409);}
/** Authenticated read projection only. Restoration never turns this proof into authority. */
export function readSaydoEventObservation(db:Database.Database,vault:PersonalVault,spaceId:string,id:string){
 const row=db.prepare('SELECT * FROM personal_saydo_event_receipts WHERE id=? AND space_id=?').get(id,spaceId) as {id:string;space_id:string;case_id:string;mapping_id:string;object_id:string;connection_instance:string;operation_id:string;effect_digest:string;source_sequence:number;receipt_digest:string;erased:number;quarantined:number}|undefined;
 if(!row||row.erased)fail();
 const index=db.prepare('SELECT * FROM personal_saydo_event_mappings WHERE id=? AND space_id=?').get(row.mapping_id,spaceId) as {object_id:string;revision:number;case_id:string;state:string;erased:number}|undefined;if(!index||index.erased||index.object_id!=='saydo-event-map:'+row.mapping_id)fail();
 const mapping=vault.readCaseObject<SaydoEventMapping>(spaceId,index.object_id),m=mapping?.value;
 if(!m||m.id!==row.mapping_id||m.spaceId!==spaceId||m.caseId!==row.case_id||index.case_id!==m.caseId||m.revision!==index.revision||mapping!.revision!==m.revision||m.state!==index.state)fail();
 if(row.object_id!=='case-revision:saydo-event:'+id)fail();const item=vault.readCaseObject<SaydoEventObservation>(spaceId,row.object_id),o=item?.value;
 if(!o||item!.revision!==1||o.id!==id||o.spaceId!==spaceId||o.caseId!==row.case_id||o.mappingId!==m.id||o.connectionId!==m.connectionId||o.instanceId!==row.connection_instance||o.instanceId!==m.instanceId||!equal(o.peerIdentity,m.peerIdentity)||o.source!=='saydo'||o.ownerVerified!==false||!Number.isSafeInteger(o.receivedAt)||o.receivedAt<0||o.receiptDigest!==row.receipt_digest)fail();
 const e=eventEffectSchema.parse(o.effect),p=e.payload;
 const fixed=(link:typeof e.link)=>{const {focusRevision,focusAuthorityEpoch,...rest}=link;void focusRevision;void focusAuthorityEpoch;return rest;};
 if(e.operationId!==row.operation_id||e.payloadDigest!==row.effect_digest||p.commitSequence!==row.source_sequence||p.mappingId!==m.sourceMappingId||p.mappingRevision!==m.sourceMappingRevision||p.streamEpoch!==m.streamEpoch||p.commitSequence<=m.initialSequence||!equal(e.boundary,m.boundary)||!equal(fixed(e.link),fixed(m.link))||e.expiresAt>m.expiresAt)fail();
 const digest=jcsDigest({domain:'anyvia-saydo-event-receipt/1',nodeId:m.expected.nodeId,peerIdentity:m.peerIdentity,mappingId:m.id,sourceMappingId:m.sourceMappingId,sourceMappingRevision:m.sourceMappingRevision,streamEpoch:m.streamEpoch,operationId:e.operationId,payloadDigest:e.payloadDigest,id});if(digest!==o.receiptDigest)fail();
 return {observation:o,quarantined:!!row.quarantined};
}
