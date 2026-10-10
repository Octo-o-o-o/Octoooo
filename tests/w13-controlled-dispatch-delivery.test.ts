import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {CodexControl} from '../apps/gateway/src/adapters/codex-control.js';
import {publishControlledSession} from '../apps/gateway/src/adapters/controlled-session-registry.js';
import {ControlledTrialCommandGate} from '../apps/gateway/src/gateway/controlled-host/controlled-trial-command-gate.js';
import {claimConnectionDelivery,type ConsumedConnectionDelivery} from '../apps/gateway/src/modules/shared/connection-consumed-delivery.js';
import Database from "better-sqlite3";
import {randomUUID} from "node:crypto";
import {it,expect} from "vitest";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalConnections} from "../apps/gateway/src/adapters/sqlite/personal-connections.js";
import {PersonalConnectionTrials} from "../apps/gateway/src/adapters/sqlite/personal-connection-trials.js";
import {PersonalDispatch} from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import type {ConnectionRuntimePort} from "../apps/gateway/src/modules/shared/connection-types.js";
import type {ConnectionTrialRuntime} from "../apps/gateway/src/adapters/sqlite/connection-trial-types.js";
/** Real SQLite/sole Dispatch with a deliberately synthetic non-network provider; no live inference acceptance. */
async function fixture(){const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('public-trial-recovery');const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};const profile={id:'codex-owned-stdio-local',provider:'codex' as const,hostId:'public-host',mode:'local_personal' as const,experimental:true as const,binaryVersion:'synthetic',binarySHA256:'a'.repeat(64),schemaDigest:'b'.repeat(64)};const connRuntime:ConnectionRuntimePort={profile:()=>profile,stop:async()=>{},observe:()=>({state:'running',credentials:'ephemeral'}),diagnose:async()=>({binaryVersion:profile.binaryVersion,binarySHA256:profile.binarySHA256,schemaDigest:profile.schemaDigest,experimental:true,account:{state:'present',mode:'chatgpt',vendorAccountId:null,label:null},policy:{readOnly:true,toolsDisabled:true,networkDisabled:null},evidence:[]})};const connections=new PersonalConnections(db,vault,connRuntime),created=connections.create({clientId:randomUUID(),spaceId:'unified',profileId:profile.id,label:'Public synthetic trial'},expected),connection=await connections.diagnose('unified',created.id,1,expected);let calls=0,fail=false,captured:ConsumedConnectionDelivery|undefined;const binding={instanceId:connection.instanceId,accountEpoch:1,profileDigest:'c'.repeat(64),processGeneration:randomUUID()};const runtime:ConnectionTrialRuntime={binding:()=>binding,models:async()=>[{id:'public-model',label:'Public synthetic model'}],execute:async(_c,_p,guard,_signal,delivery?:ConsumedConnectionDelivery)=>{guard();captured=delivery;calls++;if(fail)throw Error('public simulated lost receipt');return {threadId:'public-thread',turnId:'public-turn',projectId:'public-project',sessionId:'public-session',binding};},observeTrial:async()=>({threadId:'public-thread',turnId:'public-turn',state:'completed',outputDigest:'d'.repeat(64),messages:[{itemId:'public-item',text:'ANYVIA_CONNECTION_OK'}],truncated:false,expectedMarker:true})};const dispatch=new PersonalDispatch(db,vault),trials=new PersonalConnectionTrials(db,vault,connections,dispatch,runtime);dispatch.attachConnectionTrials(trials);const input=()=>({clientId:randomUUID(),spaceId:'unified',connectionId:connection.id,connectionRevision:connection.revision,modelId:'public-model',hardCurrencyAmount:null,expected});return {captured:()=>captured,db,vault,connections,connection,dispatch,trials,runtime,expected,input,calls:()=>calls,fail:()=>{fail=true;},close:()=>{connections.dispose();vault.dispose();db.close();}};}

import {ControlledDispatchDelivery, type ControlledDeliveryTicket} from '../apps/gateway/src/gateway/controlled-host/controlled-dispatch-delivery.js';
import {ControlledCodexRelay,publicRelayAddress} from '../apps/gateway/src/gateway/controlled-host/controlled-codex-relay.js';
import {createServer as createTlsServer,type RequestOptions} from 'node:https';
import {request as httpRequest,type Server} from 'node:http';
import {publicTlsFixture} from './w13-public-tls-fixture.js';
async function consumedFixture(){
 const f=await fixture(),delivery=new ControlledDispatchDelivery(f.dispatch),controller=new AbortController();
 const p=await f.trials.preview(f.input(),controller.signal);f.trials.submit('unified',p.id,p.previewDigest,true,f.expected);
 await f.trials.deliver('unified',p.id,controller.signal);
 const intent=f.vault.readServiceObject<{input:{payload:unknown;grantId:string};binding:Parameters<ControlledDispatchDelivery['bindConsumed']>[0]['binding']}>('dispatch','dispatch:'+p.id)!.value;
 const host={hostId:intent.binding.hostId,connectionId:intent.binding.connectionId};
 const scope={hostId:host.hostId,instanceEpoch:host.connectionId,binarySHA256:'a'.repeat(64),schemaDigest:'b'.repeat(64),workspace:'public_empty_read_only' as const,network:'codex_https_scoped' as const};
 const input={id:p.id,host,binding:intent.binding,payload:intent.input.payload,scope,guard:()=>f.vault.assertOwnerWriteBoundary(f.expected),signal:controller.signal};
 return {...f,delivery,controller,input,grantId:intent.input.grantId};
}
it('UPGRADE.T06.191 consumed sole Dispatch permits exactly one controlled write and no second ticket',async()=>{
 const f=await consumedFixture();try{const t=f.delivery.bindConsumed(f.input);let writes=0;f.delivery.write(t,f.input.scope,()=>{writes++;});expect(writes).toBe(1);expect(()=>f.delivery.write(t,f.input.scope,()=>{writes++;})).toThrow();expect(()=>f.delivery.bindConsumed(f.input)).toThrow();expect(()=>f.delivery.write({} as ControlledDeliveryTicket,f.input.scope,()=>{writes++;})).toThrow();expect(writes).toBe(1);expect(f.dispatch.inspectBudget(f.grantId).callsReserved).toBe(1);}finally{f.close();}
});
it('UPGRADE.T06.192 original instance and payload cannot be replaced and lock denies final write',async()=>{
 const f=await consumedFixture();try{expect(()=>f.delivery.bindConsumed({...f.input,payload:{other:true}})).toThrow();const t=f.delivery.bindConsumed(f.input);expect(()=>f.delivery.write(t,{...f.input.scope,instanceEpoch:'new-instance'},()=>{})).toThrow();f.vault.lock();let writes=0;expect(()=>f.delivery.write(t,f.input.scope,()=>{writes++;})).toThrow();expect(writes).toBe(0);}finally{f.close();}
});
it('UPGRADE.T06.193 socket failure retains request claim and unknown budget without replay',async()=>{
 const f=await consumedFixture();try{const t=f.delivery.bindConsumed(f.input);expect(()=>f.delivery.write(t,f.input.scope,()=>{throw Error('public socket write failure');})).toThrow('public socket');expect(()=>f.delivery.write(t,f.input.scope,()=>{})).toThrow();expect(f.dispatch.inspect(f.input.id).state).toBe('unknown');expect(f.dispatch.inspectBudget(f.grantId).callsReserved).toBe(1);}finally{f.close();}
});
it('UPGRADE.T06.194 pause or cancellation cuts current stream and does not refund unknown',async()=>{
 const f=await consumedFixture();try{const t=f.delivery.bindConsumed(f.input);f.delivery.write(t,f.input.scope,()=>{});f.controller.abort();expect(()=>f.delivery.checkStream(t,f.input.scope)).toThrow();f.delivery.close(t);expect(f.dispatch.inspectBudget(f.grantId).callsReserved).toBe(1);}finally{f.close();}
});
async function tlsFixture(){
 const f=await consumedFixture(),ticket=f.delivery.bindConsumed(f.input),seen:Array<{url:string|undefined;host:string|undefined;body:string}>=[];
 const {cert,key}=publicTlsFixture('localhost');
 const upstream=createTlsServer({cert,key},async(req,res)=>{const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));seen.push({url:req.url,host:req.headers.host,body:Buffer.concat(chunks).toString()});res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: public TLS fixture\n\n');});
 await new Promise<void>(resolve=>upstream.listen(0,'127.0.0.1',resolve));
 const address=upstream.address();if(!address||typeof address==='string')throw Error('fixture listener');
 const upstreamPort=address.port;
 let gate:Promise<void>=Promise.resolve(),trust=true;
 class FixtureRelay extends ControlledCodexRelay{protected override async destination():Promise<RequestOptions>{await gate;return {hostname:'127.0.0.1',port:upstreamPort,servername:'localhost',rejectUnauthorized:true,...(trust?{ca:cert}:{})};}}
 const relay=new FixtureRelay(f.delivery,ticket,f.input.scope,f.controller.signal);
 // Only the test binds the internal server to an ephemeral loopback TCP port;
 // production listen() remains Linux/private Unix only.
 const server=(relay as unknown as {server:Server}).server;
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const local=server.address();if(!local||typeof local==='string')throw Error('fixture relay listener');
 const send=(path='/responses')=>new Promise<{status:number;body:string}>((resolve,reject)=>{const req=httpRequest({hostname:'127.0.0.1',port:local.port,path,method:'POST',headers:{Host:'127.0.0.1:46123','Content-Length':6}},res=>{const chunks:Buffer[]=[];res.on('data',x=>chunks.push(Buffer.from(x)));res.on('end',()=>resolve({status:res.statusCode!,body:Buffer.concat(chunks).toString()}));res.on('error',reject);});req.on('error',reject);req.end('public');});
 return {...f,ticket,localPort:local.port,seen,send,setGate:(value:Promise<void>)=>{gate=value;},distrust:()=>{trust=false;},stop:async()=>{relay.close();await new Promise<void>(resolve=>upstream.close(()=>resolve()));f.close();}};
}
it('UPGRADE.T06.195 real TLS relay writes through sole Dispatch and cannot replay',async()=>{const f=await tlsFixture();try{expect(await f.send()).toEqual({status:200,body:'data: public TLS fixture\n\n'});expect(f.seen).toEqual([{url:'/backend-api/codex/responses',host:'chatgpt.com',body:'public'}]);expect((await f.send()).status).toBe(403);expect(f.seen).toHaveLength(1);expect(f.dispatch.inspectBudget(f.grantId).callsReserved).toBe(1);}finally{await f.stop();}});
it('UPGRADE.T06.196 authority revoked during DNS preparation never sends upstream bytes',async()=>{const f=await tlsFixture();try{let release!:()=>void;f.setGate(new Promise<void>(resolve=>{release=resolve;}));const sent=f.send();void sent.catch(()=>{});await new Promise(resolve=>setTimeout(resolve,30));f.controller.abort();release();await sent.catch(()=>null);expect(f.seen).toHaveLength(0);expect(f.dispatch.inspectBudget(f.grantId).callsReserved).toBe(1);}finally{await f.stop();}});
it('UPGRADE.T06.197 invalid TLS peer and arbitrary path never release model bytes',async()=>{const f=await tlsFixture();try{expect((await f.send('/oauth/token')).status).toBe(403);f.distrust();expect((await f.send()).status).toBe(403);expect(f.seen).toHaveLength(0);}finally{await f.stop();}});
it('UPGRADE.T06.198 DNS public-address policy denies loopback, private, mapped and documentation destinations',()=>{for(const ip of ['127.0.0.1','10.0.0.1','100.64.0.1','169.254.169.254','192.168.1.1','192.0.2.1','198.51.100.1','203.0.113.1','224.0.0.1','::1','::ffff:127.0.0.1','fc00::1','fe80::1','2001:db8::1','2002:7f00:1::1'])expect(publicRelayAddress(ip)).toBe(false);expect(publicRelayAddress('8.8.8.8')).toBe(true);expect(publicRelayAddress('2606:4700:4700::1111')).toBe(true);});

it('UPGRADE.T06.411 real trial delivery carries opaque single-claim identity, never a JSON grant',async()=>{const f=await consumedFixture();try{const capability=f.captured();expect(capability).toBeDefined();expect(()=>claimConnectionDelivery({} as ConsumedConnectionDelivery)).toThrow();const actual=claimConnectionDelivery(capability!);expect(actual.id).toBe(f.input.id);expect(actual.binding).toEqual(f.input.binding);expect(actual.host).toEqual(f.input.host);expect(()=>claimConnectionDelivery(capability!)).toThrow();}finally{f.close();}});

it('UPGRADE.T06.416 actual SQLite consumed permit, sole stdio writer and software native child reach real TLS once',async()=>{
 const f=await tlsFixture();let control:CodexControl|undefined;
 const guard=()=>f.vault.withObservedTime(()=>f.db.transaction(()=>f.vault.assertOwnerWriteBoundary(f.expected)).immediate());
 const child=spawn(process.execPath,[fileURLToPath(new URL('./w13-software-native-trial-child.cjs',import.meta.url)),String(f.localPort)],{stdio:['pipe','pipe','pipe'],env:{}});await once(child,'spawn');
 const endpoint='stdio:/__anyvia_owned_session__/'+randomUUID(),effect=f.delivery.trialEffect(f.ticket,f.input.scope),gate=new ControlledTrialCommandGate(effect,()=>{f.delivery.trialEffect(f.ticket,f.input.scope);});
 const lease=publishControlledSession({endpoint,profile:{executable:process.execPath,home:'/public-software-home',cwd:'/public-software-workspace'},child,instanceEpoch:f.input.scope.instanceEpoch,hostId:f.input.scope.hostId,assertCurrent:guard,assertOperation:frame=>{if(frame.method==='initialize'||frame.method==='initialized')return;gate.check(frame);},stop:()=>{child.kill();}});
 try{
  control=new CodexControl(endpoint);const thread=await control.createConnectionTrial('/public-software-workspace',effect.modelId,guard);
  expect(thread.cwd).toBe('/public-software-workspace');gate.bindThread(thread.id);
  expect(await control.appendConnectionTrial(thread.id,effect.prompt,guard)).toBe('public-native-turn');expect(f.seen).toHaveLength(1);
  await expect(control.appendConnectionTrial(thread.id,effect.prompt,()=>{})).rejects.toThrow();expect(f.seen).toHaveLength(1);expect(f.dispatch.inspectBudget(f.grantId).callsReserved).toBe(1);
 }finally{control?.close();lease.close();if(control)await control.stopped;await f.stop();}
});
