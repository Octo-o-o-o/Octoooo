import {expect,it} from 'vitest';
import {parse} from 'dotenv';
import {exportSettings,planSettings,sealSettings,openSettings} from '../apps/gateway/src/settings-transfer.js';
import {settingsContent,settingsCompanions,settingsRevision,parseSettingsUpdate,settingsChanges} from '../apps/gateway/src/settings-update.js';
import {settingsView,validateSetting} from '../apps/gateway/src/settings-registry.js';
const password='public fixture portable archive password';
it('settings archive authenticates header, contents and passphrase; no plaintext secrets',async()=>{
 const pack=exportSettings('OCTO_ASSISTANT_LLM_API_KEY=fixture-private-key\nOCTO_ASSISTANT_LLM_BASE_URL=https://api.example.com\nOCTO_OWNER_TOKEN=never-export', ['OCTO_ASSISTANT_LLM_API_KEY','OCTO_ASSISTANT_LLM_BASE_URL']);
 const bytes=await sealSettings(pack,password);expect(bytes.includes(Buffer.from('fixture-private-key'))).toBe(false);expect(await openSettings(bytes,password)).toEqual(pack);
 await expect(openSettings(bytes,'wrong fixture password')).rejects.toThrow();const changed=Buffer.from(bytes);changed[40]=changed[40]!^1;await expect(openSettings(changed,password)).rejects.toThrow();
 expect(JSON.stringify(pack)).not.toContain('never-export');expect(()=>exportSettings('', ['OCTO_OWNER_TOKEN'])).toThrow();
});
it('selective merge preserves target; replace only selected present keys; defaults never delete',()=>{
 const pack=exportSettings('OCTO_ASSISTANT_LLM_MODEL=source\nOCTO_QUOTA_INTERVAL_MS=600000',['OCTO_ASSISTANT_LLM_MODEL','OCTO_QUOTA_INTERVAL_MS']);
 const current='OCTO_ASSISTANT_LLM_MODEL=target\nOCTO_PORT=9898\nOCTO_OWNER_TOKEN=unchanged';
 expect(planSettings(pack,current,['OCTO_ASSISTANT_LLM_MODEL'],'merge').updates).toEqual({});
 const plan=planSettings(pack,current,['OCTO_ASSISTANT_LLM_MODEL','OCTO_PORT'],'replace');expect(plan.updates).toEqual({OCTO_ASSISTANT_LLM_MODEL:'source'});expect(parse(settingsContent(current,plan.updates))).toMatchObject({OCTO_PORT:'9898',OCTO_OWNER_TOKEN:'unchanged'});
});
it('credentials remain pending unless explicitly rebound to the same provider; paths cannot execute on import',()=>{
 const pack=exportSettings('OCTO_ASSISTANT_LLM_API_KEY=fixture-key\nOCTO_ASSISTANT_LLM_BASE_URL=https://source.example.com\nOCTO_STT_COMMAND=malicious-command',['OCTO_ASSISTANT_LLM_API_KEY','OCTO_ASSISTANT_LLM_BASE_URL','OCTO_STT_COMMAND']);
 expect(planSettings(pack,'',['OCTO_ASSISTANT_LLM_API_KEY','OCTO_STT_COMMAND'],'replace').updates).toEqual({});
 expect(()=>planSettings(pack,'',['OCTO_ASSISTANT_LLM_API_KEY'],'replace',['OCTO_ASSISTANT_LLM_API_KEY'])).toThrow(/绑定/);
 const plan=planSettings(pack,'',['OCTO_ASSISTANT_LLM_API_KEY','OCTO_ASSISTANT_LLM_BASE_URL'],'replace',['OCTO_ASSISTANT_LLM_API_KEY']);expect(plan.updates.OCTO_ASSISTANT_LLM_API_KEY).toBe('fixture-key');expect(JSON.stringify(plan.changes)).not.toContain('fixture-key');
});
it('configuration edits bind revision, redact keys and preserve parse semantics',()=>{
 const original='OCTO_PORT=9999\nOCTO_URL=http://127.0.0.1:9999\nOCTO_ASSISTANT_LLM_API_KEY="fixture\nOCTO_PORT=1234\n"\n';
 expect(()=>settingsContent(original,{OCTO_PORT:'8788'})).toThrow(/多行/);expect(()=>settingsContent(original,{OCTO_ASSISTANT_LLM_API_KEY:null})).toThrow(/多行/);
 expect(settingsCompanions(original,{OCTO_PORT:null})).toEqual({OCTO_PORT:null,OCTO_URL:'http://127.0.0.1:8787'});
 expect(()=>parseSettingsUpdate({expectedRevision:settingsRevision('different'),updates:{OCTO_PORT:'8787'}},original)).toThrow(/版本/);
 expect(()=>validateSetting('OCTO_SOURCE_TOKEN','value')).toThrow();expect(()=>validateSetting('OCTO_MAX_BODY_BYTES','32769')).toThrow();
 expect(JSON.stringify(settingsView({OCTO_ASSISTANT_LLM_API_KEY:'never-visible'}))).not.toContain('never-visible');expect(JSON.stringify(settingsChanges('',{OCTO_ASSISTANT_LLM_API_KEY:'never-visible'}))).not.toContain('never-visible');
});
it('ordinary endpoint import cannot redirect an existing credential, including implicit default bindings',()=>{
 const pack=exportSettings('OCTO_ASSISTANT_LLM_BASE_URL=https://different.example.com',['OCTO_ASSISTANT_LLM_BASE_URL']);
 for(const current of ['OCTO_ASSISTANT_LLM_API_KEY=existing-key','OCTO_ASSISTANT_LLM_API_KEY=existing-key\nOCTO_ASSISTANT_LLM_BASE_URL=https://trusted.example.com'])for(const mode of ['merge','replace']){
  if(mode==='merge'&&current.includes('BASE_URL'))expect(planSettings(pack,current,['OCTO_ASSISTANT_LLM_BASE_URL'],mode).updates).toEqual({});
  else expect(()=>planSettings(pack,current,['OCTO_ASSISTANT_LLM_BASE_URL'],mode)).toThrow(/凭据/);
 }
 expect(()=>settingsContent('OCTO_ASSISTANT_LLM_API_KEY=existing-key',{OCTO_ASSISTANT_LLM_BASE_URL:'https://new.example.com'})).toThrow();
});
