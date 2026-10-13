import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {expect,it} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {parseSaydoModelConfiguration,saydoModelCredential} from '../apps/gateway/src/gateway/personal-saydo-model-config.js';
import {personalSaydoBusinessHttp} from '../apps/gateway/src/gateway/personal-saydo-business-http.js';
import {writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
it('UPGRADE.T04.914 private model config pins credential rotation and reserves the SayDo namespace',()=>{
 const root=mkdtempSync(join(tmpdir(),'saydo-config-'));try{const credentialFile=join(root,'key'),path=join(root,'model.json'),base={credentialFile,recipientId:'saydo-b1-model:public-test',maxOutputTokens:128,maxCostMicros:1000000};writePrivateFileExclusive(credentialFile,'PUBLIC-SYNTHETIC-KEY');writePrivateFileExclusive(path,JSON.stringify(base));const save=(value:unknown)=>writeFileSync(path,JSON.stringify(value));const configured=parseSaydoModelConfiguration(path)!;expect(configured.target.modelId).toBe('claude-haiku-4-5-20251001');expect(saydoModelCredential(configured)).toBe('PUBLIC-SYNTHETIC-KEY');writeFileSync(credentialFile,'PUBLIC-ROTATED-KEY');expect(()=>saydoModelCredential(configured)).toThrow('changed');save({...base,recipientId:'anyvia.local.compiler'});expect(()=>parseSaydoModelConfiguration(path)).toThrow('fields');save({...base,endpoint:'https://example.invalid'});expect(()=>parseSaydoModelConfiguration(path)).toThrow('fields');save({...base,maxOutputTokens:5000});expect(()=>parseSaydoModelConfiguration(path)).toThrow('fields');}finally{rmSync(root,{recursive:true,force:true});}
});
it('UPGRADE.T04.915 case deletion erases indexed and orphaned encrypted SayDo business jobs',async()=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);try{await vault.initialize('public SayDo erasure wiring fixture');const s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'public business erasure',expectations:[],hardConstraints:[]},'owner',expected),ids=[randomUUID(),randomUUID()];db.transaction(()=>{for(const id of ids)vault.writeCaseObject('unified','saydo-business:'+id,1,{id,spaceId:'unified',caseId:c.id,privatePayload:'PUBLIC_ERASURE_MARKER'});db.prepare('INSERT INTO personal_saydo_business_jobs(id,space_id,case_id,object_id,revision,state) VALUES(?,?,?,?,1,?)').run(ids[0],'unified',c.id,'saydo-business:'+ids[0],'active');})();cases.delete('unified',c.id,1,'owner',expected);for(const id of ids)expect(db.prepare('SELECT envelope,state FROM personal_objects WHERE id=?').get('saydo-business:'+id)).toEqual({envelope:'',state:'deleted'});expect(db.prepare('SELECT erased,quarantined FROM personal_saydo_business_jobs').get()).toEqual({erased:1,quarantined:1});}finally{vault.dispose();db.close();}
});
it('UPGRADE.T04.916 Owner business route authenticates twice and aborts an in-flight source read on disconnect',async()=>{
 const expected={nodeId:randomUUID(),authorityEpoch:1,vaultGeneration:1,restrictionSequence:0},request=new EventEmitter(),response=Object.assign(new EventEmitter(),{writableEnded:false,destroyed:false,setHeader(){}});let calls=0,replies=0,aborted=false;
 const context={owner(){calls++;},vault:{assertOwnerWriteBoundary(value:unknown){expect(value).toEqual(expected);}},readJson:async()=>({action:'status',spaceId:'unified',id:randomUUID(),revision:1,expected}),request,response,reply(){replies++;},business:{async status(_s:string,_id:string,_r:number,_e:unknown,signal:AbortSignal,owner:()=>void){owner();response.emit('close');aborted=signal.aborted;return {kind:'state'};}}};
 await personalSaydoBusinessHttp('POST',new URL('http://localhost/v3/owner/personal/saydo-business'),context as never);expect(aborted).toBe(true);expect(replies).toBe(0);expect(calls).toBe(4);expect(request.listenerCount('aborted')).toBe(0);expect(response.listenerCount('close')).toBe(0);
 context.owner=()=>{throw Error('owner revoked');};await expect(personalSaydoBusinessHttp('POST',new URL('http://localhost/v3/owner/personal/saydo-business'),context as never)).rejects.toThrow('owner revoked');
});
