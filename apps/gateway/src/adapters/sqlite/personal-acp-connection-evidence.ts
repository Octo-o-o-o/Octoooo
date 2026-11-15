import {createHash} from 'node:crypto';
import type Database from 'better-sqlite3';
import type {ConnectionEvidence,PersonalConnection} from '../../modules/shared/connection-types.js';
import type {AcpInvocationRecord} from '../../modules/shared/acp-invocation-types.js';
import type {PersonalVault} from './personal-vault.js';
import {dispatchEffectDigest} from './personal-dispatch.js';
/** Read-only, bounded projection of saved receipts. Never exposes prompts, replies, native IDs or credentials. */
export function acpConnectionEvidence(db:Database.Database,vault:PersonalVault,c:PersonalConnection):ConnectionEvidence|null {
 if(!['generic-acp','antigravity-cli-acp','gemini-cli-acp','cursor-cli-acp','hermes-acp','grok-build-acp'].includes(c.provider)||vault.status().restoreQuarantined)return null;
 try{vault.assertOwnerWriteBoundary(c.expected);}catch{return null;}
 const rows=db.prepare("SELECT id,case_id,object_id FROM personal_acp_invocations WHERE space_id=? AND connection_id=? AND queued=1 AND quarantined=0 AND erased=0 ORDER BY rowid DESC LIMIT 100").all(c.spaceId,c.id) as Array<{id:string;case_id:string;object_id:string}>;
 for(const row of rows){
  const value=vault.readCaseObject<AcpInvocationRecord>(c.spaceId,row.object_id)?.value;
  if(!value||row.object_id!==`acp-invocation:${row.id}`||value.id!==row.id||value.caseId!==row.case_id||value.spaceId!==c.spaceId||value.binding.connectionId!==c.id||value.binding.connectionRevision!==c.revision||value.binding.connectionEpoch!==c.connectionEpoch||value.binding.hostId!==c.hostId||dispatchEffectDigest(value.expected)!==dispatchEffectDigest(c.expected)||value.state!=='queued'||value.consentDigest!==value.previewDigest||value.observation?.state!=='terminal'||value.observation.stopReason!=='end_turn'||!value.output?.text.trim()||value.output.truncated||createHash('sha256').update(value.output.text).digest('hex')!==value.output.sha256)continue;
  const source=vault.caseDispatchState(c.spaceId,value.caseId);
  if(!source||source.revision!==value.caseRevision||source.controlGeneration!==value.controlGeneration||source.hardConstraintsRevision!==value.hardConstraintsRevision||!['open','active','waiting'].includes(source.state)||source.hardConstraintsCount)continue;
  const audit=db.prepare("SELECT MAX(created_at) observedAt FROM personal_audit WHERE operation='acp.source_observed' AND object_id=?").get(value.id) as {observedAt:number|null};
  if(audit.observedAt===null)continue;
  return {operation:'acp_saved_roundtrip',state:'passed',observedAt:audit.observedAt,detail:'已保存完整原生回复与正常结束回执；这是历史往返证据，不表示当前仍已登录、后续请求获准或业务目标已验收'};
 }
 return null;
}
