import { mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import {createHash} from "node:crypto";
import { isAbsolute, relative, resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import { afterEach, expect, it } from "vitest";
import type { PersonalCase, PersonalVaultStatus } from "@anyvia/contracts/types";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { owner } from "./helpers/r6-gateway.js";
import { mcpIdentityGateway } from "./helpers/mcp-identity-gateway.js";
const engine=resolveBrowserEngine(), cleanup:Array<()=>Promise<void>>=[];
const evidenceRoot=resolve(process.env.ANYVIA_NAVIGATION_EVIDENCE_ROOT??"test-results/product-navigation",engine,Date.now()+"-"+crypto.randomUUID());mkdirSync(evidenceRoot,{recursive:true});
writeFileSync(resolve(evidenceRoot,"engine.json"),JSON.stringify({engine,configuredEngine:process.env.OCTO_BROWSER_ENGINE},null,2));
let observed:Page|null=null;

it("settings hub reuses existing backup and connection pages without offering browser filesystem access",async()=>{
 const {page}=await fixture("#o-settings");
 const hub=page.getByRole("region",{name:"配置中心"});await hub.waitFor();
 expect(await hub.getByRole("button",{name:"打开本机配置、备份与连接设置"}).count()).toBe(0);
 expect(await hub.innerText()).toContain("Linux 的 settings-read");
 await hub.getByRole("button",{name:"Agent 与 API 连接",exact:true}).click();await selected(page,"connections");
 await page.goBack();await hub.waitFor();await hub.getByRole("button",{name:"备份与恢复",exact:true}).click();await selected(page,"backup");
});
afterEach(async({task})=>{try{if(observed&&!observed.isClosed()){const dir=resolve(evidenceRoot,task.name.match(/T07\.\d+/)?.[0]??"unknown");mkdirSync(dir,{recursive:true});writeFileSync(resolve(dir,"body.txt"),await observed.locator("body").innerText());await observed.screenshot({path:resolve(dir,"final.png")});}}finally{observed=null;for(const close of cleanup.splice(0).reverse())await close();}});
async function fixture(hash="",hideHuman=false){
 const root=process.env.ANYVIA_NAVIGATION_CANDIDATE_DIST??resolve("apps/web/dist/owner");
 const fingerprint=()=>{const digest=createHash("sha256");const walk=(folder:string)=>{for(const item of readdirSync(folder,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const file=resolve(folder,item.name);if(item.isDirectory())walk(file);else digest.update(relative(root,file)).update(readFileSync(file));}};walk(root);return digest.digest("hex");};
 const before=fingerprint();cleanup.push(async()=>{expect(fingerprint()).toBe(before);});
 const evidence=evidenceRoot;mkdirSync(evidence,{recursive:true});writeFileSync(resolve(evidence,"candidate.json"),JSON.stringify({root,artifactSHA256:before},null,2));
 const actual=await mcpIdentityGateway("node",pathname=>{if(pathname.startsWith("/v")||pathname.startsWith("/.well-known/"))return null;const file=resolve(root,"."+(pathname==="/"?"/index.html":pathname)),child=relative(root,file);if(isAbsolute(child)||child.startsWith(".."))return null;try{return {content:readFileSync(file),contentType:file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":"text/html"};}catch{return null;}});cleanup.push(actual.close);
 const web={url:actual.url},gateway={url:actual.url,request:(path:string,token:string,method="GET",body?:unknown)=>actual.request(path,method,body,token)};
 const api=async(path:string,body?:object)=>{if(body&&path==="cases"){const s=await(await gateway.request("/v3/owner/personal/vault",owner)).json() as PersonalVaultStatus;body={...body,expected:{nodeId:s.nodeId,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence}};}return gateway.request("/v3/owner/personal/"+path,owner,body?"POST":"GET",body);};
 expect((await api("vault",{action:"initialize",passphrase:"PUBLIC navigation synthetic recovery"})).status).toBe(200);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());writeFileSync(resolve(evidenceRoot,"browser.json"),JSON.stringify({engine,browserType:browser.browserType().name(),version:browser.version()},null,2));const page=await browser.newPage({viewport:{width:390,height:844}});observed=page;page.setDefaultTimeout(12000);
 const reads:string[]=[];page.on("request",r=>{if(r.method()==="GET"&&r.url().includes("/mcp-authorization-requests"))reads.push(r.url());});
 if(hideHuman)await page.addInitScript(()=>localStorage.setItem("octoooo.pages",JSON.stringify({hidden:["human"],order:[]})));
 await page.goto(web.url+hash);await page.getByLabel("Gateway 地址").fill(gateway.url);await page.getByRole("button",{name:"连接",exact:true}).click();await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();await page.locator('[data-nav="human"]').waitFor();
 return {page,api,web,reads};
}
const navigate=async(page:Page,id:string)=>{await page.locator(`[data-nav="${id}"]`).click();await expect.poll(()=>page.locator(`[data-nav="${id}"]`).getAttribute("aria-pressed")).toBe("true");};
const selected=async(page:Page,id:string)=>expect.poll(()=>page.locator(`[data-nav="${id}"]`).getAttribute("aria-pressed")).toBe("true");

it("UPGRADE.T07.810 real cold entry navigation Back Forward fixed pending and metadata",async()=>{
 const {page}=await fixture("",true);
 await navigate(page,"cases");await page.getByLabel("事项原话",{exact:true}).waitFor();
 await navigate(page,"human");await page.getByRole("heading",{name:"待回应",exact:true}).waitFor();
 await page.goBack();await selected(page,"cases");await page.getByLabel("事项原话",{exact:true}).waitFor();
 await page.goForward();await selected(page,"human");await expect.poll(()=>page.getByLabel("当前空间",{exact:true}).inputValue()).toBe("unified");
 const state=await page.evaluate(()=>history.state) as Record<string,unknown>;expect(Object.keys(state).sort()).toEqual(["anyviaOwnerNavigation","view"]);expect(state.view).toBe("human");expect(JSON.stringify(state)).not.toContain(owner);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const dir=resolve(evidenceRoot,"T07.810");mkdirSync(dir,{recursive:true});await page.screenshot({path:resolve(dir,"390.png")});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:resolve(dir,"desktop.png")});
});

it("UPGRADE.T07.811 real direct hash lock and historical page cannot restore authorization",async()=>{
 const {page}=await fixture("#o-cases");await page.getByLabel("事项原话",{exact:true}).waitFor();await navigate(page,"human");
 await page.getByRole("button",{name:"锁定",exact:true}).click();await page.getByLabel("Owner Token").waitFor();await page.goBack();expect(await page.getByLabel("事项原话",{exact:true}).count()).toBe(0);expect(await page.getByLabel("Owner Token").count()).toBe(1);
 await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();await page.getByLabel("事项原话",{exact:true}).waitFor();
});

it("UPGRADE.T07.812 real nested responsibility Back retains child ownership and outer route",async()=>{
 const {page,api}=await fixture("#o-cases");
 const response=await api("cases",{clientId:crypto.randomUUID(),spaceId:"unified",rawStatement:"PUBLIC navigation nested responsibility",expectations:[],hardConstraints:[]});expect(response.status).toBe(200);const item=await response.json() as PersonalCase;expect(item.id).toBeTruthy();
 await navigate(page,"human");await navigate(page,"cases");await page.getByRole("button",{name:/PUBLIC navigation nested responsibility ·/}).click();await page.getByRole("button",{name:"责任与本人验收",exact:true}).click();await page.getByRole("button",{name:"进入本人验收与关闭",exact:true}).waitFor();
 const child=await page.evaluate(()=>history.state) as {anyviaObligationView:string};expect(child.anyviaObligationView).toBeTruthy();
 await page.getByRole("button",{name:"进入本人验收与关闭",exact:true}).click();await page.getByRole("heading",{name:"本人验收与关闭",exact:true}).waitFor();await page.goBack();await page.getByRole("heading",{name:"事项责任",exact:true}).waitFor();expect((await page.evaluate(()=>history.state)).anyviaObligationView).toBe(child.anyviaObligationView);
 await page.goBack();await page.getByRole("button",{name:"责任与本人验收",exact:true}).waitFor();await page.goBack();await selected(page,"human");
});

it("UPGRADE.T07.813 real encrypted record draft survives route unmount and requires local unlock",async()=>{
 const {page,api}=await fixture("#o-personal");const phrase="PUBLIC separate local navigation draft phrase";
 await page.getByLabel("我同意在当前浏览器保存加密离线草稿，使用独立口令。").check();await page.getByLabel("本机草稿独立口令",{exact:true}).fill(phrase);await page.getByLabel("再次输入本机草稿口令",{exact:true}).fill(phrase);await page.getByRole("button",{name:"启用本机加密草稿",exact:true}).click();await page.getByLabel("自动保存当前编辑器的草稿到本浏览器").waitFor();
 await page.getByLabel("资料正文",{exact:true}).fill("PUBLIC encrypted navigation preserved body");await page.getByLabel("自动保存当前编辑器的草稿到本浏览器").check();await page.getByText("此版本已加密保存到本浏览器。尚未保存为正式资料。",{exact:true}).waitFor();await page.getByLabel("自动保存当前编辑器的草稿到本浏览器").uncheck();
 await navigate(page,"human");await page.goBack();await selected(page,"personal");await page.getByRole("button",{name:"解锁本机草稿",exact:true}).waitFor();expect(await page.getByLabel("资料正文",{exact:true}).inputValue()).toBe("");
 await page.getByLabel("本机草稿独立口令",{exact:true}).fill(phrase);await page.getByRole("button",{name:"解锁本机草稿",exact:true}).click();await page.getByRole("button",{name:"恢复此草稿",exact:true}).click();await expect.poll(()=>page.getByLabel("资料正文",{exact:true}).inputValue()).toBe("PUBLIC encrypted navigation preserved body");
 expect((await(await api("records?spaceId=unified")).json() as {records:unknown[]}).records).toHaveLength(0);
 await page.getByRole("button",{name:"锁定资料库",exact:true}).click();await page.getByRole("button",{name:"解锁资料库",exact:true}).waitFor();await page.goForward();await selected(page,"human");expect(await page.getByText("PUBLIC encrypted navigation preserved body",{exact:true}).count()).toBe(0);
});

it("UPGRADE.T07.814 actual MCP consent hash retains exact request and hidden route cannot bypass preferences",async()=>{
 const id=crypto.randomUUID(),{page,reads}=await fixture("#mcp-consent="+id);
 await selected(page,"mcp");await expect.poll(()=>reads.some(value=>new URL(value).searchParams.get("id")===id)).toBe(true);
 // The unregistered synthetic request is a genuine server rejection, never a connected Agent.
 expect(await page.getByRole("button",{name:"同意这一次连接并返回客户端",exact:true}).count()).toBe(0);
 await navigate(page,"cases");await page.getByLabel("事项原话",{exact:true}).waitFor();
 await page.evaluate(()=>{localStorage.setItem("octoooo.pages",JSON.stringify({hidden:["cases","human"],order:[]}));window.dispatchEvent(new Event("anyvia:preferences"));});
 await expect.poll(()=>page.locator('[data-nav="cases"]').count()).toBe(0);expect(await page.locator('[data-nav="human"]').count()).toBe(1);
 await page.evaluate(()=>{location.hash="#o-cases";});await expect.poll(()=>page.getByLabel("事项原话",{exact:true}).count()).toBe(0);
});

