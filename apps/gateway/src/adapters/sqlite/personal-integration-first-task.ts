import {closedObject,HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationPairingInput,IntegrationPairingSetup} from './personal-integration-pairing-types.js';

const observations=new Set(['connection.probe','connection.health','connection.discovery','connection.modelRoute','operation.get','task.get','task.list','task.history','usage.get']);
/** A new explicit Original authorization for a never-approved connection.
 * This is not Source16 same-scope recovery and does not edit its parent. */
export function assertFirstTaskParent(parent:IntegrationPairingSetup):void{
  if(parent.scope.connectionEpoch!=='1'||parent.state!=='proposed'||parent.completion||!parent.proposal||!parent.grantId||parent.input.workspaceId===null||parent.scope.workspaces.length!==1||parent.scope.namespaces.length||parent.input.namespaceIds.length||parent.input.receivers.length||parent.input.maxCostMicros!==0||parent.input.operations.some(op=>!observations.has(op)))throw new HostError('AUTH_REVOKED');
}
export function assertFirstTaskInput(parent:IntegrationPairingSetup,input:IntegrationPairingInput,time:number):void{
  assertFirstTaskParent(parent);
  closedObject(input,['operationId','hostId','manifest','instancePublicKey','confirmedInstanceFingerprint','workspaceId','namespaceIds','operations','receivers','purposes','grantExpiresAt','maxCalls','maxCostMicros']);
  if(['operations','namespaceIds','receivers','purposes'].some(key=>!Array.isArray(input[key as 'operations'])))throw new HostError('INVALID_REQUEST');
  for(const key of ['hostId','workspaceId','instancePublicKey','confirmedInstanceFingerprint','purposes']as const)if(integrationDigest(input[key])!==integrationDigest(parent.input[key]))throw new HostError('TARGET_CHANGED');
  const operations=[...parent.input.operations,'task.create','task.cancel'];
  if(integrationDigest(input.operations)!==integrationDigest(operations)||input.namespaceIds.length||integrationDigest(input.receivers)!==integrationDigest([parent.scope.workspaces[0]!.modelId]))throw new HostError('AUTH_REVOKED');
  if(input.maxCalls!==Math.min(parent.input.maxCalls,16)||!Number.isSafeInteger(input.maxCostMicros)||input.maxCostMicros<1||input.maxCostMicros>20000||input.grantExpiresAt>time+3600000)throw new HostError('AUTH_REVOKED');
}
