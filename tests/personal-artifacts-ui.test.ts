import {officeZip,artifactPdf} from "./helpers/artifact-documents.js";
import {createServer} from "node:http";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve,relative,isAbsolute} from "node:path";
import type {AddressInfo} from "node:net";
import {chromium,firefox,webkit} from "playwright";
import {expect,it} from "vitest";
import {resolveBrowserEngine} from "../src/test-support/browser-diagnostics.js";
import {owner,r6Gateway} from "./helpers/r6-gateway.js";

it("gateway embedded owner renders DOCX and PDF through the production worker routes", async()=>{
  const gateway=await r6Gateway(),engine=resolveBrowserEngine(),browser=await({chromium,firefox,webkit})[engine].launch({headless:true});
  const page=await browser.newPage();page.setDefaultTimeout(12000);
  try{
    expect((await gateway.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"PUBLIC embedded artifact preview recovery"})).status).toBe(200);
    const workers:Array<{path:string;status:number}>=[],external:string[]=[];
    page.on("response",response=>{if(/worker-.+\.(mjs|js)$/.test(response.url())||/pdf\.worker\.min-.+\.mjs$/.test(response.url()))workers.push({path:new URL(response.url()).pathname,status:response.status()});});
    page.on("request",request=>{if(!request.url().startsWith(gateway.url)&&!request.url().startsWith("blob:")&&!request.url().startsWith("data:"))external.push(request.url());});
    await page.goto(gateway.url+"/owner");await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
    await page.getByRole("button",{name:"成果",exact:true}).click();await page.getByRole("button",{name:"读取成果",exact:true}).waitFor();
    const upload=async(name:string,mimeType:string,buffer:Buffer)=>{
      await page.getByLabel("成果名称",{exact:true}).fill(name);await page.getByLabel("文件",{exact:true}).setInputFiles({name,mimeType,buffer});
      await page.getByRole("button",{name:"保存为新成果",exact:true}).click();await page.getByRole("heading",{name,exact:true}).waitFor();await page.getByRole("button",{name:"只读预览",exact:true}).click();
    };
    await upload("embedded.docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document",officeZip({"word/document.xml":"<w:document><w:p><w:t>PUBLIC embedded document worker</w:t></w:p></w:document>"}));
    await expect.poll(()=>page.locator(".artifact-preview pre").textContent()).toContain("PUBLIC embedded document worker");
    await upload("embedded.pdf","application/pdf",artifactPdf());
    await expect.poll(()=>page.locator(".artifact-preview img").count(),{timeout:25000}).toBe(1);
    await expect.poll(()=>page.locator(".artifact-preview img").evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(100);
    expect(workers).toHaveLength(2);expect(workers.every(worker=>worker.path.startsWith("/owner-assets/assets/")&&worker.status===200)).toBe(true);expect(external).toEqual([]);
    await page.getByRole("button",{name:"锁定",exact:true}).click();expect(await page.locator(".artifact-preview").count()).toBe(0);
  }finally{await browser.close();await gateway.close();}
});

it("UPGRADE.T11.946 real artifact page uploads immutable versions, renders hostile text safely, downloads exact bytes and restores after reload",{timeout:90000},async()=>{
  const root=resolve("apps/web/dist/owner"),server=createServer((request,response)=>{
    const pathname=new URL(request.url!,"http://localhost").pathname,file=resolve(root,"."+(pathname==="/"?"/index.html":pathname)),path=relative(root,file);
    if(path.startsWith("..")||isAbsolute(path)){response.writeHead(404).end();return;}
    try{response.setHeader("Cache-Control","no-store");response.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; img-src 'self' data: blob:; media-src blob:; object-src 'none'");response.setHeader("Content-Type",/\.m?js$/.test(file)?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".svg")?"image/svg+xml":"text/html");response.end(readFileSync(file));}catch{response.writeHead(404).end();}
  });
  await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const gateway=await r6Gateway(undefined,{allowedOrigins:[url]}),engine=resolveBrowserEngine(),browser=await ({chromium,firefox,webkit})[engine].launch({headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
  try{
    await gateway.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"synthetic-artifact-ui-recovery"});
    page.setDefaultTimeout(12000);
    await page.goto(url);await page.getByLabel("Gateway 地址").fill(gateway.url);await page.getByRole("button",{name:"连接",exact:true}).click();
    const login=async()=>{await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();await page.getByRole("button",{name:"成果",exact:true}).click();await page.getByRole("button",{name:"读取成果",exact:true}).waitFor();};await login();
    const first=Buffer.from('<script>globalThis.artifactExecuted=true</script>private first version');
    await page.getByLabel("成果名称",{exact:true}).fill("安全成果");await page.getByLabel("文件",{exact:true}).setInputFiles({name:"same.html",mimeType:"text/html",buffer:first});
    await page.getByRole("button",{name:"保存为新成果",exact:true}).click();await expect.poll(()=>page.getByRole("region",{name:"成果详情",exact:true}).count()).toBe(1);
    await page.getByRole("button",{name:"只读预览",exact:true}).click();await expect.poll(()=>page.locator(".artifact-preview pre").textContent()).toBe(first.toString());
    expect(await page.evaluate(()=>"artifactExecuted" in globalThis)).toBe(false);
    await page.getByRole("button",{name:"验收此版本",exact:true}).click();await expect.poll(()=>page.getByLabel("版本",{exact:true}).textContent()).toContain("已验收");
    const firstVersionId=await page.getByLabel("版本",{exact:true}).inputValue();
    const second=Buffer.from("second version changed bytes");await page.getByLabel("文件",{exact:true}).setInputFiles({name:"same.html",mimeType:"text/html",buffer:second});
    await page.getByRole("button",{name:"追加到当前成果的新版本",exact:true}).click();await expect.poll(()=>page.getByLabel("版本",{exact:true}).textContent()).toContain("第 2 版（最新）");
    expect(await page.getByLabel("版本",{exact:true}).textContent()).toContain("第 1 版（已验收）");
    const download=page.waitForEvent("download");await page.getByRole("button",{name:"下载此版本",exact:true}).click();const saved=await download;expect(saved.suggestedFilename()).toBe("same.html");expect(readFileSync((await saved.path())!)).toEqual(second);
    await page.getByLabel("版本",{exact:true}).selectOption(firstVersionId);await page.getByRole("button",{name:"只读预览",exact:true}).click();await expect.poll(()=>page.locator(".artifact-preview pre").textContent()).toBe(first.toString());
    await page.getByLabel("版本",{exact:true}).selectOption({label:"第 2 版（最新）"});
    // Browser-only response fixture exercises explicit revision consent; provider byte provenance is tested separately.
    let revisionPreviews=0,revisionSubmits=0;const revisionId="00000000-0000-4000-8000-000000000099";
    await page.route("**/v3/owner/personal/artifacts*",async route=>{const req=route.request();if(req.method()==="POST"&&req.postDataJSON()?.action==="request-revision"){revisionPreviews++;const body=req.postDataJSON();await route.fulfill({json:{requestId:body.input.requestId,dispatchId:revisionId,state:"draft",threadId:"ses_original",approval:{provider:"acp",previewDigest:"a".repeat(64),prompt:"Revise this exact version: "+body.input.sha256,maxCostMicros:1000000,costUnit:"subscription-request",expiresAt:Date.now()+60000}}});return;}const response=await route.fetch();if(req.method()==="GET"&&new URL(req.url()).searchParams.has("id")&&response.ok()){const body=await response.json();body.versions=body.versions.map((v:Record<string,unknown>)=>({...v,source:{kind:"agent_output",control:"verified",caseId:"00000000-0000-4000-8000-000000000098",threadId:"ses_original",turnId:null,invocationId:"00000000-0000-4000-8000-000000000097",producer:"Browser source fixture",sourceId:"native-file",connectionId:"c",instanceId:"i",runtimeInstanceEpoch:"e",connectionEpoch:1,accountBindingId:null}}));await route.fulfill({response,json:body});return;}await route.fulfill({response});});
    await page.route("**/v3/owner/personal/acp-invocations",async route=>{const body=route.request().postDataJSON();expect(body).toMatchObject({action:"submit",id:revisionId,usageConsent:true,previewDigest:"a".repeat(64)});revisionSubmits++;await route.fulfill({json:{kind:"delivery",id:revisionId,state:"unknown",execution:"unknown"}});});
    await page.reload();await page.getByLabel("Gateway 地址").fill(gateway.url);await page.getByRole("button",{name:"连接",exact:true}).click();await login();await page.getByRole("button",{name:"读取成果",exact:true}).click();await page.getByRole("button",{name:"安全成果",exact:true}).click();
    await expect.poll(()=>page.getByLabel("版本",{exact:true}).textContent()).toContain("第 2 版（最新）");
    await page.getByLabel("修改要求",{exact:true}).fill("Revise the final paragraph");await page.getByRole("button",{name:"生成修改草稿",exact:true}).click();await page.getByRole("region",{name:"确认原会话修改",exact:true}).waitFor();expect(revisionPreviews).toBe(1);expect(revisionSubmits).toBe(0);expect(await page.getByRole("region",{name:"确认原会话修改",exact:true}).innerText()).toContain("本次最多 1 次订阅调用，实际金额未知");expect(await page.getByRole("button",{name:"确认并发送到原会话",exact:true}).isDisabled()).toBe(true);await page.getByLabel("我同意本次调用及上述费用限制").check();await page.getByRole("button",{name:"确认并发送到原会话",exact:true}).click();await expect.poll(()=>revisionSubmits).toBe(1);expect(await page.getByRole("button",{name:"确认并发送到原会话",exact:true}).isDisabled()).toBe(true);
    const folder=resolve("test-results/personal-artifacts-ui",engine);mkdirSync(folder,{recursive:true});await page.screenshot({path:resolve(folder,"artifact-mobile.png"),fullPage:true});
    await page.getByRole("button",{name:"删除成果记录",exact:true}).click();
    const confirmation=page.getByRole("group",{name:"确认删除成果",exact:true});expect(await confirmation.innerText()).toContain("全部版本记录");expect(await confirmation.innerText()).toContain("原始文件仍保留");
    await confirmation.getByRole("button",{name:"保留成果",exact:true}).click();expect(await page.getByRole("region",{name:"成果详情",exact:true}).count()).toBe(1);
    await page.getByRole("button",{name:"删除成果记录",exact:true}).click();await confirmation.getByRole("button",{name:"确认删除成果及全部版本记录",exact:true}).click();
    await expect.poll(()=>page.getByRole("region",{name:"成果详情",exact:true}).count()).toBe(0);
    // Actual bundled workers render office/PDF content; no active viewer or remote document fetch.
    const external:string[]=[];page.on("request",request=>{if(!request.url().startsWith(url)&&!request.url().startsWith(gateway.url)&&!request.url().startsWith("blob:")&&!request.url().startsWith("data:"))external.push(request.url());});
    let dialogs=0;page.on("dialog",dialog=>{dialogs++;void dialog.dismiss();});
    const upload=async(name:string,mimeType:string,buffer:Buffer)=>{await page.getByLabel("成果名称",{exact:true}).fill(name);await page.getByLabel("文件",{exact:true}).setInputFiles({name,mimeType,buffer});await page.getByRole("button",{name:"保存为新成果",exact:true}).click();await expect.poll(()=>page.getByRole("heading",{name,exact:true}).count()).toBe(1);await page.getByRole("button",{name:"只读预览",exact:true}).click();};
    await upload("passive.docx","application/vnd.openxmlformats-officedocument.wordprocessingml.document",officeZip({"word/document.xml":"<w:document><w:p><w:t>Safe Word content &lt;script&gt;</w:t></w:p></w:document>"}));
    await expect.poll(()=>page.locator(".artifact-preview pre").textContent()).toContain("Safe Word content <script>");
    await upload("passive.pdf","application/pdf",artifactPdf());await expect.poll(()=>page.locator(".artifact-preview img").count(),{timeout:25000}).toBe(1);
    expect(await page.locator(".artifact-preview img").evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBeGreaterThan(100);expect(dialogs).toBe(0);expect(external).toEqual([]);
    await page.screenshot({path:resolve(folder,"artifact-pdf-mobile.png"),fullPage:true});
    await page.getByRole("button",{name:"锁定",exact:true}).click();expect(await page.getByRole("region",{name:"成果详情",exact:true}).count()).toBe(0);
  }catch(error){const folder=resolve("test-results/personal-artifacts-ui",engine);mkdirSync(folder,{recursive:true});writeFileSync(resolve(folder,"failure.txt"),await page.locator("body").innerText());await page.screenshot({path:resolve(folder,"failure.png"),fullPage:true});throw error;}finally{await browser.close();await gateway.close();await new Promise<void>(done=>server.close(()=>done()));}
});
