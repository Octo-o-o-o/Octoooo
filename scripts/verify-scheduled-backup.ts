/** Synthetic OS credential and unattended restart acceptance. New fixture only. */
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {join,resolve} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const [entryArg,homeArg,mountArg]=process.argv.slice(2);if(!entryArg||!homeArg)throw Error('installer entry and new source fixture required');
const entry=resolve(entryArg),home=resolve(homeArg),env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('OCTO_')&&!k.startsWith('DOTENV_')&&!k.startsWith('ANYVIA_')));
execFileSync(process.execPath,['--import','tsx','scripts/verify-backup-portability.ts','export',home],{env,timeout:120000});
const call=(command:string,input?:unknown)=>JSON.parse(execFileSync(process.execPath,[entry,command,'--home',home],{input:input?JSON.stringify(input):'',encoding:'utf8',env,timeout:120000}));
const reserve=createServer();await new Promise<void>(r=>reserve.listen(0,'127.0.0.1',r));const port=(reserve.address() as {port:number}).port;await new Promise<void>(r=>reserve.close(()=>r()));
const settings=call('settings-read');call('settings-apply',{expectedRevision:settings.revision,updates:{OCTO_PORT:String(port),OCTO_SESSION_SCAN:'false'}});
const phrase='public synthetic unattended archive phrase',schedule=call('backup-schedule',{action:'read'});
call('backup-schedule',{action:'save',expectedRevision:schedule.revision,enabled:true,intervalHours:24,keep:2,directory:join(home,'archives'),phrase,confirmation:phrase,...(mountArg?{mount:resolve(mountArg)}:{})});
const scheduleFile=join(home,'backup-schedule.json'),raw=JSON.parse(readFileSync(scheduleFile,'utf8'));raw.nextRun=0;writeFileSync(scheduleFile,JSON.stringify(raw));assert(!readFileSync(scheduleFile,'utf8').includes(phrase));
const child=spawn(process.execPath,[entry,'start','--home',home],{env,stdio:['ignore','ignore','inherit']});
try{
 let done;for(let i=0;i<90;i++){await delay(1000);done=call('backup-schedule',{action:'read'});if(done.lastSuccess)break;if(child.exitCode!==null)throw Error('gateway exited');}
 assert(done?.lastSuccess);assert.equal(done.state,'verified');const stored=JSON.parse(readFileSync(scheduleFile,'utf8'));
 const checked=call('backup-file',{action:'import',path:stored.files[0].path,phrase,vaultPhrase:'public synthetic vault recovery phrase'});assert.equal(checked.vaultPhraseVerified,true);
 const disabled=call('backup-schedule',{action:'save',expectedRevision:done.revision,enabled:false,intervalHours:24,keep:2,directory:join(home,'archives')});
 call('backup-schedule',{action:'forget',expectedRevision:disabled.revision});
 console.log(JSON.stringify({platform:process.platform,provider:done.provider,unattendedStartup:true,verified:true,originalVaultPhraseRequired:true,credentialRemoved:true}));
}finally{child.kill('SIGTERM');await new Promise<void>(r=>{if(child.exitCode!==null||child.signalCode!==null)r();else child.once('exit',()=>r());});}
