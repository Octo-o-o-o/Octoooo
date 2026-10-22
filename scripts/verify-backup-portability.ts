/** Synthetic offline cross-platform fixture. Never point it at an existing node. */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Store} from '../apps/gateway/src/store.js';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {loadConfig} from '../apps/gateway/src/config.js';
import {backupFileCommand} from '../apps/gateway/src/backup-file.js';
import {prepareRestore} from '../apps/gateway/src/backup.js';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {exportSettings,sealSettings,openSettings,planSettings} from '../apps/gateway/src/settings-transfer.js';
const [action,directory,packageDirectory]=process.argv.slice(2);
if(!['export','import'].includes(action??'')||!directory)throw Error('Usage: export <new-fixture-directory> | import <new-fixture-directory> <package-directory>');
const home=resolve(directory),bundle=resolve(packageDirectory??directory),inner='public synthetic vault recovery phrase',outer='public synthetic archive recovery phrase';
ensurePrivateDirectory(home);
const database=join(home,'fixture.sqlite'),events=join(home,'events.jsonl'),envFile=join(home,'gateway.env');
writePrivateFileExclusive(events,'');
const env={OCTO_HOST:'127.0.0.1',OCTO_PORT:'18787',OCTO_OWNER_TOKEN:randomBytes(32).toString('hex'),OCTO_SOURCE_TOKEN:randomBytes(32).toString('hex'),OCTO_DB_PATH:database,OCTO_EVENT_LOG:events,OCTO_DEVICES_PATH:join(process.cwd(),'devices.yaml')};
writePrivateFileExclusive(envFile,Object.entries(env).map(([k,v])=>`${k}=${v}`).join('\n'));
const config=loadConfig(env,home,{envFile,resourcesRoot:process.cwd()});
if(action==='export'){
 const store=new Store(database),vault=new PersonalVault(store.database);
 try{
  await vault.initialize(inner);
  const record=vault.saveRecord({spaceId:'unified',kind:'fact',semanticKey:'portability',text:'跨平台资料 / portable private record',source:{namespace:'owner',eventId:'fixture',revision:1,actor:'owner',derivedFrom:[]},purposes:['reply'],validUntil:null,caseId:null});
  await backupFileCommand(home,config,{action:'export',path:join(home,'data.avb'),phrase:outer,confirmation:outer});
  writePrivateFileExclusive(join(home,'settings.avs'),await sealSettings(exportSettings('OCTO_ASSISTANT_LLM_MODEL=portable-fixture\nOCTO_ASSISTANT_LLM_BASE_URL=https://api.example.com\nOCTO_ASSISTANT_LLM_API_KEY=synthetic-not-a-real-key',['OCTO_ASSISTANT_LLM_MODEL','OCTO_ASSISTANT_LLM_BASE_URL','OCTO_ASSISTANT_LLM_API_KEY']),outer));
  writePrivateFileExclusive(join(home,'fixture.json'),JSON.stringify({platform:process.platform,node:process.version,recordId:record.id,nodeId:vault.status().nodeId}));
 }finally{vault.dispose();store.close();}
}else{
 const fixture=JSON.parse(readFileSync(join(bundle,'fixture.json'),'utf8')) as {platform:string;recordId:string;nodeId:string};
 const result=await backupFileCommand(home,config,{action:'import',path:join(bundle,'data.avb'),phrase:outer,vaultPhrase:inner});
 assert('activationSourceDirectory' in result);prepareRestore(result.activationSourceDirectory,join(home,'prepared'));
 const store=new Store(join(home,'prepared','octoooo.sqlite')),vault=new PersonalVault(store.database);
 try{await vault.unlock(inner);assert.equal(vault.status().restoreQuarantined,true);assert.equal(vault.status().nodeId,fixture.nodeId);assert.equal(vault.recordsByIds('unified',[fixture.recordId])[0]?.text,'跨平台资料 / portable private record');}finally{vault.dispose();store.close();}
 const pack=await openSettings(readFileSync(join(bundle,'settings.avs')),outer),plan=planSettings(pack,'',['OCTO_ASSISTANT_LLM_MODEL','OCTO_ASSISTANT_LLM_API_KEY'],'merge');
 assert.equal(plan.updates.OCTO_ASSISTANT_LLM_MODEL,'portable-fixture');assert.equal(plan.updates.OCTO_ASSISTANT_LLM_API_KEY,undefined);
 console.log(JSON.stringify({source:fixture.platform,target:process.platform,node:process.version,encryptedRecordReadable:true,oldAuthorizationsQuarantined:true,apiKeyPending:true}));
}
