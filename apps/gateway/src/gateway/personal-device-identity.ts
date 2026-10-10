import type {Store} from '../store.js';
import type {QueryAuthorization} from '../authorization.js';
import type {PersonalDeviceIdentityPort} from '../modules/shared/personal-device-types.js';
import {ClientError} from '../modules/shared/client-error.js';
/** Gateway composition supplies its existing Store and QueryAuthorization. No bearer or JSON identity snapshots. */
export class PersonalDeviceIdentity implements PersonalDeviceIdentityPort {
 constructor(private store:Store,private authorization:QueryAuthorization){}
 usesDatabase(db:unknown){return db===this.store.database;}
 current(id:string){const device=this.store.getDevice(id);if(!device||device.revoked_at!==null||!this.authorization.active(id)||this.authorization.suspended(id)||device.presentation_cap==='silent'||!device.scopes.includes('activity:view'))throw new ClientError('设备尚未授权或已暂停',403);const current=this.authorization.description(id);return {fingerprint:this.authorization.fingerprint(id),bindingId:current.binding_id,generation:current.generation,formFactor:device.form_factor};}
}
