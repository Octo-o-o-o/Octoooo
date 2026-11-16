import { mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import {createHash} from "node:crypto";
import { isAbsolute, relative, resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import { afterEach, expect, it } from "vitest";
import type { PersonalCase, PersonalVaultStatus } from "@anyvia/contracts/types";
// Include the production bridge declaration without loading browser runtime in Node.
import type {} from "../apps/web/src/shared/desktop.js";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";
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

it("semantic backgrounds follow every skin and keep e-ink above paper overrides",async()=>{
 const {page}=await fixture("#o-onboarding");
 const onboarding=page.locator(".onboarding-page");await onboarding.waitFor();
 await onboarding.locator('[aria-current="step"]').waitFor();
 for(const skin of ["light","dark","paper","console","phosphor","daylight"]){
  await page.evaluate(skin=>{document.documentElement.dataset.skin=skin;document.documentElement.dataset.eink="false";},skin);
  const colors=await onboarding.evaluate(node=>{
   const root=getComputedStyle(document.documentElement);
   const rgb=(color:string)=>{const probe=document.createElement("span");probe.style.color=color;node.append(probe);const value=getComputedStyle(probe).color;probe.remove();return value;};
   const button=Array.from(node.querySelectorAll("button")).find(button=>button.textContent==="重新读取设置进度")!,step=node.querySelector('[aria-current="step"]')!;
   return {canvas:getComputedStyle(document.body).backgroundColor,expectedCanvas:rgb(root.getPropertyValue("--bg")),button:getComputedStyle(button).backgroundColor,panel:rgb(root.getPropertyValue("--panel")),step:getComputedStyle(step).backgroundColor,accent:rgb(root.getPropertyValue("--accent")),stepInk:getComputedStyle(step).color,onAccent:rgb(root.getPropertyValue("--accent-contrast"))};
  });
  expect(colors.canvas,skin).toBe(colors.expectedCanvas);expect(colors.button,skin).toBe(colors.panel);
  expect(colors.step,skin).toBe(colors.accent);expect(colors.stepInk,skin).toBe(colors.onAccent);
 }
 await page.evaluate(()=>{document.documentElement.dataset.skin="paper";document.documentElement.dataset.eink="true";});
 expect(await page.evaluate(()=>({canvas:getComputedStyle(document.body).backgroundColor,card:getComputedStyle(document.querySelector(".onboarding-page fieldset:not([hidden])")!).backgroundColor,selected:getComputedStyle(document.querySelector('.onboarding-page [aria-current="step"]')!).backgroundColor}))).toEqual({canvas:"rgb(255, 255, 255)",card:"rgb(255, 255, 255)",selected:"rgb(0, 0, 0)"});
 await page.screenshot({path:resolve(evidenceRoot,"semantic-backgrounds-eink.png")});
 await page.evaluate(()=>{document.documentElement.dataset.eink="false";});await navigate(page,"personal");
 await page.getByRole("button",{name:"管理资料读取与披露授权",exact:true}).click();
 await page.getByRole("button",{name:"搜索可授权资料",exact:true}).click();
 const status=page.locator('.personal-data-owner [role="status"]:visible').first();await status.waitFor();
 for(const skin of ["light","dark","paper"]){
  await page.evaluate(skin=>{document.documentElement.dataset.skin=skin;},skin);
  expect(await status.evaluate(node=>{const root=getComputedStyle(document.documentElement),probe=document.createElement("span");probe.style.color=root.getPropertyValue("--text");node.append(probe);const expected=getComputedStyle(probe).color;probe.remove();return getComputedStyle(node).color===expected&&getComputedStyle(node).backgroundColor!=="rgb(230, 238, 232)";}),skin).toBe(true);
 }
});
afterEach(async({task})=>{try{if(observed&&!observed.isClosed()){const dir=resolve(evidenceRoot,task.name.match(/T07\.\d+/)?.[0]??"unknown");mkdirSync(dir,{recursive:true});writeFileSync(resolve(dir,"body.txt"),await observed.locator("body").innerText());await observed.screenshot({path:resolve(dir,"final.png")});}}finally{observed=null;for(const close of cleanup.splice(0).reverse())await close();}});
async function fixture(hash="",hideHuman=false,hostedHeader=false){
 const root=process.env.ANYVIA_NAVIGATION_CANDIDATE_DIST??resolve("apps/web/dist/owner");
 const fingerprint=()=>{const digest=createHash("sha256");const walk=(folder:string)=>{for(const item of readdirSync(folder,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const file=resolve(folder,item.name);if(item.isDirectory())walk(file);else digest.update(relative(root,file)).update(readFileSync(file));}};walk(root);return digest.digest("hex");};
 const before=fingerprint();cleanup.push(async()=>{expect(fingerprint()).toBe(before);});
 const evidence=evidenceRoot;mkdirSync(evidence,{recursive:true});writeFileSync(resolve(evidence,"candidate.json"),JSON.stringify({root,artifactSHA256:before},null,2));
 const actual=await mcpIdentityGateway("node",pathname=>{if(pathname.startsWith("/v")||pathname.startsWith("/.well-known/"))return null;const file=resolve(root,"."+(pathname==="/"||pathname==="/owner"?"/index.html":pathname)),child=relative(root,file);if(isAbsolute(child)||child.startsWith(".."))return null;try{return {content:readFileSync(file),contentType:file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":"text/html"};}catch{return null;}});cleanup.push(actual.close);
 const web={url:actual.url},gateway={url:actual.url,request:(path:string,token:string,method="GET",body?:unknown)=>actual.request(path,method,body,token)};
 const api=async(path:string,body?:object)=>{if(body&&path==="cases"){const s=await(await gateway.request("/v3/owner/personal/vault",owner)).json() as PersonalVaultStatus;body={...body,expected:{nodeId:s.nodeId,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence}};}return gateway.request("/v3/owner/personal/"+path,owner,body?"POST":"GET",body);};
 expect((await api("vault",{action:"initialize",passphrase:"PUBLIC navigation synthetic recovery"})).status).toBe(200);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());writeFileSync(resolve(evidenceRoot,"browser.json"),JSON.stringify({engine,browserType:browser.browserType().name(),version:browser.version()},null,2));const page=await browser.newPage({viewport:{width:390,height:844}});observed=page;page.setDefaultTimeout(12000);
 const reads:string[]=[];page.on("request",r=>{if(r.method()==="GET"&&r.url().includes("/mcp-authorization-requests"))reads.push(r.url());});
 if(hideHuman)await page.addInitScript(()=>localStorage.setItem("octoooo.pages",JSON.stringify({hidden:["human"],order:[]})));
 const rejected={count:0};
 if(hostedHeader){
  await page.addInitScript(credential=>{
   const state=window as unknown as {nativeHeaders:unknown[];nativeFocusReturns:boolean[]};state.nativeHeaders=[];state.nativeFocusReturns=[];
   localStorage.setItem('anyvia.device.v1:'+location.origin,JSON.stringify({id:'web-PUBLIC-revoked-fixture',token:'PUBLIC invalid fixture token '.repeat(3)}));
   window.__ANYVIA_DESKTOP_BRIDGE__={takeOwnerToken:()=>{const value=credential;credential="";return value;},reset:()=>{},openSettings:()=>{},updateHeader:value=>state.nativeHeaders.push(value),searchClosed:value=>state.nativeFocusReturns.push(value)};
  },owner);
  await page.routeWebSocket(/\/ws\?/,socket=>{
   socket.onMessage(raw=>{const frame=JSON.parse(String(raw)) as {type?:string};if(frame.type==="auth"||frame.type==="pair.request"){rejected.count++;socket.send(JSON.stringify({type:"error",code:"auth_failed",error:"PUBLIC revoked device fixture"}));}});
   socket.send(JSON.stringify({type:"hello",protocol_version:"1.1.0",authentication:["pair.request","auth"],capabilities:[],activity_schema:"1.1.0",event_schema:"1.1.0"}));
  });
  await page.goto(web.url+"/owner"+hash);
 }else{await page.goto(web.url+hash);await page.getByLabel("Gateway 地址").fill(gateway.url);await page.getByRole("button",{name:"连接",exact:true}).click();await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();}
 await page.locator('[data-nav="human"]').waitFor();
 return {page,api,web,reads,rejected};
}
const navigate=async(page:Page,id:string)=>{await page.locator(`[data-nav="${id}"]`).click();await expect.poll(()=>page.locator(`[data-nav="${id}"]`).getAttribute("aria-pressed")).toBe("true");};
const selected=async(page:Page,id:string)=>expect.poll(()=>page.locator(`[data-nav="${id}"]`).getAttribute("aria-pressed")).toBe("true");

it("owner default records avoid feature validators and a failed lazy validator sends no OAuth write", async()=>{
 const gateway=await r6Gateway();cleanup.push(gateway.close);
 expect((await gateway.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"PUBLIC split validator recovery phrase"})).status).toBe(200);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());
 const page=await browser.newPage();observed=page;page.setDefaultTimeout(12000);
 const scripts:string[]=[],writes:string[]=[];
 page.on("request",request=>{if(request.resourceType()==="script")scripts.push(request.url());if(request.method()==="POST"&&new URL(request.url()).pathname.endsWith("/backup"))writes.push(request.url());});
 await page.goto(gateway.url+"/owner");await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
 await page.getByText("当前空间没有可显示的已保存记录。",{exact:true}).waitFor();
 expect(scripts.some(url=>url.includes("owner-lazy-owner-"))).toBe(false);
 await page.route("**/owner-lazy-owner-documents-validators-*.js",route=>route.abort());
 await page.goto(gateway.url+"/owner?state=PUBLIC-lazy-state&code=PUBLIC-lazy-code");
 await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
 await page.getByText("校验组件未能加载，本次请求尚未发送。请刷新页面后重试。",{exact:true}).waitFor();
 expect(writes).toEqual([]);expect(await page.getByRole("button",{name:"锁定",exact:true}).isVisible()).toBe(true);
 await page.getByRole("button",{name:"锁定",exact:true}).click();await page.getByLabel("Owner Token").waitFor();
});

it("locking while a validator chunk is pending prevents the old write after the chunk arrives", async()=>{
 const gateway=await r6Gateway();cleanup.push(gateway.close);
 expect((await gateway.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"PUBLIC held validator recovery phrase"})).status).toBe(200);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());
 const page=await browser.newPage();observed=page;page.setDefaultTimeout(12000);
 let release!:()=>void;const held=new Promise<void>(done=>{release=done;});let started=false,writes=0;
 await page.route("**/owner-lazy-owner-documents-validators-*.js",async route=>{started=true;await held;await route.continue();});
 page.on("request",request=>{if(request.method()==="POST"&&new URL(request.url()).pathname.endsWith("/backup"))writes++;});
 try{
  await page.goto(gateway.url+"/owner?state=PUBLIC-held-state&code=PUBLIC-held-code");await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
  await expect.poll(()=>started).toBe(true);expect(writes).toBe(0);
  await page.getByRole("button",{name:"锁定",exact:true}).click();await page.getByLabel("Owner Token").waitFor();
 }finally{release();}
 await page.unrouteAll({behavior:"wait"});
 await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
 await page.getByText(/此节点尚未配置备份目标/).waitFor();expect(writes).toBe(0);
});

it("owner unlock starts independent reads together and never unlocks on a failed vault read", async()=>{
 const gateway=await r6Gateway();cleanup.push(gateway.close);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());
 const page=await browser.newPage();observed=page;page.setDefaultTimeout(12000);
 let release!:()=>void;const held=new Promise<void>(done=>{release=done;});let vaultReads=0,deviceReads=0,pairingReads=0;
 await page.route("**/v1/devices",async route=>{deviceReads++;await held;await route.continue();});
 await page.route("**/v1/pairings",async route=>{pairingReads++;await held;await route.continue();});
 await page.route("**/v3/owner/personal/vault",async route=>{vaultReads++;await route.fulfill({status:503,json:{error:"PUBLIC fixture vault unavailable"}});});
 try{
  await page.goto(gateway.url+"/owner");await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
  await expect.poll(()=>({deviceReads,pairingReads,vaultReads}),{timeout:3000}).toEqual({deviceReads:1,pairingReads:1,vaultReads:1});
  await expect.poll(()=>page.getByRole("button",{name:"解锁",exact:true}).isEnabled()).toBe(true);
  expect(await page.locator('[data-nav="workspace"]').count()).toBe(0);
 }finally{release();}
 await page.unrouteAll({behavior:"wait"});
 await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
 await page.getByRole("heading",{name:"开始使用 Anyvia",exact:true}).waitFor();
});

it("owner gateway loads routes on demand, reuses modules and keeps navigation usable on chunk failure", async()=>{
 const gateway=await r6Gateway();cleanup.push(gateway.close);
 expect((await gateway.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"PUBLIC lazy navigation recovery phrase"})).status).toBe(200);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());
 const page=await browser.newPage();observed=page;page.setDefaultTimeout(12000);
 const scripts:string[]=[];page.on("request",request=>{if(request.resourceType()==="script")scripts.push(new URL(request.url()).pathname);});
 const open=async(id:string)=>{if(!await page.locator(`[data-nav="${id}"]`).isVisible())await page.getByLabel("更多功能与设置",{exact:true}).click();await navigate(page,id);};
 await page.goto(gateway.url+"/owner");await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
 await page.getByRole("heading",{name:"记录",exact:true}).waitFor();
 expect(scripts.some(path=>/\/personal-backup-[^/]+\.js$/.test(path))).toBe(false);
 // Hold a genuinely missing destination module, so the loading state is observable.
 let release!:()=>void;const held=new Promise<void>(done=>{release=done;});
 await page.route("**/personal-backup-*.js",async route=>{await held;await route.continue();});
 await open("backup");
 try {await page.getByText("正在打开页面…",{exact:true}).waitFor();expect(await page.getByRole("heading",{name:"记录",exact:true}).count()).toBe(0);}
 finally{release();}
 await page.getByRole("heading",{name:"备份与恢复",exact:true}).waitFor();
 expect(scripts.filter(path=>/\/personal-backup-[^/]+\.js$/.test(path))).toHaveLength(1);
 await page.unroute("**/personal-backup-*.js");await open("workspace");await open("backup");
 await page.getByRole("heading",{name:"备份与恢复",exact:true}).waitFor();
 expect(scripts.filter(path=>/\/personal-backup-[^/]+\.js$/.test(path))).toHaveLength(1);
 await page.route("**/studio-*.js",route=>route.abort());await open("studio");
 await page.getByRole("heading",{name:"页面暂时无法打开",exact:true}).waitFor();
 await navigate(page,"workspace");await page.getByRole("heading",{name:"记录",exact:true}).waitFor();
 await page.getByRole("button",{name:"锁定",exact:true}).click();await page.getByLabel("Owner Token").waitFor();
});

it("owner gateway reuses hashed program assets from browser cache on a second visit", async()=>{
 const gateway=await r6Gateway();cleanup.push(gateway.close);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());
 const page=await browser.newPage();observed=page;page.setDefaultTimeout(12000);
 const visit=async()=>{
  await page.goto(gateway.url+"/owner");await page.getByLabel("Owner Token").waitFor();
  return page.evaluate(()=>performance.getEntriesByType("resource").filter(entry=>new URL(entry.name).pathname.startsWith("/owner-assets/assets/")).map(entry=>{
   const resource=entry as PerformanceResourceTiming;return{path:new URL(entry.name).pathname,transferSize:resource.transferSize,decodedBodySize:resource.decodedBodySize};
  }));
 };
 const cold=await visit();await page.goto("about:blank");const warm=await visit();
 expect(cold.some(entry=>entry.transferSize>0&&entry.path.endsWith(".js"))).toBe(true);
 expect(warm.length).toBe(cold.length);
 expect(warm.every(entry=>entry.transferSize===0&&entry.decodedBodySize>0)).toBe(true);
 writeFileSync(resolve(evidenceRoot,"browser-cache.json"),JSON.stringify({engine,cold,warm},null,2));
});

it("lazy backup still captures and removes an OAuth return before owner unlock", async()=>{
 const gateway=await r6Gateway();cleanup.push(gateway.close);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());
 const page=await browser.newPage();observed=page;page.setDefaultTimeout(12000);
 await page.goto(gateway.url+"/owner?state=PUBLIC-fixture-state&code=PUBLIC-fixture-code");
 await page.getByLabel("Owner Token").waitFor();
 expect(new URL(page.url()).search).toBe("");expect(new URL(page.url()).hash).toBe("#backup");
 const callback=page.waitForRequest(request=>request.method()==="POST"&&new URL(request.url()).pathname==="/v3/owner/personal/backup");
 await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
 expect((await callback).postDataJSON()).toEqual({action:"oauth-callback",state:"PUBLIC-fixture-state",code:"PUBLIC-fixture-code",error:null});
 await page.getByRole("heading",{name:"备份与恢复",exact:true}).waitFor();
 expect(await page.locator(".onboarding-page").evaluate(element=>getComputedStyle(element).maxWidth)).toBe(await page.locator("main").evaluate(element=>getComputedStyle(element).maxWidth));
 expect(await page.evaluate(()=>JSON.stringify({local:{...localStorage},session:{...sessionStorage}}))).not.toContain("PUBLIC-fixture-code");
});

it("workspace history timeout releases the read button and allows an explicit retry", async()=>{
 const gateway=await r6Gateway();cleanup.push(gateway.close);
 expect((await gateway.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"PUBLIC history timeout recovery phrase"})).status).toBe(200);
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});cleanup.push(()=>browser.close());
 const page=await browser.newPage();observed=page;page.setDefaultTimeout(12000);
 let release!:()=>void;const held=new Promise<void>(done=>{release=done;});
 await page.route("**/workspace-history?**",async route=>{await held;await route.continue();});
 try{
  await page.goto(gateway.url+"/owner");await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();
  await page.getByText("正在读取节点记录…",{exact:true}).waitFor();
  await page.getByText(/读取记录超时，请重新读取/).waitFor({timeout:20000});
  expect(await page.getByRole("button",{name:"重新读取记录",exact:true}).isEnabled()).toBe(true);
 }finally{release();}
 await page.unrouteAll({behavior:"wait"});
 await page.getByRole("button",{name:"重新读取记录",exact:true}).click();
 await page.getByText("当前空间没有可显示的已保存记录。",{exact:true}).waitFor();
 expect(await page.getByText(/读取记录超时，请重新读取/).count()).toBe(0);
});

it("approved palette reaches real Owner settings, navigation, button states and form controls",async()=>{
 const {page}=await fixture("#o-settings");
 const palette=JSON.parse(readFileSync("docs/brand/ui-palette.json","utf8").replace(/^\uFEFF/,"")) as Record<string,Record<string,string>>;
 const rgb=(hex:string)=>`rgb(${[1,3,5].map(index=>parseInt(hex.slice(index,index+2),16)).join(", ")})`;
 for(const theme of ["light","dark"]){
  await page.evaluate(theme=>{localStorage.setItem("octoooo.skin",theme);window.dispatchEvent(new Event("anyvia:preferences"));},theme);
  await expect.poll(()=>page.locator("html").getAttribute("data-skin")).toBe(theme);
  const expected=palette[theme]!;
  expect(await page.locator("body").evaluate(node=>getComputedStyle(node).backgroundColor)).toBe(rgb(expected.canvas!));
  const nav=page.locator('[data-nav="settings"]');await nav.hover();
  expect(await nav.evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color}))).toEqual({background:rgb(expected.selection!),color:rgb(expected.onSelection!)});
  const field=page.getByRole("combobox",{name:"外观",exact:true});await field.scrollIntoViewIfNeeded();
  expect(await field.evaluate(node=>({background:getComputedStyle(node).backgroundColor,color:getComputedStyle(node).color,border:getComputedStyle(node).borderTopColor}))).toEqual({background:rgb(expected.surface!),color:rgb(expected.text!),border:rgb(expected.controlBorder!)});
  await page.evaluate(()=>{document.getElementById("palette-probe")?.remove();const button=document.createElement("button");button.id="palette-probe";button.className="btn primary";button.textContent="PUBLIC palette probe";document.getElementById("main")!.append(button);});
  const button=page.locator("#palette-probe");await button.scrollIntoViewIfNeeded();await page.mouse.move(0,0);
  await expect.poll(()=>button.evaluate(node=>getComputedStyle(node).backgroundColor)).toBe(rgb(expected.action!));
  await button.hover();await expect.poll(()=>button.evaluate(node=>getComputedStyle(node).backgroundColor)).toBe(rgb(expected.actionHover!));
  await page.mouse.down();await expect.poll(()=>button.evaluate(node=>getComputedStyle(node).backgroundColor)).toBe(rgb(expected.actionPressed!));await page.mouse.up();
  expect(await button.evaluate(node=>getComputedStyle(node).color)).toBe(rgb(expected.onAction!));
  const mark=page.locator('.product-header .anyvia-brand-mark img:visible');expect(await mark.getAttribute("class")).toBe(theme==="dark"?"brand-reverse":"brand-color");
  await page.screenshot({path:resolve(evidenceRoot,`approved-${theme}-settings.png`)});
 }
});

it("native header removes the extra web row and delegates search across Owner and Device pages",async()=>{
 const {page,rejected}=await fixture("#o-onboarding",false,true);
 await expect.poll(()=>page.evaluate(()=>document.documentElement.dataset.nativeHeader)).toBe("true");
 expect(await page.locator(".product-header").count()).toBe(0);
 expect(await page.locator(".page-search-trigger").count()).toBe(0);
 await expect.poll(()=>rejected.count).toBeGreaterThan(0);
 expect(new URL(page.url()).hash).toBe("#o-onboarding");
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {nativeHeaders:Array<{status?:string;search?:string}>}).nativeHeaders.some(value=>value.status===""))).toBe(true);
 for(const width of [1200,960,760]){
  await page.setViewportSize({width,height:820});
  for(const id of ["now","workspace","cases","personal","backup","connections","devices","settings"]){
   await page.evaluate(id=>{location.hash="#o-"+id;},id);await selected(page,id);
   await page.evaluate(async()=>{await new Promise(requestAnimationFrame);window.scrollTo(0,0);});
   expect(await page.evaluate(()=>{
    const shell=document.querySelector(".product-shell.has-navigation")!,main=shell.querySelector("main")!,nav=shell.querySelector(".product-nav")!;
    const a=shell.getBoundingClientRect(),b=main.getBoundingClientRect(),c=nav.getBoundingClientRect();
    return Math.abs(a.top-b.top)<=1&&Math.abs(a.top-c.top)<=1&&c.right<=b.left&&document.documentElement.scrollWidth<=innerWidth;
   }),`${id}/${width}`).toBe(true);
  }
 }
 await page.setViewportSize({width:1200,height:820});
 await page.evaluate(()=>window.dispatchEvent(new Event("anyvia:open-search")));
 const dialog=page.getByRole("dialog",{name:"搜索页面",exact:true});await dialog.waitFor();
 const priorHash=new URL(page.url()).hash;
 expect(await page.getByRole("dialog").count()).toBe(1);await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});expect(new URL(page.url()).hash).toBe(priorHash);
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {nativeFocusReturns:boolean[]}).nativeFocusReturns.at(-1))).toBe(true);
 await page.evaluate(()=>window.dispatchEvent(new Event("anyvia:open-search")));await dialog.waitFor();
 await dialog.getByLabel("页面名称",{exact:true}).fill("我的事项");await page.keyboard.press("Enter");await selected(page,"cases");
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {nativeFocusReturns:boolean[]}).nativeFocusReturns.at(-1))).toBe(false);
 await page.evaluate(()=>{location.hash="#o-device";});
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {nativeHeaders:Array<{search?:string}>}).nativeHeaders.filter(value=>value.search!==undefined).at(-1)?.search)).toBe("device");
 await page.evaluate(()=>window.dispatchEvent(new Event("anyvia:open-search")));await page.getByRole("dialog").waitFor();
 expect(await page.getByRole("dialog").count()).toBe(1);await page.keyboard.press("Escape");
 await page.evaluate(()=>{location.hash="#o-settings";});await selected(page,"settings");
 const headingText=(await page.locator("main h1").first().textContent())?.trim()??"";
 expect(headingText.length).toBeGreaterThan(0);
 await page.setViewportSize({width:800,height:220});
 await page.evaluate(()=>{document.body.style.minHeight="1200px";window.scrollTo(0,260);});
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {nativeHeaders:Array<{title?:string}>}).nativeHeaders.filter(value=>value.title!==undefined).at(-1)?.title)).toBe(headingText);
 await page.evaluate(()=>window.scrollTo(0,0));
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {nativeHeaders:Array<{title?:string}>}).nativeHeaders.filter(value=>value.title!==undefined).at(-1)?.title)).toBe("");
 expect(await page.locator(".product-header").count()).toBe(0);
});

it("Search palette keeps one compact surface through focus, filtering, motion and repeated opening",async()=>{
 const {page}=await fixture("#o-cases");await page.setViewportSize({width:1200,height:820});await page.emulateMedia({reducedMotion:"no-preference"});
 const trigger=page.getByRole("button",{name:"搜索页面",exact:true}),palette=page.locator('.search-dialog'),dialog=page.getByRole('dialog',{name:'搜索页面',exact:true}),input=palette.getByLabel('页面名称',{exact:true});
 expect(await trigger.locator('kbd').count()).toBe(0);
 await palette.evaluate(node=>{node.dataset.identity='PUBLIC retained search surface';});
 await trigger.click();await dialog.waitFor();
 expect(await input.evaluate(node=>node===document.activeElement)).toBe(true);
 const frames=await palette.evaluate(async node=>{const samples:Array<{opacity:number;x:number;y:number;width:number;height:number;pageWidth:number}>=[];for(let i=0;i<12;i++){await new Promise(requestAnimationFrame);const box=node.getBoundingClientRect();samples.push({opacity:Number(getComputedStyle(node).opacity),x:box.x,y:box.y,width:box.width,height:box.height,pageWidth:document.documentElement.scrollWidth});}return samples;});
 expect(frames.every((frame,index)=>frame.width<=560&&frame.height<=400&&frame.pageWidth<=1200&&(!index||frame.opacity+.01>=frames[index-1]!.opacity&&Math.abs(frame.width-frames[0]!.width)<1&&Math.abs(frame.height-frames[0]!.height)<1))).toBe(true);
 expect(frames.at(-1)!.opacity).toBe(1);
 writeFileSync(resolve(evidenceRoot,'search-opening-frames.json'),JSON.stringify(frames,null,2));
 await page.screenshot({path:resolve(evidenceRoot,'search-palette-desktop.png')});
 const top=await palette.evaluate(node=>node.getBoundingClientRect().top);await input.fill('我的事项');
 expect(Math.abs(await palette.evaluate(node=>node.getBoundingClientRect().top)-top)).toBeLessThan(1);
 const filteredHeight=await palette.evaluate(node=>node.getBoundingClientRect().height);await page.keyboard.press('Escape');
 const closingHeight=await palette.evaluate(node=>node.getBoundingClientRect().height);expect(closingHeight===0||Math.abs(closingHeight-filteredHeight)<1).toBe(true);
 await dialog.waitFor({state:'hidden'});
 for(let i=0;i<3;i++){await trigger.click();await dialog.waitFor();expect(await input.inputValue()).toBe('');expect(await palette.getAttribute('data-identity')).toBe('PUBLIC retained search surface');await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});}
 await page.emulateMedia({reducedMotion:'reduce'});
 for(const width of [1200,760,390,320]){
  await page.setViewportSize({width,height:900});await page.evaluate(()=>{document.documentElement.style.fontSize='32px';});
  await trigger.click();await dialog.waitFor();
  expect(await palette.evaluate(node=>{const box=node.getBoundingClientRect();return box.left>=15&&box.right<=innerWidth-15&&box.top>=15&&box.bottom<=innerHeight&&getComputedStyle(node).transitionDuration==='0s';})).toBe(true);
  expect(await input.evaluate(node=>node.getBoundingClientRect().height>=87)).toBe(true);
  await page.screenshot({path:resolve(evidenceRoot,`search-palette-${width}-200-percent.png`)});
  await page.mouse.click(4,880);await dialog.waitFor({state:'hidden'});
 }
 await page.evaluate(()=>{document.documentElement.style.removeProperty('font-size');});
});

it("Header suppresses healthy connection text and shows recoverable exceptions beside search",async()=>{
 const {page}=await fixture("#o-cases");await page.setViewportSize({width:1200,height:820});
 const status=page.locator('#connection'),trigger=page.getByRole('button',{name:'搜索页面',exact:true});expect(await status.isHidden()).toBe(true);
 const before=await trigger.boundingBox();
 await page.route('**/v1/devices',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'PUBLIC 连接暂时中断'})}));
 await page.getByRole('button',{name:'刷新设备',exact:true}).click();await status.waitFor({state:'visible'});
 expect(await status.innerText()).toContain('连接暂时中断');
 expect(await page.evaluate(()=>{const a=document.querySelector('#connection')!.getBoundingClientRect(),b=document.querySelector('.page-search-trigger')!.getBoundingClientRect();return Math.abs(a.top+a.height/2-b.top-b.height/2)<=1;})).toBe(true);
 expect(Math.abs((await trigger.boundingBox())!.x-before!.x)).toBeLessThan(1);
 await page.unroute('**/v1/devices');await page.getByRole('button',{name:'刷新设备',exact:true}).click();await status.waitFor({state:'hidden'});
});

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

it("Owner page search supports keyboard selection, dismissal, focus return and desktop reflow",async()=>{
 const {page}=await fixture();
 await page.setViewportSize({width:1200,height:820});
 const search=page.getByRole("button",{name:"搜索页面",exact:true});
 await search.focus();await page.keyboard.press("Control+k");
 const dialog=page.getByRole("dialog",{name:"搜索页面",exact:true}),input=dialog.getByLabel("页面名称",{exact:true});
 expect(await input.evaluate(node=>node===document.activeElement)).toBe(true);await input.fill("我的事项");await page.keyboard.press("Enter");
 await dialog.waitFor({state:"hidden"});await selected(page,"cases");
 await search.click();await input.fill("没有这个页面");await expect.poll(()=>dialog.getByRole("status").textContent()).toBe("没有匹配的页面。");
 await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});await expect.poll(()=>search.evaluate(node=>node===document.activeElement)).toBe(true);
 await page.keyboard.press("Control+k");await input.fill("现在");await page.keyboard.press("ArrowDown");
 expect(await dialog.getByRole("button",{name:"现在",exact:true}).evaluate(node=>node===document.activeElement)).toBe(true);await page.keyboard.press("Enter");await selected(page,"now");
 await page.evaluate(()=>document.documentElement.dataset.desktop="windows");
 for(const width of [1200,960,760]){
  await page.setViewportSize({width,height:820});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.evaluate(()=>{
   const status=document.querySelector<HTMLElement>("#connection")!,button=document.querySelector<HTMLElement>(".page-search-trigger")!;
   return status.hidden&&button.getBoundingClientRect().height>=44&&!button.querySelector('kbd');
  })).toBe(true);
  await page.screenshot({path:resolve(evidenceRoot,`desktop-shell-${width}.png`)});
 }
});

it("Owner navigation keeps one aligned column with a visible selection at every width",async()=>{
 const {page}=await fixture("#o-cases");
 const more=page.locator(".owner-other-pages");
 if(await more.getAttribute("open")===null)await more.locator("summary").click();
 for(const width of [1440,960,768,390,320]){
  await page.setViewportSize({width,height:900});
  const rows=await page.locator(".owner-product-nav button").evaluateAll(buttons=>buttons.map(button=>{
   const box=button.getBoundingClientRect(),style=getComputedStyle(button);
   return {x:box.x,y:box.y,width:box.width,bottom:box.bottom,height:box.height,align:style.justifyContent};
  }));
  expect(rows.length).toBeGreaterThan(10);
  expect(rows.every((row,index)=>Math.abs(row.x-rows[0]!.x)<1&&Math.abs(row.width-rows[0]!.width)<1&&row.height>=44&&row.align==="flex-start"&&(index===0||row.y>=rows[index-1]!.bottom))).toBe(true);
  expect(await page.locator('[data-nav="cases"]').getAttribute("aria-current")).toBe("page");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(width>=960){
   await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
   await page.locator('[data-nav="cases"]').click();
   await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
   expect(await page.locator(".product-header").evaluate(node=>node.getBoundingClientRect().top)).toBe(0);
  }
  await page.screenshot({path:resolve(evidenceRoot,`single-column-navigation-${width}.png`)});
 }
});

it("Hidden product rails preserve page, sidebar, dialog and editor scrolling without width changes",async()=>{
 const {page}=await fixture("#o-cases");
 await page.setViewportSize({width:1200,height:640});
 const nav=page.locator(".product-nav"),more=page.locator(".owner-other-pages"),main=page.locator("main");
 const rowWidth=await nav.locator(".owner-primary-pages button").first().evaluate(node=>node.getBoundingClientRect().width);
 await more.locator("summary").click();
 expect(await nav.locator(".owner-primary-pages button").first().evaluate(node=>node.getBoundingClientRect().width)).toBe(rowWidth);
 for(const skin of ["paper","console","phosphor","minimal"]){
  await page.evaluate(skin=>{document.documentElement.dataset.skin=skin;},skin);
  expect(await page.evaluate(()=>getComputedStyle(document.documentElement).scrollbarWidth)).toBe("none");
  expect(await nav.evaluate(node=>getComputedStyle(node).scrollbarWidth)).toBe("none");
 }
 await page.evaluate(()=>{document.documentElement.dataset.skin="paper";});
 await main.hover({position:{x:400,y:200}});await page.mouse.wheel(0,480);
 await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
 await main.focus();await page.keyboard.press(process.platform==='darwin'?"Meta+ArrowUp":"Control+Home");await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(0);
 await nav.hover({position:{x:80,y:200}});await page.mouse.wheel(0,400);
 await expect.poll(()=>nav.evaluate(node=>node.scrollTop)).toBeGreaterThan(0);
 const sidebarPosition=await nav.evaluate(node=>node.scrollTop);
 await nav.getByRole("button").last().focus();
 expect(await nav.getByRole("button").last().evaluate(node=>{const row=node.getBoundingClientRect(),view=node.closest(".product-nav")!.getBoundingClientRect();return row.top>=view.top&&row.bottom<=view.bottom;})).toBe(true);
 expect(await nav.locator(".owner-primary-pages button").first().evaluate(node=>node.getBoundingClientRect().width)).toBe(rowWidth);
 expect(sidebarPosition).toBeGreaterThan(0);
 const editor=page.getByLabel("事项原话",{exact:true});
 await editor.fill(Array.from({length:60},(_,i)=>`PUBLIC scrolling fixture line ${i}`).join("\n"));await page.keyboard.press(process.platform==='darwin'?"Meta+ArrowDown":"Control+End");
 await expect.poll(()=>editor.evaluate(node=>node.scrollTop)).toBeGreaterThan(0);
 expect(await editor.evaluate(node=>getComputedStyle(node).scrollbarWidth)).toBe("none");
 await page.setViewportSize({width:1200,height:400});await page.keyboard.press("Control+k");
 const dialog=page.getByRole("dialog",{name:"搜索页面",exact:true});await dialog.waitFor();
 const results=dialog.locator('.search-results');
 expect(await results.evaluate(node=>node.scrollHeight>node.clientHeight&&getComputedStyle(node).scrollbarWidth==="none")).toBe(true);
 await results.hover();await page.mouse.wheel(0,300);await expect.poll(()=>results.evaluate(node=>node.scrollTop)).toBeGreaterThan(0);
 await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});
 await page.screenshot({path:resolve(evidenceRoot,"hidden-scrollbars.png")});
});

it("Header reveals collapsed page title after Anyvia when primary heading scrolls out of view",async()=>{
 const {page}=await fixture("#o-settings");
 const headingText=(await page.locator("main h1").first().textContent())?.trim()??"";
 expect(headingText.length).toBeGreaterThan(0);
 for(const [width,height] of [[1200,360],[390,420]] as const){
  await page.setViewportSize({width,height});
  await page.evaluate(()=>{document.body.style.minHeight="2400px";window.scrollTo(0,0);});
  await expect.poll(()=>page.locator(".product-header > .header-page-title").count()).toBe(0);
  await page.evaluate(()=>{const h1=document.querySelector("main h1")!;window.scrollTo(0,h1.getBoundingClientRect().bottom+window.scrollY+40);});
  await expect.poll(()=>page.locator(".product-header > .header-page-title").textContent()).toBe(headingText);
  expect(await page.evaluate(wide=>{
   const wordmark=document.querySelector(".product-header .wordmark")!.getBoundingClientRect();
   const title=document.querySelector(".product-header > .header-page-title")!.getBoundingClientRect();
   const main=document.querySelector("main")!.getBoundingClientRect();
   return title.left>=wordmark.right-2&&(!wide||Math.abs(title.left-main.left)<=2)&&document.documentElement.scrollWidth<=innerWidth;
  },width>=960)).toBe(true);
  await page.evaluate(()=>window.scrollTo(0,0));
  await expect.poll(()=>page.locator(".product-header > .header-page-title").count()).toBe(0);
 }
});
