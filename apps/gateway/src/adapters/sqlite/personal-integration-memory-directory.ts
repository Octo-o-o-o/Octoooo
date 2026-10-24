import {HostError} from '@anyvia/contracts/host';
import {decodeIntegrationCommand,decodeIntegrationReceipt,INTEGRATION_CONTRACT_VERSION,type IntegrationPayloads} from '@anyvia/contracts/integration';
import {integrationReceiptDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationCommands} from '../../modules/personal/application/integration-commands.js';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {OriginalIntegrationMemoryDirectory} from '../../modules/personal/ports/integration-memory.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';

/** Reads the exact original Personal saga and sole Execution receipt. No new
 * command/effect is submitted, and no caller may supply receiver metadata. */
export class PersonalIntegrationMemoryDirectory implements OriginalIntegrationMemoryDirectory {
  constructor(private readonly original:Pick<PersonalIntegrationIntents,'connectionMetadata'|'inspect'>,private readonly commands:Pick<IntegrationCommands,'operation'>){}
  connection(id:string){return this.original.connectionMetadata(id);}
  async recipients(actor:IntegrationActor,connectionId:string,operationId:string){
    actor=structuredClone(actor);
    const result=await this.commands.operation(actor,connectionId,operationId);
    if(!result)throw new HostError('DELIVERY_UNKNOWN');
    const receipt=decodeIntegrationReceipt(structuredClone(result)),record=this.original.inspect(actor,connectionId,operationId),connection=this.connection(connectionId);
    if(!record||record.command.contractVersion!==INTEGRATION_CONTRACT_VERSION||record.command.operation!=='memory.resolveRecipients'||receipt.operation!=='memory.resolveRecipients'||receipt.deliveryState!=='accepted'||receipt.executionState!=='succeeded'||receipt.result?.kind!=='memory_recipients')throw new HostError('AUTH_REVOKED');
    for(const field of ['connectionId','connectionEpoch','tenantId','actorId','operationId','payloadDigest','schemaDigest'] as const)if(receipt[field]!==record.command[field])throw new HostError('RECEIPT_CONFLICT');
    if(receipt.schemaDigest!==connection.manifest.schemaDigest||receipt.connectionEpoch!==connection.connectionEpoch||connection.tenantId!==actor.scope.tenant||connection.actorId!==actor.scope.actor||connection.deviceId!==actor.scope.device)throw new HostError('AUTH_REVOKED');
    const use=(decodeIntegrationCommand(record.command).payload as IntegrationPayloads['memory.resolveRecipients']).use;
    if(receipt.result.receivers.some(receiver=>!receiver.uses.includes(use))||new Set(receipt.result.receivers.map(receiver=>receiver.registeredRecipientId)).size!==receipt.result.receivers.length)throw new HostError('RECEIPT_CONFLICT');
    return{operationId,receiptDigest:integrationReceiptDigest(receipt),receivedAt:receipt.receivedAt,connection,receivers:structuredClone(receipt.result.receivers)};
  }
}
