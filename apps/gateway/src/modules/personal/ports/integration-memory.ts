import type {IntegrationMemoryReceiverRegistration} from '@anyvia/contracts/integration-memory-lifecycle';
import type {IntegrationMemoryAuthorityState} from '@anyvia/contracts/integration-memory-authority';
import type {IntegrationActor,IntegrationConnectionReference} from './integration.js';

/** Implemented by original commands/Execution receipt storage. The public API
 * accepts a receipt's operation ID, never caller receiver metadata or keys. */
export interface OriginalIntegrationMemoryDirectory {
  recipients(actor:IntegrationActor,connectionId:string,operationId:string):Promise<{
    operationId:string;receiptDigest:string;receivedAt:number;connection:IntegrationConnectionReference;
    receivers:IntegrationMemoryReceiverRegistration[];
  }>;
  /** Same original encrypted Personal connection and grant, not a second ACL. */
  connection(connectionId:string):IntegrationConnectionReference;
}

/** Native's current original policy is read from a completed scoped query.
 * A stored import receipt or caller-supplied registration is not freshness. */
export interface OriginalIntegrationMemoryAuthorityDirectory {
  authority(actor:IntegrationActor,connectionId:string,operationId:string):Promise<{
    operationId:string;receiptDigest:string;receivedAt:number;
    connection:IntegrationConnectionReference;state:IntegrationMemoryAuthorityState;
  }>;
}
