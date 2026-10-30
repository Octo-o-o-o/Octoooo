import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {Gateway} from '../../../src/gateway.js';
import {owner,source} from '../../../tests/helpers/r6-gateway.js';
import {buildStaticAssets} from '../../../scripts/build-static-assets.mjs';
const candidates=process.argv[2]==='final'?{baseline:'test-results/contracts-split/baseline-root',candidate:'apps/web/dist'}:{baseline:'test-results/contracts-split/baseline-root',[process.argv[2]??'prototype']:'test-results/contracts-split/web/dist'};
const result=[];
for(const [candidate,relativeRoot] of Object.entries(candidates)){
 const root=resolve(relativeRoot);buildStaticAssets(join(root,'owner'));
 for(const slow of [false,true])for(let run=0;run<3;run++){
  const directory=mkdtempSync(join(tmpdir(),'anyvia-contract-probe-'));
  const gateway=new Gateway({host:'127.0.0.1',port:0,databasePath:join(directory,'state.sqlite'),eventLogPath:join(directory,'events.jsonl'),providerInventoryPath:resolve('devices.yaml'),sourceToken:source,ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,webRoot:pathToFileURL(root+'/').href});
  const address=await gateway.start(),browser=await chromium.launch({headless:true});
  try{
   const response=await fetch(address.url+'/v3/owner/personal/vault',{method:'POST',headers:{Authorization:`Bearer ${owner}`,'Content-Type':'application/json'},body:JSON.stringify({action:'initialize',passphrase:'PUBLIC contract split synthetic recovery'})});if(!response.ok)throw new Error('Initialize failed '+response.status);
   const page=await browser.newPage();page.setDefaultTimeout(30000);const cdp=await page.context().newCDPSession(page);
   if(slow){await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:200000,uploadThroughput:200000});await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});}
   const resources=()=>page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>new URL(e.name).pathname.startsWith('/owner-assets/assets/')).map(e=>{const r=e as PerformanceResourceTiming;return{path:new URL(r.name).pathname,decoded:r.decodedBodySize,encoded:r.encodedBodySize,transfer:r.transferSize};}));
   const start=performance.now();await page.goto(address.url+'/owner');await page.getByLabel('Owner Token').waitFor();const loginReadyMs=performance.now()-start,lockedResources=await resources();
   await page.getByLabel('Owner Token').fill(owner);const unlockStart=performance.now();await page.getByRole('button',{name:'解锁',exact:true}).click();await page.getByText('当前空间没有可显示的已保存记录。',{exact:true}).waitFor();const recordsMs=performance.now()-unlockStart,initialResources=await resources();
   const firstStart=performance.now();if(!await page.locator('[data-nav="backup"]').isVisible())await page.getByText('更多功能与设置',{exact:true}).click();await page.locator('[data-nav="backup"]').click();await page.getByText(/此节点尚未配置备份目标/).waitFor();const firstBackupMs=performance.now()-firstStart,usedResources=await resources();
   await page.locator('[data-nav="workspace"]').click();const warmStart=performance.now();if(!await page.locator('[data-nav="backup"]').isVisible())await page.getByText('更多功能与设置',{exact:true}).click();await page.locator('[data-nav="backup"]').click();await page.getByText(/此节点尚未配置备份目标/).waitFor();const warmBackupMs=performance.now()-warmStart;
   await page.goto('about:blank');const revisitStart=performance.now();await page.goto(address.url+'/owner');await page.getByLabel('Owner Token').waitFor();const revisitMs=performance.now()-revisitStart,revisitResources=await resources();
   const row={candidate,slow,run,loginReadyMs,recordsMs,firstBackupMs,warmBackupMs,revisitMs,lockedResources,initialResources,usedResources,revisitResources};result.push(row);console.log(JSON.stringify({...row,lockedResources:lockedResources.length,initialResources:initialResources.length,usedResources:usedResources.length,revisitResources:revisitResources.length}));
  }finally{await browser.close();await gateway.stop();rmSync(directory,{recursive:true,force:true});}
 }
}
writeFileSync(`docs/implementation/2026-10-23-contract-split-evidence/browser-${process.argv[2]??'prototype'}.json`,JSON.stringify({runtime:process.version,slow:{latencyMs:80,bytesPerSecond:200000,cpuMultiplier:4},result},null,2));
