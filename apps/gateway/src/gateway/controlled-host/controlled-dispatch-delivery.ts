import type { PersonalDispatchBinding } from '@anyvia/contracts/types';
import { type PersonalDispatch, dispatchEffectDigest, type DispatchHost } from '../../adapters/sqlite/personal-dispatch.js';
import {connectionTrialPrompt} from '../../adapters/sqlite/connection-trial-types.js';

export interface ControlledHostScope {
  readonly hostId: string;
  readonly instanceEpoch: string;
  readonly binarySHA256: string;
  readonly schemaDigest: string;
  readonly workspace: 'public_empty_read_only';
  readonly network: 'codex_https_scoped';
}
declare const controlledTicket: unique symbol;
export type ControlledDeliveryTicket = Readonly<{ [controlledTicket]: true }>;
interface Entry {
  id: string;
  host: DispatchHost;
  binding: PersonalDispatchBinding;
  scope: Readonly<ControlledHostScope>;
  guard: () => void;
  signal: AbortSignal;
  claimed: boolean;
  closed: boolean;
  effect:Readonly<{modelId:string;prompt:typeof connectionTrialPrompt}>;
}

/** Ephemeral adapter boundary, not an authorization or budget ledger.
 * Creation requires an already consumed sole Dispatch permit. Final outward
 * application bytes must be queued synchronously inside write(), in this Node
 * process. A Python/remote affirmative response is not a substitute for write().
 */
export class ControlledDispatchDelivery {
  private readonly entries = new WeakMap<ControlledDeliveryTicket, Entry>();
  private readonly issued = new Set<string>();
  constructor(private readonly dispatch: PersonalDispatch) {}

  bindConsumed(input: { id: string; host: DispatchHost; binding: PersonalDispatchBinding;
    payload: unknown; scope: ControlledHostScope; guard: () => void; signal: AbortSignal }): ControlledDeliveryTicket {
    if (this.issued.has(input.id) || this.issued.size >= 4096) throw new Error('Controlled delivery already bound or runtime capacity reached');
    const payload=input.payload as Record<string,unknown>|null;
    if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).sort().join(',')!=='costMicrounits,costUnit,currencyAmount,maxRequests,modelId,operation,outputLimit,prompt'||payload.operation!=='codex_isolated_trial_v1'||payload.prompt!==connectionTrialPrompt||typeof payload.modelId!=='string'||!payload.modelId||payload.modelId.length>200||payload.maxRequests!==1||payload.outputLimit!==null||payload.currencyAmount!==null||payload.costUnit!=='subscription-request'||payload.costMicrounits!==1000000)throw Error('Controlled host requires the exact public one-request trial effect; Human continuation is not authorized');
    if (input.scope.workspace !== 'public_empty_read_only' || input.scope.network !== 'codex_https_scoped' ||
      input.scope.hostId !== input.host.hostId || input.scope.instanceEpoch !== input.host.connectionId ||
      !/^[a-f0-9]{64}$/.test(input.scope.binarySHA256) || !/^[a-f0-9]{64}$/.test(input.scope.schemaDigest) ||
      dispatchEffectDigest(input.payload) !== input.binding.parameterDigest) throw new Error('Controlled host effect identity mismatch');
    this.dispatch.withConsumedDelivery(input.id, input.host, input.binding, () => {
      if (input.signal.aborted) throw new Error('Controlled delivery cancelled');
      input.guard();
    });
    const ticket = Object.freeze({}) as ControlledDeliveryTicket;
    this.issued.add(input.id);
    this.entries.set(ticket, { id: input.id, host: structuredClone(input.host), binding: structuredClone(input.binding),
      scope: Object.freeze(structuredClone(input.scope)), guard: input.guard, signal: input.signal, claimed: false, closed: false,effect:Object.freeze({modelId:payload.modelId,prompt:connectionTrialPrompt}) });
    return ticket;
  }

  private entry(ticket: ControlledDeliveryTicket, scope: ControlledHostScope): Entry {
    const value = this.entries.get(ticket);
    if (!value || value.closed || value.signal.aborted || dispatchEffectDigest(value.scope) !== dispatchEffectDigest(scope)) {
      throw new Error('Controlled delivery ticket stale or foreign');
    }
    return value;
  }
  trialEffect(ticket:ControlledDeliveryTicket,scope:ControlledHostScope){
    const value=this.entry(ticket,scope);if(value.claimed)throw Error('Trial request already released');
    this.dispatch.withConsumedDelivery(value.id,value.host,value.binding,()=>{this.entry(ticket,scope);value.guard();});
    return {...value.effect};
  }

  write(ticket: ControlledDeliveryTicket, scope: ControlledHostScope, send: () => void): void {
    const value = this.entry(ticket, scope);
    if (value.claimed) throw new Error('Controlled inference request already released');
    this.dispatch.withConsumedDelivery(value.id, value.host, value.binding, () => {
      this.entry(ticket, scope);
      value.guard();
      // Retain this claim even if send throws or the SQLite transaction fails.
      // The existing unknown reservation can only be settled by native evidence.
      value.claimed = true;
      const result: unknown = send();
      if (result && typeof (result as { then?: unknown }).then === 'function') throw new Error('Controlled delivery must be synchronous');
    });
  }

  checkStream(ticket: ControlledDeliveryTicket, scope: ControlledHostScope): void {
    this.withStream(ticket,scope,()=>{});
  }

  withStream(ticket: ControlledDeliveryTicket, scope: ControlledHostScope, write:()=>void): void {
    const value = this.entry(ticket, scope);
    if (!value.claimed) throw new Error('Controlled response precedes delivery');
    this.dispatch.withConsumedDelivery(value.id, value.host, value.binding, () => { this.entry(ticket, scope); value.guard();const result:unknown=write();if(result&&typeof (result as {then?:unknown}).then==='function')throw new Error('Controlled stream write must be synchronous'); });
  }

  close(ticket: ControlledDeliveryTicket): void {
    const value = this.entries.get(ticket);
    if (value) value.closed = true;
    // No refund, re-admission, deletion, or change to a newer instance.
  }
}
