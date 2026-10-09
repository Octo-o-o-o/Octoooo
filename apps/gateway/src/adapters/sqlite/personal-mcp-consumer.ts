import {PersonalRecipientReports,type RecipientReportInput} from "./personal-recipient-reports.js";
import type {CandidateProposalInput} from "./personal-candidate-permissions.js";
import type { PersonalDispatchBinding } from "@anyvia/contracts/types";
import { dispatchEffectDigest } from "./personal-dispatch.js";
import type Database from "better-sqlite3";
import type { McpAuthHandle, McpIdentityPort } from "../../modules/shared/mcp-identity.js";
import { ClientError } from "../../modules/shared/client-error.js";
import type { PersonalDataAccess } from "./personal-data-access.js";
import type { PersonalDispatch } from "./personal-dispatch.js";

declare const delivery: unique symbol;
export interface McpDeliveryTicket { readonly [delivery]: true }
interface Delivery {handle:McpAuthHandle;spaceId:string;contextId:string;binding:PersonalDispatchBinding;payloadDigest:string}

/** An authenticated recipient may take only the exact context already queued by its Owner. */
export class PersonalMcpConsumer {
  private readonly deliveries = new WeakMap<McpDeliveryTicket, Delivery>();
  constructor(
    private db: Database.Database,
    private identity: McpIdentityPort & { usesDatabase(db: Database.Database): boolean },
    private data: PersonalDataAccess,
    private dispatch: PersonalDispatch,
  ) {
    if (![identity, data, dispatch].every(service => service.usesDatabase(db))) throw new Error("MCP must use the authoritative data/dispatch database");
    data.attachCandidateIdentity(identity);
  }

  take(handle: McpAuthHandle, input: unknown): {payload:unknown;ticket:McpDeliveryTicket} {
    if (!input || typeof input !== "object" || Object.getPrototypeOf(input) !== Object.prototype ||
      Object.keys(input).sort().join(",") !== "contextId,spaceId") throw new ClientError("需要精确资料包与空间，不接受额外范围", 400);
    const {spaceId, contextId} = input as {spaceId: unknown; contextId: unknown};
    if (typeof spaceId !== "string" || typeof contextId !== "string") throw new ClientError("资料包标识无效", 400);
    // Observe the persisted clock BEFORE beginning this transaction. Admission and identity recheck share it.
    const consumed = this.identity.withAuthenticated(handle, () => this.dispatch.consumeQueuedAtomic(() => {
      const current = this.identity.assertCurrent(handle);
      return this.data.assertRecipientDelivery(spaceId, contextId, current.principal, current.expected);
    }));
    const ticket=Object.freeze({}) as McpDeliveryTicket;
    this.deliveries.set(ticket,{handle,spaceId,contextId,binding:structuredClone(consumed.binding),payloadDigest:dispatchEffectDigest(consumed.payload)});
    return {payload:consumed.payload,ticket};
  }

  /** Adapters call synchronously immediately before writing bytes; no await may follow this check. */
  beforeWrite(handle: McpAuthHandle, tickets: readonly McpDeliveryTicket[]): void {
    if (!Array.isArray(tickets)||tickets.length>32||new Set(tickets).size!==tickets.length) throw new ClientError("资料交付票据无效",409);
    try {
      this.identity.withAuthenticated(handle, () => this.db.transaction(() => {
        const current=this.identity.assertCurrent(handle);
        for(const ticket of tickets){
          const value=this.deliveries.get(ticket);
          if(!value||value.handle!==handle)throw new ClientError("资料交付票据无效或已使用",409);
          this.data.assertRecipientHandoff(value.spaceId,value.contextId,current.principal,current.expected,value.binding,value.payloadDigest);
        }
      }).immediate());
    } finally { this.discard(tickets); }
  }
  report(handle:McpAuthHandle,input:RecipientReportInput){return new PersonalRecipientReports(this.db,this.data.vaultForControlledTools(),this.identity,this.data).report(handle,input);}
  propose(handle:McpAuthHandle,input:CandidateProposalInput){return this.data.candidatePermissions().propose(handle,input);}
  discard(tickets: readonly McpDeliveryTicket[]): void { for(const ticket of tickets)this.deliveries.delete(ticket); }
}
