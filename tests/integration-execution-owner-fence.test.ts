import{expect,it,vi}from'vitest';
import Database from'better-sqlite3';
import{mkdtempSync,rmSync}from'node:fs';import{join}from'node:path';import{tmpdir}from'node:os';
import type{IncomingMessage,ServerResponse}from'node:http';
import{PersonalVault}from'../apps/gateway/src/adapters/sqlite/personal-vault.js';
import{PersonalDispatch}from'../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import{PersonalExecutionRuntime}from'../apps/gateway/src/gateway/personal-execution.js';
import{personalExecutionHttp}from'../apps/gateway/src/gateway/personal-execution-http.js';
import{ensurePrivateDirectory}from'../apps/gateway/src/private-fs.js';

it('Runtime retains the Owner fence across its outer session authentication await',async()=>{
  const root=mkdtempSync(join(tmpdir(),'execution-owner-fence-')),db=new Database(':memory:'),vault=new PersonalVault(db);ensurePrivateDirectory(root);await vault.initialize('PUBLIC Runtime owner fence');let fingerprint='PUBLIC-A';
  const service=await PersonalExecutionRuntime.open(join(root,'execution'),'http://localhost:18787',db,vault,new PersonalDispatch(db,vault),()=>fingerprint);
  try{
    const i=service.identity,s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
    // This unit port isolates the OUTER await. It is not an execution session,
    // passkey, remote Recovery or Native admission acceptance fixture.
    vi.spyOn(service.sessions,'authenticate').mockImplementation(async()=>{fingerprint='PUBLIC-B';return{tenant:i.tenant,actor:i.actor,device:i.device,sessionId:'PUBLIC-session',sessionGeneration:'1',csrf:'PUBLIC-csrf',strongAuthAt:Date.now()};});
    const inner=vi.spyOn(service.identities,'link').mockRejectedValue(Error('PUBLIC reached inner authority'));
    await expect(service.link('PUBLIC-cookie','PUBLIC-csrf',i.origin,expected,{tenantId:i.tenant,actorId:i.actor,deviceId:i.device,expectedRevision:0})).rejects.toThrow('AUTH_REVOKED');expect(inner).not.toHaveBeenCalled();
  }finally{vi.restoreAllMocks();await service.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
});

it('BFF reauthenticates the same Owner request after the body read, before calling a service or issuing a cookie',async()=>{
  let ownerCurrent=true,ownerCalls=0;const called=vi.fn(),headers=new Map<string,unknown>(),service={identity:{origin:'http://localhost:18787'},loginOptions:called};
  const request={headers:{origin:'http://localhost:18787',host:'localhost:18787'},socket:{}}as IncomingMessage,response={setHeader:(key:string,value:unknown)=>headers.set(key,value)}as unknown as ServerResponse;
  await expect(personalExecutionHttp('POST',new URL('http://localhost:18787/v3/owner/personal/execution'),{service:service as unknown as PersonalExecutionRuntime,request,response,owner:()=>{ownerCalls++;if(!ownerCurrent)throw Error('PUBLIC Owner credential rotated');},readJson:async()=>{await Promise.resolve();ownerCurrent=false;return{action:'login.options'};},reply:()=>{throw Error('PUBLIC stale request must not reply');}})).rejects.toThrow('PUBLIC Owner credential rotated');
  expect(ownerCalls).toBe(2);expect(called).not.toHaveBeenCalled();expect(headers.has('set-cookie')).toBe(false);
});
