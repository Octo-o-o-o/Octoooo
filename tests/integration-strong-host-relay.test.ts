import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {it,expect} from 'vitest';
import Database from 'better-sqlite3';
import {randomBytes} from 'node:crypto';
import {HostError} from '@anyvia/contracts/host';
import type {IntegrationStrongPoll} from '@anyvia/contracts/integration-strong-auth';
import {IntegrationStrongJournal} from '../apps/agent-host/src/integration-strong-journal.js';
import {IntegrationStrongRelay} from '../apps/agent-host/src/integration-strong-relay.js';
import {strongHostFixture} from './integration-strong-host-fixture.js';

function fixture(){
  const f=strongHostFixture(),db=new Database(':memory:'),journal=new IntegrationStrongJournal(db,randomBytes(32),()=>f.now);let writes=0,accepts=0,loseAck=false;const beforeWrite={value:()=>{}};
  const carrier={strongIdentity:()=>({binding:f.binding,schemaDigest:f.request.schemaDigest,instanceKey:f.instanceKey,assertCurrent:()=>{}}),strongRequests:async(poll:IntegrationStrongPoll,check:()=>void)=>{check();return f.page(poll,poll.cursor?[]:[{kind:'request' as const,sequence:'1',request:f.request}]);},strongResponse:async(response:typeof f.response,check:()=>void)=>{await Promise.resolve();beforeWrite.value();check();expect(db.prepare('SELECT state FROM integration_strong_inbox').get()).toEqual({state:'responded'});writes++;if(accepts===0)accepts++;expect(response).toEqual(f.response);if(loseAck)throw Error('PUBLIC Native accepted; ACK lost');return f.ack;}};
  return{...f,db,journal,carrier,relay:new IntegrationStrongRelay(journal,()=>[carrier]),writes:()=>writes,accepts:()=>accepts,setLoseAck:(value:boolean)=>{loseAck=value;},beforeWrite:(hook:()=>void)=>{beforeWrite.value=hook;},revoke:()=>{const poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'tombstone',sequence:String(BigInt(poll.cursor?.sequence??'0')+1n),nativeChallengeId:f.request.nativeChallengeId,requestDigest:integrationDigest(f.request),reason:'revoked'}]));}};
}
it('reconciles the same durable request after both Gateway unknown and lost Native ACK, and never sends cache after a failed fresh Strong-authentication check',async()=>{
  const f=fixture(),ids:string[]=[];let gateway:'unknown'|'current'|'revoked'='unknown';const post=async(request:typeof f.request,check:()=>void)=>{check();ids.push(request.nativeChallengeId);if(gateway!=='current')throw new HostError(gateway==='unknown'?'DELIVERY_UNKNOWN':'AUTH_REVOKED');return f.response;};
  try{
    await f.relay.cycle(post,()=>{});expect(f.writes()).toBe(0);gateway='current';f.setLoseAck(true);await f.relay.cycle(post,()=>{});expect(f.writes()).toBe(1);expect(f.accepts()).toBe(1);gateway='revoked';await f.relay.cycle(post,()=>{});expect(f.writes()).toBe(1);
    gateway='current';f.setLoseAck(false);await f.relay.cycle(post,()=>{});expect(f.writes()).toBe(2);expect(f.accepts()).toBe(1);expect(new Set(ids)).toEqual(new Set([f.request.nativeChallengeId]));expect(f.journal.pending(f.binding)).toEqual([]);
  }finally{f.db.close();}
});
it.each(['gateway-await','native-final-write'] as const)('blocks tombstoned work during %s without restoring cached payloads',async phase=>{
  const f=fixture();try{
    if(phase==='native-final-write')f.beforeWrite(f.revoke);
    await f.relay.cycle(async()=>{await Promise.resolve();if(phase==='gateway-await')f.revoke();return f.response;},()=>{});
    expect(f.writes()).toBe(0);expect(f.accepts()).toBe(0);expect(f.journal.pending(f.binding)).toEqual([]);expect(f.db.prepare('SELECT request_data,response_data FROM integration_strong_inbox').get()).toEqual({request_data:null,response_data:null});
  }finally{f.db.close();}
});
it('rejects an epoch changed during the Gateway await and keeps the same original request pending',async()=>{
  const f=fixture();let current=true;try{await expect(f.relay.cycle(async()=>{current=false;return f.response;},()=>{if(!current)throw new HostError('FENCE_STALE');})).rejects.toThrow('FENCE_STALE');expect(f.writes()).toBe(0);expect(f.journal.pending(f.binding)).toEqual([f.request]);}finally{f.db.close();}
});
it('keeps shared transport and journal failures fatal instead of disguising them as one offline carrier',async()=>{
  const f=fixture(),first={...f.carrier,strongRequests:async()=>{throw new HostError('DELIVERY_UNKNOWN');}},relay=new IntegrationStrongRelay(f.journal,()=>[first,f.carrier]);let checks=0;
  try{
    await expect(relay.cycle(async()=>f.response,()=>{if(++checks>2)throw new HostError('FENCE_STALE');})).rejects.toThrow('FENCE_STALE');expect(f.writes()).toBe(0);
    f.db.exec('DROP TABLE integration_strong_cursors');await expect(relay.cycle(async()=>f.response,()=>{})).rejects.toThrow();expect(f.writes()).toBe(0);
  }finally{f.db.close();}
});
it.each(['identity-offline','poll-offline'] as const)('continues a healthy carrier and its SAME durable unknown when the first carrier remains %s',async phase=>{
  const f=fixture(),binding={...f.binding,connectionId:'PUBLIC-offline-first-connection'},first={...f.carrier,strongIdentity:()=>{if(phase==='identity-offline')throw new HostError('NODE_UNAVAILABLE');return{...f.carrier.strongIdentity(),binding};},strongRequests:async()=>{throw new HostError('DELIVERY_UNKNOWN');}},relay=new IntegrationStrongRelay(f.journal,()=>[first,f.carrier]),ids:string[]=[];
  try{
    f.journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'request',sequence:'1',request:f.request}]));
    await expect(relay.cycle(async(request,check)=>{check();ids.push(request.nativeChallengeId);return f.response;},()=>{})).resolves.toBeUndefined();
    expect(ids).toEqual([f.request.nativeChallengeId]);expect(f.writes()).toBe(1);expect(f.accepts()).toBe(1);expect(f.journal.pending(f.binding)).toEqual([]);
  }finally{f.db.close();}
});
