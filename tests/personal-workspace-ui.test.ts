import {mkdirSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {createHash,randomUUID} from "node:crypto";
import {resolve,relative} from "node:path";
import {chromium,firefox,webkit,type Page} from "playwright";
import {afterEach,expect,it} from "vitest";
import {workspaceBrowserFixture,owner} from "./personal-workspace-browser-fixture.js";

const configured=process.env.OCTO_BROWSER_ENGINE;
if(configured!=="chromium"&&configured!=="firefox"&&configured!=="webkit")throw new Error("Explicit Vitest browser project required");
const engine=configured,evidence=resolve("test-results/personal-workspace-ui",engine,Date.now()+"-"+randomUUID());mkdirSync(evidence,{recursive:true});
const cleanups:Array<()=>Promise<void>>=[];let observed:Page|null=null;
afterEach(async({task})=>{try{if(observed&&!observed.isClosed()){const dir=resolve(evidence,task.name.match(/T07\.\d+/)?.[0]??"unknown");mkdirSync(dir,{recursive:true});writeFileSync(resolve(dir,"body.txt"),await observed.locator("body").innerText());await observed.screenshot({path:resolve(dir,"final.png")});}}finally{observed=null;for(const close of cleanups.splice(0).reverse())await close();}});
async function fixture(hash="",identitySettings=false,nativeStatic=false){
  const actual=await workspaceBrowserFixture(identitySettings,nativeStatic);cleanups.push(actual.close);
  const fingerprint=()=>{const h=createHash("sha256");const walk=(folder:string)=>{for(const item of readdirSync(folder,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const file=resolve(folder,item.name);if(item.isDirectory())walk(file);else h.update(relative(actual.dist,file)).update(readFileSync(file));}};walk(actual.dist);return h.digest("hex");};
  const before=fingerprint();cleanups.push(async()=>{expect(fingerprint()).toBe(before);});writeFileSync(resolve(evidence,"candidate.json"),JSON.stringify({dist:actual.dist,sha256:before},null,2));
  const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanups.push(()=>browser.close());expect(browser.browserType().name()).toBe(engine);writeFileSync(resolve(evidence,"engine.json"),JSON.stringify({engine,browserType:browser.browserType().name(),version:browser.version()},null,2));
  const page=await browser.newPage({viewport:{width:390,height:844}});observed=page;page.setDefaultTimeout(12000);
  await page.goto(actual.url+(nativeStatic?"/owner":"")+hash);if(!nativeStatic){await page.getByLabel("Gateway 地址").fill(actual.url);await page.getByRole("button",{name:"连接",exact:true}).click();}await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();await expect.poll(()=>page.getByLabel("当前空间",{exact:true}).inputValue()).toBe("unified");
  return {...actual,page};
}
const navigate=async(page:Page,id:string)=>{const button=page.locator(`[data-nav="${id}"]`);if(!await button.isVisible())await page.locator(".owner-other-pages > summary").click();await button.click();await expect.poll(()=>button.getAttribute("aria-pressed")).toBe("true");};

it("UPGRADE.T07.837 real workspace records overview shared space and cross-case pending Back",async()=>{
  const {page,other}=await fixture();await page.getByRole("heading",{name:"记录事项原话"}).first().waitFor();
  expect(await page.locator('[data-nav="workspace"]').getAttribute("aria-pressed")).toBe("true");expect(await page.evaluate(()=>document.documentElement.dataset.skin)).toBe("light");
  const opening=resolve(evidence,"T07.837");mkdirSync(opening,{recursive:true});await page.screenshot({path:resolve(opening,"390-default-records.png")});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:resolve(opening,"desktop-default-records.png")});await page.setViewportSize({width:390,height:844});
  expect(await page.getByText("PUBLIC original case 1",{exact:true}).count()).toBeGreaterThan(0);expect(await page.getByText("PUBLIC original case 3",{exact:true}).count()).toBe(0);
  const cards=await page.locator(".workspace-event-list > li").count();await page.getByRole("button",{name:"概览视图",exact:true}).click();expect(await page.locator(".workspace-event-grid > li").count()).toBe(cards);
  await navigate(page,"human");await expect.poll(()=>page.getByRole("button",{name:"打开完整原始问题与精确目标",exact:true}).count()).toBe(2);
  await page.getByRole("button",{name:"打开完整原始问题与精确目标",exact:true}).first().click();await page.getByRole("heading",{name:"完整原始上下文",exact:true}).waitFor();
  const history=JSON.stringify(await page.evaluate(()=>window.history.state));expect(history).not.toContain(owner);expect(history).not.toContain("PUBLIC");
  await page.goBack();await expect.poll(()=>page.getByRole("button",{name:"打开完整原始问题与精确目标",exact:true}).count()).toBe(2);
  await page.getByLabel("当前空间",{exact:true}).selectOption(other);await expect.poll(()=>page.getByRole("button",{name:"打开完整原始问题与精确目标",exact:true}).count()).toBe(1);
  await navigate(page,"workspace");await page.getByText("PUBLIC original case 3",{exact:true}).first().waitFor();expect(await page.getByText("PUBLIC original case 1",{exact:true}).count()).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const dir=resolve(evidence,"T07.837");mkdirSync(dir,{recursive:true});await page.screenshot({path:resolve(dir,"390.png")});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:resolve(dir,"desktop.png")});
});

it("UPGRADE.T07.838 encrypted record draft remains independent across new workspace navigation",async()=>{
  const {page,api}=await fixture("#o-personal"),phrase="PUBLIC workspace independent browser draft";
  await page.getByLabel("我同意在当前浏览器保存加密离线草稿，使用独立口令。").check();await page.getByLabel("本机草稿独立口令",{exact:true}).fill(phrase);await page.getByLabel("再次输入本机草稿口令",{exact:true}).fill(phrase);await page.getByRole("button",{name:"启用本机加密草稿",exact:true}).click();await page.getByLabel("自动保存当前编辑器的草稿到本浏览器").waitFor();
  await page.getByLabel("资料正文",{exact:true}).fill("PUBLIC workspace encrypted draft body");await page.getByLabel("自动保存当前编辑器的草稿到本浏览器").check();await page.getByText("此版本已加密保存到本浏览器。尚未保存为正式资料。",{exact:true}).waitFor();await page.getByLabel("自动保存当前编辑器的草稿到本浏览器").uncheck();
  await navigate(page,"workspace");await page.goBack();await page.getByRole("button",{name:"解锁本机草稿",exact:true}).waitFor();expect(await page.getByLabel("资料正文",{exact:true}).inputValue()).toBe("");
  await page.getByLabel("本机草稿独立口令",{exact:true}).fill(phrase);await page.getByRole("button",{name:"解锁本机草稿",exact:true}).click();await page.getByRole("button",{name:"恢复此草稿",exact:true}).click();await expect.poll(()=>page.getByLabel("资料正文",{exact:true}).inputValue()).toBe("PUBLIC workspace encrypted draft body");
  expect((await(await api("records?spaceId=unified")).json() as {records:unknown[]}).records).toEqual([]);
});

it("UPGRADE.T07.839 actual connection center keeps independent product MCP entries unapproved",async()=>{
  const {page,api}=await fixture();
  for(const [name,id] of [["ChatGPT dot","chatgpt-dot-plugin"],["Grok Bot","grok-team-bot-mcp"],["Meta Muse","meta-muse-connector"]]){
    await navigate(page,"connections");await page.getByRole("heading",{name:"连接中心",exact:true}).waitFor();
    await page.getByRole("button",{name:"读取消费产品连接",exact:true}).click();
    await page.getByRole("button",{name:`管理 ${name} 的独立安装与 OAuth`,exact:true}).click();
    await expect.poll(()=>page.getByLabel("登记方标识",{exact:true}).inputValue()).toBe(id);
    expect(await page.getByRole("button",{name:"仅登记安装信息",exact:true}).isDisabled()).toBe(true);
    expect(await page.getByLabel("精确回调地址（每行一个）",{exact:true}).inputValue()).toBe("");
  }
  await navigate(page,"connections");await page.getByRole("button",{name:"读取消费产品连接",exact:true}).click();await page.getByRole("button",{name:"管理 Meta Muse 的独立安装与 OAuth",exact:true}).waitFor();
  const registry=await api("product-connections?spaceId=unified&limit=20");expect(registry.status).toBe(200);const current=await registry.json() as {profiles:Array<{id:string;verification:string}>;connections:unknown[]};expect(current.connections).toEqual([]);expect(current.profiles.map(p=>p.id)).toEqual(["chatgpt-dot-plugin","grok-team-bot-mcp","meta-muse-connector"]);expect(current.profiles.every(p=>p.verification==="blocked_external")).toBe(true);
  const dir=resolve(evidence,"T07.839");mkdirSync(dir,{recursive:true});await page.screenshot({path:resolve(dir,"390-products.png"),fullPage:true});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:resolve(dir,"desktop-products.png"),fullPage:true});
  const response=await api("mcp-installations?limit=20");expect(response.status).toBe(200);expect((await response.json() as {installations:unknown[]}).installations).toEqual([]);
});

it("UPGRADE.T07.840 explicit Owner lock and browser Back cannot restore projected private content",async()=>{
  const {page}=await fixture();await page.getByRole("heading",{name:"记录事项原话",exact:true}).first().waitFor();expect(await page.getByText("PUBLIC original case 1",{exact:true}).count()).toBeGreaterThan(0);
  await navigate(page,"human");await expect.poll(()=>page.getByRole("button",{name:"打开完整原始问题与精确目标",exact:true}).count()).toBe(2);
  await page.getByRole("button",{name:"锁定",exact:true}).click();await page.getByLabel("Owner Token",{exact:true}).waitFor();
  await page.goBack();await expect.poll(()=>page.getByLabel("Owner Token",{exact:true}).count()).toBe(1);
  expect(await page.getByText("PUBLIC original case 1",{exact:true}).count()).toBe(0);
  expect(await page.getByRole("button",{name:"打开完整原始问题与精确目标",exact:true}).count()).toBe(0);
  expect(await page.getByLabel("Owner Token",{exact:true}).inputValue()).toBe("");
  expect(JSON.stringify(await page.evaluate(()=>history.state))).not.toContain(owner);
});

it("UPGRADE.T07.843 response identity settings remain reachable in an empty shared space and clear on lock",async()=>{
 const {page,api}=await fixture("",true);
 const status=await(await api("vault")).json() as {nodeId:string;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number};
 const created=await api("spaces",{name:"没有问题的公开测试空间",expected:{nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence}});expect(created.status).toBe(201);const space=await created.json() as {id:string};
 await page.getByRole("button",{name:"刷新空间状态",exact:true}).click();await expect.poll(()=>page.getByLabel("当前空间",{exact:true}).locator("option").count()).toBe(3);await page.getByLabel("当前空间",{exact:true}).selectOption(space.id);
 await navigate(page,"human");await page.getByRole("button",{name:"本人回应身份与设置",exact:true}).click();await page.getByLabel("此认证器名称").waitFor();
 await page.getByLabel("登记时额外验证恢复口令",{exact:true}).fill("PUBLIC unsaved identity recovery material");
 expect((await api("vault",{action:"lock"})).status).toBe(200);
 await expect.poll(()=>page.getByLabel("登记时额外验证恢复口令",{exact:true}).count(),{timeout:15000}).toBe(0);
 expect(await page.locator("body").innerText()).not.toContain("PUBLIC unsaved identity recovery material");
});

it("UPGRADE.T07.846 real page search navigates available pages and closes with Escape",async()=>{
 const {page}=await fixture();await page.getByRole("button",{name:"搜索页面",exact:true}).click();await page.getByLabel("页面名称",{exact:true}).fill("连接中心");await page.getByRole("dialog",{name:"搜索页面",exact:true}).getByRole("button",{name:"连接中心",exact:true}).click();await page.getByRole("heading",{name:"连接中心",exact:true}).waitFor();expect(await page.getByRole("dialog").count()).toBe(0);
 await page.keyboard.press(process.platform==="darwin"?"Meta+k":"Control+k");await page.getByLabel("页面名称",{exact:true}).waitFor();expect(await page.getByLabel("页面名称",{exact:true}).inputValue()).toBe("");await page.keyboard.press("Escape");expect(await page.getByRole("dialog").count()).toBe(0);
});

it("UPGRADE.T07.847 production Gateway owner static CSP loads the real brand SVG and rejects path escape",async()=>{
 const {page,url}=await fixture("",false,true);await page.getByRole("heading",{name:"记录事项原话",exact:true}).first().waitFor();
 expect(await page.getByText(/该版本原端状态 等待你的回应/).count()).toBeGreaterThan(0);
 const brand=page.locator(".owner-product-brand img"),out=resolve(evidence,"T07.847");mkdirSync(out,{recursive:true});
 try{await expect.poll(()=>brand.evaluate((node:HTMLImageElement)=>node.complete&&node.naturalWidth>0)).toBe(true);}finally{writeFileSync(resolve(out,"actual-image.json"),JSON.stringify(await brand.evaluate((node:HTMLImageElement)=>({src:node.currentSrc,complete:node.complete,naturalWidth:node.naturalWidth})),null,2));}
 const src=await brand.getAttribute("src");expect(src).toBeTruthy();expect(src).not.toMatch(/^data:/);const asset=new URL(src!,page.url());expect(asset.origin).toBe(url);expect(asset.pathname).toMatch(/^\/owner-assets\/assets\/[A-Za-z0-9_-]+\.svg$/);
 const response=await fetch(asset);expect(response.status).toBe(200);expect(response.headers.get("content-type")).toMatch(/^image\/svg\+xml/);expect(response.headers.get("x-content-type-options")).toBe("nosniff");expect(await response.text()).toContain("<svg");
 const html=await fetch(url+"/owner");expect(html.headers.get("content-security-policy")).toMatch(/img-src 'self' blob:(?:;|$)/);
 for(const path of ["/owner-assets/assets/missing.svg","/owner-assets/assets/../package.json","/owner-assets/assets/x.svg.json"]){const rejected=await fetch(url+path);expect(rejected.status).toBe(404);}
 await page.screenshot({path:resolve(out,"390-gateway-owner.png")});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:resolve(out,"desktop-gateway-owner.png")});
});
