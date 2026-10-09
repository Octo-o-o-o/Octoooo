export type { PersonalMandateActionKind as MandateActionKind, PersonalMandateAction as MandateAction, PersonalMandateProposal as MandateProposal, PersonalMandateBinding as MandateBinding, PersonalMandateBudget as MandateBudget, PersonalMandate as Mandate } from "@anyvia/contracts/types";
import type { PersonalMandateActionKind as MandateActionKind } from "@anyvia/contracts/types";
/** Supplied by authenticated, pinned connector/compiler integration, never by HTTP request or model output. */
export interface CompiledMandateAction {effectPresentation?:{operation:string;target:string;recipient:string;parameters:Record<string,string|number|boolean|null>};dataContextId?:string;ref:string;caseId:string;spaceId:string;hostRevision:number;hostId:string;connectionId:string;sessionId:string;nativeRequestId:string|null;nativeSourceRef:string;kind:MandateActionKind;purpose:string;parameterDigest:string;recordIds:string[];processorReadGrantIds:string[];recipientDisclosureGrantIds:string[];effectSchemaDigest:string;expiresAt:number;communicationHostKey:string;compilerVersion:string;triggerRef:string;causalRootRef:string;workUnits:number}
export interface MandateExecutionVerifier {verify(ref:string):CompiledMandateAction}

export type { PersonalCommunicationHost as CommunicationHost } from "@anyvia/contracts/types";
import type { PersonalCommunicationHost as CommunicationHost } from "@anyvia/contracts/types";
export interface CommunicationHostRegistry {resolve(opaqueTarget:string):Exclude<CommunicationHost,"owner">}
