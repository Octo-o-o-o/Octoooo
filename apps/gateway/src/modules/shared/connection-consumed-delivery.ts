import type {PersonalDispatchBinding} from '@anyvia/contracts/types';
declare const consumedConnectionDelivery:unique symbol;
export type ConsumedConnectionDelivery=Readonly<{[consumedConnectionDelivery]:true}>;
interface Value {id:string;host:{hostId:string;connectionId:string};binding:PersonalDispatchBinding}
const capabilities=new WeakMap<ConsumedConnectionDelivery,Readonly<Value>>();
/** Internal handoff only, issued immediately after sole Dispatch consumption.
 * This capability is not independently authoritative: the final writer must
 * revalidate these exact values against Dispatch.withConsumedDelivery. */
export function capturedConnectionDelivery(value:Value):ConsumedConnectionDelivery{
 const capability=Object.freeze({}) as ConsumedConnectionDelivery;
 capabilities.set(capability,Object.freeze(structuredClone(value)));return capability;
}
export function claimConnectionDelivery(capability:ConsumedConnectionDelivery):Value{
 const value=capabilities.get(capability);if(!value)throw Error('Missing or already claimed connection delivery');
 capabilities.delete(capability);return structuredClone(value);
}
