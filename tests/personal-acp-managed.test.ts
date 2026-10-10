import Database from 'better-sqlite3';
import {afterEach,expect,test,vi} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {ManagedAcpInvocations} from '../apps/gateway/src/gateway/personal-acp-managed.js';
import {GrokMacScope} from '../apps/gateway/src/adapters/grok-macos-scope.js';
import type {PersonalConnections} from '../apps/gateway/src/adapters/sqlite/personal-connections.js';
import type {PersonalConnection} from '@anyvia/contracts/types';
import type {AcpExecutionBinding} from '../apps/gateway/src/modules/shared/acp-invocation-types.js';
import type {AcpTransport} from '../apps/gateway/src/adapters/acp-transport.js';
afterEach(()=>vi.restoreAllMocks());
async function fixture(){const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('public-managed-acp-unit-only');const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
 const connection={id:'unit-connection',spaceId:'unified',profileId:'unit-grok',provider:'grok-build-acp',hostId:'unit-host',revision:1,connectionEpoch:1,instanceId:'unit-instance',accountBindingId:null,state:'available'} as unknown as PersonalConnection;
 const binding:AcpExecutionBinding={protocol:'acp-v1',connectionId:connection.id,connectionRevision:1,connectionEpoch:1,hostId:connection.hostId,instanceEpoch:'unit-instance',nativeSessionId:'unit-session',profileDigest:'unit-only',policy:{evidenceId:'synthetic-unit-only',expiresAt:Date.now()+60000,readOnly:true,networkDisabled:true,builtInToolsDisabled:true}};
 const updates=new Set<Parameters<AcpTransport['subscribeUpdates']>[0]>(),invocations=new Set<Parameters<AcpTransport['subscribeInvocations']>[0]>();let current:ReturnType<AcpTransport['inspect']>=null;const close=vi.fn(async()=>{}),rearm=vi.fn();
 const scope={binding,assertCurrent(){},close,rearm,transport:{subscribeUpdates(f:Parameters<AcpTransport['subscribeUpdates']>[0]){updates.add(f);return()=>updates.delete(f);},subscribeInvocations(f:Parameters<AcpTransport['subscribeInvocations']>[0]){invocations.add(f);return()=>invocations.delete(f);},inspect(){return current;}},begin(id:string,_prompt:string,authorize:(write:()=>void)=>void){current={invocationId:id,sessionId:binding.nativeSessionId,state:'local_started',remoteAcceptance:'unknown'};authorize(()=>{});authorize(()=>{});}} as unknown as GrokMacScope;
 vi.spyOn(GrokMacScope,'acquire').mockResolvedValue(scope);
 const reader={usesDatabase:(d:unknown)=>d===db,get:()=>structuredClone(connection),acquireScopedLease:()=>({signal:new AbortController().signal,release(){}})} as unknown as PersonalConnections;
 const managed=new ManagedAcpInvocations(db,vault,reader,[{id:'unit-grok',provider:'grok-build-acp',hostId:'unit-host',root:'/unit',executable:'/unit/bin',args:[],version:'test',files:[{path:'/unit/bin',sha256:'a'.repeat(64)}],maxRuntimes:1,grok:{credentialFile:'/not-read-unit',maxOutputTokens:32}}]);await managed.prepare('unified',connection.id,1,expected);
 const chunk=(text:string)=>{for(const f of updates)f({sessionId:binding.nativeSessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}});};
 const finish=()=>{if(!current)throw Error('not started');current={...current,state:'terminal',stopReason:'end_turn'};for(const f of invocations)f(current);};
 return {db,vault,managed,binding,connection,scope,chunk,finish,close,rearm,async dispose(){await managed.dispose();vault.dispose();db.close();}};
}
test.skipIf(process.platform!=='darwin')('UPGRADE.T06.915 managed ACP data uses every final guard, retains native output, and cannot reuse conversation',async()=>{const f=await fixture();try{const observer=vi.fn(),guard=vi.fn((write:()=>void)=>write());f.managed.attachObserver(observer);const promise=f.managed.executeDataPrompt(f.binding,'unit-job','public fixture',guard,{signal:new AbortController().signal,maxOutputBytes:100,timeoutMs:1000});f.chunk('real fixture stream');f.finish();expect(await promise).toEqual({text:'real fixture stream',providerReceiptId:null});expect(guard).toHaveBeenCalledTimes(2);expect(observer).not.toHaveBeenCalled();expect(()=>f.managed.continuation(f.binding)).toThrow('cannot become a conversation');await expect(f.managed.executeDataPrompt(f.binding,'unit-job2','other',guard,{signal:new AbortController().signal,maxOutputBytes:100,timeoutMs:1000})).rejects.toThrow('fresh');}finally{await f.dispose();}});
test.skipIf(process.platform!=='darwin')('UPGRADE.T06.916 managed ACP cancellation and output bounds stop owned scope without reporting completed',async()=>{for(const mode of ['cancel','oversize']){const f=await fixture();try{const controller=new AbortController(),promise=f.managed.executeDataPrompt(f.binding,'unit-job','public fixture',write=>write(),{signal:controller.signal,maxOutputBytes:4,timeoutMs:1000});const rejected=expect(promise).rejects.toThrow('unknown');if(mode==='cancel')controller.abort();else f.chunk('too large');await rejected;expect(f.managed.listBindings('unified')).toEqual([]);expect(f.close).toHaveBeenCalledTimes(1);}finally{await f.dispose();}}});

test.skipIf(process.platform!=='darwin')('UPGRADE.T06.928 managed ACP advertises only a current owned binding and retains completed sessions',async()=>{
 const f=await fixture();try{
  expect(f.managed.observe(f.connection).state).toBe('running');
  expect(f.managed.observe({...f.connection,instanceId:'another-instance'}).state).toBe('stopped');
  expect(f.managed.observe({...f.connection,hostId:'another-host'}).state).toBe('stopped');
  f.managed.begin(f.binding,'public-one',{operation:'acp_prompt_v1',prompt:'public fixture',maxRequests:1},write=>write());
  f.chunk('Complete public reply');f.finish();
  expect(f.managed.observe(f.connection).state).toBe('running');expect(f.close).not.toHaveBeenCalled();
  const assert=vi.spyOn(f.scope,'assertCurrent').mockImplementation(()=>{throw Error('native scope exited');});
  expect(f.managed.observe(f.connection).state).toBe('stopped');assert.mockRestore();
  f.binding.policy.expiresAt=Date.now()-1;expect(f.managed.observe(f.connection).state).toBe('stopped');f.binding.policy.expiresAt=Date.now()+60000;
  await f.managed.stopOwnedConnection(f.connection.id);expect(f.managed.observe(f.connection).state).toBe('stopped');expect(f.close).toHaveBeenCalledTimes(1);
 }finally{await f.dispose();}
});
