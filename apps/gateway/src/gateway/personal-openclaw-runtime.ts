import {createHmac} from "node:crypto";
import {OpenClawReadonlyClient} from "../adapters/openclaw-readonly-client.js";
import {ClientError} from "../modules/shared/client-error.js";
import type {ConnectionRuntimePort,ConnectionDiagnostic,PersonalConnection,TrustedConnectionProfile} from "../modules/shared/connection-types.js";
import type {OpenClawConnectionProfile} from "./personal-openclaw-config.js";
const schemaDigest="64fcdc5c3ffb71410ac367ef2185ba2fd60f08301d53246b1659730396321e97";
/** Official read-only protocol client. Remote reported version is not a binary attestation. */
export class OpenClawConnections implements ConnectionRuntimePort {
 private readonly trusted:Readonly<TrustedConnectionProfile>;
 private readonly live=new Map<string,{instanceId:string;client:OpenClawReadonlyClient}>();
 private stopManaged:((id:string,instanceId?:string)=>Promise<void>)|undefined;
 attachManagedLifecycle(stop:(id:string,instanceId?:string)=>Promise<void>){if(this.stopManaged)throw Error("OpenClaw managed lifecycle already attached");this.stopManaged=stop;}
 private disposed=false;
 private readonly options:Readonly<OpenClawConnectionProfile>;
 constructor(options:Readonly<OpenClawConnectionProfile>){
  if(!/^[a-f0-9]{64}$/.test(options.bindingKey)||!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(options.hostId))throw Error("Invalid private OpenClaw binding configuration");
  this.options=Object.freeze(structuredClone(options));
  // An endpoint/token change must create a different connection; a private random HMAC
  // key prevents the public profile ID becoming a dictionary oracle for the token.
  const digest=createHmac('sha256',Buffer.from(options.bindingKey,'hex')).update(JSON.stringify([options.url,options.token,options.hostId])).digest('hex');
  this.trusted=Object.freeze({id:'openclaw-read-'+digest,provider:'openclaw-gateway',hostId:options.hostId,mode:'external_gateway',experimental:true,binaryVersion:'2026.9.9',binarySHA256:null,schemaDigest});
 }
 profile(id:string){if(id!==this.trusted.id||this.disposed)throw new ClientError('OpenClaw original installed profile unavailable',422);return this.trusted;}
 profiles(){return this.disposed?[]:[this.trusted];}
 private assertConnection(c:Readonly<PersonalConnection>){this.profile(c.profileId);if(c.provider!==this.trusted.provider||c.hostId!==this.trusted.hostId)throw new ClientError('OpenClaw provider or host changed',409);}
 async diagnose(c:Readonly<PersonalConnection>,signal:AbortSignal):Promise<ConnectionDiagnostic>{
  this.assertConnection(c);if(signal.aborted)throw new ClientError('OpenClaw diagnosis cancelled',409);
  if(this.live.size)throw new ClientError('OpenClaw diagnosis already active',409);
  const client=new OpenClawReadonlyClient({url:this.options.url,token:this.options.token,expectedVersion:'2026.9.9'}),slot={instanceId:c.instanceId,client};this.live.set(c.id,slot);
  try{
   const actual=await client.diagnose(signal);this.assertConnection(c);if(signal.aborted||this.live.get(c.id)!==slot)throw new ClientError('OpenClaw instance retired',409);
   const observedAt=Date.now();
   return {binaryVersion:actual.version,binarySHA256:null,schemaDigest,experimental:true,account:{state:'unknown',mode:null,vendorAccountId:null,label:null},policy:{readOnly:null,toolsDisabled:null,networkDisabled:null},evidence:[
    {operation:'handshake',state:'passed',observedAt,detail:'Official SDK protocol 4; exact operator.read scope and authenticated health; remote version is self-reported, binary hash unavailable'},
    {operation:'device_pairing',state:'passed',observedAt,detail:'Fresh ephemeral device identity accepted for this connection only; no reusable device credential retained'},
    {operation:'task_roundtrip',state:'not_run',observedAt,detail:'No task method exposed; remote model account, tools, history and execution isolation not verified'}
   ]};
  }catch(error){if(error instanceof ClientError)throw error;throw new ClientError('OpenClaw 只读诊断未完成；请核对来源启动、认证与设备配对状态',503);}
  finally{if(this.live.get(c.id)===slot)this.live.delete(c.id);await client.stop();}
 }
 observe(c:Readonly<PersonalConnection>){this.assertConnection(c);return {state:this.live.get(c.id)?.instanceId===c.instanceId?'running' as const:'stopped' as const,credentials:'ephemeral' as const};}
 async stop(id:string,instanceId?:string){await this.stopManaged?.(id,instanceId);const slot=this.live.get(id);if(!slot||instanceId&&slot.instanceId!==instanceId)return;this.live.delete(id);await slot.client.stop();}
 async dispose(){this.disposed=true;await Promise.all([...this.live.keys()].map(id=>this.stop(id)));}
}
