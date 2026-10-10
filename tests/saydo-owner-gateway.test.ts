import {validOwnerHttpContract} from "../protocol/src/owner-contracts.js";
const test=baseTest.runIf(process.platform==='win32');
import {test as baseTest,expect} from 'vitest';
import {randomUUID,generateKeyPairSync,randomBytes} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {Ajv2020} from 'ajv/dist/2020.js';
import formats,{type FormatsPlugin} from 'ajv-formats';
import {Gateway} from '../apps/gateway/src/gateway.js';
import {ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {PERSONAL_CONTEXT_PROTOCOL,PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST} from '../apps/gateway/src/adapters/saydo/transport-contracts.js';
import {personalContextPublicKeyDigest} from '../apps/gateway/src/adapters/saydo/secure-channel.js';
function removeFixture(root:string){const actual=resolve(root);if(!actual.startsWith(resolve(tmpdir())+sep)||!actual.includes('anyvia-saydo-owner-'))throw Error('owned cleanup path mismatch');rmSync(actual,{recursive:true,force:true});}
const ajv=new Ajv2020({strict:true});(formats as unknown as FormatsPlugin)(ajv);const valid=ajv.compile(JSON.parse(readFileSync(new URL('../protocol/docs/contracts/owner/personal-saydo-connection.schema.json',import.meta.url),'utf8')));
test.each(['node','fastify'] as const)('UPGRADE.T08.828 %s production composition Owner registration is encrypted, authenticated and revocable',async transport=>{
 const root=mkdtempSync(join(tmpdir(),'anyvia-saydo-owner-'));ensurePrivateDirectory(root);
 const owner='public-saydo-owner-fixture-0123456789',source='public-saydo-source-fixture-0123456789',gateway=new Gateway({host:'127.0.0.1',port:0,databasePath:join(root,'node.sqlite'),eventLogPath:join(root,'events.jsonl'),providerInventoryPath:resolve('devices.yaml'),sourceToken:source,ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,serveWeb:false},{transport});
 try{
  const address=await gateway.start(),post=(path:string,body:unknown,token=owner)=>fetch(address.url+'/v3/owner/personal/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  expect((await post('connections/saydo',{action:'prepare'},source)).status).toBe(401);
  const init=await post('vault',{action:'initialize',passphrase:'public isolated owner recovery'});expect(init.status).toBe(200);const s=await init.json(),expected={nodeId:s.nodeId,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
  const profiles=await post('connections',{action:'profiles',expected});const profileValue=await profiles.json();expect(validOwnerHttpContract('personal-connections',profileValue)).toBe(true);expect(profileValue.profiles).toEqual(expect.arrayContaining([expect.objectContaining({id:'saydo-local-pipe',provider:'saydo-local-pipe'})]));
  const created=await post('connections',{action:'create',input:{clientId:randomUUID(),spaceId:'unified',profileId:'saydo-local-pipe',label:'本人登记的SayDo'},expected});expect(created.status,await created.clone().text()).toBe(201);const c=await created.json();expect(validOwnerHttpContract('personal-connections',c)).toBe(true);const base={spaceId:'unified',id:c.id,revision:c.revision,expected};
  const prepared=await post('connections/saydo',{action:'prepare',...base});expect(prepared.status,await prepared.clone().text()).toBe(200);expect(prepared.headers.get('cache-control')).toBe('no-store');const local=await prepared.json();expect(valid(local)).toBe(true);
  const peer=generateKeyPairSync('ed25519'),descriptor={protocol:PERSONAL_CONTEXT_PROTOCOL,schemaDigest:PERSONAL_CONTEXT_TRANSPORT_SCHEMA_DIGEST,identity:{installationId:randomUUID(),nodeId:expected.nodeId,connectionId:randomUUID(),connectionEpoch:1,peerInstallationId:local.installationId,registrationId:randomUUID(),registrationRevision:1},saydoKeyDigest:personalContextPublicKeyDigest(peer.publicKey),anyviaKeyDigest:local.publicKeyDigest,bootEpoch:randomBytes(32).toString('base64url'),endpoint:'\\\\.\\pipe\\saydo-personal-context-'+randomUUID(),local:{pid:process.pid,birth:'public-descriptor-not-listening'},peer:null};
  const registered=await post('connections/saydo',{action:'register',...base,peerRevision:0,publicKey:peer.publicKey.export({type:'spki',format:'pem'}).toString(),descriptor});expect(registered.status,await registered.clone().text()).toBe(200);const result=await registered.json();expect(valid(result)).toBe(true);expect(result.state).toBe('configured');
  const state=await post('connections/saydo',{action:'state',...base});const read=await state.json();expect(valid(read)).toBe(true);expect(read.taskCapability).toBe('not_verified');
  const pause=await post('connections',{action:'pause',...base});expect(pause.status).toBe(200);const paused=await pause.json();expect((await post('connections/saydo',{action:'state',...base})).status).not.toBe(200);
  const erased=await post('connections/saydo',{action:'erase',...base,revision:paused.revision});expect(erased.status).toBe(200);const deletion=await erased.json();expect(valid(deletion)).toBe(true);expect(deletion).toEqual({erased:1,remoteRevocation:'not_confirmed'});
 }finally{await gateway.stop();removeFixture(root);}
},60000);
