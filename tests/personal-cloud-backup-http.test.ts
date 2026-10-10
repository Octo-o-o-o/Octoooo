import {rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {Gateway} from '../apps/gateway/src/gateway.js';
import {mkdtempSync} from '../apps/gateway/src/windows-private-fs.js';
import {writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {validOwnerHttpContract} from '../protocol/src/owner-contracts.js';
import type {GatewayConfig} from '../apps/gateway/src/config.js';

const phrase='public backup HTTP fixture recovery phrase',owner='public-backup-owner-fixture-token',source='public-backup-source-fixture-token';
for(const [index,transport] of (['node','fastify'] as const).entries())it(`UPGRADE.T07.${911+index} ${transport} Owner backup uses captured runtime paths, survives restart, and prepares only an isolated restore`,async()=>{
 const root=mkdtempSync(join(tmpdir(),'anyvia-backup-http-'));let gateway:Gateway|null=null,url='';
 const config:GatewayConfig={host:'127.0.0.1',port:0,databasePath:join(root,'live.sqlite'),eventLogPath:join(root,'events.jsonl'),providerInventoryPath:join(root,'devices.yaml'),sourceToken:source,ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,personalBackupRuntime:{envFile:join(root,'.env'),resourcesRoot:process.cwd()},personalBackup:{root:join(root,'control'),profiles:[{id:'local',label:'Public directory fixture',provider:'directory',directory:join(root,'export'),maxBytes:16*1024*1024,maxTotalBytes:64*1024*1024,retentionCount:2}]}};
 const call=(path:string,body?:object,token=owner)=>fetch(url+'/v3/owner/personal/'+path,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${token}`,'Octoooo-Protocol-Version':'1.1.0','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 type Job={id:string;phase:string;preparedDirectory?:string;failure?:string};
 const settle=async(id:string)=>{const until=Date.now()+20000;while(Date.now()<until){const response=await call('backup');expect(response.status).toBe(200);const status=await response.json() as {jobs:Job[]};expect(validOwnerHttpContract('personal-backup',status)).toBe(true);const job=status.jobs.find(v=>v.id===id);if(job&&['available','prepared','failed','paused'].includes(job.phase))return job;await new Promise(r=>setTimeout(r,40));}throw Error('bounded backup fixture did not settle');};
 try{
  writePrivateFileExclusive(join(root,'.env'),'\n');writePrivateFileExclusive(join(root,'devices.yaml'),readFileSync(join(process.cwd(),'devices.yaml')));
  gateway=new Gateway(config,{transport});url=(await gateway.start()).url;
  expect((await call('backup',undefined,source)).status).toBe(401);const history=await(await call('backup?history=true')).json();expect(history).toEqual({kind:'archived-jobs',items:[],nextCursor:null});expect(validOwnerHttpContract('personal-backup',history)).toBe(true);expect((await call('backup?history=true&after=invalid')).status).toBe(400);
  expect((await call('backup',{action:'backup',profileId:'local',phrase})).status).toBe(409);
  expect((await call('vault',{action:'initialize',passphrase:phrase})).status).toBe(200);
  const start=await call('backup',{action:'backup',profileId:'local',phrase});expect(start.status).toBe(200);const job=await start.json() as Job;
  expect((await settle(job.id)).phase).toBe('available');
  const catalog=await(await call('backup?profileId=local&catalog=true')).json() as {items:{id:string;dataSnapshotAt:number}[]};expect(catalog.items).toHaveLength(1);expect(catalog.items[0]!.dataSnapshotAt).toBeGreaterThan(Date.now()-30000);
  await gateway.stop();gateway=new Gateway(config,{transport});url=(await gateway.start()).url;
  expect((await(await call('backup')).json() as {jobs:Job[]}).jobs.some(j=>j.id===job.id&&j.phase==='available')).toBe(true);
  const restore=await call('backup',{action:'restore',profileId:'local',backupId:catalog.items[0]!.id,phrase});expect(restore.status).toBe(200);const copy=await settle((await restore.json() as Job).id);expect(copy.phase).toBe('prepared');expect(copy.preparedDirectory).not.toBe(config.databasePath);
  const live=await(await call('vault')).json() as {restoreQuarantined:boolean};expect(live.restoreQuarantined).toBe(false);
 }finally{await gateway?.stop();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},60000);
