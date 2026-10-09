import type {PersonalMandateDataPresentation} from "@anyvia/contracts/types";
import type { MandateActivationTarget } from "../../modules/shared/operation-authentication.js";
import type { CompiledMandateAction, MandateProposal, MandateBudget } from "./mandate-types.js";
export interface MandatePresentation {mandateId:string;revision:number;proposal:MandateProposal;hardConstraints:string[];effects:Array<{actionId:string;privacy:PersonalMandateDataPresentation|null;descriptor:CompiledMandateAction}>}
export interface MandateActivationPreview {target:MandateActivationTarget;presentation:MandatePresentation;state:"requires_operation_authentication"}
export interface MandateActivationApproval {challengeId:string;presentationDigest:string;proofRef:string}
export interface MandateBudgetSnapshot {spaceId:string;id:string;revision:number;budget:MandateBudget}
