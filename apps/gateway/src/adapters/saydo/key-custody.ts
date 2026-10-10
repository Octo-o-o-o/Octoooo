import {createHash,createPrivateKey,createPublicKey,generateKeyPairSync,randomUUID,type KeyObject} from 'node:crypto';
import type Database from 'better-sqlite3';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from '../sqlite/personal-vault.js';
import type {PersonalConnections} from '../sqlite/personal-connections.js';
import type {PersonalConnection} from '../../modules/shared/connection-types.js';
import {protectLocal,unprotectLocal,localProtectionAvailable} from '../../windows-private-fs.js';
import {jcsDigest,jcsSerialize} from './transport-contracts.js';
import {personalContextPublicKeyDigest} from './secure-channel.js';
import {PersonalContextWindowsTransport,type PersonalContextWindowsTransportOptions} from './windows-transport.js';
import type {Win32PersonalPipe} from './windows-pipe.js';

interface Protection {available():boolean;protect(clear:Buffer,entropy:Buffer):Buffer;unprotect(ciphertext:Buffer,entropy:Buffer):Buffer}
const windowsProtection:Protection={available:localProtectionAvailable,protect:protectLocal,unprotect:unprotectLocal};
interface KeyBinding {installationId:string;nodeId:string;spaceId:string;connectionId:string;connectionEpoch:number;instanceId:string;connectionRevision:number;accountBindingId:string;hostId:string;expected:PersonalWriteBoundary}
interface KeyRecord {version:1;binding:KeyBinding;publicKey:string;publicKeyDigest:string;protectedPrivateKey:string}
export interface SaydoPublicIdentity {installationId:string;connectionId:string;connectionEpoch:number;instanceId:string;publicKey:string;publicKeyDigest:string}
/** 仅供受管 composition 使用；DPAPI 密文再次由 Vault AEAD 保存，绝不作为 Owner 响应返回。 */
export class SaydoKeyCustody {
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly connections:PersonalConnections,private readonly protection:Protection=windowsProtection){
  if(!vault.usesDatabase(db)||!connections.usesDatabase(db))throw Error('saydo_key_authority_database');
 }
 private connection(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary):PersonalConnection{
  this.vault.assertOwnerWriteBoundary(expected);
  if(this.vault.status().restoreQuarantined)throw Error('saydo_key_restore_quarantined');
  const c=this.connections.get(spaceId,id);
  if(c.profileId!=='saydo-local-pipe'||c.provider!=='saydo-local-pipe'||c.revision!==revision||c.nodeId!==expected.nodeId||!['configured','verified_transport','authentication_required','available'].includes(c.state))throw Error('saydo_key_connection_changed');
  if(jcsSerialize(c.expected)!==jcsSerialize(expected))throw Error('saydo_key_boundary_changed');
  return c;
 }
 private object(c:PersonalConnection){return 'saydo-key:'+c.id+':'+c.instanceId;}
 private entropy(binding:KeyBinding){return createHash('sha256').update(jcsSerialize({domain:'anyvia.saydo.private-key.v1',binding})).digest();}
 private installation(nodeId:string):string{
  const id='saydo-installation:'+nodeId,item=this.vault.readCaseObject<{version:1;id:string;nodeId:string}>('unified',id);
  if(item){const v=item.value;if(item.revision!==1||v.version!==1||v.nodeId!==nodeId||Object.keys(v).sort().join()!=='id,nodeId,version'||!/^[a-f0-9-]{36}$/.test(v.id))throw Error('saydo_installation_corrupt');return v.id;}
  if((this.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'saydo-key:%' AND envelope<>''").get() as {n:number}).n)throw Error('saydo_installation_marker_missing');
  const installationId=randomUUID();this.vault.writeCaseObject('unified',id,1,{version:1,id:installationId,nodeId});return installationId;
 }
 private read(c:PersonalConnection,expected:PersonalWriteBoundary):KeyRecord|null{
  const item=this.vault.readCaseObject<KeyRecord>(c.spaceId,this.object(c));if(!item)return null;
  const r=item.value,b=r.binding;
  if(item.revision!==1||r.version!==1||Object.keys(r).sort().join()!=='binding,protectedPrivateKey,publicKey,publicKeyDigest,version'||!b||
   Object.keys(b).sort().join()!=='accountBindingId,connectionEpoch,connectionId,connectionRevision,expected,hostId,installationId,instanceId,nodeId,spaceId'||
   b.connectionId!==c.id||b.instanceId!==c.instanceId||b.connectionEpoch!==c.connectionEpoch||(!Number.isSafeInteger(b.connectionRevision)||b.connectionRevision<1||b.connectionRevision>c.revision)||b.accountBindingId!==c.accountBindingId||b.hostId!==c.hostId||b.nodeId!==c.nodeId||b.spaceId!==c.spaceId||
   jcsSerialize(b.expected)!==jcsSerialize(expected)||typeof r.protectedPrivateKey!=='string'||r.protectedPrivateKey.length>16384||
   !/^[A-Za-z0-9+/]+={0,2}$/.test(r.protectedPrivateKey)||typeof r.publicKey!=='string'||r.publicKey.length>1024||
   personalContextPublicKeyDigest(createPublicKey(r.publicKey))!==r.publicKeyDigest)throw Error('saydo_key_record_changed');
  const installation=this.vault.readCaseObject<{version:1;id:string;nodeId:string}>('unified','saydo-installation:'+c.nodeId);
  if(!installation||installation.revision!==1||installation.value.version!==1||installation.value.id!==b.installationId||installation.value.nodeId!==c.nodeId)throw Error('saydo_key_installation_changed');
  return r;
 }
 private publicRecord(r:KeyRecord):SaydoPublicIdentity{return {installationId:r.binding.installationId,connectionId:r.binding.connectionId,connectionEpoch:r.binding.connectionEpoch,instanceId:r.binding.instanceId,publicKey:r.publicKey,publicKeyDigest:r.publicKeyDigest};}
 prepare(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary):SaydoPublicIdentity{
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   const c=this.connection(spaceId,id,revision,expected),old=this.read(c,expected);if(old)return this.publicRecord(old);
   if((this.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'saydo-key:%' AND envelope<>''").get() as {n:number}).n>=256)throw Error('saydo_key_retention_capacity');
   if(!this.protection.available())throw Error('saydo_key_protection_unavailable');
   const binding:KeyBinding={installationId:this.installation(c.nodeId),nodeId:c.nodeId,spaceId,connectionId:id,connectionEpoch:c.connectionEpoch,instanceId:c.instanceId,connectionRevision:revision,accountBindingId:c.accountBindingId,hostId:c.hostId,expected:structuredClone(expected)};
   const keys=generateKeyPairSync('ed25519'),der=keys.privateKey.export({format:'der',type:'pkcs8'});
   let protectedBytes:Buffer|undefined;
   try{
    protectedBytes=this.protection.protect(der,this.entropy(binding));
    this.connection(spaceId,id,revision,expected);
    const record:KeyRecord={version:1,binding,publicKey:keys.publicKey.export({format:'pem',type:'spki'}).toString(),publicKeyDigest:personalContextPublicKeyDigest(keys.publicKey),protectedPrivateKey:protectedBytes.toString('base64')};
    this.vault.writeCaseObject(spaceId,this.object(c),1,record);
    this.db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run('saydo.key_prepared',this.object(c),1,time);
    return this.publicRecord(record);
   }finally{der.fill(0);protectedBytes?.fill(0);}
  }).immediate());
 }
 usesDatabase(db:Database.Database):boolean{return this.db===db&&this.vault.usesDatabase(db)&&this.connections.usesDatabase(db);}
 /** 本人暂停/移除连接后显式擦除；不擦除对端密钥，也不把本地擦除解释为远程撤销确认。 */
 erase(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary):{erased:number;remoteRevocation:'not_confirmed'}{
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.vault.assertOwnerWriteBoundary(expected);const c=this.connections.get(spaceId,id);
   if(c.profileId!=='saydo-local-pipe'||c.provider!=='saydo-local-pipe'||c.revision!==revision||!['paused','removed'].includes(c.state))throw Error('saydo_key_erase_requires_paused_connection');
   const prefix='saydo-key:'+c.id+':';
   const rows=this.db.prepare("SELECT id FROM personal_objects WHERE space_id=? AND substr(id,1,?)=? AND envelope<>'' LIMIT 257").all(spaceId,prefix.length,prefix) as Array<{id:string}>;
   if(rows.length>256)throw Error('saydo_key_retention_capacity');
   for(const row of rows){const r=this.vault.readCaseObjectForErasure<KeyRecord>(spaceId,row.id)?.value;if(!r||r.version!==1||r.binding.connectionId!==id||r.binding.spaceId!==spaceId||row.id!==prefix+r.binding.instanceId)throw Error('saydo_key_erase_identity');this.vault.eraseCaseObjectResidual(spaceId,row.id);}
   this.db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run('saydo.keys_erased',id,revision,time);
   return {erased:rows.length,remoteRevocation:'not_confirmed' as const};
  }).immediate());
 }
 /** 受管连接唯一握手入口；即使最终权限复核失败，已建立的传输也必须完成清理。 */
 async establishSession(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary,pipe:Win32PersonalPipe,options:Omit<PersonalContextWindowsTransportOptions,'privateKey'|'assertCurrent'|'role'>):Promise<PersonalContextWindowsTransport>{
  let transport:PersonalContextWindowsTransport|undefined;
  try{
   return await this.withHandshakeKey(spaceId,id,revision,expected,async(key,identity,guard)=>{
    if(options.identity.peerInstallationId!==identity.installationId||options.identity.nodeId!==expected.nodeId)throw Error('saydo_session_local_identity');
    transport=await PersonalContextWindowsTransport.establish(pipe,{...options,role:'anyvia',privateKey:key,assertCurrent:guard});
    return transport;
   });
  }catch(error){
   try{if(transport)await transport.close();else await pipe.close();}
   catch(cleanup){throw new AggregateError([error,cleanup],'saydo_session_failed_cleanup',{cause:cleanup});}
   throw error;
  }
 }
 /** 回调仅限短期内部握手；生产调用使用 establishSession，禁止长期保存 KeyObject。 */
 async withHandshakeKey<T>(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary,handshake:(key:KeyObject,identity:SaydoPublicIdentity,assertCurrent:()=>void)=>Promise<T>):Promise<T>{
  const frozen=structuredClone(expected);
  const first=this.vault.withObservedTime(()=>this.db.transaction(()=>{const c=this.connection(spaceId,id,revision,frozen),r=this.read(c,frozen);if(!r)throw Error('saydo_key_not_prepared');return r;}).immediate());
  const originalDigest=jcsDigest(first);
  const assertCurrent=()=>this.vault.withObservedTime(()=>this.db.transaction(()=>{const c=this.connection(spaceId,id,revision,frozen),r=this.read(c,frozen);if(!r||jcsDigest(r)!==originalDigest)throw Error('saydo_key_scope_changed');}).immediate());
  let der:Buffer|undefined;
  try{
   assertCurrent();der=this.protection.unprotect(Buffer.from(first.protectedPrivateKey,'base64'),this.entropy(first.binding));assertCurrent();
   const key=createPrivateKey({key:der,format:'der',type:'pkcs8'});if(key.asymmetricKeyType!=='ed25519'||personalContextPublicKeyDigest(createPublicKey(key))!==first.publicKeyDigest)throw Error('saydo_key_pair_mismatch');
   der.fill(0);der=undefined;
   const result=await handshake(key,this.publicRecord(first),assertCurrent);assertCurrent();return result;
  }finally{der?.fill(0);}
 }
}
