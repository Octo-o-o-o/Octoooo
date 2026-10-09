import {dirname,join,resolve} from "node:path";
import {realpathSync} from "node:fs";
import {createHash} from "node:crypto";
import type {ControlConnector} from "@anyvia/connector-api";
import {acpControl} from "../adapters/acp-control.js";
import {ensurePrivateDirectory,hashRegularFileNoFollow} from "../private-fs.js";
import {ClientError} from "../modules/shared/client-error.js";
import type {OwnedAcpProfile} from "./personal-acp-config.js";
/** Narrow W07 lifecycle view: the persistent PersonalConnections service remains the authority. */
interface Connection {id:string;instanceId:string;profileId:string;hostId:string;connectionEpoch:number}
export class OwnedAcpConnections {
 private readonly current=new Map<string,{instanceId:string;control:ControlConnector}>();
 private readonly installedProfiles=new Map<string,OwnedAcpProfile>();
 constructor(profiles:readonly OwnedAcpProfile[]){for(const profile of profiles){if(this.installedProfiles.has(profile.id))throw Error("Duplicate ACP profile");this.installedProfiles.set(profile.id,structuredClone(profile));}}
 profiles(){return [...this.installedProfiles.keys()].map(id=>this.profile(id));}
 profile(id:string){const p=this.installedProfiles.get(id);if(!p)throw new ClientError("ACP profile is not installed",422);return {id:p.id,provider:p.provider,hostId:p.hostId,mode:"local_personal" as const,experimental:true as const,binaryVersion:p.version,binarySHA256:p.files.find(f=>f.path===p.executable)!.sha256,schemaDigest:"d5c2fa481b792119ae52437697004cf41bf595f6de6520dce67ddde78a276605"};}
 private check(p:OwnedAcpProfile){for(const file of p.files){if(realpathSync(file.path)!==resolve(file.path)||hashRegularFileNoFollow(file.path).sha256!==file.sha256)throw new ClientError("Pinned ACP installation changed",409);}}
 private instance(c:Connection){const p=this.installedProfiles.get(c.profileId);if(!p||c.hostId!==p.hostId||! /^[a-f0-9-]{36}$/.test(c.id)||! /^[a-f0-9-]{36}$/.test(c.instanceId))throw new ClientError("ACP connection identity invalid",409);this.check(p);const prior=this.current.get(c.id);if(prior){if(prior.instanceId!==c.instanceId)throw new ClientError("Old ACP process must be stopped first",409);return prior.control;}if([...this.current.keys()].length>=p.maxRuntimes)throw new ClientError("ACP runtime capacity reached",429);
  const root=resolve(p.root);ensurePrivateDirectory(root);if(realpathSync(root)!==root)throw new ClientError("ACP private root changed",409);const home=join(root,c.instanceId),cwd=join(home,"workspace"),appdata=join(home,"appdata"),local=join(home,"local"),temp=join(home,"tmp");for(const folder of [home,cwd,appdata,local,temp])ensurePrivateDirectory(folder);
  const env:NodeJS.ProcessEnv={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,PATH:[dirname(p.executable),...(process.platform==="win32"?[join(process.env.SystemRoot??"C:\\Windows","System32")]:["/usr/bin","/bin"])].join(process.platform==="win32"?";":":"),HOME:home,USERPROFILE:home,APPDATA:appdata,LOCALAPPDATA:local,TEMP:temp,TMP:temp,XDG_CONFIG_HOME:join(home,"config"),XDG_CACHE_HOME:join(home,"cache"),GEMINI_CLI_HOME:home,GEMINI_CLI_SYSTEM_SETTINGS_PATH:join(home,"absent-system-settings.json"),CURSOR_CONFIG_DIR:home,HERMES_HOME:home,HERMES_ACP_SKIP_CONFIGURED_MCP:"1",CI:"1",NO_COLOR:"1"};
  const control=acpControl({profile:p.provider,target:{host:c.hostId,instance:c.instanceId,target:c.id},executable:p.executable,prefixArgs:p.args,cwd,env});const entry={instanceId:c.instanceId,control};this.current.set(c.id,entry);void control.stopped?.then(()=>{if(this.current.get(c.id)===entry)this.current.delete(c.id);});return control;
 }
 async diagnose(c:Connection,signal:AbortSignal){return this.probe(c,signal);}
 async authenticate(c:Connection,methodId:string,signal:AbortSignal){return this.probe(c,signal,methodId);}
 private async probe(c:Connection,signal:AbortSignal,methodId?:string){if(signal.aborted)throw new ClientError("ACP diagnostic cancelled",409);const control=this.instance(c),cancel=()=>control.close?.();signal.addEventListener("abort",cancel,{once:true});try{await control.prepare?.();if(methodId!==undefined){if(!control.authentication)throw new ClientError("Source authentication unavailable",422);await control.authentication.authenticate(methodId);}if(signal.aborted)throw new ClientError("ACP diagnostic cancelled",409);const p=this.installedProfiles.get(c.profileId)!;this.check(p);const profile=this.profile(c.profileId);return {binaryVersion:profile.binaryVersion,binarySHA256:profile.binarySHA256,schemaDigest:profile.schemaDigest,experimental:true as const,authentication:{methods:control.authentication?.methods()??[],lastResult:methodId===undefined?"not_attempted" as const:"protocol_completed" as const,storage:"provider_private_profile" as const},account:{state:"unknown" as const,mode:null,vendorAccountId:null,label:null},policy:{readOnly:null,toolsDisabled:null,networkDisabled:null},evidence:[{operation:"handshake",state:"passed" as const,observedAt:Date.now(),detail:"ACP initialize only; account and built-in tools are not verified"}],};}finally{signal.removeEventListener("abort",cancel);await this.stop(c.id,c.instanceId);}}
 /** No supplied profile currently proves built-in tool isolation. Do not promote a config boolean into evidence. */
 executionBinding():never{throw new ClientError("ACP execution requires verified OS/tool isolation; current profiles support diagnosis only",422);}
 async stop(id:string,instanceId?:string){const current=this.current.get(id);if(!current)return;if(instanceId!==undefined&&current.instanceId!==instanceId)throw new ClientError("ACP process generation changed",409);current.control.close?.();await current.control.stopped;this.current.delete(id);}
 async dispose(){await Promise.all([...this.current].map(([id,value])=>this.stop(id,value.instanceId)));}
 configurationDigest(id:string){return createHash("sha256").update(JSON.stringify(this.installedProfiles.get(id)??null)).digest("hex");}
}
