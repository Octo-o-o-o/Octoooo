import {createPublicKey} from 'node:crypto';
import type Database from 'better-sqlite3';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from '../sqlite/personal-vault.js';
import type {PersonalConnections} from '../sqlite/personal-connections.js';
import type {SaydoKeyCustody} from './key-custody.js';
import {PERSONAL_CONTEXT_PROTOCOL,PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST,personalContextPeerIdentitySchema,jcsDigest,jcsSerialize,type PersonalContextPeerIdentity} from './transport-contracts.js';
import {personalContextPublicKeyDigest} from './secure-channel.js';

export interface SaydoListenerDescriptor {
 protocol:string;schemaDigest:string;identity:PersonalContextPeerIdentity;saydoKeyDigest:string;anyviaKeyDigest:string;
 bootEpoch:string;endpoint:string;local:{pid:number;birth:string};peer:null;
}
interface Registration {version:1;connectionId:string;instanceId:string;connectionEpoch:number;expected:PersonalWriteBoundary;publicKey:string;descriptor:SaydoListenerDescriptor}
function exact(value:unknown,keys:string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join()!==keys.sort().join())throw Error('saydo_descriptor_fields');return value as Record<string,unknown>;
}
export function parseSaydoListenerDescriptor(input:unknown):SaydoListenerDescriptor{
 const d=exact(input,['protocol','schemaDigest','identity','saydoKeyDigest','anyviaKeyDigest','bootEpoch','endpoint','local','peer']);
 const local=exact(d.local,['pid','birth']),identity=personalContextPeerIdentitySchema.parse(d.identity);
 if(d.protocol!==PERSONAL_CONTEXT_PROTOCOL||d.schemaDigest!==PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST||d.peer!==null||
  !Number.isSafeInteger(local.pid)||(local.pid as number)<1||(local.pid as number)>4294967295||typeof local.birth!=='string'||!/^[a-z0-9:.-]{1,64}$/.test(local.birth)||
  typeof d.bootEpoch!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(d.bootEpoch)||typeof d.endpoint!=='string'||!/^\\\\\.\\pipe\\saydo-personal-context-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(d.endpoint)||
  typeof d.saydoKeyDigest!=='string'||!/^sha256:[a-f0-9]{64}$/.test(d.saydoKeyDigest)||typeof d.anyviaKeyDigest!=='string'||!/^sha256:[a-f0-9]{64}$/.test(d.anyviaKeyDigest))throw Error('saydo_descriptor_invalid');
 return structuredClone({...d,identity}) as unknown as SaydoListenerDescriptor;
}
/** Owner 明确选定的公钥和监听描述；保存配置不能宣称对端已连接或已获业务授权。 */
export class SaydoPeerRegistry {
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,private readonly connections:PersonalConnections,private readonly keys:SaydoKeyCustody){if(!vault.usesDatabase(db)||!connections.usesDatabase(db)||!keys.usesDatabase(db))throw Error('saydo_peer_database');}
 usesDatabase(db:Database.Database):boolean{return this.db===db&&this.vault.usesDatabase(db)&&this.connections.usesDatabase(db)&&this.keys.usesDatabase(db);}
 private object(id:string,instance:string){return 'saydo-peer:'+id+':'+instance;}
 private current(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary){
  this.vault.assertOwnerWriteBoundary(expected);if(this.vault.status().restoreQuarantined)throw Error('saydo_peer_restore_quarantined');
  const c=this.connections.get(spaceId,id);
  if(c.profileId!=='saydo-local-pipe'||c.provider!=='saydo-local-pipe'||c.revision!==revision||!['configured','authentication_required','verified_transport','available'].includes(c.state)||jcsSerialize(c.expected)!==jcsSerialize(expected))throw Error('saydo_peer_connection_changed');return c;
 }
 register(spaceId:string,id:string,revision:number,peerRevision:number,publicKey:string,descriptor:unknown,expected:PersonalWriteBoundary){
  const d=parseSaydoListenerDescriptor(descriptor);
  if(typeof publicKey!=='string'||publicKey.length>1024||!Number.isSafeInteger(peerRevision)||peerRevision<0)throw Error('saydo_peer_input');
  let key:ReturnType<typeof createPublicKey>;try{key=createPublicKey(publicKey);}catch{throw Error('saydo_peer_key_invalid');}
  if(key.asymmetricKeyType!=='ed25519'||personalContextPublicKeyDigest(key)!==d.saydoKeyDigest)throw Error('saydo_peer_key_mismatch');
  const canonical=key.export({type:'spki',format:'pem'}).toString();
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   const c=this.current(spaceId,id,revision,expected),local=this.keys.prepare(spaceId,id,revision,expected),object=this.object(id,c.instanceId),old=this.vault.readCaseObject<Registration>(spaceId,object);
   if(d.identity.nodeId!==expected.nodeId||d.identity.peerInstallationId!==local.installationId||d.anyviaKeyDigest!==local.publicKeyDigest)throw Error('saydo_peer_local_binding');
   if((old?.revision??0)!==peerRevision)throw Error('saydo_peer_revision');
   if(old&&(old.value.publicKey!==canonical||jcsSerialize(old.value.descriptor.identity)!==jcsSerialize(d.identity)))throw Error('saydo_peer_replacement_requires_new_instance');
   const record:Registration={version:1,connectionId:id,instanceId:c.instanceId,connectionEpoch:c.connectionEpoch,expected:structuredClone(expected),publicKey:canonical,descriptor:d};
   this.vault.writeCaseObject(spaceId,object,peerRevision+1,record);
   this.db.prepare('INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)').run('saydo.peer_registered',object,peerRevision+1,time);
   return {revision:peerRevision+1,descriptorDigest:jcsDigest(d),state:'configured' as const,taskCapability:'not_verified' as const};
  }).immediate());
 }
 read(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary){
  return this.vault.withObservedTime(()=>this.db.transaction(()=>{
   const c=this.current(spaceId,id,revision,expected),item=this.vault.readCaseObject<Registration>(spaceId,this.object(id,c.instanceId));
   if(!item)throw Error('saydo_peer_not_registered');const r=item.value;
   if(r.version!==1||r.connectionId!==id||r.instanceId!==c.instanceId||r.connectionEpoch!==c.connectionEpoch||jcsSerialize(r.expected)!==jcsSerialize(expected))throw Error('saydo_peer_binding_changed');
   const descriptor=parseSaydoListenerDescriptor(r.descriptor),local=this.keys.prepare(spaceId,id,revision,expected);
   if(descriptor.identity.nodeId!==expected.nodeId||descriptor.identity.peerInstallationId!==local.installationId||descriptor.anyviaKeyDigest!==local.publicKeyDigest||personalContextPublicKeyDigest(createPublicKey(r.publicKey))!==descriptor.saydoKeyDigest)throw Error('saydo_peer_binding_changed');
   return {revision:item.revision,descriptor,publicKey:r.publicKey,descriptorDigest:jcsDigest(descriptor)};
  }).immediate());
 }
}
