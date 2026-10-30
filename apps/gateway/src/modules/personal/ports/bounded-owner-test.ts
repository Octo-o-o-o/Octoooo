import type {IntegrationActor,IntegrationDraft} from './integration.js';
import type {PersonalIntegrationScope} from '../../shared/personal-integration-scope.js';
import type {BoundedOwnerTestReference} from '../../shared/bounded-owner-test.js';
import type {IntegrationPairingApproval,IntegrationPairingInvite} from '@anyvia/contracts/integration';

export interface BoundedOwnerTestActivation {
  actor:IntegrationActor;anchorScope:PersonalIntegrationScope;approval:IntegrationPairingApproval;predecessorInvite:IntegrationPairingInvite;
  originalLinkDigest:string;ownerAuthenticationFingerprint:string;assertOriginalCurrent():void;
}

/** An explicitly installed private-process authority. Absence always means
 * deny for persisted test provenance; normal human authentication is separate. */
export interface BoundedOwnerTestAuthority {
  readonly reference:BoundedOwnerTestReference;
  usesDatabase(value:unknown):boolean;
  activate(input:BoundedOwnerTestActivation):void;
  assertActor(actor:IntegrationActor):void;
  assertScope(scope:PersonalIntegrationScope,limits?:{maxCalls:number;maxCostMicros:number}):void;
  recordScopeGrant(grant:{id:string;integrationScope?:PersonalIntegrationScope;maxCalls:number;maxCostMicros:number}):void;
  claimTask(actor:IntegrationActor,draft:IntegrationDraft):void;
  assertTaskClaim(scope:PersonalIntegrationScope,command?:unknown):void;
  close(reason:string):void;
}
