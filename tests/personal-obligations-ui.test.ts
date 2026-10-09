import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit, type Page } from "playwright";
import { afterEach, expect, it } from "vitest";
import type { PersonalCase, PersonalObligationList, PersonalVaultStatus } from "@anyvia/contracts/types";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";
const engine=resolveBrowserEngine(), cleanup:Array<()=>Promise<void>>=[];
let observed:Page|null=null;
afterEach(async({task})=>{try{if(observed&&!observed.isClosed()){const dir=resolve("test-results/personal-obligations-ui",engine,task.name.match(/T03\.\d+/)?.[0]??"unknown");mkdirSync(dir,{recursive:true});writeFileSync(resolve(dir,"body.txt"),await observed.locator("body").innerText());await observed.screenshot({path:resolve(dir,"390.png")});}}finally{observed=null;for(const close of cleanup.splice(0).reverse())await close();}});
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

async function fixture(){
 const web=await ownerWeb();cleanup.push(web.close);const gateway=await r6Gateway(undefined,{allowedOrigins:[web.url]});cleanup.push(gateway.close);
 const api=async(path:string,body?:object)=>{if(body&&["spaces","cases","case-actions","case-obligations","case-obligation-actions"].includes(path)){const status=await(await gateway.request("/v3/owner/personal/vault",owner)).json() as PersonalVaultStatus;body={...body,expected:{nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}};}return gateway.request("/v3/owner/personal/"+path,owner,body?"POST":"GET",body);};
 expect((await api("vault",{action:"initialize",passphrase:"obligation-browser-synthetic-recovery"})).status).toBe(200);
 const c=await(await api("cases",{clientId:crypto.randomUUID(),spaceId:"unified",rawStatement:"真实浏览器责任事项",expectations:["本人验收"],hardConstraints:[]})).json() as PersonalCase;
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());const page=await browser.newPage({viewport:{width:390,height:844}});observed=page;page.setDefaultTimeout(12000);
 await page.goto(web.url);await page.getByLabel("Gateway 地址").fill(gateway.url);await page.getByRole("button",{name:"连接",exact:true}).click();await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();await page.getByRole("button",{name:"我的事项",exact:true}).click();await page.getByRole("button",{name:/真实浏览器责任事项 ·/}).click();await page.getByRole("button",{name:"责任与本人验收",exact:true}).click();await expect.poll(()=>page.getByRole("button",{name:"重新读取事项与责任"}).isEnabled()).toBe(true);
 const list=async()=>await(await api(`case-obligations?spaceId=unified&caseId=${c.id}`)).json() as PersonalObligationList;
 const item=async()=> (await list()).obligations[0]!;
 const action=async(kind:string,extra:object={})=>{const o=await item();return api("case-obligation-actions",{caseId:c.id,spaceId:"unified",id:o.id,revision:o.revision,action:{kind,...extra}});};
 return{page,api,c,list,item,action};
}
async function create(page:Page){await page.getByLabel("责任原话",{exact:true}).fill("保留未答原话");await page.getByLabel("本人转述的来源原文",{exact:true}).fill("原始转述并非外部完成证明");await page.getByLabel("责任方名称",{exact:true}).fill("外部工作方");await page.getByRole("button",{name:"保存责任",exact:true}).click();await page.getByRole("heading",{name:"责任详情",exact:true}).waitFor();}
async function decide(page:Page,kind:string,reason:string){await page.getByLabel("责任操作",{exact:true}).selectOption(kind);await page.getByLabel("裁决理由与依据",{exact:true}).fill(reason);if(kind==="defer")await page.getByLabel("本人明确延期但不设置新期限").check();const response=page.waitForResponse(r=>r.url().endsWith("/case-obligation-actions")&&r.request().method()==="POST");await page.getByRole("button",{name:"提交本人裁决",exact:true}).click();expect((await response).status()).toBe(200);await expect.poll(()=>page.getByRole("button",{name:"提交本人裁决",exact:true}).isEnabled()).toBe(true);}
async function closure(page:Page){await page.getByRole("button",{name:"返回责任列表",exact:true}).click();await page.getByRole("button",{name:"进入本人验收与关闭",exact:true}).click();await page.getByLabel("关闭事项理由",{exact:true}).fill("本人明确验收");await page.getByLabel("本人验收说明",{exact:true}).fill("仅关闭本地，外部仍未知");}
async function prepare(page:Page,status=200){const response=page.waitForResponse(r=>r.url().endsWith("/case-actions")&&r.request().method()==="POST");await page.getByRole("button",{name:"核验全部责任并准备关闭",exact:true}).click();expect((await response).status()).toBe(status);if(status===200)await page.getByRole("heading",{name:"本人最终确认",exact:true}).waitFor();}
it("UPGRADE.T03.460 real responsibility full text attention history and explicit business decisions",{timeout:90000},async()=>{
 const{page,item}=await fixture();await create(page);expect((await item()).source.verification).toBe("unverified");expect(await page.getByLabel("事项责任完整页面").innerText()).toContain("原始转述并非外部完成证明");
 await page.getByRole("button",{name:"仅标为已读",exact:true}).click();await expect.poll(async()=>Boolean((await item()).attention.readAt)).toBe(true);await expect.poll(()=>page.getByRole("button",{name:"仅标为已读",exact:true}).isEnabled()).toBe(true);
 const later=new Date(Date.now()+3600000);later.setMinutes(later.getMinutes()-later.getTimezoneOffset());await page.getByLabel("稍后提醒时间").fill(later.toISOString().slice(0,16));await page.getByRole("button",{name:"仅设置稍后提醒",exact:true}).click();await expect.poll(async()=>Boolean((await item()).attention.laterUntil)).toBe(true);expect(await item()).toMatchObject({state:"waiting_other",dueAt:null,resolution:null});
 await expect.poll(()=>page.getByRole("button",{name:"提交本人裁决",exact:true}).isEnabled()).toBe(true);
 for(const [kind,state] of [["defer","deferred"],["abandon","abandoned"],["dispute","disputed"],["reopen","waiting_other"],["resolve","resolved"]]){await decide(page,kind!,"本人理由："+kind);expect((await item()).state).toBe(state);}
 await page.getByRole("button",{name:"查看完整责任历史",exact:true}).click();await page.getByRole("button",{name:"查看责任版本 v1",exact:true}).click();await expect.poll(()=>page.getByLabel("历史责任全文").innerText()).toContain("原始转述并非外部完成证明");expect(await page.getByLabel("历史责任全文").innerText()).toContain("尚无裁决");await page.goBack();await page.getByRole("heading",{name:"责任详情",exact:true}).waitFor();expect(await page.getByLabel("历史责任全文").count()).toBe(0);expect(JSON.stringify(await page.evaluate(()=>history.state))).not.toContain("保留未答原话");expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
it("UPGRADE.T03.461 unanswered cannot close and individual exception acceptance requires a second explicit confirmation",{timeout:90000},async()=>{
 const{page,api,c}=await fixture();await create(page);await closure(page);await prepare(page,409);expect(await page.getByLabel("关闭事项最终确认").count()).toBe(0);
 await page.getByRole("button",{name:/未答问题 · 保留未答原话 · 待对方/}).click();await decide(page,"defer","本人接受无期限等待");await closure(page);await prepare(page,409);await page.getByLabel(/本人逐项接受此延期/).check();await prepare(page);
 expect((await(await api(`cases?spaceId=unified&id=${c.id}`)).json() as PersonalCase).state).not.toBe("closed");expect(await page.getByRole("button",{name:"本人确认关闭事项",exact:true}).isDisabled()).toBe(true);
 await page.getByLabel("我确认所示本人验收和逐项例外，关闭本地事项；外部状态仍未知").check();await page.getByRole("button",{name:"本人确认关闭事项",exact:true}).click();await page.getByLabel("重开事项理由").waitFor();expect((await(await api(`cases?spaceId=unified&id=${c.id}`)).json() as PersonalCase)).toMatchObject({state:"closed",remote:{state:"unknown"}});
 await page.getByLabel("重开事项理由").fill("本人发现新问题");await page.getByRole("button",{name:"本人重开事项",exact:true}).click();await page.getByRole("button",{name:"进入本人验收与关闭",exact:true}).waitFor();expect((await(await api(`cases?spaceId=unified&id=${c.id}`)).json() as PersonalCase).state).not.toBe("closed");
});
it("UPGRADE.T03.462 conflicting obligation revision preserves judgment and stale closure proof fails closed",{timeout:90000},async()=>{
 const{page,action,item,api,c}=await fixture();await create(page);await page.getByLabel("裁决理由与依据",{exact:true}).fill("必须保留的本人判断");expect((await action("dispute",{reason:"其他页面裁决"})).status).toBe(200);
 const rejected=page.waitForResponse(r=>r.url().endsWith("/case-obligation-actions"));await page.getByRole("button",{name:"提交本人裁决",exact:true}).click();expect((await rejected).status()).toBe(409);await page.getByRole("button",{name:"重读责任并核对",exact:true}).waitFor();expect(await page.getByLabel("裁决理由与依据",{exact:true}).inputValue()).toBe("必须保留的本人判断");expect(await page.getByRole("button",{name:"提交本人裁决",exact:true}).isDisabled()).toBe(true);
 await page.getByRole("button",{name:"重读责任并核对",exact:true}).click();await page.getByLabel("我已核对责任当前版本和保留的修改").check();await decide(page,"resolve","必须保留的本人判断");expect((await item()).state).toBe("resolved");await closure(page);await prepare(page);expect((await action("read")).status).toBe(200);
 await page.getByLabel("我确认所示本人验收和逐项例外，关闭本地事项；外部状态仍未知").check();const conflict=page.waitForResponse(r=>r.url().endsWith("/case-actions"));await page.getByRole("button",{name:"本人确认关闭事项",exact:true}).click();expect((await conflict).status()).toBe(409);await expect.poll(()=>page.getByLabel("关闭事项最终确认").count()).toBe(0);expect((await(await api(`cases?spaceId=unified&id=${c.id}`)).json() as PersonalCase).state).not.toBe("closed");
 expect((await api("vault",{action:"lock"})).status).toBe(200);await page.getByText("请先解锁个人资料并选择当前空间。").waitFor();expect(await page.locator("body").innerText()).not.toContain("必须保留的本人判断");
});
it("UPGRADE.T03.463 real witness expiry and edited acceptance require fresh preparation",{timeout:90000},async()=>{
 const{page,api,c}=await fixture();await create(page);await decide(page,"resolve","本人已核对");await closure(page);await prepare(page);await page.getByLabel("本人验收说明",{exact:true}).fill("改后的验收需重新准备");expect(await page.getByLabel("关闭事项最终确认").count()).toBe(0);await prepare(page);
 // Real server TTL and real monotonic browser time; no fake timers or witness substitution.
 await expect.poll(()=>page.getByLabel("关闭事项最终确认").count(),{timeout:35000,interval:250}).toBe(0);expect((await(await api(`cases?spaceId=unified&id=${c.id}`)).json() as PersonalCase).state).not.toBe("closed");expect(await page.getByLabel("本人验收说明",{exact:true}).inputValue()).toBe("改后的验收需重新准备");await prepare(page);await page.goBack();await page.getByRole("heading",{name:"事项责任",exact:true}).waitFor();expect(await page.getByLabel("关闭事项最终确认").count()).toBe(0);
});
it("UPGRADE.T03.464 real committed lost ACK retries one obligation and late reads cannot cross spaces",{timeout:90000},async()=>{
 const{page,api,list}=await fixture();let dropped=false;await page.route("**/v3/owner/personal/case-obligations",async route=>{if(route.request().method()==="POST"&&!dropped){dropped=true;const actual=await route.fetch();expect(actual.status()).toBe(200);await route.abort("failed");}else await route.continue();});
 await page.getByLabel("责任原话",{exact:true}).fill("丢回执责任原话");await page.getByLabel("本人转述的来源原文",{exact:true}).fill("丢回执转述来源");await page.getByLabel("责任方名称",{exact:true}).fill("公开测试方");await page.getByRole("button",{name:"保存责任",exact:true}).click();await page.getByRole("alert").filter({hasText:"不会自动重发"}).waitFor();expect((await list()).obligations).toHaveLength(1);expect(await page.getByLabel("责任原话",{exact:true}).inputValue()).toBe("丢回执责任原话");await page.getByRole("button",{name:"保存责任",exact:true}).click();await page.getByRole("heading",{name:"责任详情",exact:true}).waitFor();expect((await list()).obligations).toHaveLength(1);
 const spaceResponse=await api("spaces",{name:"隔离测试空间"});expect(spaceResponse.status).toBe(201);const space=await spaceResponse.json() as {id:string};await expect.poll(()=>page.getByLabel("当前空间",{exact:true}).locator("option").count(),{timeout:15000}).toBe(2);
 await page.getByLabel("裁决理由与依据",{exact:true}).fill("不得跨空间的尚未提交判断");await page.getByRole("button",{name:"返回责任列表",exact:true}).click();
 let release!:()=>void;const held=new Promise<void>(done=>{release=done;});let intercepted=false, actualRead=false, releasedResponse=false;
 await page.route("**/v3/owner/personal/case-obligations?**",async route=>{if(!intercepted){intercepted=true;const actual=await route.fetch();actualRead=true;await held;await route.fulfill({response:actual}).catch(()=>undefined);releasedResponse=true;}else await route.continue();});
 try{await page.getByRole("button",{name:"重新读取事项与责任",exact:true}).click();await expect.poll(()=>actualRead,{timeout:12000}).toBe(true);await page.getByLabel("当前空间",{exact:true}).selectOption(space.id);await page.getByLabel("事项原话",{exact:true}).waitFor();release();await expect.poll(()=>releasedResponse).toBe(true);await expect.poll(()=>page.getByLabel("事项责任完整页面").count()).toBe(0);expect(await page.locator("body").innerText()).not.toContain("丢回执责任原话");expect(await page.locator("body").innerText()).not.toContain("不得跨空间的尚未提交判断");}
 finally{release();}
});
