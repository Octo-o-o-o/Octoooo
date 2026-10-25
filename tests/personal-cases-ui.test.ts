import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit } from "playwright";
import type { Page, Route } from "playwright";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { afterEach, expect, it } from "vitest";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";


const cleanup: Array<() => Promise<void>> = [];
const engine = resolveBrowserEngine();
let observedPage:Page|null=null;
const timeline:Array<{at:number;event:string;path?:string;status?:number;enabled?:boolean}>=[];
const failures:Array<{status:number;path:string;body:string}>=[];
afterEach(async ({task}) => {
 try { if(observedPage&&!observedPage.isClosed()) { const folder=resolve("test-results/personal-cases-ui",engine,task.name.match(/T03\.\d+/)?.[0]??"unknown");mkdirSync(folder,{recursive:true});writeFileSync(resolve(folder,"diagnostic.json"),JSON.stringify({body:await observedPage.locator("body").innerText(),labels:await observedPage.locator("label").evaluateAll(labels=>labels.map(label=>({text:label.textContent?.slice(0,180),html:label.outerHTML.slice(0,250)}))),timeline,textareas:await observedPage.locator("textarea").evaluateAll(areas=>areas.filter((area):area is HTMLTextAreaElement=>area instanceof HTMLTextAreaElement).map(area=>({value:area.value.slice(0,100),length:area.value.length,labels:Array.from(area.labels??[]).map(label=>label.textContent?.slice(0,180))}))),failures},null,2));await observedPage.screenshot({path:resolve(folder,"page.png")}); } }
 finally { observedPage=null;failures.length=0;timeline.length=0;for (const close of cleanup.splice(0).reverse()) await close(); }
});
async function reviewFixture() {
 const web=await ownerWeb();cleanup.push(web.close);const gateway=await r6Gateway(undefined,{allowedOrigins:[web.url]});cleanup.push(gateway.close);
 const api=async(path:string,body?:unknown)=>{
  if(body!==undefined&&(path==="cases"||path==="case-actions")){
   const status=await (await gateway.request("/v3/owner/personal/vault",owner)).json() as {nodeId:string;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number};
   body={...body as object,expected:{nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}};
  }
  return gateway.request("/v3/owner/personal/"+path,owner,body===undefined?"GET":"POST",body);
 };
 expect((await api("vault",{action:"initialize",passphrase:"case-review-synthetic-recovery"})).status).toBe(200);
 const browser=await ({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(12000);observedPage=page;
 page.on("request",request=>{if(request.url().includes("/personal/"))timeline.push({at:Date.now(),event:"request "+request.method(),path:new URL(request.url()).pathname});});
 page.on("response",response=>{if(response.url().includes("/personal/"))timeline.push({at:Date.now(),event:"response",path:new URL(response.url()).pathname,status:response.status()});if(response.status()>=400)void response.text().then(body=>failures.push({status:response.status(),path:new URL(response.url()).pathname,body:body.slice(0,2048)})).catch(()=>undefined);});
 await page.goto(web.url);await page.getByLabel("Gateway 地址").fill(gateway.url);await page.getByRole("button",{name:"连接",exact:true}).click();await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();await page.getByRole("button",{name:"我的事项",exact:true}).click();await page.getByLabel("事项原话").waitFor();
 // Mount briefly exposes an enabled form before its initial effect sets busy (WebKit).
 // Require the actual initial Case read and its post-read vault check before holding a poll.
 await expect.poll(async()=>{
  let lastCase=-1;timeline.forEach((event,index)=>{if(event.event==="response"&&event.path==="/v3/owner/personal/cases"&&event.status===200)lastCase=index;});
  return lastCase>=0&&timeline.slice(lastCase+1).some(event=>event.event==="response"&&event.path==="/v3/owner/personal/vault"&&event.status===200)&&await page.getByLabel("事项原话").isEnabled();
 }).toBe(true);
 timeline.push({at:Date.now(),event:"fixture-ready",enabled:await page.getByLabel("事项原话").isEnabled()});
 return {page,api};
}
async function ownerWeb() {
  const root = resolve("apps/web/dist/owner");
  const server = createServer((request, response) => {
    const pathname = new URL(request.url!, "http://localhost").pathname;
    const file = resolve(root, `.${pathname === "/" ? "/index.html" : pathname}`), path = relative(root, file);
    if (path.startsWith("..") || isAbsolute(path)) { response.writeHead(404).end(); return; }
    try {
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; img-src 'self' data: blob:; object-src 'none'");
      response.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html");
      response.end(readFileSync(file));
    } catch { response.writeHead(404).end(); }
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise<void>(done => server.close(() => done())) };
}

it("UPGRADE.T03.422 real Owner Case page lost ACK, complete rules, control history and lock cleanup",{timeout:90000},async()=>{
 const {page,api}=await reviewFixture();
 await page.getByLabel("事项原话").fill("浏览器原话私密");await page.getByLabel("候选解释（可选，不授权）").fill("只是候选");await page.getByRole("button",{name:"添加期待",exact:true}).click();await page.getByLabel("期待 1",{exact:true}).fill("第一期待");await page.getByRole("button",{name:"添加期待",exact:true}).click();await page.getByLabel("期待 2",{exact:true}).fill("第二期待");await page.getByRole("button",{name:"添加硬规则",exact:true}).click();await page.getByLabel("硬规则 1",{exact:true}).fill("不准外发");await page.getByRole("button",{name:"添加硬规则",exact:true}).click();await page.getByLabel("硬规则 2",{exact:true}).fill("不准支出");
 let dropped=false;await page.route("**/v3/owner/personal/cases",async route=>{if(!dropped&&route.request().method()==="POST"){dropped=true;const actual=await route.fetch();expect(actual.status()).toBe(200);await route.abort("failed");}else await route.continue();});
 await page.getByRole("button",{name:"仅保存事项",exact:true}).click();await expect.poll(()=>dropped).toBe(true);await page.getByRole("alert").filter({hasText:"创建重试"}).waitFor();await page.getByRole("button",{name:"仅保存事项",exact:true}).click();await page.getByRole("heading",{name:"事项详情 v1",exact:true}).waitFor();
 const list=await (await api("cases?spaceId=unified")).json() as {cases:Array<{id:string;hardConstraints:string[]}>};expect(list.cases).toHaveLength(1);expect(list.cases[0]!.hardConstraints).toEqual(["不准外发","不准支出"]);
 await page.getByLabel("修订说明",{exact:true}).fill("保留全部硬规则");await page.getByRole("button",{name:"保存修订",exact:true}).click();await page.getByRole("heading",{name:"事项详情 v2",exact:true}).waitFor();
 await page.getByLabel("控制理由",{exact:true}).fill("本人核对");await page.getByRole("button",{name:"暂停事项",exact:true}).click();await page.getByRole("heading",{name:"事项详情 v3",exact:true}).waitFor();
 await page.getByRole("button",{name:"事项历史",exact:true}).click();await page.getByRole("button",{name:"查看事项版本 v1",exact:true}).click();expect(await page.getByLabel("历史事项正文").innerText()).toContain("浏览器原话私密");expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByLabel("事项原话").fill("必须在锁定时清理的草稿");expect((await api("vault",{action:"lock"})).status).toBe(200);await page.getByText("请先解锁个人资料并选择当前空间。").waitFor();expect(await page.locator("body").innerText()).not.toContain("浏览器原话私密");expect(await page.getByLabel("事项原话").count()).toBe(0);
});

it("UPGRADE.T03.423 rejected amendment preserves complete local draft and requires explicit revision review",{timeout:90000},async()=>{
 const {page,api}=await reviewFixture();
 await page.getByLabel("事项原话").fill("o".repeat(8192));await page.getByRole("button",{name:"仅保存事项",exact:true}).click();await page.getByRole("heading",{name:"事项详情 v1",exact:true}).waitFor();
 const localStatement="s".repeat(8192),localRules=["r".repeat(2048),"q".repeat(2048),"z".repeat(2048)];
 await page.getByLabel("修订说明",{exact:true}).fill(localStatement);
 for(let i=0;i<localRules.length;i++){await page.getByRole("button",{name:"添加修订后的硬规则",exact:true}).click();await page.getByLabel(`修订后的硬规则 ${i+1}`,{exact:true}).fill(localRules[i]!);}
 const rejected=page.waitForResponse(r=>r.url().endsWith("/case-actions")&&r.request().method()==="POST");await page.getByRole("button",{name:"保存修订",exact:true}).click();expect((await rejected).status()).toBe(413);
 expect(await page.getByLabel("修订说明",{exact:true}).inputValue()).toBe(localStatement);
 for(let i=0;i<localRules.length;i++)expect(await page.getByLabel(`修订后的硬规则 ${i+1}`,{exact:true}).inputValue()).toBe(localRules[i]);
 expect(await page.getByRole("button",{name:"保存修订",exact:true}).isDisabled()).toBe(true);
 await page.getByRole("button",{name:"读取当前版本并核对保留草稿",exact:true}).click();await page.getByLabel("我已核对当前版本与保留的修改，允许手动提交").check();
 await page.getByLabel("修订说明",{exact:true}).fill("保留本人修改");
 const cases=await (await api("cases?spaceId=unified")).json() as {cases:Array<{id:string;revision:number}>};const c=cases.cases[0]!;
 expect((await api("case-actions",{action:"amend",spaceId:"unified",id:c.id,revision:c.revision,input:{statement:"另一页面修改",expectations:["其他页面期待"],hardConstraints:["其他页面硬规则"]}})).status).toBe(200);
 const conflict=page.waitForResponse(r=>r.url().endsWith("/case-actions")&&r.request().method()==="POST");await page.getByRole("button",{name:"保存修订",exact:true}).click();expect((await conflict).status()).toBe(409);
 expect(await page.getByLabel("修订说明",{exact:true}).inputValue()).toBe("保留本人修改");
 await page.getByRole("button",{name:"读取当前版本并核对保留草稿",exact:true}).click();await page.getByRole("heading",{name:"事项详情 v2",exact:true}).waitFor();
 expect(await page.getByText("其他页面硬规则",{exact:true}).count()).toBe(1);
 for(let i=0;i<localRules.length;i++)expect(await page.getByLabel(`修订后的硬规则 ${i+1}`,{exact:true}).inputValue()).toBe(localRules[i]);
 expect(await page.getByRole("button",{name:"保存修订",exact:true}).isDisabled()).toBe(true);
 const evidence=resolve("test-results/personal-cases-ui",engine);mkdirSync(evidence,{recursive:true});
 await page.getByRole("region",{name:"保留的修改待核对"}).scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:resolve(evidence,"retained-amendment-review-390.png")});
 const authoritative=await (await api(`cases?spaceId=unified&id=${c.id}`)).json() as {revision:number;hardConstraints:string[]};expect(authoritative).toMatchObject({revision:2,hardConstraints:["其他页面硬规则"]});
 let amendmentPosts=0;
 await page.route("**/v3/owner/personal/case-actions",async route=>{if(route.request().method()==="POST"){amendmentPosts++;const response=await route.fetch();expect(response.status()).toBe(200);await route.abort("failed");}else await route.continue();});
 await page.getByLabel("我已核对当前版本与保留的修改，允许手动提交").check();
 const lostAck=page.waitForEvent("requestfailed",{predicate:request=>request.url().endsWith("/case-actions")&&request.method()==="POST"});await page.getByRole("button",{name:"保存修订",exact:true}).click();await lostAck;await page.getByText("本次操作未确认成功。修订说明、完整期待、硬规则和控制理由已保留；请重新读取当前版本并逐项核对，再手动提交。不会自动重发。",{exact:true}).waitFor();
 expect(await page.getByLabel("修订说明",{exact:true}).inputValue()).toBe("保留本人修改");expect(amendmentPosts).toBe(1);
 expect(await page.getByRole("button",{name:"保存修订",exact:true}).isDisabled()).toBe(true);
 const committed=await (await api(`cases?spaceId=unified&id=${c.id}`)).json() as {revision:number;hardConstraints:string[]};expect(committed).toMatchObject({revision:3,hardConstraints:localRules});
 await page.unrouteAll({behavior:"wait"});
});

it("UPGRADE.T03.424 older polling network failure cannot clear a newer Case editing session",{timeout:60000},async()=>{
 const {page}=await reviewFixture();let held:Route|null=null,release!:()=>void,settled=false,reads=0;
 await page.getByLabel("事项原话").fill("慢轮询期间保留的当前草稿");
 const barrier=new Promise<void>(resolve=>{release=resolve;});let armed=true;
 await page.route("**/v3/owner/personal/vault",async route=>{
  if(route.request().method()==="GET")reads++;
  if(armed&&route.request().method()==="GET"){armed=false;held=route;timeline.push({at:Date.now(),event:"held-vault",enabled:await page.getByLabel("事项原话").isEnabled()});await barrier;try{await route.abort("failed");}finally{settled=true;}}else await route.continue();
 });
 try {
 // Real interval time; no fake clock or invented HTTP response.
 await expect.poll(()=>held!==null,{timeout:12000}).toBe(true);
 // A second periodic tick must leave the slow predecessor alone (15s deadline).
 const since=Date.now();await expect.poll(()=>Date.now()-since,{timeout:10000,interval:100}).toBeGreaterThanOrEqual(8500);
 expect(reads).toBe(1);
 expect(await page.getByLabel("事项原话").inputValue()).toBe("慢轮询期间保留的当前草稿");
 // A real Owner lock supersedes that request and starts a new editing lifetime.
 // Periodic polls intentionally do not supersede their own slow predecessors.
 await page.getByRole("button",{name:"锁定",exact:true}).click();
 await page.getByLabel("Owner Token",{exact:true}).fill(owner);
 await page.getByRole("button",{name:"解锁",exact:true}).click();
 await page.getByRole("button",{name:"我的事项",exact:true}).click();
 await page.getByLabel("事项原话").fill("新轮询后的草稿不能被旧失败擦除");
 release();await expect.poll(()=>settled).toBe(true);
 // A real UI action provides a DOM turn after the rejected request's catch.
 await page.getByRole("button",{name:"添加期待",exact:true}).click();
 expect(await page.getByLabel("事项原话").inputValue()).toBe("新轮询后的草稿不能被旧失败擦除");
 } finally { release(); await page.unrouteAll({behavior:"wait"}); }
});

it("UPGRADE.T03.424 slow workspace polling does not abort itself or reset a Case editing session",{timeout:60000},async()=>{
 const {page}=await reviewFixture();let held:Route|null=null,release!:()=>void;
 const barrier=new Promise<void>(resolve=>{release=resolve;});let armed=true;
 await page.route("**/v3/owner/personal/vault",async route=>{
  if(armed&&route.request().method()==="GET"){armed=false;held=route;timeline.push({at:Date.now(),event:"held-vault",enabled:await page.getByLabel("事项原话").isEnabled()});await barrier;await route.continue();}else await route.continue();
 });
 try {
 // Real interval time; no fake clock or invented HTTP response.
 await expect.poll(()=>held!==null,{timeout:12000}).toBe(true);
 // The shared workspace deliberately skips a periodic tick while a read is
 // active. Cover a real second tick without reviving the obsolete overlap rule.
 const failures:string[]=[];page.on("requestfailed",request=>{if(request.url().endsWith("/vault"))failures.push(request.failure()?.errorText??"failed");});
 await page.getByLabel("事项原话").fill("慢轮询期间保留的草稿");
 await page.waitForTimeout(8500);
 expect(failures).toEqual([]);
 expect(await page.getByLabel("事项原话").inputValue()).toBe("慢轮询期间保留的草稿");
 const resumed=page.waitForResponse(r=>r.url().endsWith("/spaces")&&r.request().method()==="GET");release();await resumed;
 await page.getByRole("button",{name:"添加期待",exact:true}).click();
 expect(await page.getByLabel("事项原话").inputValue()).toBe("慢轮询期间保留的草稿");
 } finally { release(); await page.unrouteAll({behavior:"wait"}); }
});
