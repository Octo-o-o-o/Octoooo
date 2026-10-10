import type {Win32PersonalPipe} from '../apps/gateway/src/adapters/saydo/windows-pipe.js';
import type {PersonalContextPeerIdentity} from '../apps/gateway/src/adapters/saydo/transport-contracts.js';
const it=baseIt.runIf(process.platform==='win32');
import Database from 'better-sqlite3';
import {randomUUID,randomBytes,generateKeyPairSync,sign,verify,createPublicKey} from 'node:crypto';
import {SaydoPeerRegistry,parseSaydoListenerDescriptor} from '../apps/gateway/src/adapters/saydo/peer-registry.js';
import {PERSONAL_CONTEXT_PROTOCOL,PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST} from '../apps/gateway/src/adapters/saydo/transport-contracts.js';
import {personalContextPublicKeyDigest} from '../apps/gateway/src/adapters/saydo/secure-channel.js';
import {it as baseIt,expect,vi} from 'vitest';
import {PersonalContextWindowsTransport} from '../apps/gateway/src/adapters/saydo/windows-transport.js';
import {personalSaydoHttp} from '../apps/gateway/src/gateway/personal-saydo-http.js';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalConnections} from '../apps/gateway/src/adapters/sqlite/personal-connections.js';
import {migratePersonalConnections} from '../apps/gateway/src/adapters/sqlite/personal-connections-schema.js';
import {SaydoKeyCustody} from '../apps/gateway/src/adapters/saydo/key-custody.js';
import {protectLocal,unprotectLocal} from '../apps/gateway/src/windows-private-fs.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Store} from '../apps/gateway/src/store.js';
import {writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {createBackup,prepareRestore,verifyBackup} from '../apps/gateway/src/backup.js';
import {PersonalKeyRotationJournal} from '../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js';
const password='public isolated Anyvia key custody';
function removeFixture(root:string){const actual=resolve(root);if(!actual.startsWith(resolve(tmpdir())+'\\')||!actual.includes('anyvia-saydo-custody-'))throw Error('owned cleanup path mismatch');rmSync(actual,{recursive:true,force:true});}
async function fixture(protection?:ConstructorParameters<typeof SaydoKeyCustody>[3],database?:Database.Database){
 const db=database??new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize(password);db.transaction(()=>migratePersonalConnections(db)).immediate();
 const connections=new PersonalConnections(db,vault,{profile:id=>({id,provider:'saydo-local-pipe',hostId:'local-windows',mode:'local_personal',experimental:true,binaryVersion:'test-only',binarySHA256:null,schemaDigest:'test-only'}),diagnose:async()=>{throw Error('not connected');},stop:async()=>{}});
 const boundary=()=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
 const expected=boundary(),connection=connections.create({clientId:randomUUID(),spaceId:'unified',profileId:'saydo-local-pipe',label:'public test'},expected),custody=new SaydoKeyCustody(db,vault,connections,protection);
 return {db,vault,connections,connection,custody,expected,boundary,close(){connections.dispose();vault.dispose();if(!database)db.close();}};
}
it('UPGRADE.T08.806 actual DPAPI and Vault key signing never exposes private material in public identity',async()=>{
 const f=await fixture();try{const c=f.connection,p=f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);expect(Object.keys(p).sort()).toEqual(['connectionEpoch','connectionId','installationId','instanceId','publicKey','publicKeyDigest']);
 expect(f.custody.prepare(c.spaceId,c.id,c.revision,f.expected)).toEqual(p);
 await f.custody.withHandshakeKey(c.spaceId,c.id,c.revision,f.expected,async(key,identity,guard)=>{guard();const msg=Buffer.from('public handshake test');expect(verify(null,msg,createPublicKey(identity.publicKey),sign(null,msg,key))).toBe(true);});
 expect(JSON.stringify(f.db.prepare('SELECT * FROM personal_objects').all())).not.toContain('PRIVATE KEY');expect(f.connections.get(c.spaceId,c.id).state).toBe('configured');
 }finally{f.close();}
});
it('UPGRADE.T08.807 pause during protected load rejects before handing a key to handshake',async()=>{
 let revoke=()=>{};const f=await fixture({available:()=>true,protect:protectLocal,unprotect:(a,b)=>{const clear=unprotectLocal(a,b);revoke();return clear;}});
 try{const c=f.connection;f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);revoke=()=>{f.connections.change(c.spaceId,c.id,c.revision,'pause',f.expected);};let called=false;
 await expect(f.custody.withHandshakeKey(c.spaceId,c.id,c.revision,f.expected,async()=>{called=true;})).rejects.toThrow();expect(called).toBe(false);
 }finally{f.close();}
});
it('UPGRADE.T08.808 active signing guard rejects lock and cannot rebound to fresh unlock watermarks',async()=>{
 const f=await fixture();try{const c=f.connection;f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);let guard:()=>void=()=>{};
 await expect(f.custody.withHandshakeKey(c.spaceId,c.id,c.revision,f.expected,async(_k,_i,g)=>{guard=g;f.vault.lock();g();})).rejects.toThrow();expect(()=>guard()).toThrow();await new Promise(resolve=>setTimeout(resolve,1100));await f.vault.unlock(password);
 expect(()=>f.custody.prepare(c.spaceId,c.id,c.revision,f.boundary())).toThrow();
 }finally{f.close();}
});
it('UPGRADE.T08.809 protected write failure rolls back key, installation and audit without plaintext fallback',async()=>{
 const f=await fixture({available:()=>true,protect:()=>{throw Error('real boundary fault');},unprotect:unprotectLocal});try{const c=f.connection;
 expect(()=>f.custody.prepare(c.spaceId,c.id,c.revision,f.expected)).toThrow('real boundary fault');expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'saydo-%'").get()).toEqual({n:0});expect(f.db.prepare("SELECT count(*) n FROM personal_audit WHERE operation='saydo.key_prepared'").get()).toEqual({n:0});
 }finally{f.close();}
});
it('UPGRADE.T08.810 readd uses new instance and key while preserving old encrypted history',async()=>{
 const f=await fixture();try{const c=f.connection,p=f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);const paused=f.connections.change(c.spaceId,c.id,c.revision,'pause',f.expected),next=f.connections.change(c.spaceId,c.id,paused.revision,'readd',f.expected),q=f.custody.prepare(next.spaceId,next.id,next.revision,f.expected);
 expect(q.publicKeyDigest).not.toBe(p.publicKeyDigest);expect(q.instanceId).not.toBe(p.instanceId);expect(q.installationId).toBe(p.installationId);await expect(f.custody.withHandshakeKey(c.spaceId,c.id,c.revision,f.expected,async()=>{})).rejects.toThrow();
 }finally{f.close();}
});
it('UPGRADE.T08.811 altered DPAPI ciphertext cannot yield a valid handshake key',async()=>{
 const f=await fixture({available:()=>true,protect:(a,b)=>{const v=protectLocal(a,b);const index=Math.floor(v.length/2);v[index]=v[index]!^1;return v;},unprotect:unprotectLocal});try{const c=f.connection;f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);let called=false;await expect(f.custody.withHandshakeKey(c.spaceId,c.id,c.revision,f.expected,async()=>{called=true;})).rejects.toThrow();expect(called).toBe(false);
 }finally{f.close();}
});
it('UPGRADE.T08.812 explicit paused erasure removes retained ciphertext but cannot claim remote revocation',async()=>{
 const f=await fixture();try{const c=f.connection;f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);expect(()=>f.custody.erase(c.spaceId,c.id,c.revision,f.expected)).toThrow();const paused=f.connections.change(c.spaceId,c.id,c.revision,'pause',f.expected);expect(f.custody.erase(c.spaceId,c.id,paused.revision,f.expected)).toEqual({erased:1,remoteRevocation:'not_confirmed'});expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'saydo-key:%' AND envelope<>''").get()).toEqual({n:0});expect(f.custody.erase(c.spaceId,c.id,paused.revision,f.expected).erased).toBe(0);
 }finally{f.close();}
});
it('UPGRADE.T08.813 missing installation marker cannot issue a second installation beside retained keys',async()=>{
 const f=await fixture();try{const c=f.connection;f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);f.db.prepare("DELETE FROM personal_objects WHERE id=?").run('saydo-installation:'+c.nodeId);const other=f.connections.create({clientId:randomUUID(),spaceId:'unified',profileId:'saydo-local-pipe',label:'other public test'},f.expected);
 await expect(f.custody.withHandshakeKey(c.spaceId,c.id,c.revision,f.expected,async()=>{})).rejects.toThrow('installation');expect(()=>f.custody.prepare(other.spaceId,other.id,other.revision,f.expected)).toThrow('installation');
 }finally{f.close();}
});
it('UPGRADE.T08.814 actual backup restore quarantines original protected key and installation',async()=>{
 const root=mkdtempSync(join(tmpdir(),'anyvia-saydo-custody-')),dbPath=join(root,'state.sqlite'),store=new Store(dbPath),f=await fixture(undefined,store.database);
 writePrivateFileExclusive(join(root,'.env'),'\n');writePrivateFileExclusive(join(root,'events.jsonl'),'');
 try{const c=f.connection,p=f.custody.prepare(c.spaceId,c.id,c.revision,f.expected),backup=await createBackup({DOTENV_CONFIG_PATH:join(root,'.env'),OCTO_DB_PATH:dbPath,OCTO_EVENT_LOG:join(root,'events.jsonl'),OCTO_BACKUP_DIR:join(root,'backups')},process.cwd());expect(verifyBackup(backup.backup).status).toBe('verified');const destination=join(root,'restored');expect(prepareRestore(backup.backup,destination).status).toBe('prepared');
  const restored=new Store(join(destination,'octoooo.sqlite')),vault=new PersonalVault(restored.database),connections=new PersonalConnections(restored.database,vault,{profile:()=>{throw Error('no new profiles');},diagnose:async()=>{throw Error('no account');},stop:async()=>{}}),custody=new SaydoKeyCustody(restored.database,vault,connections);
  try{await vault.unlock(password);expect(vault.status().restoreQuarantined).toBe(true);const s=vault.status(),fresh={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};expect(()=>custody.prepare(c.spaceId,c.id,c.revision,fresh)).toThrow();await expect(custody.withHandshakeKey(c.spaceId,c.id,c.revision,f.expected,async()=>{})).rejects.toThrow();expect(f.custody.prepare(c.spaceId,c.id,c.revision,f.expected)).toEqual(p);
  }finally{connections.dispose();vault.dispose();restored.close();}
 }finally{f.close();store.close();removeFixture(root);}
});
it('UPGRADE.T08.815 root key rotation preserves encrypted history without reauthorizing the old signing scope',async()=>{
 const f=await fixture();try{const c=f.connection;f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);const id='saydo-key:'+c.id+':'+c.instanceId,before=f.vault.readCaseObject(c.spaceId,id),journal=new PersonalKeyRotationJournal(f.db,f.vault),next='public replacement anyvia custody phrase';let p=await journal.prepare({expected:f.boundary(),currentPhrase:password,newPhrase:next,confirmedNewPhrase:next});while(!p.readyToActivate)p=await journal.advance(p.jobId,p.revision,next,f.boundary(),'.');p=await journal.activate(p.jobId,p.revision,next,f.boundary());while(!p.readyToFinish)p=await journal.advance(p.jobId,p.revision,next,f.boundary(),'.');await journal.finish(p.jobId,p.revision,next,f.boundary());await new Promise(resolve=>setTimeout(resolve,1100));await f.vault.unlock(next);expect(f.vault.readCaseObject(c.spaceId,id)).toEqual(before);await expect(f.custody.withHandshakeKey(c.spaceId,c.id,c.revision,f.expected,async()=>{})).rejects.toThrow();expect(()=>f.custody.prepare(c.spaceId,c.id,c.revision,f.boundary())).toThrow();
 }finally{f.close();}
});

it('UPGRADE.T08.818 late handshake revocation closes established transport before rejecting',async()=>{
 const f=await fixture();const c=f.connection,p=f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);let closes=0;
 const transport={close:async()=>{closes++;}},pipe={close:async()=>{throw Error('wrong cleanup branch');}};
 const stub=vi.spyOn(PersonalContextWindowsTransport,'establish').mockImplementation(async()=>{f.connections.change(c.spaceId,c.id,c.revision,'pause',f.expected);return transport as unknown as PersonalContextWindowsTransport;});
 try{await expect(f.custody.establishSession(c.spaceId,c.id,c.revision,f.expected,pipe as unknown as Win32PersonalPipe,{identity:{peerInstallationId:p.installationId,nodeId:f.expected.nodeId} as PersonalContextPeerIdentity,bootEpoch:'x',peerKey:createPublicKey(p.publicKey)})).rejects.toThrow('saydo_key_connection_changed');expect(closes).toBe(1);}finally{stub.mockRestore();f.close();}
});
it('UPGRADE.T08.819 failed handshake reports actual cleanup failure together with authority rejection',async()=>{
 const f=await fixture();const c=f.connection,p=f.custody.prepare(c.spaceId,c.id,c.revision,f.expected);let closes=0;
 const pipe={close:async()=>{closes++;throw Error('injected owned cleanup failure');}};
 try{f.connections.change(c.spaceId,c.id,c.revision,'pause',f.expected);await expect(f.custody.establishSession(c.spaceId,c.id,c.revision,f.expected,pipe as unknown as Win32PersonalPipe,{identity:{} as PersonalContextPeerIdentity,bootEpoch:'x',peerKey:createPublicKey(p.publicKey)})).rejects.toMatchObject({message:'saydo_session_failed_cleanup',errors:[expect.any(Error),expect.objectContaining({message:'injected owned cleanup failure'})]});expect(closes).toBe(1);}finally{f.close();}
});

function listener(f:Awaited<ReturnType<typeof fixture>>){const c=f.connection,local=f.custody.prepare(c.spaceId,c.id,c.revision,f.expected),peer=generateKeyPairSync('ed25519');return {publicKey:peer.publicKey.export({type:'spki',format:'pem'}).toString(),descriptor:{protocol:PERSONAL_CONTEXT_PROTOCOL,schemaDigest:PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST,identity:{installationId:randomUUID(),nodeId:f.expected.nodeId,connectionId:randomUUID(),connectionEpoch:3,peerInstallationId:local.installationId,registrationId:randomUUID(),registrationRevision:2},saydoKeyDigest:personalContextPublicKeyDigest(peer.publicKey),anyviaKeyDigest:local.publicKeyDigest,bootEpoch:randomBytes(32).toString('base64url'),endpoint:'\\\\.\\pipe\\saydo-personal-context-'+randomUUID(),local:{pid:process.pid,birth:'public-test-only'},peer:null}};}
it('UPGRADE.T08.820 Owner descriptor stores distinct wire and local identity without claiming connected',async()=>{const f=await fixture();try{const c=f.connection,input=listener(f),registry=new SaydoPeerRegistry(f.db,f.vault,f.connections,f.custody);expect(input.descriptor.identity.connectionId).not.toBe(c.id);expect(registry.register(c.spaceId,c.id,c.revision,0,input.publicKey,input.descriptor,f.expected)).toMatchObject({revision:1,state:'configured',taskCapability:'not_verified'});expect(registry.read(c.spaceId,c.id,c.revision,f.expected).descriptor).toEqual(input.descriptor);expect(f.connections.get(c.spaceId,c.id).state).toBe('configured');expect(JSON.stringify(f.db.prepare('SELECT * FROM personal_objects').all())).not.toContain(input.descriptor.endpoint);}finally{f.close();}});
it('UPGRADE.T08.821 descriptor replacement cannot silently swap registered identity or bypass CAS',async()=>{const f=await fixture();try{const c=f.connection,input=listener(f),registry=new SaydoPeerRegistry(f.db,f.vault,f.connections,f.custody);registry.register(c.spaceId,c.id,c.revision,0,input.publicKey,input.descriptor,f.expected);expect(()=>registry.register(c.spaceId,c.id,c.revision,0,input.publicKey,input.descriptor,f.expected)).toThrow('saydo_peer_revision');expect(()=>registry.register(c.spaceId,c.id,c.revision,1,input.publicKey,{...input.descriptor,identity:{...input.descriptor.identity,connectionEpoch:4}},f.expected)).toThrow('saydo_peer_replacement_requires_new_instance');const next={...input.descriptor,bootEpoch:randomBytes(32).toString('base64url'),endpoint:'\\\\.\\pipe\\saydo-personal-context-'+randomUUID()};expect(registry.register(c.spaceId,c.id,c.revision,1,input.publicKey,next,f.expected).revision).toBe(2);f.connections.change(c.spaceId,c.id,c.revision,'pause',f.expected);expect(()=>registry.read(c.spaceId,c.id,c.revision,f.expected)).toThrow();}finally{f.close();}});
it('UPGRADE.T08.822 descriptor rejects foreign namespace, extra fields and mismatched local key transactionally',async()=>{const f=await fixture();try{const c=f.connection,input=listener(f),registry=new SaydoPeerRegistry(f.db,f.vault,f.connections,f.custody);for(const change of [{endpoint:'\\\\.\\pipe\\other'},{extra:true},{peer:{pid:1,birth:'x'}},{local:{pid:0,birth:'x'}}])expect(()=>parseSaydoListenerDescriptor({...input.descriptor,...change})).toThrow();expect(()=>registry.register(c.spaceId,c.id,c.revision,0,input.publicKey,{...input.descriptor,anyviaKeyDigest:'sha256:'+'a'.repeat(64)},f.expected)).toThrow('saydo_peer_local_binding');expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'saydo-peer:%'").get()).toEqual({n:0});}finally{f.close();}});

it('UPGRADE.T08.823 Owner body await rechecks authentication before any key creation',async()=>{const f=await fixture();try{let authorized=true,replies=0;const c=f.connection,peers=new SaydoPeerRegistry(f.db,f.vault,f.connections,f.custody);await expect(personalSaydoHttp('POST',new URL('http://localhost/v3/owner/personal/connections/saydo'),{keys:f.custody,peers,owner(){if(!authorized)throw Error('owner revoked');},async readJson(){authorized=false;return{action:'prepare',spaceId:c.spaceId,id:c.id,revision:c.revision,expected:f.expected};},reply(){replies++;}})).rejects.toThrow('owner revoked');expect(replies).toBe(0);expect(f.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'saydo-key:%'").get()).toEqual({n:0});}finally{f.close();}});
it('UPGRADE.T08.824 Owner register and public state use actual encrypted peer service without private material',async()=>{const f=await fixture();try{const c=f.connection,input=listener(f),peers=new SaydoPeerRegistry(f.db,f.vault,f.connections,f.custody);let body:unknown={action:'register',spaceId:c.spaceId,id:c.id,revision:c.revision,expected:f.expected,peerRevision:0,...input},reply:{status:number;value:Record<string,unknown>}={status:0,value:{}};const context={keys:f.custody,peers,owner(){},async readJson(){return body;},reply(status:number,value:unknown){reply={status,value:value as Record<string,unknown>};}};await personalSaydoHttp('POST',new URL('http://localhost/v3/owner/personal/connections/saydo'),context);expect(reply).toMatchObject({status:200,value:{state:'configured',taskCapability:'not_verified'}});body={action:'state',spaceId:c.spaceId,id:c.id,revision:c.revision,expected:f.expected};await personalSaydoHttp('POST',new URL('http://localhost/v3/owner/personal/connections/saydo'),context);expect(reply.value.publicKeyDigest).toBe(input.descriptor.saydoKeyDigest);expect(JSON.stringify(reply)).not.toContain('PRIVATE KEY');expect(reply.value.descriptor).toBeUndefined();}finally{f.close();}});

it('UPGRADE.T08.825 peer registry refuses a custody service from another actual SQLite database',async()=>{const a=await fixture(),b=await fixture();try{expect(()=>new SaydoPeerRegistry(a.db,a.vault,a.connections,b.custody)).toThrow('saydo_peer_database');expect(a.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'saydo-%'").get()).toEqual({n:0});expect(b.db.prepare("SELECT count(*) n FROM personal_objects WHERE id LIKE 'saydo-%'").get()).toEqual({n:0});}finally{a.close();b.close();}});
