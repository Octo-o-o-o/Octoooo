import {expect,it} from 'vitest';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {mkdtempSync,rmSync} from '../src/test-support/fs-fixtures.js';
import {writePrivateFileExclusive,ensurePrivateDirectory} from '../apps/gateway/src/private-fs.js';
import {agentProfileCommand} from '../apps/gateway/src/agent-profile-editor.js';
import {backupScheduleCommand} from '../apps/gateway/src/backup-schedule.js';
import {loadConfig} from '../apps/gateway/src/config.js';
import {Store} from '../apps/gateway/src/store.js';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';

it('profile editor masks credentials, rejects stale revisions and endpoint-only credential forwarding',()=>{
 const home=mkdtempSync(join(homedir(),'.anyvia-profile-test-')),envFile=join(home,'gateway.env'),profile=join(home,'openclaw.json');
 try{
  writePrivateFileExclusive(profile,JSON.stringify({url:'wss://old.invalid',token:'synthetic-token',bindingKey:'a'.repeat(64),hostId:'fixture'}));
  writePrivateFileExclusive(envFile,`OCTO_OWNER_TOKEN=${'b'.repeat(64)}\nOCTO_SOURCE_TOKEN=${'c'.repeat(64)}\nANYVIA_OPENCLAW_CONNECTION_FILE=${profile}\n`);
  const read=agentProfileCommand(home,envFile,process.cwd(),{action:'read',key:'ANYVIA_OPENCLAW_CONNECTION_FILE'}) as {revision:string;document:Record<string,unknown>};
  expect(read.document.token).toBe('');expect(read.document.bindingKey).toBe('');
  const stage=(document:unknown,revision=read.revision)=>agentProfileCommand(home,envFile,process.cwd(),{action:'stage',key:'ANYVIA_OPENCLAW_CONNECTION_FILE',expectedRevision:revision,document});
  expect(()=>stage({...read.document,url:'wss://other.invalid'})).toThrow(/必须/);
  expect(()=>stage(read.document,'stale')).toThrow(/变化/);
  expect(()=>stage({...read.document,unknown:true})).toThrow(/fields/);
  const result=stage(read.document) as {updates:Record<string,string>};
  expect(JSON.parse(readFileSync(result.updates.ANYVIA_OPENCLAW_CONNECTION_FILE!,'utf8')).token).toBe('synthetic-token');
  expect(readFileSync(profile,'utf8')).toContain('old.invalid');
 }finally{rmSync(home,{recursive:true,force:true});}
});

it.skipIf(process.platform==='darwin')('scheduled backup uses OS-bound credentials, verifies its archive, enforces CAS and retains only owned files',async()=>{
 const root=mkdtempSync(join(homedir(),'.anyvia-schedule-test-')),home=join(root,'home');ensurePrivateDirectory(home);
 const db=join(home,'data.sqlite'),events=join(home,'events.jsonl'),envFile=join(home,'gateway.env'),directory=join(home,'archives'),store=new Store(db),vault=new PersonalVault(store.database);
 try{
  const env={OCTO_OWNER_TOKEN:randomBytes(32).toString('hex'),OCTO_SOURCE_TOKEN:randomBytes(32).toString('hex'),OCTO_DB_PATH:db,OCTO_EVENT_LOG:events,OCTO_DEVICES_PATH:join(process.cwd(),'devices.yaml')};
  writePrivateFileExclusive(envFile,Object.entries(env).map(([k,v])=>`${k}=${v}`).join('\n'));writePrivateFileExclusive(events,'');await vault.initialize('public synthetic vault phrase');
  const config=loadConfig(env,home,{envFile,resourcesRoot:process.cwd()});
  const call=(input:unknown)=>backupScheduleCommand(home,config,input) as Promise<{revision:string;credentialConfigured:boolean;lastSuccess:number;retained:number;state:string}>;
  const initial=await call({action:'read'}),phrase='public synthetic scheduled archive phrase';
  const mount=join(root,'secret-key');if(process.platform==='linux')writePrivateFileExclusive(mount,randomBytes(32));
  const saved=await call({action:'save',expectedRevision:initial.revision,enabled:true,intervalHours:24,keep:1,directory,phrase,confirmation:phrase,...(process.platform==='linux'?{mount}:{})});
  expect(saved.credentialConfigured).toBe(true);expect(readFileSync(join(home,'backup-schedule.json'),'utf8')).not.toContain(phrase);
  await expect(call({action:'forget',expectedRevision:initial.revision})).rejects.toThrow(/变化/);
  writePrivateFileExclusive(join(directory,'unrelated.avb'),'unrelated user file');
  await call({action:'run'});const done=await call({action:'run'});expect(done.lastSuccess).toBeGreaterThan(0);expect(done.retained).toBe(1);expect(done.state).toBe('verified');expect(existsSync(join(directory,'unrelated.avb'))).toBe(true);
  await expect(call({action:'forget',expectedRevision:done.revision})).rejects.toThrow(/停用/);
  const disabled=await call({action:'save',expectedRevision:done.revision,enabled:false,intervalHours:24,keep:1,directory});
  expect((await call({action:'forget',expectedRevision:disabled.revision})).credentialConfigured).toBe(false);
 }finally{vault.dispose();store.close();rmSync(root,{recursive:true,force:true});}
},120000);
