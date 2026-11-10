import type Database from 'better-sqlite3';
import {HostError,closedObject} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {IntegrationDraft} from '../../modules/personal/ports/integration.js';
import {BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET,type BoundedOwnerTestReference} from '../../modules/shared/bounded-owner-test.js';
import type {OriginalBoundedOwnerGoalVault,PersonalBoundedOwnerGoalFence} from '../../modules/personal/ports/bounded-owner-goal.js';
import type {PersonalIntegrationScope} from '../../modules/shared/personal-integration-scope.js';
import {assertSuccessorGoalFence,readBoundedOwnerSuccessor} from './personal-bounded-owner-successor.js';

interface GoalDefinition {format:'anyvia.original.bounded-test-definition/1';connectionId:string;validationCampaignId:string;goalDigest:string;bindingsDigest:string;firstApprovalDigest:string;declaredAt:number}
export interface BoundedOwnerGoalClaim {format:'anyvia.original.bounded-test-goal/2';connectionId:string;goalDigest:string;reference:BoundedOwnerTestReference|null;operationId:string;inputDigest:string;claimedAt:number}
const definitionId=(connection:string)=>'integration-owner-test-definition:'+integrationDigest(connection).slice(7);
const goalId=(digest:string)=>'integration-owner-test-goal:'+digest.slice(7);
export const boundedOwnerGoalDigest=(connectionId:string,campaignId:string)=>integrationDigest([connectionId,campaignId,BOUNDED_OWNER_TEST_TEXT,BOUNDED_OWNER_TEST_BUDGET]);
function read<T>(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,id:string):T|null{
  const stored=vault.readServiceObject<T>('integration',id);
  if(!stored){if(db.prepare('SELECT 1 FROM personal_recovery_metadata_events WHERE object_id=?').get(id))throw new HostError('RESTORE_QUARANTINED');return null;}
  vault.assertIntegrationMemoryMetadata(id,stored.revision,stored.value);if(stored.revision!==1)throw new HostError('RESTORE_QUARANTINED');return stored.value;
}
function definition(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,connectionId:string):GoalDefinition|null{
  const value=read<GoalDefinition>(db,vault,definitionId(connectionId));
  if(!value){
    // Pre-definition/unknown legacy claims cannot prove a different goal.
    for(const row of db.prepare("SELECT id FROM personal_objects WHERE id GLOB 'integration-owner-test-goal:*'").all()as Array<{id:string}>){const claim=read<BoundedOwnerGoalClaim>(db,vault,row.id);if(!claim||claim.format!=='anyvia.original.bounded-test-goal/2'||claim.connectionId===connectionId)throw new HostError('RESTORE_QUARANTINED');}
    return null;
  }
  closedObject(value,['format','connectionId','validationCampaignId','goalDigest','bindingsDigest','firstApprovalDigest','declaredAt']);
  if(value.format!=='anyvia.original.bounded-test-definition/1'||value.connectionId!==connectionId||typeof value.validationCampaignId!=='string'||!value.validationCampaignId||value.goalDigest!==boundedOwnerGoalDigest(connectionId,value.validationCampaignId)||!/^sha256:[a-f0-9]{64}$/.test(value.bindingsDigest)||!/^sha256:[a-f0-9]{64}$/.test(value.firstApprovalDigest)||!Number.isSafeInteger(value.declaredAt))throw new HostError('RESTORE_QUARANTINED');return value;
}
/** Immutable negative goal declaration, not a permission. Its campaign is
 * retained in Original even when the temporary window/configuration is gone. */
export function declareBoundedOwnerGoal(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,input:{connectionId:string;validationCampaignId:string;bindingsDigest:string;approvalDigest:string},expected:PersonalWriteBoundary,time:number):void{
  if(!db.inTransaction)throw new HostError('AUTH_REVOKED');vault.assertOwnerWriteBoundary(expected);const old=definition(db,vault,input.connectionId);
  if(old){if(old.validationCampaignId!==input.validationCampaignId||old.bindingsDigest!==input.bindingsDigest)throw new HostError('TARGET_CHANGED');return;}
  const value:GoalDefinition={format:'anyvia.original.bounded-test-definition/1',connectionId:input.connectionId,validationCampaignId:input.validationCampaignId,goalDigest:boundedOwnerGoalDigest(input.connectionId,input.validationCampaignId),bindingsDigest:input.bindingsDigest,firstApprovalDigest:input.approvalDigest,declaredAt:time},id=definitionId(input.connectionId);
  vault.writeServiceObject('integration',id,1,value);vault.recordIntegrationMemoryMetadata(id,expected);
}
export function readBoundedOwnerGoal(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,connectionId:string):BoundedOwnerGoalClaim|null{
  const d=definition(db,vault,connectionId);if(!d)return null;const value=read<BoundedOwnerGoalClaim>(db,vault,goalId(d.goalDigest));if(!value)return null;
  closedObject(value,['format','connectionId','goalDigest','reference','operationId','inputDigest','claimedAt']);
  if(value.format!=='anyvia.original.bounded-test-goal/2'||value.connectionId!==connectionId||value.goalDigest!==d.goalDigest||typeof value.operationId!=='string'||!value.operationId||!/^sha256:[a-f0-9]{64}$/.test(value.inputDigest)||!Number.isSafeInteger(value.claimedAt))throw new HostError('RESTORE_QUARANTINED');return value;
}
/** Only this exact text/budget goal is restricted. Other ordinary tasks do
 * not consume this claim and retain their ordinary authentication gates. */
export function boundedOwnerGoalDraft(value:unknown):IntegrationDraft|null{
  if(!value||typeof value!=='object')return null;const c=value as IntegrationDraft,p=c.payload as {input?:{text?:unknown};budget?:unknown}|null;
  if(c.operation!=='task.create'||p?.input?.text!==BOUNDED_OWNER_TEST_TEXT||integrationDigest(p.budget??null)!==integrationDigest(BOUNDED_OWNER_TEST_BUDGET))return null;
  return{operationId:c.operationId,connectionId:c.connectionId,workspaceId:c.workspaceId,operation:c.operation,objectId:c.objectId,expectedRevision:c.expectedRevision,payload:c.payload,deadline:c.deadline};
}
export function claimBoundedOwnerGoal(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,context:{connectionId:string;expected:PersonalWriteBoundary;reference:BoundedOwnerTestReference|null},input:unknown,time:number):BoundedOwnerGoalClaim|null{
  if(!db.inTransaction)throw new HostError('AUTH_REVOKED');const draft=boundedOwnerGoalDraft(input);if(!draft)return null;const d=definition(db,vault,context.connectionId);if(!d)return null;
  if(draft.connectionId!==context.connectionId)throw new HostError('TARGET_CHANGED');const old=readBoundedOwnerGoal(db,vault,context.connectionId),inputDigest=integrationDigest(draft);
  if(old){if(old.operationId!==draft.operationId||old.inputDigest!==inputDigest||context.reference&&integrationDigest(old.reference)!==integrationDigest(context.reference))throw new HostError('IDEMPOTENCY_CONFLICT');return old;}
  vault.assertOwnerWriteBoundary(context.expected);const value:BoundedOwnerGoalClaim={format:'anyvia.original.bounded-test-goal/2',connectionId:context.connectionId,goalDigest:d.goalDigest,reference:structuredClone(context.reference),operationId:draft.operationId,inputDigest,claimedAt:time},id=goalId(d.goalDigest);
  vault.writeServiceObject('integration',id,1,value);vault.recordIntegrationMemoryMetadata(id,context.expected);return value;
}
export function assertBoundedOwnerGoal(db:Database.Database,vault:OriginalBoundedOwnerGoalVault,connectionId:string,input:unknown):void{
  const draft=boundedOwnerGoalDraft(input);if(!draft||!definition(db,vault,connectionId))return;
  const claim=readBoundedOwnerGoal(db,vault,connectionId);if(!claim||draft.connectionId!==connectionId||claim.operationId!==draft.operationId||claim.inputDigest!==integrationDigest(draft))throw new HostError('IDEMPOTENCY_CONFLICT');
}
/** Always installed with Original integration intents, including default-off
 * ordinary/manual runtimes. This port only restricts a declared single goal. */
export class OriginalBoundedOwnerGoals implements PersonalBoundedOwnerGoalFence {
  constructor(private readonly db:Database.Database,private readonly vault:OriginalBoundedOwnerGoalVault){if(!vault.usesDatabase(db))throw new HostError('TENANT_MISMATCH');}
  usesDatabase(value:unknown){return value===this.db;}
  claim(scope:PersonalIntegrationScope,input:unknown,time:number){if(boundedOwnerGoalDraft(input)&&assertSuccessorGoalFence(this.db,this.vault,scope,input))return;claimBoundedOwnerGoal(this.db,this.vault,{connectionId:scope.connectionId,expected:scope.expected,reference:scope.boundedTestAuthorization??null},input,time);}
  assert(scope:PersonalIntegrationScope,input:unknown){if(boundedOwnerGoalDraft(input)&&assertSuccessorGoalFence(this.db,this.vault,scope,input))return;assertBoundedOwnerGoal(this.db,this.vault,scope.connectionId,input);}
  reservationRequired(scope:PersonalIntegrationScope,input:unknown){return !!boundedOwnerGoalDraft(input)&&!!readBoundedOwnerSuccessor(this.db,this.vault,scope.connectionId)&&assertSuccessorGoalFence(this.db,this.vault,scope,input);}
}
