import {createHash,createPublicKey,generateKeyPairSync,sign} from 'node:crypto';
import {GatewayClient,type GatewayClientOptions,type DeviceAuthTokenRecord} from '@openclaw/gateway-client';
type Hello=Parameters<NonNullable<GatewayClientOptions['onHelloOk']>>[0];
export interface OpenClawReadProfile {url:string;expectedVersion:string;token:string}
/** Ephemeral device identity, no ambient credential loading, no task/effect method. */
export class OpenClawReadonlyClient {
 private client:GatewayClient|null=null;
 private retired=false;
 private stopPromise:Promise<void>|null=null;
 private readonly profile:Readonly<OpenClawReadProfile>;
 constructor(profile:Readonly<OpenClawReadProfile>){
  this.profile=Object.freeze(structuredClone(profile));
  const url=new URL(profile.url);
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!['ws:','wss:'].includes(url.protocol)||url.protocol==='ws:'&&!['127.0.0.1','[::1]'].includes(url.hostname))throw Error('OpenClaw diagnostic requires TLS or literal loopback');
  if(profile.expectedVersion!=='2026.9.9'||!profile.token||Buffer.byteLength(profile.token)>4096||/[\r\n\0]/.test(profile.token))throw Error('Unsupported OpenClaw diagnostic profile');
 }
 async diagnose(signal:AbortSignal){
  if(this.client||this.retired||signal.aborted)throw Error('OpenClaw diagnostic instance unavailable');
  const pair=generateKeyPairSync('ed25519'),privateKeyPem=pair.privateKey.export({format:'pem',type:'pkcs8'}).toString(),publicKeyPem=pair.publicKey.export({format:'pem',type:'spki'}).toString();
  const raw=(pem:string)=>createPublicKey(pem).export({format:'der',type:'spki'}).subarray(-32);
  const identity={deviceId:createHash('sha256').update(raw(publicKeyPem)).digest('hex'),privateKeyPem,publicKeyPem};
  let stored:DeviceAuthTokenRecord|null=null,resolveHello!:(value:Hello)=>void,rejectHello!:(error:Error)=>void,helloSeen=false;
  const helloPromise=new Promise<Hello>((resolve,reject)=>{resolveHello=resolve;rejectHello=reject;});
  const current=()=>{if(this.retired||signal.aborted)throw Error('OpenClaw diagnostic retired');};
  const client=new GatewayClient({url:this.profile.url,token:this.profile.token,clientName:'cli',clientDisplayName:'Anyvia connection diagnosis',clientVersion:'0.1.0',platform:process.platform,mode:'cli',role:'operator',scopes:['operator.read'],minProtocol:4,maxProtocol:4,deviceIdentity:identity,env:{},requestTimeoutMs:15000,
   hostDeps:{
    loadOrCreateDeviceIdentity:()=>identity,
    signDevicePayload:(key,payload)=>sign(null,Buffer.from(payload),key).toString('base64url'),publicKeyRawBase64UrlFromPem:key=>raw(key).toString('base64url'),
    loadDeviceAuthToken:p=>{current();p.assertCurrent?.();if(p.signal?.aborted)throw Error('Token read cancelled');return stored;},
    storeDeviceAuthToken:p=>{current();p.assertCurrent?.();if(p.signal?.aborted||p.deviceId!==identity.deviceId||p.role!=='operator'||p.scopes.length!==1||p.scopes[0]!=='operator.read'||p.expectedToken!==undefined&&p.expectedToken!==(stored?.token??null))throw Error('OpenClaw device token binding changed');stored={token:p.token,scopes:[...p.scopes]};},
    clearDeviceAuthToken:p=>{p.assertCurrent?.();if(p.signal?.aborted)throw Error('Token clear cancelled');if(p.deviceId===identity.deviceId&&p.role==='operator'&&(p.expectedToken===undefined||p.expectedToken===stored?.token))stored=null;},
    logDebug:()=>{},logError:()=>{},
   },onHelloOk:hello=>{if(helloSeen){this.retired=true;client.stop();rejectHello(Error('OpenClaw connection replacement refused'));return;}helloSeen=true;resolveHello(hello);},onConnectError:()=>rejectHello(Error('OpenClaw handshake failed; authentication or pairing may be required')),onClose:()=>{this.retired=true;client.stop();rejectHello(Error('OpenClaw diagnostic connection closed'));}});
  this.client=client;
  const abort=()=>{this.retired=true;client.stop();rejectHello(Error('OpenClaw diagnosis cancelled'));};
  signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>{rejectHello(Error('OpenClaw handshake deadline exceeded'));client.stop();},15000);
  try{
   current();client.start();const hello=await helloPromise;clearTimeout(timer);current();
   if(hello.protocol!==4||hello.server.version!==this.profile.expectedVersion||!hello.server.connId||!hello.server.bootId||hello.auth?.role!=='operator'||hello.auth.scopes.length!==1||hello.auth.scopes[0]!=='operator.read')throw Error('OpenClaw actual protocol, version or scope differs');
   const health=await client.request<{ok?:unknown}>('health',{});current();
   if(!client.connected||health.ok!==true)throw Error('OpenClaw health or original connection changed');
   return {protocol:4 as const,version:hello.server.version,bootId:hello.server.bootId,connectionId:hello.server.connId,scope:'operator.read' as const,deviceTokenIssued:!!stored,healthObserved:true as const,account:'unknown' as const,taskRoundtrip:'not_run' as const};
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);await this.stop();stored=null;}
 }
 stop(){if(this.stopPromise)return this.stopPromise;this.retired=true;this.stopPromise=this.client?.stopAndWait({timeoutMs:5000})??Promise.resolve();return this.stopPromise;}
}
