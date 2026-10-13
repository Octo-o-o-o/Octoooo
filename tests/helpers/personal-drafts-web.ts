import { transform } from "esbuild";
import { createHash } from "node:crypto";
/** Real production-bundle browser fixture. Optional explicit isolated bundle; never a synthetic offline shell. */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { resolve, relative, isAbsolute, join } from "node:path";
import type { Page } from "playwright";
import { expect } from "vitest";
import { owner, r6Gateway } from "./r6-gateway.js";
export const phrase="independent-browser-draft-synthetic-password", marker="PUBLIC-SYNTHETIC-COLD-OFFLINE-DRAFT-正文";
export function profileDirectory(label:string){const root=process.env.ANYVIA_DRAFT_PROFILE_ROOT??resolve("artifacts/pd");if(!isAbsolute(root))throw new Error("Personal draft profile root must be absolute.");mkdirSync(root,{recursive:true});return mkdtempSync(join(root,label.slice(0,2)+"-"));}
function artifactHash(root:string){const hash=createHash("sha256");const walk=(path:string)=>{for(const item of readdirSync(path,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const file=join(path,item.name);if(item.isDirectory())walk(file);else hash.update(relative(root,file)).update(readFileSync(file));}};walk(root);return hash.digest("hex");}
export async function draftFixture(options:{storageProbe?:boolean}={}){
 const root=process.env.ANYVIA_DRAFT_CANDIDATE_DIST??resolve("apps/web/dist/owner");if(!isAbsolute(root))throw new Error("Personal draft bundle path must be absolute.");
 const evidence=profileDirectory("evidence-"+(process.env.OCTO_BROWSER_ENGINE??"unknown"));const fingerprint=artifactHash(root);writeFileSync(join(evidence,"candidate.json"),JSON.stringify({root,artifactSHA256:fingerprint},null,2));console.info("DRAFT_CANDIDATE",JSON.stringify({root,artifactSHA256:fingerprint}));
 const probe=options.storageProbe?(await transform(readFileSync(resolve(root,"../../src/shared/encrypted-drafts.ts"),"utf8"),{loader:"ts",format:"esm",target:"es2022"})).code+";window.draftTestModule={EncryptedDrafts};":null;
 const requests:Array<{method:string|undefined;url:string|undefined}>=[];
 const server=createServer((request,response)=>{requests.push({method:request.method,url:request.url});const pathname=new URL(request.url!,"http://localhost").pathname;if(pathname==="/__test__/draft-store.js"&&probe){response.setHeader("Content-Type","text/javascript");response.end(probe);return;}const file=resolve(root,"."+(pathname.endsWith("/")?pathname+"index.html":pathname)),inside=relative(root,file);if(inside.startsWith("..")||isAbsolute(inside)){response.writeHead(404).end();return;}
  try{response.setHeader("Cache-Control","no-store");response.setHeader("Content-Type",file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".svg")?"image/svg+xml":"text/html");response.end(readFileSync(file));}catch{response.writeHead(404).end();}});
 let gateway:Awaited<ReturnType<typeof r6Gateway>>|null=null,closed=false;
 const close=async()=>{if(closed)return;closed=true;const failures:unknown[]=[];try{await gateway?.close();}catch(error){failures.push(error);}try{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));}catch(error){failures.push(error);}try{if(artifactHash(root)!==fingerprint)throw new Error("Isolated candidate artifact changed during check");}catch(error){failures.push(error);}if(failures.length)throw new AggregateError(failures,"Candidate fixture cleanup failed");};
 try{await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));const url=`http://127.0.0.1:${(server.address() as AddressInfo).port}`;gateway=await r6Gateway(undefined,{allowedOrigins:[url]});const init=await gateway.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"synthetic-node-recovery-distinct-password"});expect(init.status).toBe(200);return{url,gateway,close,evidence,requests};}catch(error){await close();throw error;}
}
export async function enableAndSave(page:Page,fixture:Awaited<ReturnType<typeof draftFixture>>){
 const consoleErrors:string[]=[];page.on("console",message=>{if(message.type()==="error")consoleErrors.push(message.text());});page.on("pageerror",error=>consoleErrors.push(error.message));
 page.setDefaultTimeout(12000);await page.goto(fixture.url);await page.getByLabel("Gateway 地址").fill(fixture.gateway.url);await page.getByRole("button",{name:"连接",exact:true}).click();await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();await page.getByRole("button",{name:"我的资料",exact:true}).click();
 await page.getByLabel("我同意在当前浏览器保存加密离线草稿，使用独立口令。").check();await page.getByLabel("本机草稿独立口令",{exact:true}).fill(phrase);await page.getByLabel("再次输入本机草稿口令",{exact:true}).fill(phrase);await page.getByRole("button",{name:"启用本机加密草稿",exact:true}).click();await page.getByLabel("自动保存当前编辑器的草稿到本浏览器").waitFor();
 await page.getByLabel("资料正文",{exact:true}).fill(marker);await page.getByLabel("主题标识（同一主题使用相同名称）").fill("公开离线恢复测试");await page.getByLabel("自动保存当前编辑器的草稿到本浏览器").check();await page.getByText("此版本已加密保存到本浏览器。尚未保存为正式资料。",{exact:true}).waitFor();
 const records=await(await fixture.gateway.request("/v3/owner/personal/records?spaceId=unified",owner)).json() as {records:unknown[]};expect(records.records).toHaveLength(0);
 await page.goto(fixture.url+"/offline/");await page.getByRole("button",{name:"准备此设备的离线入口",exact:true}).click();try{await page.getByText("离线入口已准备。只缓存程序资源；草稿仍需独立口令解锁。",{exact:true}).waitFor();}
 catch(error){writeFileSync(join(fixture.evidence,"offline-install-diagnostic.json"),JSON.stringify({consoleErrors,requests:fixture.requests,cacheKeys:await page.evaluate(()=>caches.keys()),body:await page.locator("body").innerText(),serviceWorker:await page.evaluate(async()=>({supported:"serviceWorker" in navigator,registrations:"serviceWorker" in navigator?(await navigator.serviceWorker.getRegistrations()).map(item=>({scope:item.scope,installing:item.installing?.state,waiting:item.waiting?.state,active:item.active?.state})):[]}))},null,2));await page.screenshot({path:join(fixture.evidence,"offline-install.png")});throw error;}
 await auditPersistentBytes(page);
}
export async function recoverOffline(page:Page,url:string){
 page.setDefaultTimeout(12000);await page.goto(url+"/offline/");await page.getByRole("heading",{name:"本设备草稿",exact:true}).waitFor();expect(await page.getByLabel("草稿正文",{exact:true}).isDisabled()).toBe(true);expect(await page.getByLabel("草稿正文",{exact:true}).inputValue()).toBe("");
 await page.getByLabel("本机草稿独立口令",{exact:true}).fill("wrong-independent-password");await page.getByRole("button",{name:"解锁本机草稿",exact:true}).click();await expect.poll(()=>page.getByLabel("本机草稿独立口令",{exact:true}).isEnabled(),{timeout:12000}).toBe(true);expect(await page.getByLabel("草稿正文",{exact:true}).isDisabled()).toBe(true);
 await page.getByLabel("本机草稿独立口令",{exact:true}).fill(phrase);await page.getByRole("button",{name:"解锁本机草稿",exact:true}).click();await page.getByRole("button",{name:"恢复此草稿",exact:true}).first().click();await expect.poll(()=>page.getByLabel("草稿正文",{exact:true}).inputValue()).toBe(marker);
 expect(await page.getByRole("button",{name:"保存资料",exact:true}).count()).toBe(0);await auditPersistentBytes(page);
}
async function auditPersistentBytes(page:Page){
 const result=await page.evaluate(async()=>{const values:unknown[]=[];const db=await new Promise<IDBDatabase>((resolve,reject)=>{const q=indexedDB.open("anyvia-explicit-private-drafts-v1");q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(["profiles","drafts"]);for(const name of ["profiles","drafts"]){const q=tx.objectStore(name).getAll();q.onsuccess=()=>values.push(q.result);}tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});}finally{db.close();}
 const cacheRows:Array<{url:string;authorization:boolean;body:string}>=[];for(const key of await caches.keys()){const cache=await caches.open(key);for(const request of await cache.keys()){const response=await cache.match(request);cacheRows.push({url:request.url,authorization:request.headers.has("Authorization"),body:await response!.text()});}}
 return{serialized:JSON.stringify(values,(_key,value)=>value instanceof ArrayBuffer?Array.from(new Uint8Array(value)):value),cacheRows,storage:JSON.stringify({local:{...localStorage},session:{...sessionStorage}})};});
 for(const value of [marker,phrase,owner]){expect(result.serialized).not.toContain(value);expect(result.storage).not.toContain(value);for(const row of result.cacheRows)expect(row.body).not.toContain(value);}
 expect(result.cacheRows.some(row=>new URL(row.url).pathname.endsWith("/offline/index.html"))).toBe(true);for(const row of result.cacheRows){expect(row.authorization).toBe(false);expect(new URL(row.url).pathname).not.toContain("/v3/");expect(new URL(row.url).pathname).not.toBe("/index.html");}
}
