import {resolve} from "node:path";
import {realpathSync} from "node:fs";
import {createHash} from "node:crypto";
import type {PersonalConnection} from "@anyvia/contracts/types";
import {MacControlledCleanupError} from "../adapters/macos-controlled-process.js";
import {acquireMacAcpControl} from "../adapters/acp-macos-control.js";
import {ensurePrivateDirectory,hashRegularFileNoFollow} from "../private-fs.js";
import {ClientError} from "../modules/shared/client-error.js";
import type {OwnedAcpProfile} from "./personal-acp-config.js";
/** Narrow W07 lifecycle view: the persistent PersonalConnections service remains the authority. */
interface Connection {id:string;instanceId:string;profileId:string;hostId:string;connectionEpoch:number}
type Runtime=Awaited<ReturnType<typeof acquireMacAcpControl>>;
interface Entry {instanceId:string;controller:AbortController;ready:Promise<Runtime>;closing?:Promise<void>}
export class OwnedAcpConnections {
 private managed:{observe(connection:Readonly<PersonalConnection>):{state:"running"|"stopped";credentials:"ephemeral"};stopOwnedConnection(id:string):Promise<void>;dispose():Promise<void>}|undefined;
 attachManaged(managed:NonNullable<OwnedAcpConnections["managed"]>){if(this.managed)throw Error("ACP managed lifecycle already attached");this.managed=managed;}
 private readonly current=new Map<string,Entry>();
 private disposed=false;
 private readonly installedProfiles=new Map<string,OwnedAcpProfile>();
 constructor(profiles:readonly OwnedAcpProfile[]){for(const profile of profiles){if(this.installedProfiles.has(profile.id))throw Error("Duplicate ACP profile");this.installedProfiles.set(profile.id,structuredClone(profile));}}
 profiles(){return [...this.installedProfiles.keys()].map(id=>this.profile(id));}
 profile(id:string){const p=this.installedProfiles.get(id);if(!p)throw new ClientError("ACP profile is not installed",422);return {id:p.id,provider:p.provider,hostId:p.hostId,mode:"local_personal" as const,experimental:true as const,binaryVersion:p.version,binarySHA256:p.files.find(f=>f.path===p.executable)!.sha256,schemaDigest:"6449a87a3b3c42aa0abd30033fc9bd3236cd785078ad084ce3675766be09109e"};}
 private check(p:OwnedAcpProfile){for(const file of p.files){if(realpathSync(file.path)!==resolve(file.path)||hashRegularFileNoFollow(file.path).sha256!==file.sha256)throw new ClientError("Pinned ACP installation changed",409);}}
 private instance(c:Connection):Entry{
  if(this.disposed)throw new ClientError("ACP runtime disposed",409);
  if(process.platform!=="darwin")throw new ClientError("ACP diagnostics require a verified OS isolation boundary on this platform",422);
  const p=this.installedProfiles.get(c.profileId);if(!p||c.hostId!==p.hostId||! /^[a-f0-9-]{36}$/.test(c.id)||! /^[a-f0-9-]{36}$/.test(c.instanceId))throw new ClientError("ACP connection identity invalid",409);
  this.check(p);if(this.current.has(c.id))throw new ClientError("ACP diagnostic already active; stop the current generation first",409);
  if(this.current.size>=p.maxRuntimes)throw new ClientError("ACP runtime capacity reached",429);
  const root=resolve(p.root);ensurePrivateDirectory(root);if(realpathSync(root)!==root)throw new ClientError("ACP private root changed",409);
  const controller=new AbortController();
  const entry:Entry={instanceId:c.instanceId,controller,ready:Promise.resolve().then(()=>acquireMacAcpControl({root,executable:p.executable,files:p.files,args:p.args,profile:p.provider,target:{host:c.hostId,instance:c.instanceId,target:c.id}},controller.signal))};
  // Reserve before any asynchronous allocation. Concurrent probes never share a
  // transport, and stop waits for an in-flight acquisition before releasing it.
  this.current.set(c.id,entry);return entry;
 }
 async diagnose(c:Connection,signal:AbortSignal){return this.probe(c,signal);}
 async authenticate(c:Connection,methodId:string,signal:AbortSignal){return this.probe(c,signal,methodId);}
 private async probe(c:Connection,signal:AbortSignal,methodId?:string){
  if(signal.aborted)throw new ClientError("ACP diagnostic cancelled",409);
  const entry=this.instance(c),cancel=()=>{void this.stopEntry(c.id,entry).catch(()=>{});};signal.addEventListener("abort",cancel,{once:true});
  try{
   const {control,scope}=await entry.ready;if(signal.aborted||entry.controller.signal.aborted)throw new ClientError("ACP diagnostic cancelled",409);
   await control.prepare?.();if(methodId!==undefined){if(!control.authentication)throw new ClientError("Source authentication unavailable",422);await control.authentication.authenticate(methodId);}
   if(signal.aborted||entry.controller.signal.aborted)throw new ClientError("ACP diagnostic cancelled",409);scope.assertCurrent();
   const p=this.installedProfiles.get(c.profileId)!;this.check(p);const profile=this.profile(c.profileId);
   return {binaryVersion:profile.binaryVersion,binarySHA256:profile.binarySHA256,schemaDigest:profile.schemaDigest,experimental:true as const,authentication:{methods:control.authentication?.methods()??[],lastResult:methodId===undefined?"not_attempted" as const:"protocol_completed" as const,storage:"provider_private_profile" as const},account:{state:"unknown" as const,mode:null,vendorAccountId:null,label:null},policy:{readOnly:true,toolsDisabled:null,networkDisabled:true},evidence:[{operation:"handshake",state:"passed" as const,observedAt:Date.now(),detail:"ACP initialize inside verified OS file/network boundary; account and built-in tools are not verified"}],};
  }finally{signal.removeEventListener("abort",cancel);await this.stopEntry(c.id,entry);}
 }
 private stopEntry(id:string,entry:Entry):Promise<void>{
  if(entry.closing)return entry.closing;entry.controller.abort();
  return entry.closing=(async()=>{
   let runtime:Runtime;try{runtime=await entry.ready;}catch(error){if(error instanceof MacControlledCleanupError)throw error;if(this.current.get(id)===entry)this.current.delete(id);return;}
   runtime.control.close?.();const results=await Promise.allSettled([runtime.control.stopped,runtime.scope.close()]);
   // Failed cleanup remains capacity-consuming and cannot be silently replaced.
   const failed=results.find(result=>result.status==="rejected");if(failed?.status==="rejected")throw failed.reason;
   if(this.current.get(id)===entry)this.current.delete(id);
  })();
 }
 /** No supplied profile currently proves built-in tool isolation. Do not promote a config boolean into evidence. */
 executionBinding():never{throw new ClientError("ACP execution requires verified OS/tool isolation; current profiles support diagnosis only",422);}
 observe(connection:Readonly<PersonalConnection>){return this.managed?.observe(connection)??{state:"stopped" as const,credentials:"ephemeral" as const};}
 async stop(id:string,instanceId?:string){
  const current=this.current.get(id);if(current&&instanceId!==undefined&&current.instanceId!==instanceId)throw new ClientError("ACP process generation changed",409);
  const results=await Promise.allSettled([this.managed?.stopOwnedConnection(id),current?this.stopEntry(id,current):undefined]);const failed=results.find(result=>result.status==="rejected");if(failed?.status==="rejected")throw failed.reason;
 }
 async dispose(){this.disposed=true;const results=await Promise.allSettled([this.managed?.dispose(),...[...this.current].map(([id,value])=>this.stopEntry(id,value))]);const failed=results.find(result=>result.status==="rejected");if(failed?.status==="rejected")throw failed.reason;}
 configurationDigest(id:string){return createHash("sha256").update(JSON.stringify(this.installedProfiles.get(id)??null)).digest("hex");}
}
