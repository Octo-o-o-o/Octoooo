import {it,expect} from 'vitest';
import {chromium,firefox,webkit} from 'playwright';
import {randomUUID} from 'node:crypto';
import {rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdtempSync} from '../../apps/gateway/src/windows-private-fs.js';
import {Gateway} from '../../apps/gateway/src/gateway.js';
const engine=(process.env.OCTO_BROWSER_ENGINE??'chromium') as 'chromium'|'firefox'|'webkit';
it('UPGRADE.T09.112 actual Owner reminder page saves independent permission and preserves full source navigation',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'anyvia-attention-browser-'));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw Error('Unexpected fixture path');const owner='attention-browser-public-owner';
 const gateway=new Gateway({host:'127.0.0.1',port:0,databasePath:join(directory,'node.sqlite'),eventLogPath:join(directory,'events.jsonl'),providerInventoryPath:resolve('devices.yaml'),sourceToken:'attention-browser-public-source',ownerToken:owner,allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,serveWeb:true,webRoot:pathToFileURL(resolve('apps/web/dist')+'/').href});
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true}),page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(15000);const errors:string[]=[];page.on('pageerror',e=>errors.push(String(e)));
 try{const {url}=await gateway.start(),post=(path:string,body:unknown)=>fetch(url+'/v3/owner/personal/'+path,{method:'POST',headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const initialized=await post('vault',{action:'initialize',passphrase:'attention-browser-public-recovery'});expect(initialized.status).toBe(200);const status=await initialized.json(),expected={nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
  const c=await(await post('cases',{clientId:randomUUID(),spaceId:'unified',rawStatement:'真实原始事项上下文',expectations:['原始期待'],hardConstraints:[],expected})).json();
  expect((await post('case-obligations',{expected,input:{clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:'unified',kind:'question',statement:'这个问题仍需逐项处理',sourceText:'合成公开来源',responsible:{kind:'external',label:'Agent'},dueAt:null}})).status).toBe(200);
  await page.goto(url+'/owner#o-attention');await page.getByLabel('Owner Token',{exact:true}).fill(owner);await page.getByRole('button',{name:'解锁',exact:true}).click();await page.getByRole('heading',{name:'提醒与安静时间',exact:true}).waitFor();
  const enabled=page.getByRole('checkbox',{name:'允许此空间在应用内显示提醒',exact:true});await expect.poll(()=>enabled.isChecked()).toBe(false);await enabled.check();await page.getByRole('checkbox',{name:'启用静默时间',exact:true}).check();await page.getByLabel('提醒时区',{exact:true}).fill('Asia/Shanghai');await page.getByRole('button',{name:'保存提醒规则',exact:true}).click();await page.getByText('已保存提醒规则；已单独授权的设备通知也遵守此规则，不包含自动批准。',{exact:true}).waitFor();
  await page.getByRole('button',{name:'只关闭提醒',exact:true}).click();await page.getByText('已关闭此空间提醒；未取消原请求、代表权限或外部执行。',{exact:true}).waitFor();await expect.poll(()=>enabled.isChecked()).toBe(false);
  await expect.poll(async()=>{const r=await fetch(url+'/v3/owner/personal/attention-inbox?spaceId=unified',{headers:{Authorization:'Bearer '+owner}});return (await r.json()).items.length;},{timeout:5000}).toBe(1);await page.getByRole('button',{name:'重新读取规则与第一页',exact:true}).click();await expect.poll(()=>page.getByRole('button',{name:'打开原始问题与完整上下文',exact:true}).count()).toBe(1);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'核对一页提醒来源',exact:true}).click();await page.getByText('当前仅是一个样本页，不代表全量无漏报。',{exact:true}).waitFor();await page.getByRole('button',{name:'查看此事项回归摘要',exact:true}).click();await page.getByRole('region',{name:'回归摘要'}).getByText('真实原始事项上下文',{exact:true}).waitFor();await page.getByText('责任人：Agent · 来源状态：waiting_other · 比较时间后有变化',{exact:true}).waitFor();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole('button',{name:'打开原始问题与完整上下文',exact:true}).click();await page.getByText('真实原始事项上下文',{exact:true}).first().waitFor();expect(errors).toEqual([]);
 }finally{const out=resolve('artifacts/w11-w12-development/browser-results',engine,randomUUID());mkdirSync(out,{recursive:true});writeFileSync(join(out,'page.txt'),await page.locator('body').innerText());await page.screenshot({path:join(out,'page.png'),fullPage:true});await browser.close();await gateway.stop();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},60000);
