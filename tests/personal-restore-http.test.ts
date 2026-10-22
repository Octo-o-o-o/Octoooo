import {expect,it} from 'vitest';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {rmSync} from 'node:fs';
import {Gateway} from '../apps/gateway/src/gateway.js';
import {mkdtempSync} from '../apps/gateway/src/windows-private-fs.js';
import {quarantinePersonalWork} from '../apps/gateway/src/adapters/sqlite/personal-schema.js';
import {localBackupConfiguration} from '../apps/gateway/src/backup-cloud/local.js';
import {fixtureBoundary} from './helpers/personal-write-fixture.js';
import {validOwnerHttpContract} from '@anyvia/contracts/owner';
const phrase='public fixture restored HTTP phrase';
for(const transport of ['node','fastify'] as const)it(`${transport} restored takeover enforces owner, exact boundary, unlocked phrase and one-time transition`,async()=>{
 const home=mkdtempSync(join(tmpdir(),'restore-http-'));const config={host:'127.0.0.1',port:0,databasePath:join(home,'db.sqlite'),eventLogPath:join(home,'events.jsonl'),providerInventoryPath:join(process.cwd(),'devices.yaml'),sourceToken:'fixture-source-token-123456',ownerToken:'fixture-owner-token-123456',pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,personalBackup:localBackupConfiguration(home),personalBackupRuntime:{envFile:join(home,'gateway.env'),resourcesRoot:process.cwd()}};
 const gateway=new Gateway(config,{transport});try{const {url}=await gateway.start();const call=(body:unknown,token=config.ownerToken)=>fetch(url+'/v3/owner/personal/vault',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  expect((await call({action:'initialize',passphrase:phrase})).status).toBe(200);quarantinePersonalWork(gateway.store.database);
  const expected=fixtureBoundary({gateway}),body={action:'accept-restore',passphrase:phrase,expected};
  expect((await call(body,config.sourceToken)).status).toBe(401);expect((await call({...body,unexpected:true})).status).toBe(400);
  expect((await call({...body,expected:{...expected,authorityEpoch:expected.authorityEpoch-1}})).status).toBe(409);
  await new Promise(resolve=>setTimeout(resolve,1100));expect((await call({...body,passphrase:'incorrect public fixture phrase'})).status).toBe(422);
  await call({action:'lock'});expect((await call({...body,expected:fixtureBoundary({gateway})})).status).toBe(423);
  await new Promise(resolve=>setTimeout(resolve,1100));expect((await call({action:'unlock',passphrase:phrase})).status).toBe(200);
  await new Promise(resolve=>setTimeout(resolve,1100));const ready={...body,expected:fixtureBoundary({gateway})},response=await call(ready);expect(response.status).toBe(200);const value=await response.json();expect(validOwnerHttpContract('personal-vault',value)).toBe(true);expect(value.restoreQuarantined).toBe(false);expect(response.headers.get('cache-control')).toContain('no-store');expect((await call(ready)).status).toBe(409);
 }finally{await gateway.stop();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
