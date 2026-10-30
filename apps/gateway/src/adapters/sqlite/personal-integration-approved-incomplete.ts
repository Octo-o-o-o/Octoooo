import {createPublicKey,type KeyObject} from 'node:crypto';
import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest,verifyIntegrationPairingApproval,verifyIntegrationPairingInvite} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationCapabilities} from '@anyvia/contracts/integration';
import {pendingIntegrationProfileApproval,type IntegrationPendingProfileApproval} from '../../modules/execution/domain/integration-pending-profile-approval.js';
import type {PersonalVault} from './personal-vault.js';
import type {IntegrationPairingSetup,ApprovedIncompletePredecessor} from './personal-integration-pairing-types.js';
import type {BoundedOwnerTestAudit} from './personal-bounded-owner-test.js';
import {readBoundedOwnerGoal} from './personal-bounded-owner-goal.js';
import type {BoundedOwnerTestReference} from '../../modules/shared/bounded-owner-test.js';

/** Restriction/provenance only. This cannot authorize C's old Source, grant,
 * completion or commands. D's permission is issued by a separate new Source. */
export function retainedApprovedIncomplete(db:Database.Database,vault:PersonalVault,anchor:IntegrationPairingSetup,parent:IntegrationPairingSetup,issuer:{kid:string;key:KeyObject},time:number,allowedGoalSource?:BoundedOwnerTestReference):ApprovedIncompletePredecessor{
  if(!db.inTransaction)throw new HostError('AUTH_REVOKED');
  const p=parent.completion,a=p?.file.approval,s=parent.scope,reference=s.boundedTestAuthorization;
  if(anchor.state!=='active'||anchor.scope.boundedTestAuthorization||parent.state!=='completing'||!p||!['probe_requested','approval_requested'].includes(p.phase)||!p.probe||p.retiredProbes?.length||!a||!reference||!parent.grantId||!parent.proposal||parent.renewalOf?.setupId!==anchor.id||a.grantExpiresAt>time||a.grantExpiresAt!==s.independentWorkExpiresAt||a.grantRef!==parent.grantId||a.approvedAt<(parent.proposalIssuedAt??Infinity)||p.fileDigest!==integrationDigest(p.file))throw new HostError('AUTH_REVOKED');
  let pendingProfileApproval:IntegrationPendingProfileApproval|undefined;
  if(p.phase==='approval_requested'){
    if(!p.approval||!p.manifest||p.probe.expiresAt>time)throw new HostError('AUTH_REVOKED');
    pendingProfileApproval=pendingIntegrationProfileApproval(p.approval);const m=decodeIntegrationCapabilities(p.manifest);
    if(pendingProfileApproval.digest!==integrationDigest({selection:parent.selection,manifest:m})||m.instanceId!==s.instanceId||m.instanceFingerprint!==s.instanceFingerprint||m.schemaDigest!==p.file.invite.schemaDigest||m.fixturesDigest!==p.file.invite.fixturesDigest||s.workspaces.some(w=>integrationDigest(m.workspaces.find(v=>v.id===w.id)??null)!==integrationDigest(w))||s.namespaces.some(n=>integrationDigest(m.namespaces.find(v=>v.namespaceId===n.namespaceId)??null)!==integrationDigest(n))||s.operations.some(op=>![...m.capabilities.observe,...m.capabilities.execute].includes(op)))throw new HostError('TARGET_CHANGED');
  }else if(p.approval||p.manifest)throw new HostError('AUTH_REVOKED');
  const approval=verifyIntegrationPairingApproval(a,p.file.invite,createPublicKey(s.instancePublicKey),s.independentWorkExpiresAt,a.approvedAt),invite=verifyIntegrationPairingInvite(p.file.invite,new Map([[issuer.kid,createPublicKey(issuer.key)]]),createPublicKey(s.hostPublicKey),approval.approvedAt);
  const {hostProof:_host,...signed}=invite;void _host;
  if(integrationDigest(signed)!==integrationDigest({...parent.proposal.body,gatewayProof:parent.proposal.gatewayProof}))throw new HostError('TARGET_CHANGED');
  for(const key of ['operations','workspaces','namespaces','receivers','purposes']as const)if(integrationDigest(approval[key])!==integrationDigest(s[key])||integrationDigest(approval[key])!==integrationDigest(anchor.completion!.file.approval[key]))throw new HostError('AUTH_REVOKED');
  for(const key of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','authorityEpoch']as const)if(invite[key]!==s[key])throw new HostError('TARGET_CHANGED');
  if(invite.inviteId!==parent.id||invite.octodeskInstanceId!==s.instanceId||invite.instanceFingerprint!==s.instanceFingerprint)throw new HostError('TARGET_CHANGED');
  const id='integration-owner-test:'+integrationDigest(reference.windowId).slice(7),stored=vault.readServiceObject<BoundedOwnerTestAudit>('integration',id),audit=stored?.value;
  if(!stored||!audit)throw new HostError('RESTORE_QUARANTINED');vault.assertIntegrationMemoryMetadata(id,stored.revision,audit);
  const goal=readBoundedOwnerGoal(db,vault,s.connectionId);
  if(audit.format!=='anyvia.original.bounded-owner-test/1'||audit.revision!==stored.revision||integrationDigest(audit.reference)!==integrationDigest(reference)||integrationDigest(audit.ownerBoundary)!==integrationDigest(parent.expected)||audit.realStrongAuthAt!==s.activatedStrongAuthAt||audit.anchorScopeDigest!==integrationDigest(anchor.scope)||audit.approvalDigest!==parent.renewalOf.approvalDigest||integrationDigest(audit.scopeGrant)!==integrationDigest({id:parent.grantId,scopeDigest:integrationDigest(s)})||audit.task||audit.events.length!==3||audit.events[0]?.kind!=='activated'||audit.events[1]?.kind!=='scope_granted'||audit.events[2]?.kind!=='closed'||audit.events.some(e=>!Number.isSafeInteger(e.at)||e.at>time)||audit.events[1].digest!==integrationDigest(audit.scopeGrant)||goal&&(!allowedGoalSource||integrationDigest(goal.reference)!==integrationDigest(allowedGoalSource)))throw new HostError('DELIVERY_UNKNOWN');
  return{setupId:parent.id,setupDigest:integrationDigest(parent),approvalDigest:integrationDigest(approval),closedAuditDigest:integrationDigest(audit),...(pendingProfileApproval?{pendingProfileApproval}:{})};
}
