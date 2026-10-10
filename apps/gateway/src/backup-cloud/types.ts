export type BackupProvider='directory'|'google-drive'|'onedrive';
export interface BackupProfileBase {id:string;label:string;maxBytes:number;maxTotalBytes:number;retentionCount:number}
export interface BackupDirectoryProfile extends BackupProfileBase {provider:'directory';directory:string}
export interface BackupCloudProfile extends BackupProfileBase {
 provider:'google-drive'|'onedrive';credentialFile:string;
 oauth:{clientId:string;clientSecretFile?:string;redirectUri:string;tenant?:string};
}
export type BackupProfile=BackupDirectoryProfile|BackupCloudProfile;
export interface BackupConfiguration {root:string;profiles:BackupProfile[]}
export interface BackupObject {id:string;name:string;size:number}
export interface BackupManifest {schemaVersion:1;id:string;createdAt:number;dataSnapshotAt:number;restrictionSequence:number;restrictionObservedAt:number;object:BackupObject;sha256:string;bytes:number;cipher:'aes-256-gcm-scrypt-v1';scope:'encrypted-closed-snapshot'}
/** Upload URLs contain bearer authority; checkpoints are encrypted in the independent local secret store. */
export interface BackupUploadCheckpoint {sessionUrl?:string;uploadId?:string;offset:number;object?:BackupObject}
export interface BackupBackend {
 probe(signal:AbortSignal):Promise<{accountBinding:string;quotaRemaining:number|null}>;
 objects(signal:AbortSignal):Promise<BackupObject[]>;
 upload(name:string,path:string,size:number,checkpoint:BackupUploadCheckpoint,save:(value:BackupUploadCheckpoint)=>void,signal:AbortSignal):Promise<BackupObject>;
 read(object:BackupObject,offset:number,maxBytes:number,signal:AbortSignal):Promise<Buffer>;
 remove(object:BackupObject,signal:AbortSignal):Promise<void>;
}
export class BackupFailure extends Error {
 constructor(readonly kind:'configuration'|'authentication'|'network'|'quota'|'integrity'|'identity'|'cancelled'|'conflict'|'unsupported',message:string){super(message);this.name='BackupFailure';}
}
export const backupId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export const backupObjectName=(value:unknown):value is string=>typeof value==='string'&&/^anyvia-[a-f0-9-]{36}\.(avb|manifest\.json)$/.test(value)&&backupId(value.slice(7,43));
export const opaqueCloudId=(value:unknown):value is string=>typeof value==='string'&&/^[a-zA-Z0-9_!.-]{1,256}$/.test(value);
