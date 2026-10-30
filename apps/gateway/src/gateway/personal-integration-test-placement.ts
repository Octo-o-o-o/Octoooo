import {canonicalHost,HostError} from '@anyvia/contracts/host';
import type {IntegrationActor} from '../modules/personal/ports/integration.js';
import type {IntegrationPairingSetup} from '../adapters/sqlite/personal-integration-pairing-types.js';
import type {IntegrationDirectoryTestAuthorization,IntegrationDirectoryTestOperation} from '../modules/execution/application/integration-host-directory.js';
import type {PersonalOwnerCommitFence} from './personal-execution-owner-database.js';

/** One exact internal directory step. It grants no general Directory access
 * and is installed only by the Original pairing composition. */
export function boundedTestDirectoryAuthorization(actor:IntegrationActor,fence:PersonalOwnerCommitFence,setup:IntegrationPairingSetup,operation:IntegrationDirectoryTestOperation,input:unknown):IntegrationDirectoryTestAuthorization|undefined{
  if(!actor.boundedTestAuthorization){if(fence.testAuthorization)throw new HostError('AUTH_REVOKED');return;}
  if(!fence.testAuthorization||!setup.renewalOf||setup.scope.boundedTestAuthorization?.authorizationDigest!==actor.boundedTestAuthorization.authorizationDigest)throw new HostError('AUTH_REVOKED');
  const identity=(value:IntegrationActor['scope'])=>canonicalHost({tenant:value.tenant,actor:value.actor,device:value.device??null,service:!!value.service,session:value.session??null,requestId:value.requestId});
  const expected=canonicalHost(input),scope=identity(actor.scope),nodeId=setup.host.hostId,at=actor.strongAuthAt;
  return{kind:'bounded_owner_test',assertCurrent:value=>{
    if(value.operation!==operation||value.nodeId!==nodeId||value.strongAuthAt!==at||identity(value.scope)!==scope||canonicalHost(value.input)!==expected)throw new HostError('AUTH_REVOKED');
    fence.testAuthorization!.assertCurrent();fence.assertCurrent();
  }};
}
