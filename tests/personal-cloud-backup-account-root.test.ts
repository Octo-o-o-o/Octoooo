import {rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it} from 'vitest';
import {mkdtempSync} from '../apps/gateway/src/windows-private-fs.js';
import {PersonalCloudBackup} from '../apps/gateway/src/backup-cloud/service.js';
import type {BackupHttp} from '../apps/gateway/src/backup-cloud/http.js';
import type {BackupCloudProfile} from '../apps/gateway/src/backup-cloud/types.js';
it('UPGRADE.T07.924 OneDrive catalog resolves the current account app folder after every OAuth switch without an extra probe',async()=>{
 const root=mkdtempSync(join(tmpdir(),'backup-account-root-'));let service:PersonalCloudBackup|undefined;const reads:Array<{account:string;folder:string}>=[];
 try{const profile:BackupCloudProfile={id:'one',label:'Public OneDrive HTTP fixture',provider:'onedrive',credentialFile:join(root,'credential'),oauth:{clientId:'public-client',redirectUri:'http://127.0.0.1/owner'},maxBytes:1048576,maxTotalBytes:16777216,retentionCount:2};
 const transport:BackupHttp=async request=>{const json=(body:unknown,status=200)=>({status,headers:{},body:Buffer.from(JSON.stringify(body))});if(request.purpose==='microsoft-token'){const code=new URLSearchParams(request.body!.toString()).get('code')!;return json({access_token:'public-account-'+code,refresh_token:'public-refresh-'+code,token_type:'Bearer',expires_in:3600});}const account=request.headers?.Authorization?.slice('Bearer public-account-'.length)??'';expect(['A','B']).toContain(account);if(request.url.includes('/special/approot'))return json({id:'folder-'+account,parentReference:{driveId:'drive-'+account}});if(request.url.includes('/children')){const folder=new URL(request.url).pathname.split('/').at(-2)!;reads.push({account,folder});return folder==='folder-'+account?json({value:[]}):json({error:'public wrong-account fixture'},404);}throw Error('Unexpected fixture request');};
 service=new PersonalCloudBackup({root:join(root,'control'),profiles:[profile]},{boundary:()=>({nodeId:'fixture-node',epoch:'1',restrictionSequence:0,restrictionObservedAt:1}),snapshot:async()=>{throw Error('catalog must not snapshot');}},undefined,transport);
 for(const account of ['A','B','A']){const state=new URL(service.authorize('one','http://127.0.0.1').authorizationUrl).searchParams.get('state')!;await service.callback(state,account,null,new AbortController().signal);expect(await service.catalog('one')).toEqual([]);}
 expect(reads).toEqual([{account:'A',folder:'folder-A'},{account:'B',folder:'folder-B'},{account:'A',folder:'folder-A'}]);
 }finally{await service?.close();rmSync(root,{recursive:true,force:true});}
});
