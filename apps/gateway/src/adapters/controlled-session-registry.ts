import type {ChildProcessWithoutNullStreams} from 'node:child_process';
import {createHash} from 'node:crypto';

/** Internal process-memory capability. Never populated from configuration, RPC,
 * native output, a PID, or an arbitrary socket. Publishing belongs exclusively
 * to the verified host launcher; no public route exports this function. */
export interface ControlledStdioProfile {executable:string;home:string;cwd:string;nativeHumanRequests?:boolean;nativeLocalTools?:boolean;nativeHumanSchemaProfile?:'codex-0.162.1-user-input'}
interface Input {
 endpoint:string; profile:ControlledStdioProfile; child:ChildProcessWithoutNullStreams;
 instanceEpoch:string; hostId:string; assertCurrent:()=>void; stop:()=>void;
 assertOperation:(frame:Record<string,unknown>)=>void;
}
interface Entry {input:Input;digest:string;claimed:boolean;closed:boolean}
const entries=new Map<string,Entry>();
function current(entry:Entry){
 if(entry.closed||entry.input.child.exitCode!==null||entry.input.child.signalCode!==null||!entry.input.child.pid)throw Error('Controlled session is closed');
 entry.input.assertCurrent();
}
export function publishControlledSession(input:Input):{close:()=>void}{
 if(entries.size>=64||entries.has(input.endpoint)||!/^stdio:\/__anyvia_owned_session__\/[0-9a-f-]{36}$/.test(input.endpoint)||!input.instanceEpoch||!input.hostId)throw Error('Controlled session registration rejected');
 // Snapshot all security-relevant values; callers cannot mutate the registered
 // profile later. The current predicate still checks the actual launcher lease.
 const snapshot={...input,profile:Object.freeze({...input.profile})};
 const entry:Entry={input:snapshot,digest:createHash('sha256').update(JSON.stringify([snapshot.profile,input.hostId,input.instanceEpoch])).digest('hex'),claimed:false,closed:false};
 current(entry);entries.set(input.endpoint,entry);
 const close=()=>{if(entry.closed)return;entry.closed=true;if(entries.get(input.endpoint)===entry)entries.delete(input.endpoint);entry.input.stop();};
 input.child.once('close',close);return Object.freeze({close});
}
export function controlledSessionProfile(endpoint:string){
 const entry=entries.get(endpoint);if(!entry)return null;current(entry);
 return {profile:{...entry.input.profile},digest:entry.digest,path:endpoint};
}
export function controlledHostCwd(endpoint:string,nativeCwd:string):string{
 const entry=entries.get(endpoint);if(!entry)throw Error('Controlled session is not registered');current(entry);
 if(nativeCwd!=='/workspace')throw Error('Native cwd outside fixed controlled workspace');return entry.input.profile.cwd;
}
export function claimControlledSession(endpoint:string){
 const entry=entries.get(endpoint);if(!entry)return null;current(entry);
 if(entry.claimed)throw Error('Controlled session already has a writer');entry.claimed=true;
 const close=()=>{if(entry.closed)return;entry.closed=true;if(entries.get(endpoint)===entry)entries.delete(endpoint);entry.input.stop();};
 return Object.freeze({child:entry.input.child,generation:entry.input.instanceEpoch,
  assertCurrent:()=>current(entry),close,
  /** Only explicitly known request cwd fields have this fixed mapping. Native
   * output is never interpreted as a host filesystem path. */
  encode:(data:string)=>{
   current(entry);const frame=JSON.parse(data) as {method?:unknown;params?:Record<string,unknown>};
   if(!frame||typeof frame!=='object'||Array.isArray(frame))throw Error('Invalid controlled frame');
   if(frame.params&&Object.hasOwn(frame.params,'cwd')){
    if(!['thread/start','thread/resume','turn/start','config/read'].includes(String(frame.method))||frame.params.cwd!==entry.input.profile.cwd)throw Error('Controlled cwd outside fixed mapping');
    frame.params.cwd='/workspace';
   }
   entry.input.assertOperation(frame);
   return JSON.stringify(frame);
  }});
}
