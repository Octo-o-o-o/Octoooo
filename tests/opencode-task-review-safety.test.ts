import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {test,expect} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {OpenCodeInvocationRuntimeAdapter} from '../apps/gateway/src/adapters/opencode-invocation-runtime.js';
import type {OpenCodeOwnedHttp} from '../apps/gateway/src/adapters/opencode-owned-http.js';
import type {OpenCodeExecutionBinding} from '../apps/gateway/src/modules/shared/opencode-invocation-types.js';
test('UPGRADE.T08.929 inactive invocation/history erasure authenticates all envelopes and preserves another Case',async()=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('public-fixture-only');const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},cases=new PersonalCases(db,vault);
 try{const make=()=>cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'public',expectations:[],hardConstraints:[]},'owner',expected),a=make(),b=make(),id=randomUUID(),other=randomUUID();
 vault.withObservedTime(()=>db.transaction(()=>{vault.writeCaseObject('unified',`opencode-invocation:${id}`,1,{id,spaceId:'unified',caseId:a.id});vault.writeCaseObject('unified',`opencode-history:${id}:1`,1,{invocationId:id,spaceId:'unified',caseId:a.id,seq:1});vault.writeCaseObject('unified',`opencode-invocation:${other}`,1,{id:other,spaceId:'unified',caseId:b.id});}).immediate());
 db.prepare("UPDATE personal_objects SET state='deleted' WHERE id LIKE 'opencode-%'").run();
 cases.delete('unified',a.id,a.revision,'owner',expected);
 expect((db.prepare('SELECT envelope FROM personal_objects WHERE id=?').get(`opencode-invocation:${id}`) as {envelope:string}).envelope).toBe('');
 expect((db.prepare('SELECT envelope FROM personal_objects WHERE id=?').get(`opencode-history:${id}:1`) as {envelope:string}).envelope).toBe('');
 expect((db.prepare('SELECT envelope FROM personal_objects WHERE id=?').get(`opencode-invocation:${other}`) as {envelope:string}).envelope.length).toBeGreaterThan(0);
 }finally{vault.dispose();db.close();}
});
test('UPGRADE.T08.930 corrupt inactive residual rejects entire Case deletion transaction',async()=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('public-fixture-only');const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},cases=new PersonalCases(db,vault);
 try{const a=cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'public',expectations:[],hardConstraints:[]},'owner',expected),id=randomUUID();vault.withObservedTime(()=>db.transaction(()=>vault.writeCaseObject('unified',`opencode-invocation:${id}`,1,{id,spaceId:'unified',caseId:a.id})).immediate());db.prepare("UPDATE personal_objects SET state='deleted',envelope='corrupt' WHERE id=?").run(`opencode-invocation:${id}`);expect(()=>cases.delete('unified',a.id,a.revision,'owner',expected)).toThrow();expect(cases.get('unified',a.id).id).toBe(a.id);
 }finally{vault.dispose();db.close();}
});
test('UPGRADE.T08.931 late old completion cannot publish or stop new owned instance; same old source stays denied',async()=>{
 const binding:OpenCodeExecutionBinding={protocol:'opencode-server',connectionId:'c',connectionRevision:1,connectionEpoch:1,hostId:'h',instanceEpoch:'old',profileDigest:'public',policy:{evidenceId:'software-only',expiresAt:Date.now()+10000,readOnly:true,networkDisabled:true,builtInToolsDisabled:true}};
 const pending:Array<(x:never)=>void>=[],stops:string[]=[],published:string[]=[];
 const http={prepare:()=>({}),sendAuthorized:()=>new Promise(resolve=>pending.push(resolve))} as unknown as OpenCodeOwnedHttp;
 const runtime=new OpenCodeInvocationRuntimeAdapter({binding:()=>binding,acquire:b=>({http,workspace:'public',assertCurrent(){},stop(){stops.push(b.instanceEpoch);}})},id=>published.push(id));
 const payload=(id:string)=>({operation:'opencode_prompt_v1' as const,prompt:'public',maxRequests:1 as const,requestedSessionId:'ses_'+id.replaceAll('-',''),requestedMessageId:'msg_'+id.replaceAll('-','')});
 try{const old=randomUUID();runtime.begin(binding,old,payload(old),w=>w());runtime.stopConnection('c');expect(()=>{const id=randomUUID();runtime.begin(binding,id,payload(id),w=>w());}).toThrow();const next=randomUUID();runtime.begin({...binding,instanceEpoch:'new',connectionEpoch:2,connectionRevision:2},next,payload(next),w=>w());pending[0]!({ok:false} as never);await new Promise(r=>setTimeout(r,0));expect(published).toEqual([]);expect(stops).toEqual(['old']);runtime.stopConnection('c');expect(stops).toEqual(['old','new']);runtime.stopConnection('c');expect(stops).toEqual(['old','new']);
 }finally{runtime.dispose();for(const finish of pending)finish({ok:false} as never);}
});
