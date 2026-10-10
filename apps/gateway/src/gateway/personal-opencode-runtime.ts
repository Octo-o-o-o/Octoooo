import {OwnedOpenCodeProcesses,pinnedOpenCode} from "../adapters/opencode-owned-process.js";
import {ClientError} from "../modules/shared/client-error.js";
import type {ConnectionRuntimePort,ConnectionDiagnostic,PersonalConnection,TrustedConnectionProfile} from "../modules/shared/connection-types.js";
import type {OwnedOpenCodeProfile} from "./personal-opencode-config.js";
/** Real owned Server lifecycle. Diagnosis never claims task or account acceptance. */
export class OwnedOpenCodeConnections implements ConnectionRuntimePort {
 private managedStop:((id:string)=>Promise<void>)|undefined;
 attachManagedLifecycle(stop:(id:string)=>Promise<void>){if(this.managedStop)throw Error("OpenCode managed lifecycle already attached");this.managedStop=stop;}
 private readonly processes:OwnedOpenCodeProcesses;
 private readonly trusted:Readonly<TrustedConnectionProfile>;
 constructor(options:OwnedOpenCodeProfile){
  this.processes=new OwnedOpenCodeProcesses(options);
  this.trusted=Object.freeze({id:"opencode-owned-server-local",provider:"opencode-server",hostId:options.hostId,mode:"local_personal",experimental:true,binaryVersion:pinnedOpenCode.version,binarySHA256:this.processes.profile.binarySHA256,schemaDigest:pinnedOpenCode.schemaSHA256});
 }
 profile(id:string){if(id!==this.trusted.id)throw new ClientError("OpenCode profile unavailable",422);return this.trusted;}
 profiles(){return [this.trusted];}
 private assertConnection(c:Readonly<PersonalConnection>){
  if(c.profileId!==this.trusted.id||c.provider!==this.trusted.provider||c.hostId!==this.trusted.hostId)throw new ClientError("OpenCode original provider or host changed",409);
 }
 async diagnose(c:Readonly<PersonalConnection>,signal:AbortSignal):Promise<ConnectionDiagnostic>{
  this.assertConnection(c);
  const actual=await this.processes.diagnose({nodeId:c.nodeId,connectionId:c.id,instanceId:c.instanceId,accountBindingId:c.accountBindingId,hostId:c.hostId,profileId:c.profileId},signal);
  const observedAt=Date.now();
  return {binaryVersion:actual.version,binarySHA256:actual.binarySHA256,schemaDigest:actual.schemaSHA256,experimental:true,
   account:{state:"unknown",mode:null,vendorAccountId:null,label:null},policy:actual.policy,
   evidence:[
    {operation:"handshake",state:"passed",observedAt,detail:"Actual owned loopback Server authenticated health and pinned live OpenAPI; diagnostic process stopped"},
    {operation:"deny_configuration",state:"passed",observedAt,detail:"Actual agents report final default-deny rule; configuration observation does not establish OS or tool isolation"},
    {operation:"execution_isolation",state:"not_run",observedAt,detail:"Controlled filesystem and built-in tool scope still requires implementation and independent validation"},
    {operation:"task_roundtrip",state:"not_run",observedAt,detail:"No account authentication, task prompt or model request was performed"}
   ]};
 }
 observe(c:Readonly<PersonalConnection>){this.assertConnection(c);return {state:this.processes.observe(c.id,c.instanceId),credentials:"ephemeral" as const};}
 async stop(id:string,instanceId?:string){await this.managedStop?.(id);await this.processes.stop(id,instanceId);}
 dispose(){return this.processes.dispose();}
}
