import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from '../src/test-support/fs-fixtures.js';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';
import {Gateway} from '../apps/gateway/src/gateway.js';
import type {GatewayConfig} from '../apps/gateway/src/config.js';
const reads=vi.hoisted(()=>({collect:vi.fn(async()=>({rows:[],unavailable:[],amounts:[],refreshedProviders:[]}))}));
vi.mock('../apps/gateway/src/adapters/usage/official-quota.js',()=>({collectOfficialQuota:reads.collect}));
afterEach(()=>{vi.unstubAllEnvs();reads.collect.mockClear();});
async function run(quota?:GatewayConfig['quota']){
 const dir=mkdtempSync(join(tmpdir(),'anyvia-quota-opt-in-'));
 // Enable the source factory under Vitest, but intercept the actual collector.
 // No external process, account, credential or network service is used.
 vi.stubEnv('OCTO_QUOTA_OFFICIAL','1');
 const g=new Gateway({host:'127.0.0.1',port:0,databasePath:join(dir,'test.sqlite'),eventLogPath:join(dir,'events.jsonl'),providerInventoryPath:resolve('devices.yaml'),sourceToken:randomUUID(),ownerToken:randomUUID(),allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,...(quota?{quota}:{})});
 try{await g.start();if(quota?.official)await expect.poll(()=>reads.collect.mock.calls.length).toBe(1);await g.stop();return reads.collect.mock.calls.length;}finally{await g.stop();rmSync(dir,{recursive:true,force:true});}
}
it('omitted Gateway quota configuration never starts host account discovery',async()=>{expect(await run()).toBe(0);});
it('explicitly disabled Gateway quota configuration never starts host account discovery',async()=>{expect(await run({command:null,official:false,intervalMs:300000,timeoutMs:1000,staleMs:900000,claudeUsageFile:null})).toBe(0);});
it('explicit official quota configuration still starts the configured reader',async()=>{expect(await run({command:null,official:true,intervalMs:300000,timeoutMs:1000,staleMs:900000,claudeUsageFile:null})).toBe(1);});
