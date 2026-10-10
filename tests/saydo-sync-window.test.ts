// 软件故障注入：真实Vault/Case/映射和严格信封，传输替身不证明Windows归属。
import Database from 'better-sqlite3';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {afterEach,expect,test,vi} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {PersonalSaydoEvents} from '../apps/gateway/src/adapters/sqlite/personal-saydo-events.js';
import * as pipes from '../apps/gateway/src/adapters/saydo/windows-pipe.js';
import {jcsDigest,PERSONAL_CONTEXT_PROTOCOL} from '../apps/gateway/src/adapters/saydo/transport-contracts.js';
import {eventRequestSchema} from '../apps/gateway/src/adapters/saydo/event-contracts.js';
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
async function fixture(blocked=false){
 const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('synthetic bounded sync');const cases=new PersonalCases(db,vault),v=vault.status(),expected={nodeId:v.nodeId!,authorityEpoch:v.authorityEpoch,vaultGeneration:v.vaultGeneration,restrictionSequence:v.restrictionSequence};
 const c=cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'bounded sync',expectations:[],hardConstraints:[]},'owner',expected);
 const i={installationId:randomUUID(),nodeId:expected.nodeId,connectionId:randomUUID(),connectionEpoch:1,peerInstallationId:randomUUID(),registrationId:randomUUID(),registrationRevision:1};
 const connection={id:randomUUID(),instanceId:randomUUID(),revision:1,connectionEpoch:1,expected,state:'ready'};
 const peer={revision:1,descriptorDigest:'a'.repeat(64),publicKey:generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'}).toString(),descriptor:{identity:i,endpoint:'software-fixture',bootEpoch:'a'.repeat(43),local:{pid:123,birth:'1'}}};
 const lease=new AbortController(),closed=vi.fn(async()=>{});let request:ReturnType<typeof eventRequestSchema.parse>,polls=0;
 const transport={close:closed,async send(_schema:unknown,value:unknown,writer:(commit:()=>void)=>void){writer(()=>{request=eventRequestSchema.parse(value);});},async receive<T>(schema:{parse(value:unknown):T}){polls++;return schema.parse({protocol:PERSONAL_CONTEXT_PROTOCOL,version:1,type:'response',requestId:request.requestId,identity:i,queryDigest:jcsDigest(request.query),method:'event/poll',result:blocked?{kind:'blocked_unknown',mappingId:request.query.mappingId,mappingRevision:1,streamEpoch:request.query.streamEpoch,commitSequence:1,operationId:randomUUID(),payloadDigest:'sha256:'+'b'.repeat(64)}:{kind:'empty',mappingId:request.query.mappingId,mappingRevision:1,streamEpoch:request.query.streamEpoch,acknowledgedSequence:0}});}};
 const open=vi.spyOn(pipes,'openWin32PersonalPipe').mockResolvedValue({assertCurrent:()=>({peer:peer.descriptor.local}),close:closed} as never);
 const service=new PersonalSaydoEvents(db,vault,cases,{usesDatabase:(other:unknown)=>other===db,get:()=>connection,acquireScopedLease:()=>({signal:lease.signal,release(){}})} as never,{usesDatabase:(other:unknown)=>other===db,establishSession:async()=>transport} as never,{usesDatabase:(other:unknown)=>other===db,read:()=>peer} as never);
 const m=service.register({id:randomUUID(),spaceId:'unified',caseId:c.id,connectionId:connection.id,connectionRevision:1,sourceMappingId:randomUUID(),sourceMappingRevision:1,streamEpoch:randomUUID(),initialSequence:0,link:{spaceId:'unified',caseId:c.id,caseRevision:c.revision,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision,focusId:'foc_'+'0'.repeat(26),focusRevision:1,focusAuthorityEpoch:1,focusAnchorRevision:1,sessionId:'ses_'+'0'.repeat(26)},boundary:{...expected,installationId:i.installationId,connectionId:i.connectionId,connectionEpoch:1},expiresAt:Date.now()+300000},expected);
 return {service,m,expected,polls:()=>polls,open,closed,lease,async close(){await service.dispose();vault.dispose();db.close();}};
}
test('single sync remains one request and continuous sync reuses one transport with bounded fresh polls',async()=>{
 const f=await fixture();try{expect(await f.service.syncOne('unified',f.m.id,1,f.expected)).toMatchObject({state:'empty'});expect(f.polls()).toBe(1);
 vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});const work=f.service.syncWindow('unified',f.m.id,1,f.expected);await vi.runAllTimersAsync();expect(await work).toMatchObject({state:'window_ended',polls:100,acknowledged:0});expect(f.open).toHaveBeenCalledTimes(2);expect(f.polls()).toBe(101);expect(f.closed).toHaveBeenCalledTimes(2);
 }finally{await f.close();}
});
test('connection invalidation cancels the bounded wait and never opens another transport',async()=>{
 const f=await fixture();try{vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});const work=f.service.syncWindow('unified',f.m.id,1,f.expected);const failed=expect(work).rejects.toThrow();await vi.advanceTimersByTimeAsync(1);f.lease.abort();await failed;expect(f.open).toHaveBeenCalledTimes(1);expect(f.polls()).toBe(1);expect(f.closed).toHaveBeenCalled();}finally{await f.close();}
});

test('unknown original operation stops the window without acknowledgement or automatic replay',async()=>{const f=await fixture(true);try{expect(await f.service.syncWindow('unified',f.m.id,1,f.expected)).toMatchObject({state:'window_ended',polls:1,acknowledged:0,last:{state:'blocked_unknown'}});expect(f.polls()).toBe(1);expect(f.open).toHaveBeenCalledTimes(1);}finally{await f.close();}});
test('Owner authority revoked after a response prevents the next source request',async()=>{const f=await fixture();try{vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});let owner=true;const work=f.service.syncWindow('unified',f.m.id,1,f.expected,undefined,()=>{if(!owner)throw Error('owner revoked');});const failed=expect(work).rejects.toThrow('owner revoked');await vi.advanceTimersByTimeAsync(1);owner=false;await vi.advanceTimersByTimeAsync(1000);await failed;expect(f.polls()).toBe(1);expect(f.open).toHaveBeenCalledTimes(1);}finally{await f.close();}});
