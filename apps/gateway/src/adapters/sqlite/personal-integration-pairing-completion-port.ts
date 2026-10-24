import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {IntegrationPairingSetup} from './personal-integration-pairing-types.js';
import type {PairingDirectoryEvidence,PairingProbeIntent,PairingApprovalIntent} from './personal-integration-pairing-completion-types.js';

/** Every mutation has a persisted Original intent first. Evidence is read
 * from the actual directory; an HTTP ACK is never completion evidence. */
export interface IntegrationPairingCompletionPlacement {
  inspect(actor:IntegrationActor,setup:IntegrationPairingSetup):Promise<PairingDirectoryEvidence>;
  beginProbe(actor:IntegrationActor,setup:IntegrationPairingSetup,intent:PairingProbeIntent):Promise<void>;
  approve(actor:IntegrationActor,setup:IntegrationPairingSetup,intent:PairingApprovalIntent):Promise<void>;
  activate(actor:IntegrationActor,setup:IntegrationPairingSetup):Promise<void>;
  assertCurrent(actor:IntegrationActor,setup:IntegrationPairingSetup,active:boolean):PairingDirectoryEvidence;
}
