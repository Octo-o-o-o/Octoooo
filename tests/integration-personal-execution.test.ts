import {it,expect} from 'vitest';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash,randomBytes} from 'node:crypto';
import Database from 'better-sqlite3';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';
import {validOwnerResponse} from '../apps/web/src/owner/responses.js';

it('automatically owns private SQLite/keys, resumes its fixed identity, and starts with no execution permission',async()=>{
  const root=mkdtempSync(join(tmpdir(),'personal-execution-install-')),db=new Database(':memory:'),vault=new PersonalVault(db);ensurePrivateDirectory(root);await vault.initialize('PUBLIC execution installation test');const dispatch=new PersonalDispatch(db,vault),home=join(root,'execution');let service:PersonalExecutionRuntime|undefined;
  try{
    service=await PersonalExecutionRuntime.open(home,'http://localhost:18787',db,vault,dispatch,()=> 'fixture-owner-fingerprint');
    const status=await service.status();expect(validOwnerHttpContract('personal-execution',status)).toBe(true);expect(status).toMatchObject({installed:true,engine:'sqlite',recoveryState:'required',strongAuthenticationRegistered:false,executionAuthorized:false});
    expect(existsSync(join(home,'vault.key'))).toBe(true);expect(existsSync(join(home,'ticket.key'))).toBe(true);
    const request=await service.recovery.request();expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',request,JSON.stringify({action:'recovery.request'}))).toBe(true);expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',{...request,requestId:'another-request'},JSON.stringify({action:'recovery.request'}))).toBe(false);
    for(const [action,response]of [['session.logout',{authenticated:false}],['session.rotate',{rotated:true}],['recovery.connect',{configured:true}]] as const){expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',response,JSON.stringify({action}))).toBe(true);expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',{configured:true},JSON.stringify({action:'session.logout'}))).toBe(false);}
    const rows=service.database.db.prepare('SELECT data FROM collaboration_budgets').all() as {data:string}[];expect(rows).toHaveLength(3);for(const row of rows)expect(JSON.parse(row.data)).toMatchObject({max_calls:'0',max_cost_micros:'0'});
    await expect(PersonalExecutionRuntime.open(home,'http://localhost:18787',db,vault,dispatch,()=> 'fixture-owner-fingerprint')).rejects.toThrow();
    const identity=service.identity;await service.close();service=undefined;
    service=await PersonalExecutionRuntime.open(home,'http://localhost:18787',db,vault,dispatch,()=> 'fixture-owner-fingerprint');expect(service.identity).toEqual(identity);await service.close();service=undefined;
    await expect(PersonalExecutionRuntime.open(home,'http://localhost:18788',db,vault,dispatch,()=> 'fixture-owner-fingerprint')).rejects.toThrow('RESTORE_QUARANTINED');
  }finally{await service?.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
});

it('uses original one-use passkey registration and keeps quarantined setup sessions outside execution identity linkage',async()=>{
  const root=mkdtempSync(join(tmpdir(),'personal-execution-auth-')),db=new Database(':memory:'),vault=new PersonalVault(db);ensurePrivateDirectory(root);await vault.initialize('PUBLIC passkey setup test');const dispatch=new PersonalDispatch(db,vault);let service:PersonalExecutionRuntime|undefined;
  try{
    service=await PersonalExecutionRuntime.open(join(root,'execution'),'http://localhost:18787',db,vault,dispatch,()=> 'owner-fixture');
    const status=vault.status(),expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
    await expect(service.registrationOptions({...expected,authorityEpoch:expected.authorityEpoch+1})).rejects.toThrow();
    const first=await service.registrationOptions(expected),second=await service.registrationOptions(expected);expect(first.id).not.toBe(second.id);expect(Buffer.from(first.options.user.id,'base64url')).toHaveLength(32);expect(first.options.authenticatorSelection?.userVerification).toBe('required');expect(validOwnerHttpContract('personal-execution',first)).toBe(true);expect(validOwnerHttpContract('personal-execution',second)).toBe(true);
    const bearer=randomBytes(32).toString('base64url'),now=Date.now(),i=service.identity;
    await service.database.transact({tenant:i.tenant,actor:'fixture-session-seed',device:null,requestId:'fixture-session',observedAt:now,service:true},{reads:[],apply:()=>({result:null,writes:[{table:'auth_sessions',expectedRevision:null,value:{id:'fixture-session',revision:'1',user_id:i.actor,device_id:i.device,token_digest:createHash('sha256').update(bearer).digest('hex'),state:'active',csrf:'public-fixture-csrf',strong_auth_at:now,expires_at:now+900000,refresh_generation:'1',device_generation:'1'}}]})});
    const session=await service.setupSession(bearer);expect(session.actor).toBe(i.actor);
    await expect(service.sessions.authenticate(i.tenant,bearer)).rejects.toThrow('AUTH_REVOKED');await expect(service.identities.actor(session,expected,'forbidden-link')).rejects.toThrow('AUTH_REVOKED');
    await expect(service.setupSession('OwnerTokenIsNotAnExecutionCredential')).rejects.toThrow('AUTH_REVOKED');
    await expect(service.startHosts('OwnerTokenIsNotAnExecutionCredential','public-fixture-csrf','http://localhost:18787',expected,{bind:'127.0.0.1',port:0})).rejects.toThrow('AUTH_REVOKED');
    expect(existsSync(join(root,'execution','host-listener.json'))).toBe(false);expect(existsSync(join(root,'execution','host-pki'))).toBe(false);
    await expect(service.sessions.begin(i.tenant,i.device)).rejects.toThrow('CAPABILITY_UNVERIFIED');
    expect(()=>service!.sessions.csrf(session,session.csrf,'https://other.fixture')).toThrow('AUTH_REVOKED');
  }finally{await service?.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
});
