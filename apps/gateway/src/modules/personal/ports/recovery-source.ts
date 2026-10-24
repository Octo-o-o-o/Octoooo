/** Metadata about original Personal restrictions; never an independent grant. */
export interface PersonalRecoverySourceTarget {tenantId:string;installationId:string;authorityFingerprint:string}
export interface PersonalRecoverySourceRecord {id:string;value:unknown;confirmed:boolean}
export interface PreparedPersonalRecoverySource {guard:string;records:PersonalRecoverySourceRecord[]}
export interface PersonalRecoverySource {
  prepare(target:PersonalRecoverySourceTarget):PreparedPersonalRecoverySource;
  assertPrepared(id:string,value:unknown):void;
  confirm(id:string,value:unknown,receipt:{sequence:string;digest:string}):void;
  assertGuard(guard:string):void;
  assertRemote(records:Array<{id:string;value:unknown}>,complete:boolean):void;
}
