import {constants,closeSync,fstatSync,mkdirSync,openSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import type {ControlConnector,TargetRef} from '@anyvia/connector-api';
import {MacControlledProcess,MacControlledCleanupError} from './macos-controlled-process.js';
import {acpControl,acpProfiles,type AcpProfile} from './acp-control.js';

/** No host installation directory is readable. Every sidecar is copied from an
 * exact pinned regular file; absolute argument references are rewritten only
 * when they name one of those pins. Missing dynamic libraries fail closed. */
export async function acquireMacAcpControl(input:{root:string;executable:string;files:readonly {path:string;sha256:string}[];args:readonly string[];profile:AcpProfile;target:TargetRef},signal:AbortSignal):Promise<{control:ControlConnector;scope:MacControlledProcess}>{
 if(input.files.length<1||input.files.length>64)throw Error('ACP installation closure exceeds bounds');
 const pin=input.files.find(f=>f.path===input.executable);if(!pin)throw Error('ACP executable pin missing');
 const scope=await MacControlledProcess.acquire({root:input.root,executable:input.executable,sha256:pin.sha256,relayPort:null},signal);
 try{
  const paths=new Map<string,string>([[input.executable,join(scope.root,'agent')]]);let total=0;
  for(const file of input.files){
   if(file.path===input.executable)continue;
   if(paths.has(file.path)||!file.path.startsWith('/')||resolve(file.path)!==file.path||file.path.includes('\0'))throw Error('ACP installation pin invalid');
   const fd=openSync(file.path,constants.O_RDONLY|constants.O_NOFOLLOW);let bytes:Buffer;
   try{const stat=fstatSync(fd);if(!stat.isFile()||(stat.mode&0o022)||stat.size>32*1024*1024||(total+=stat.size)>128*1024*1024)throw Error('ACP installation closure exceeds bounds');bytes=readFileSync(fd);if(bytes.length!==stat.size||createHash('sha256').update(bytes).digest('hex')!==file.sha256)throw Error('ACP installation pin changed');}finally{closeSync(fd);}
   const destination=join(scope.root,'installation',file.path.slice(1));mkdirSync(dirname(destination),{recursive:true,mode:0o700});writeFileSync(destination,bytes,{flag:'wx',mode:0o400});paths.set(file.path,destination);
  }
  const args=input.args.map(arg=>{const exact=paths.get(arg);if(exact)return exact;const equal=arg.indexOf('=');const path=equal>=0?paths.get(arg.slice(equal+1)):undefined;return path?arg.slice(0,equal+1)+path:arg;});
  if(signal.aborted)throw Error('ACP diagnostic cancelled');scope.assertCurrent();
  const env:NodeJS.ProcessEnv={HOME:scope.home,USERPROFILE:scope.home,APPDATA:scope.home,LOCALAPPDATA:scope.home,TEMP:scope.temp,TMP:scope.temp,TMPDIR:scope.temp,XDG_CONFIG_HOME:scope.home,XDG_CACHE_HOME:scope.home,GEMINI_CLI_HOME:scope.home,GEMINI_CLI_SYSTEM_SETTINGS_PATH:join(scope.home,'absent-system-settings.json'),CURSOR_CONFIG_DIR:scope.home,HERMES_HOME:scope.home,HERMES_ACP_SKIP_CONFIGURED_MCP:'1',CI:'1',NO_COLOR:'1'};
  const child=scope.spawn([...args,...acpProfiles[input.profile].args],env);
  const control=acpControl({profile:input.profile,target:input.target,executable:join(scope.root,'agent'),prefixArgs:args,cwd:scope.workspace,env,ownedChild:child});
  return {scope,control};
 }catch(error){try{await scope.close();}catch(cleanup){throw new MacControlledCleanupError(error,cleanup);}throw error;}
}
