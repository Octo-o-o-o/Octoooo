import {test,expect} from 'vitest';
import {mkdtempSync,realpathSync,rmSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createServer,type RequestOptions} from 'node:https';
import type {AddressInfo} from 'node:net';
import {randomUUID} from 'node:crypto';
import type {PersonalConnection} from '@anyvia/contracts/types';
import {MacOpenClawScope} from '../apps/gateway/src/adapters/openclaw-macos-scope.js';
import {OpenCodeModelRelay} from '../apps/gateway/src/adapters/opencode-model-relay.js';
import type {OpenCodeModelTarget} from '../apps/gateway/src/modules/shared/opencode-model-target.js';
import {OpenClawInvocationRuntimeAdapter} from '../apps/gateway/src/adapters/openclaw-invocation-runtime.js';
import {publicTlsFixture} from './w13-public-tls-fixture.js';

test.skipIf(process.platform!=='darwin'||process.arch!=='arm64')('UPGRADE.T11.999 official Mac OpenClaw signed handshake and native response use one authenticated TLS relay under real OS scope',async()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'anyvia-openclaw-macos-'))),closureRoot=realpathSync(resolve('artifacts/native-test-runtimes/openclaw-macos-2026.9.9-npm11.21.1-mcp1.32.1')),metadata=JSON.parse(readFileSync(join(closureRoot,'closure-metadata.json'),'utf8')) as {digest:string};
 const {cert,key}=publicTlsFixture('localhost');let requests=0,writes=0,headers:unknown,relayPort=0;const events:Record<string,unknown>[]=[];
 const server=createServer({cert,key},(req,res)=>{let raw='';req.on('data',chunk=>raw+=chunk);req.on('end',()=>{requests++;headers=req.headers;expect(JSON.parse(raw).model).toBe('claude-haiku-4-5-20251001');res.writeHead(200,{'Content-Type':'text/event-stream'});const frames=[['message_start',{type:'message_start',message:{id:'msg_fixture',type:'message',role:'assistant',content:[],model:'claude-haiku-4-5-20251001',stop_reason:null,stop_sequence:null,usage:{input_tokens:10,output_tokens:0}}}],['content_block_start',{type:'content_block_start',index:0,content_block:{type:'text',text:''}}],['content_block_delta',{type:'content_block_delta',index:0,delta:{type:'text_delta',text:'PUBLIC OPENCLAW MAC TLS FIXTURE RESPONSE'}}],['content_block_stop',{type:'content_block_stop',index:0}],['message_delta',{type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:8}}],['message_stop',{type:'message_stop'}]];for(const [event,data]of frames)res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);res.end();});});
 await new Promise<void>(done=>server.listen(0,'127.0.0.1',done));const port=(server.address() as AddressInfo).port;
 class FixtureRelay extends OpenCodeModelRelay{override async listenTcp(){relayPort=await super.listenTcp();return relayPort;}protected override async destination():Promise<RequestOptions>{return{hostname:'127.0.0.1',port,servername:'localhost',ca:cert,rejectUnauthorized:true};}}
 class FixtureScope extends MacOpenClawScope{protected static override createModelRelay(target:OpenCodeModelTarget,credential:()=>string,write:(effect:()=>void)=>void,current:()=>void,signal:AbortSignal){return new FixtureRelay(target,credential,write,current,signal);}}
 const credentialFile=join(root,'credential');writeFileSync(credentialFile,'SYNTHETIC-OPENCLAW-TLS-ONLY',{mode:0o600});let scope:Awaited<ReturnType<typeof MacOpenClawScope.acquire>>|undefined;let adapter:OpenClawInvocationRuntimeAdapter|undefined;
 try{
  scope=await FixtureScope.acquire({deployment:{root,node:realpathSync(resolve('artifacts/node-runtime-cache/node-v26.8.2-darwin-arm64/bin/node')),closureRoot,closureManifest:join(closureRoot,'closure-manifest.json'),closureDigest:metadata.digest},hostId:'fixture-mac',model:{credentialFile,recipientId:'synthetic-openclaw-tls-peer',maxOutputTokens:4096,maxCostMicros:1000000}},{id:randomUUID(),spaceId:'unified',revision:1,connectionEpoch:1,hostId:'fixture-mac',profileId:'openclaw-owned-macos-anthropic',provider:'openclaw-gateway'} as PersonalConnection,new AbortController().signal,{event:e=>events.push(e),gap:()=>{throw Error('Unexpected native event gap');},closed:()=>{}});
  expect(scope.binding.bootId).toBeTruthy();expect(scope.binding.socketConnectionId).toBeTruthy();expect(scope.textCommandsDenied).toBe(true);expect(requests).toBe(0);
  expect((await fetch(`http://127.0.0.1:${relayPort}/v1/messages`,{method:'POST',body:'{}'})).status).toBe(403);expect(requests).toBe(0);
  const observations:unknown[]=[];adapter=new OpenClawInvocationRuntimeAdapter((_binding,_id,value)=>observations.push(value));adapter.attach(scope);scope.bindModelDispatch(write=>{writes++;write();});const id=randomUUID(),sessionKey='agent:main:anyvia-'+id;
  adapter.begin(scope.binding,id,{operation:'openclaw_prompt_v1',maxRequests:1,requestedSessionKey:sessionKey,prompt:'Return the public fixture phrase only.',idempotencyKey:id},write=>write());
  await expect.poll(()=>JSON.stringify(events),{timeout:40000,interval:200}).toContain('PUBLIC OPENCLAW MAC TLS FIXTURE RESPONSE');
  await expect.poll(()=>JSON.stringify(events),{timeout:10000,interval:200}).toContain('"state":"final"');
  const history=await adapter.history(scope.binding,id,0,write=>write(),new AbortController().signal);expect(JSON.stringify(history)).toContain('PUBLIC OPENCLAW MAC TLS FIXTURE RESPONSE');expect(requests).toBe(1);expect(headers).toMatchObject({'x-api-key':'SYNTHETIC-OPENCLAW-TLS-ONLY'});expect(writes).toBeGreaterThan(0);expect(observations.length).toBeGreaterThan(0);
 }catch(error){throw new Error("Native OpenClaw fixture failed: "+String(error),{cause:error});}finally{await adapter?.dispose();await scope?.close();await new Promise<void>(done=>server.close(()=>done()));if(scope){expect(readdirSync(root).filter(n=>n.startsWith('controlled-'))).toEqual([]);rmSync(root,{recursive:true,force:true});}}
},180000);
