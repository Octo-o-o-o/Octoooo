import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {PersonalMcpIdentity} from '../apps/gateway/src/adapters/sqlite/personal-mcp-identity.js';
import {PersonalDataAccess} from '../apps/gateway/src/adapters/sqlite/personal-data-access.js';
import {PersonalCandidatePermissions,type SaydoCandidateAuthority,type CandidatePermissionInput} from '../apps/gateway/src/adapters/sqlite/personal-candidate-permissions.js';
import type {DataPrincipal} from '../apps/gateway/src/modules/shared/data-principal.js';
import type {McpAuthHandle} from '../apps/gateway/src/modules/shared/mcp-identity.js';

async function fixture(){
 const db=new Database(':memory:');let now=Date.now(),live=true;
 const vault=new PersonalVault(db,()=>now);await vault.initialize('public SayDo candidate permission fixture');
 const v=vault.status(),expected={nodeId:v.nodeId!,authorityEpoch:v.authorityEpoch,vaultGeneration:v.vaultGeneration,restrictionSequence:v.restrictionSequence};
 const identity=new PersonalMcpIdentity(db,vault,{issuer:'http://127.0.0.1:8765/',resource:'http://127.0.0.1:8765/v3/mcp',ownerApplication:'http://127.0.0.1:8765/owner/',allowLoopbackDevelopment:true,allowedOrigins:[]},()=> 'public-candidate-fixture');
 const principal:DataPrincipal={id:'saydo-source:public-connection',revision:1,locality:'local',providerId:'saydo-local',installationId:'public-installation',hostKeyId:'public-key',hostId:'public-host',connectionId:'public-connection',sessionId:'public-session',audience:'saydo-source'};
 const registry={resolve(id:string){if(!live||id!==principal.id)throw Error('unavailable principal');return structuredClone(principal);}};
 const data=new PersonalDataAccess(db,vault,registry),service=new PersonalCandidatePermissions(db,vault,identity,registry,data),cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'Public SayDo case',expectations:[],hardConstraints:[]},'owner',expected);
 // This explicitly trusted test authority proves the service boundary, not a native SayDo handshake.
 const handles=new WeakSet<object>(),handle=Object.freeze({});handles.add(handle);
 const authority:SaydoCandidateAuthority={usesDatabase:other=>other===db,withAuthenticated(h,work){this.assertScope(h);return work();},assertScope(h){if(!handles.has(h)||!live)throw Error('unrecognized native handle');return {principal:structuredClone(principal),expected};}};
 const input=():CandidatePermissionInput=>({clientId:randomUUID(),spaceId:'unified',caseId:c.id,principalId:principal.id,purpose:'reply',allowedKinds:['observation'],semanticKeys:['public-saydo-note'],expiresAt:now+60000,maxCalls:1,maxBytes:1024,source:{mode:'independent'}});
 return {db,vault,service,cases,c,expected,principal,handle,authority,input,advance(){now+=120000;},detach(){live=false;},close(){identity.dispose();vault.dispose();db.close();}};
}
it('UPGRADE.T04.912 SayDo candidate requires same-database authority and a native handle, never a JSON MCP impersonation',async()=>{
 const f=await fixture();try{
  expect(()=>f.service.create(f.input(),f.expected)).toThrow('真实登记');
  expect(()=>f.service.attachSaydoAuthority({...f.authority,usesDatabase:()=>false})).toThrow('database');f.service.attachSaydoAuthority(f.authority);
  expect(()=>f.service.attachSaydoAuthority(f.authority)).toThrow('attach once');const grant=f.service.create(f.input(),f.expected),proposal={spaceId:'unified',grantId:grant.id,eventId:randomUUID(),kind:'observation' as const,semanticKey:'public-saydo-note',text:'Public source suggestion'};
  expect(()=>f.service.proposeSaydo(JSON.parse(JSON.stringify(f.handle)),proposal)).toThrow('unrecognized');expect(()=>f.service.propose(f.handle as McpAuthHandle,proposal)).toThrow();
  const result=f.service.proposeSaydo(f.handle,proposal);expect(result).toMatchObject({state:'candidate',automaticApproval:false});expect(f.service.proposeSaydo(f.handle,proposal)).toEqual(result);
  const record=f.vault.recordsByIds('unified',[result.id])[0]!;expect(record.source.namespace).toBe('saydo-candidate:public-installation');expect(record.source.actor).toBe('external_agent');expect(f.service.get('unified',grant.id).calls).toBe(1);
  expect(()=>f.service.proposeSaydo(f.handle,{...proposal,eventId:randomUUID()})).toThrow('预算');
 }finally{f.close();}
});
it('UPGRADE.T04.913 SayDo candidate loses authority on revoke, expiry, source change, quarantine and case deletion',async()=>{
 const f=await fixture();try{f.service.attachSaydoAuthority(f.authority);const input=f.input(),g=f.service.create(input,f.expected),proposal={spaceId:'unified',grantId:g.id,eventId:randomUUID(),kind:'observation' as const,semanticKey:'public-saydo-note',text:'Public source suggestion'};
  f.principal.sessionId='changed';expect(()=>f.service.proposeSaydo(f.handle,proposal)).toThrow('身份');f.principal.sessionId='public-session';
  const isolated=f.service.create({...input,clientId:randomUUID()},f.expected);f.db.prepare('UPDATE personal_candidate_permissions SET quarantined=1 WHERE id=?').run(isolated.id);expect(()=>f.service.proposeSaydo(f.handle,{...proposal,grantId:isolated.id})).toThrow('失效');
  f.service.revoke('unified',g.id,1,f.expected);expect(()=>f.service.proposeSaydo(f.handle,proposal)).toThrow('失效');
  const next=f.service.create({...input,clientId:randomUUID()},f.expected);f.advance();expect(()=>f.service.proposeSaydo(f.handle,{...proposal,grantId:next.id})).toThrow('失效');
  f.cases.delete('unified',f.c.id,1,'owner',f.expected);expect(()=>f.service.proposeSaydo(f.handle,{...proposal,grantId:next.id})).toThrow();
  expect((f.db.prepare('SELECT count(*) n FROM personal_candidate_events').get() as {n:number}).n).toBe(0);
 }finally{f.close();}
});
