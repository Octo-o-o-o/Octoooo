import {randomUUID} from 'node:crypto';
import {test,expect} from 'vitest';
import {fixture} from './task-peer-fixture.js';
import {OpenClawHumanRequests} from '../../apps/gateway/src/adapters/openclaw-human-requests.js';
async function setup(revokeAfterGet=false){
 let revoked=false;
 const payload={id:'native-approval',createdAtMs:Date.now(),expiresAtMs:Date.now()+60000,request:{command:'SYNTHETIC NEVER EXECUTED',sessionKey:'agent:main:owned',sessionId:null,agentId:'main',runId:'native-run',toolCallId:null,allowedDecisions:['deny','allow-once','allow-always']}};
 const peer=await fixture(false,false,()=>channel?.close(),{payload,event(event){if(event.event==='exec.approval.requested')channel.requested(event.payload);},afterGet(){if(revokeAfterGet)revoked=true;}});
 await peer.transport.connect(new AbortController().signal);const m=peer.transport.metadata();const channel=new OpenClawHumanRequests(randomUUID(),{bootId:m.bootId,connectionId:m.connectionId,deviceId:m.deviceId,sessionKey:'agent:main:owned',sessionId:'actual-session',agentId:'main',runId:'native-run'},peer.transport,()=>{if(revoked)throw Error('revoked');});peer.emitApproval();await expect.poll(()=>channel.snapshot().requests.length).toBe(1);
 return{peer,channel,async close(){channel.close();await peer.close();}};
}
test('UPGRADE.T08.705 authenticated real WS native event and explicit denial use exact request, never standing approval',async()=>{
 const f=await setup();try{const request=f.channel.snapshot().requests[0]!;expect(request.ref.protocol).toBe('openclaw-gateway');expect(request.ref).toMatchObject({nativeSessionId:null,runId:'native-run'});expect(()=>f.channel.validateResponse(request.ref,{decision:'allow-always'})).toThrow();
  let guards=0;expect(await f.channel.respond(request.ref,{decision:'deny'},write=>{guards++;write();})).toEqual({state:'sent',execution:'unknown'});expect(guards).toBe(1);expect(f.peer.methods).toEqual(['connect','exec.approval.get','exec.approval.resolve']);expect(f.channel.snapshot().requests[0]!.state).toBe('sent');
 }finally{await f.close();}
});
test('UPGRADE.T08.706 revocation after native pending lookup emits no approval response bytes',async()=>{
 const f=await setup(true);try{const ref=f.channel.snapshot().requests[0]!.ref;await expect(f.channel.respond(ref,{decision:'allow-once'},write=>write())).rejects.toThrow('revoked');expect(f.peer.methods).toEqual(['connect','exec.approval.get']);}finally{await f.close();}
});
test('UPGRADE.T08.707 concurrent responses cannot emit twice and failed observers cannot retain plaintext on close',async()=>{
 const f=await setup();try{const ref=f.channel.snapshot().requests[0]!.ref;const first=f.channel.respond(ref,{decision:'deny'},write=>write());await expect(f.channel.respond(ref,{decision:'deny'},write=>write())).rejects.toThrow('already in progress');await first;expect(f.peer.methods.filter(m=>m==='exec.approval.resolve')).toHaveLength(1);}finally{await f.close();}
 const g=await setup();try{g.channel.subscribe(()=>{throw Error('synthetic listener failure');});expect(()=>g.channel.close()).toThrow('observer shutdown');expect(g.channel.snapshot().requests).toEqual([]);}finally{await g.close();}
});
