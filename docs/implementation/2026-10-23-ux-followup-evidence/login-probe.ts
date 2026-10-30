import {writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
import {owner,r6Gateway} from '../../../tests/helpers/r6-gateway.js';
const candidate=process.argv[2];if(!['before','after'].includes(candidate!))throw new Error('before or after required');
const rows=[];
for(let run=0;run<3;run++){
 const gateway=await r6Gateway(),browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  await page.route('**/v*/**',async route=>{await new Promise(done=>setTimeout(done,120));await route.continue();});
  await page.goto(gateway.url+'/owner');await page.getByLabel('Owner Token').fill(owner);
  let start=0;const requests:Array<{path:string;elapsedMs:number}>=[];
  page.on('request',request=>{const path=new URL(request.url()).pathname;if(['/v1/devices','/v1/pairings','/v3/owner/personal/vault'].includes(path))requests.push({path,elapsedMs:performance.now()-start});});
  start=performance.now();await page.getByRole('button',{name:'解锁',exact:true}).click();await page.locator('[data-nav="workspace"]').waitFor({state:'attached'});
  rows.push({run,unlockMs:performance.now()-start,requests});
 }finally{await browser.close();await gateway.close();}
}
const result={candidate,runtime:process.version,latencyPerRequestMs:120,rows};
writeFileSync(`docs/implementation/2026-10-23-ux-followup-evidence/login-${candidate}.json`,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
