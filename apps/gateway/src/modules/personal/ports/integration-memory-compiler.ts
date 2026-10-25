import type {IntegrationMemoryCompilerExpected,IntegrationMemoryCompilerState} from '@anyvia/contracts/integration-memory-compiler';
import type {IntegrationMemorySourceStatusObservation} from '@anyvia/contracts/integration-memory-source';
import type {IntegrationActor,IntegrationConnectionReference} from './integration.js';

/** Current Original Native metadata reached through the same Personal saga
 * and unique Execution effect. expected/observation come from Source-owned
 * original policy and its durable challenge, never an incoming projection. */
export interface OriginalIntegrationMemoryCompilerDirectory {
  compiler(actor:IntegrationActor,connectionId:string,operationId:string,expected:IntegrationMemoryCompilerExpected,observation:IntegrationMemorySourceStatusObservation):Promise<{
    operationId:string;receiptDigest:string;receivedAt:number;connection:IntegrationConnectionReference;state:IntegrationMemoryCompilerState;
    assertCurrent():void;
  }>;
}
