import {isAbsolute} from 'node:path';
import {readPrivateFileSync} from '../private-fs.js';
import {macClaudeScopes,type MacClaudeConfiguration,type MacClaudeScope} from '../adapters/claude-macos-scope.js';
import {macOpenCodeScopes,type MacOpenCodeConfiguration,type MacOpenCodeScope} from '../adapters/opencode-macos-scope.js';
import type {ConnectionRuntimePort,ConnectionDiagnostic,PersonalConnection,TrustedConnectionProfile} from '../modules/shared/connection-types.js';
import {compileOpenCodeModelTarget} from '../modules/shared/opencode-model-target.js';

type Configuration=MacClaudeConfiguration|MacOpenCodeConfiguration;
function parse(path:string|undefined):Configuration|undefined{
 if(path===undefined)return undefined;if(process.platform!=='darwin'||!isAbsolute(path)||path.includes('\0'))throw Error('Mac native profile requires an absolute local private file');
 const raw=readPrivateFileSync(path);if(Buffer.byteLength(raw)>16384)throw Error('Mac native profile exceeds bound');const input:unknown=JSON.parse(raw);
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid Mac native profile');const data=input as Record<string,unknown>;
 if(!['executable,hostId,profileId,root','executable,hostId,model,profileId,root'].includes(Object.keys(data).sort().join(',')))throw Error('Unknown Mac native profile field');
 for(const key of ['root','executable'])if(typeof data[key]!=='string'||!isAbsolute(data[key])||data[key].includes('\0'))throw Error('Mac native profile paths must be absolute');
 for(const key of ['profileId','hostId'])if(typeof data[key]!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(data[key]))throw Error('Mac native identity invalid');
 if(data.model!==undefined){if(!data.model||typeof data.model!=='object'||Array.isArray(data.model))throw Error('Invalid Mac native model');const model=data.model as Record<string,unknown>;
  if(Object.keys(model).sort().join(',')!=='credentialFile,maxCostMicros,maxOutputTokens,recipientId'||typeof model.credentialFile!=='string'||!isAbsolute(model.credentialFile)||model.credentialFile.includes('\0'))throw Error('Invalid Mac native credential path');
  compileOpenCodeModelTarget({recipientId:model.recipientId as string,credentialReferenceDigest:'0'.repeat(64),maxOutputTokens:model.maxOutputTokens as number,maxCostMicros:model.maxCostMicros as number},Date.now());
 }
 return structuredClone(data) as unknown as Configuration;
}
export const parseMacClaudeProfile=(path:string|undefined)=>parse(path) as MacClaudeConfiguration|undefined;
export const parseMacOpenCodeProfile=(path:string|undefined)=>parse(path) as MacOpenCodeConfiguration|undefined;
type Scope={binding:{policy:{networkDisabled:boolean}};assertCurrent():void;close():Promise<void>};
class MacNativeConnections<S extends Scope> implements ConnectionRuntimePort {
 private stopManaged:((id:string)=>Promise<void>)|undefined;private pending=new Map<string,AbortController>();private closing=new Set<Promise<void>>();private failure:unknown;private disposed=false;
 constructor(readonly scopes:{acquire(connection:Readonly<PersonalConnection>,signal:AbortSignal):Promise<S>},private readonly trusted:Readonly<TrustedConnectionProfile>){}
 profiles(){return[this.trusted];}profile(id:string){if(id!==this.trusted.id)throw Error('Mac native profile unavailable');return this.trusted;}
 attachManagedLifecycle(stop:(id:string)=>Promise<void>){if(this.stopManaged)throw Error('Mac lifecycle already attached');this.stopManaged=stop;}
 private assert(c:Readonly<PersonalConnection>){if(this.disposed||c.provider!==this.trusted.provider||c.profileId!==this.trusted.id||c.hostId!==this.trusted.hostId)throw Error('Mac native connection changed');}
 async diagnose(c:Readonly<PersonalConnection>,signal:AbortSignal):Promise<ConnectionDiagnostic>{this.assert(c);if(this.pending.has(c.id)||this.pending.size>=2)throw Error('Mac native diagnostic capacity reached');const controller=new AbortController();this.pending.set(c.id,controller);let resolve!:()=>void;const done=new Promise<void>(r=>resolve=r);this.closing.add(done);let scope:S|undefined;let outcome:ConnectionDiagnostic|undefined;let failure:unknown;
  try{scope=await this.scopes.acquire(c,AbortSignal.any([signal,controller.signal]));this.assert(c);scope.assertCurrent();const observedAt=Date.now();outcome={binaryVersion:this.trusted.binaryVersion,binarySHA256:this.trusted.binarySHA256,schemaDigest:this.trusted.schemaDigest,experimental:true,account:{state:'unknown',mode:null,vendorAccountId:null,label:null},policy:{readOnly:true,toolsDisabled:true,networkDisabled:scope.binding.policy.networkDisabled},evidence:[{operation:'handshake',state:'passed',observedAt,detail:'Pinned official native process initialized in owned macOS OS scope'},{operation:'execution_isolation',state:'passed',observedAt,detail:'Actual OS canaries reject host files, workspace writes, child executables and unrelated network endpoints; configured model relay requires exact final Dispatch'},{operation:'task_roundtrip',state:'not_run',observedAt,detail:'No vendor account or paid task is exercised by diagnosis; model TLS fixture evidence is not an account claim'}]};}
  catch(error){failure=error;}
  try{await scope?.close();}catch(error){this.failure=error;failure=error;}finally{this.pending.delete(c.id);this.closing.delete(done);resolve();}
  if(failure!==undefined)throw failure;if(!outcome)throw Error('Mac diagnostic missing result');return outcome;
 }
 observe(c:Readonly<PersonalConnection>){this.assert(c);return {state:this.pending.has(c.id)?'running' as const:'stopped' as const,credentials:'ephemeral' as const};}
 async stop(id:string){this.pending.get(id)?.abort();await this.stopManaged?.(id);await Promise.all([...this.closing]);if(this.failure!==undefined)throw this.failure;}
 async dispose(){this.disposed=true;for(const p of this.pending.values())p.abort();await Promise.all([...this.closing]);if(this.failure!==undefined)throw this.failure;}
}
export class MacClaudeConnections extends MacNativeConnections<MacClaudeScope>{constructor(config:MacClaudeConfiguration){super(macClaudeScopes(config),Object.freeze({id:config.profileId,provider:'claude-agent-sdk',hostId:config.hostId,mode:'local_personal',experimental:true,binaryVersion:'2.1.295',binarySHA256:'0116ee2e0a513900b633d9951367f18747686478e2b462805b8c31609f047f70',schemaDigest:'b10ba7961ec621b555de794525a314c4a2e541f39bef2f327d4023cfa4e220f8'}));}}
export class MacOpenCodeConnections extends MacNativeConnections<MacOpenCodeScope>{constructor(config:MacOpenCodeConfiguration){super(macOpenCodeScopes(config),Object.freeze({id:config.profileId,provider:'opencode-server',hostId:config.hostId,mode:'local_personal',experimental:true,binaryVersion:'1.18.35',binarySHA256:'8c3c351b138cfe35905ab11846a1373f1beea590aee7eda412fb765b72c79d82',schemaDigest:'46db986090aae41846cd6dbe16225a1d883f0bbcb4c48814008d3f6ce140aa5c'}));}}
