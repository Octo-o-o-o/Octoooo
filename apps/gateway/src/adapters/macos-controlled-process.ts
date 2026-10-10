import {spawn,execFile,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {constants,copyFileSync,chmodSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync,openSync,closeSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {createServer,type AddressInfo} from 'node:net';

/** An OS boundary for a single pinned native process. Only a private home/tmp is
 * writable. The public empty workspace and executable remain read-only; no
 * unlisted executable, host home, Keychain, DNS or arbitrary network access is permitted. */
export class MacControlledCleanupError extends AggregateError {
 constructor(original:unknown,cleanup:unknown){super([original,cleanup],'Controlled process cleanup unconfirmed; retained');}
}
export interface MacControlledConfiguration {root:string;executable:string;sha256:string;relayPort:number|null;listenPort?:number;allowFork?:boolean}
const quote=(value:string)=>{if(value.includes('\0')||/[\r\n]/.test(value))throw Error('Invalid sandbox path');return JSON.stringify(value);};
function privateDirectory(path:string){const st=lstatSync(path);if(!st.isDirectory()||st.isSymbolicLink()||realpathSync(path)!==resolve(path)||st.uid!==process.getuid?.()||(st.mode&0o077))throw Error('Controlled root must be canonical and private');}
export function macControlledProfile(root:string,relayPort:number|null,executables:readonly string[]=[join(root,'agent')],listenPort?:number,allowFork=false){
 if(relayPort!==null&&(!Number.isInteger(relayPort)||relayPort<1||relayPort>65535)||listenPort!==undefined&&(!Number.isInteger(listenPort)||listenPort<1||listenPort>65535))throw Error('Controlled relay port invalid');
 const ancestors:string[]=[];for(let path=dirname(root);;path=dirname(path)){ancestors.push(path);if(path==='/')break;}
 return `(version 1)\n(deny default)\n(allow process-exec ${executables.map(p=>`(literal ${quote(p)})`).join(' ')})\n${allowFork?'(allow process-fork)\n':''}(allow signal (target same-sandbox))\n(allow file-read* (literal "/") (subpath "/System") (subpath "/usr/lib") (subpath "/usr/share/icu") (subpath ${quote(root)}) (literal "/dev/null") (literal "/dev/random") (literal "/dev/urandom") (literal "/etc") (literal "/private") (literal "/private/etc") (literal "/private/etc/grok") (literal "/etc/grok/requirements.toml") (literal "/private/etc/grok/requirements.toml"))\n(allow file-write* (subpath ${quote(join(root,'home'))}) (subpath ${quote(join(root,'tmp'))}) (literal "/dev/null"))\n(allow file-read-metadata ${ancestors.map(path=>`(literal ${quote(path)})`).join(' ')})\n(allow sysctl-read)\n${relayPort===null?'':`(allow network-outbound (remote ip "localhost:${relayPort}"))`}\n${listenPort===undefined?'':`(allow network-bind (local ip "localhost:${listenPort}"))\n(allow network-inbound (local ip "localhost:${listenPort}"))`}\n`;
}
function runProbe(profile:string,executable:string,args:string[],cwd:string){return new Promise<{code:number;stdout:string}>((done,reject)=>execFile('/usr/bin/sandbox-exec',['-f',profile,executable,...args],{cwd,env:{PATH:'/usr/bin:/bin'},timeout:3000,maxBuffer:4096},(error,stdout)=>{if(error&&typeof error.code!=='number')reject(Error('Controlled OS probe failed'));else done({code:typeof error?.code==='number'?error.code:0,stdout});}));}
export class MacControlledProcess {
 readonly root:string;readonly workspace:string;readonly home:string;readonly temp:string;
 readonly evidenceId=randomUUID();readonly profileDigest:string;
 private child:ChildProcessWithoutNullStreams|undefined;private exit:Promise<void>|undefined;
 private closing:Promise<void>|undefined;private ended=false;private readonly identity:{dev:number;ino:number};
 private constructor(root:string,private config:Readonly<MacControlledConfiguration>){this.root=root;this.workspace=join(root,'workspace');this.home=join(root,'home');this.temp=join(root,'tmp');const st=lstatSync(root);this.identity={dev:st.dev,ino:st.ino};this.profileDigest=createHash('sha256').update(macControlledProfile(root,config.relayPort,undefined,config.listenPort,config.allowFork)).update(config.sha256).digest('hex');}
 static async acquire(config:MacControlledConfiguration,signal:AbortSignal){
  if(process.platform!=='darwin'||signal.aborted)throw Error('Mac controlled process unavailable');privateDirectory(config.root);
  const source=lstatSync(config.executable);if(!source.isFile()||source.isSymbolicLink()||(source.mode&0o022)||realpathSync(config.executable)!==config.executable||!/^[a-f0-9]{64}$/.test(config.sha256))throw Error('Pinned native executable invalid');
  const lock=join(config.root,'.controlled-allocation');const fd=openSync(lock,'wx',0o600);let root:string;try{if(readdirSync(config.root).filter(n=>n.startsWith('controlled-')).length>=8)throw Error('Controlled retained runtime capacity reached');root=mkdtempSync(join(config.root,'controlled-'));chmodSync(root,0o700);}finally{closeSync(fd);rmSync(lock);}const scope=new MacControlledProcess(root,Object.freeze({...config}));
  try{
   for(const path of [scope.home,scope.temp,scope.workspace])mkdirSync(path,{mode:0o700});
   copyFileSync(config.executable,join(root,'agent'),constants.COPYFILE_EXCL);chmodSync(join(root,'agent'),0o500);
   if(createHash('sha256').update(readFileSync(join(root,'agent'))).digest('hex')!==config.sha256)throw Error('Copied executable pin changed');
   writeFileSync(join(root,'sandbox.sb'),macControlledProfile(root,config.relayPort,undefined,config.listenPort,config.allowFork),{flag:'wx',mode:0o400});
   await scope.prove(signal);return scope;
  }catch(error){try{await scope.close();}catch(cleanup){throw new MacControlledCleanupError(error,cleanup);}throw error;}
 }
 private async prove(signal:AbortSignal){
  // The probe differs only in the exact executable allowlist, never in the file
  // or socket rules. Canary data is generated for this scope, never a host secret.
  const canary=join(this.config.root,'canary-'+randomUUID()),inside=join(this.workspace,'canary');const value=randomUUID();
  writeFileSync(canary,value,{flag:'wx',mode:0o600});writeFileSync(inside,value,{flag:'wx',mode:0o400});
  const probe=join(this.root,'probe.sb');writeFileSync(probe,macControlledProfile(this.root,this.config.relayPort,['/bin/cat','/usr/bin/touch','/usr/bin/nc'],this.config.listenPort,this.config.allowFork),{flag:'wx',mode:0o400});
  const other=createServer(socket=>socket.end());await new Promise<void>((done,reject)=>{other.once('error',reject);other.listen(0,'127.0.0.1',done);});
  try{
   const permitted=await runProbe(probe,'/bin/cat',[inside],this.workspace),denied=await runProbe(probe,'/bin/cat',[canary],this.workspace);
   const write=await runProbe(probe,'/usr/bin/touch',[join(this.workspace,'denied-write')],this.workspace);
   const home=await runProbe(probe,'/usr/bin/touch',[join(this.home,'permitted-write')],this.workspace);
   const network=this.config.relayPort===null?{code:0}:await runProbe(probe,'/usr/bin/nc',['-G','1','-z','127.0.0.1',String(this.config.relayPort)],this.workspace);
   const deniedNetwork=await runProbe(probe,'/usr/bin/nc',['-G','1','-z','127.0.0.1',String((other.address() as AddressInfo).port)],this.workspace);
   const deniedExec=await runProbe(probe,'/bin/sh',['-c','exit 0'],this.workspace);
   if(signal.aborted||deniedNetwork.code===0||deniedExec.code===0||permitted.code!==0||permitted.stdout!==value||denied.code===0||write.code===0||home.code!==0||network.code!==0)throw Error('OS boundary conformance did not pass');
  }finally{other.close();rmSync(canary);rmSync(inside);rmSync(probe);}
 }
 assertCurrent(){const st=lstatSync(this.root);if(this.ended||st.dev!==this.identity.dev||st.ino!==this.identity.ino||st.isSymbolicLink()||realpathSync(this.root)!==this.root||this.child&&(this.child.exitCode!==null||this.child.signalCode!==null))throw Error('Controlled process no longer current');}
 command(args:readonly string[],env:NodeJS.ProcessEnv){this.assertCurrent();return {executable:'/usr/bin/sandbox-exec',args:['-f',join(this.root,'sandbox.sb'),join(this.root,'agent'),...args],cwd:this.workspace,env:{HOME:this.home,GROK_HOME:this.home,TMPDIR:this.temp,PATH:'/usr/bin:/bin',...env}};}
 spawn(args:readonly string[],env:NodeJS.ProcessEnv){if(this.child)throw Error('Controlled process already started');const input=this.command(args,env);this.child=spawn(input.executable,input.args,{cwd:input.cwd,env:input.env,stdio:'pipe',shell:false});this.exit=new Promise<void>(done=>this.child!.once('close',done));return this.child;}
 close():Promise<void>{if(this.closing)return this.closing;this.ended=true;return this.closing=Promise.resolve().then(async()=>{if(this.child&&this.child.exitCode===null&&this.child.signalCode===null){this.child.kill('SIGTERM');const timer=setTimeout(()=>this.child?.kill('SIGKILL'),2000);try{await Promise.race([this.exit,new Promise<never>((_,reject)=>{const deadline=setTimeout(()=>reject(Error('Controlled process exit unconfirmed; retained')),5000);deadline.unref();})]);}finally{clearTimeout(timer);}}const st=lstatSync(this.root);if(st.dev!==this.identity.dev||st.ino!==this.identity.ino||st.isSymbolicLink())throw Error('Controlled cleanup identity changed; retained');rmSync(this.root,{recursive:true});});}
}
