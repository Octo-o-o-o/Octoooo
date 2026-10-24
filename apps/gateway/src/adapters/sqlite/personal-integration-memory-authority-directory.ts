import {createPublicKey} from 'node:crypto';
import {HostError} from '@anyvia/contracts/host';
import {decodeIntegrationCommand,decodeIntegrationReceipt,INTEGRATION_CONTRACT_VERSION,type IntegrationPayloads} from '@anyvia/contracts/integration';
import {integrationReceiptDigest} from '@anyvia/contracts/integration-digest';
import {verifyIntegrationMemoryAuthorityState} from '@anyvia/contracts/integration-memory-authority';
import type {IntegrationCommands} from '../../modules/personal/application/integration-commands.js';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {OriginalIntegrationMemoryAuthorityDirectory} from '../../modules/personal/ports/integration-memory.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';

/** Metadata reader of the original Personal saga and sole Execution receipt.
 * It neither creates an effect nor approves a Source/recipient/data grant. */
export class PersonalIntegrationMemoryAuthorityDirectory implements OriginalIntegrationMemoryAuthorityDirectory {
  constructor(private readonly original:Pick<PersonalIntegrationIntents,'connectionMetadata'|'inspect'>,private readonly commands:Pick<IntegrationCommands,'operation'>,private readonly now:()=>number=Date.now){}
  async authority(actor:IntegrationActor,connectionId:string,operationId:string){
    actor=structuredClone(actor);
    const result=await this.commands.operation(actor,connectionId,operationId);
    if(!result)throw new HostError('DELIVERY_UNKNOWN');
    const receipt=decodeIntegrationReceipt(structuredClone(result)),record=this.original.inspect(actor,connectionId,operationId),connection=this.original.connectionMetadata(connectionId);
    if(!record||!record.effectId||record.command.contractVersion!==INTEGRATION_CONTRACT_VERSION||record.command.operation!=='memory.sourceAuthorityGet'||receipt.operation!=='memory.sourceAuthorityGet'||receipt.deliveryState!=='accepted'||receipt.executionState!=='succeeded'||receipt.result?.kind!=='memory_source_authority')throw new HostError('AUTH_REVOKED');
    for(const field of ['connectionId','connectionEpoch','tenantId','actorId','operationId','payloadDigest','schemaDigest']as const)if(receipt[field]!==record.command[field])throw new HostError('RECEIPT_CONFLICT');
    const time=this.now();
    if(connection.state!=='active'||connection.connectionId!==connectionId||receipt.schemaDigest!==connection.manifest.schemaDigest||receipt.connectionEpoch!==connection.connectionEpoch||connection.tenantId!==actor.scope.tenant||connection.actorId!==actor.scope.actor||connection.deviceId!==actor.scope.device||record.command.deviceId!==connection.deviceId||record.command.hostId!==connection.hostId||record.command.octodeskInstanceId!==connection.instanceId||receipt.receivedAt>time+1000||receipt.receivedAt<time-30000)throw new HostError('AUTH_REVOKED');
    const request=decodeIntegrationCommand(record.command).payload as IntegrationPayloads['memory.sourceAuthorityGet'];
    const state=verifyIntegrationMemoryAuthorityState(receipt.result,{instanceId:connection.instanceId,instanceFingerprint:connection.manifest.instanceFingerprint,connectionId,connectionEpoch:connection.connectionEpoch,sourceAuthorityId:request.sourceAuthorityId,registrationId:request.registrationId},createPublicKey(connection.approval.publicKey),time);
    return{operationId,receiptDigest:integrationReceiptDigest(receipt),receivedAt:receipt.receivedAt,connection:structuredClone(connection),state};
  }
}
