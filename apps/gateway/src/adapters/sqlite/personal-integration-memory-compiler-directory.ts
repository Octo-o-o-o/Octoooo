import {createPublicKey} from 'node:crypto';
import {HostError} from '@anyvia/contracts/host';
import {decodeIntegrationCommand,decodeIntegrationReceipt,INTEGRATION_CONTRACT_VERSION,type IntegrationPayloads} from '@anyvia/contracts/integration';
import {integrationDigest,integrationReceiptDigest} from '@anyvia/contracts/integration-digest';
import {verifyIntegrationMemoryCompilerState} from '@anyvia/contracts/integration-memory-compiler';
import type {OriginalIntegrationMemoryCompilerDirectory} from '../../modules/personal/ports/integration-memory-compiler.js';
import type {PersonalIntegrationIntents} from './personal-integration.js';
import type {IntegrationCommands} from '../../modules/personal/application/integration-commands.js';

/** An observation reader of ORIGINAL command/receipt storage. It does not
 * generate a nonce, approve a compiler or install a key from a request. The
 * Source's original challenge must already be in its persisted command. */
export class PersonalIntegrationMemoryCompilerDirectory implements OriginalIntegrationMemoryCompilerDirectory {
  constructor(private readonly original:Pick<PersonalIntegrationIntents,'connectionMetadata'|'inspect'>,private readonly commands:Pick<IntegrationCommands,'operation'>,private readonly now:()=>number=Date.now){}
  async compiler(...args:Parameters<OriginalIntegrationMemoryCompilerDirectory['compiler']>){
    const[actor,connectionId,operationId,expected,observation]=structuredClone(args),result=await this.commands.operation(actor,connectionId,operationId);
    if(!result)throw new HostError('DELIVERY_UNKNOWN');
    const receipt=decodeIntegrationReceipt(structuredClone(result)),record=this.original.inspect(actor,connectionId,operationId),connection=this.original.connectionMetadata(connectionId);
    if(!record?.effectId||record.command.contractVersion!==INTEGRATION_CONTRACT_VERSION||record.command.operation!=='memory.compilerGet'||receipt.operation!=='memory.compilerGet'||receipt.deliveryState!=='accepted'||receipt.executionState!=='succeeded'||receipt.result?.kind!=='memory_compiler')throw new HostError('AUTH_REVOKED');
    for(const field of ['connectionId','connectionEpoch','tenantId','actorId','operationId','payloadDigest','schemaDigest'] as const)if(receipt[field]!==record.command[field])throw new HostError('RECEIPT_CONFLICT');
    const command=decodeIntegrationCommand(record.command);if(command.operation!=='memory.compilerGet')throw new HostError('AUTH_REVOKED');
    const payload=command.payload as IntegrationPayloads['memory.compilerGet'];
    const snapshot=integrationDigest(connection),originalDigest=integrationDigest({command:record.command,effectId:record.effectId}),time=this.now();
    if(connection.state!=='active'||connection.connectionId!==connectionId||connection.tenantId!==actor.scope.tenant||connection.actorId!==actor.scope.actor||connection.deviceId!==actor.scope.device||command.deviceId!==connection.deviceId||command.hostId!==connection.hostId||command.octodeskInstanceId!==connection.instanceId||receipt.schemaDigest!==connection.manifest.schemaDigest||receipt.connectionEpoch!==connection.connectionEpoch||receipt.receivedAt>time+5000||receipt.receivedAt<time-30000||expected.instanceId!==connection.instanceId||expected.instanceFingerprint!==connection.manifest.instanceFingerprint||expected.connectionId!==connectionId||expected.connectionEpoch!==connection.connectionEpoch||payload.sourceAuthorityId!==expected.sourceAuthorityId||payload.compilerRegistrationId!==expected.compilerRegistrationId||payload.requestNonce!==expected.requestNonce)throw new HostError('AUTH_REVOKED');
    const state=verifyIntegrationMemoryCompilerState(receipt.result.compiler,expected,createPublicKey(connection.approval.publicKey),observation),stateDigest=integrationDigest(state),expiresAt=state.expiresAt;
    const assertCurrent=()=>{
      const current=this.original.inspect(actor,connectionId,operationId),time=this.now();
      if(integrationDigest(state)!==stateDigest||integrationDigest(this.original.connectionMetadata(connectionId))!==snapshot||!current||integrationDigest({command:current.command,effectId:current.effectId})!==originalDigest||time<observation.responseReceivedAt||time+5000>=expiresAt)throw new HostError('AUTH_REVOKED');
    };
    assertCurrent();return{operationId,receiptDigest:integrationReceiptDigest(receipt),receivedAt:receipt.receivedAt,connection:structuredClone(connection),state,assertCurrent};
  }
}
