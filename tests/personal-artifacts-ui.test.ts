import {createServer} from "node:http";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve,relative,isAbsolute} from "node:path";
import type {AddressInfo} from "node:net";
import {chromium,firefox,webkit} from "playwright";
import {expect,it} from "vitest";
import {resolveBrowserEngine} from "../src/test-support/browser-diagnostics.js";
import {owner,r6Gateway} from "./helpers/r6-gateway.js";

it("UPGRADE.T11.946 real artifact page uploads immutable versions, renders hostile text safely, downloads exact bytes and restores after reload",{timeout:90000},async()=>{
  const root=resolve("apps/web/dist/owner"),server=createServer((request,response)=>{
    const pathname=new URL(request.url!,"http://localhost").pathname,file=resolve(root,"."+(pathname==="/"?"/index.html":pathname)),path=relative(root,file);
    if(path.startsWith("..")||isAbsolute(path)){response.writeHead(404).end();return;}
    try{response.setHeader("Cache-Control","no-store");response.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:* ws://127.0.0.1:*; img-src 'self' data: blob:; media-src blob:; object-src 'none'");response.setHeader("Content-Type",file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".svg")?"image/svg+xml":"text/html");response.end(readFileSync(file));}catch{response.writeHead(404).end();}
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
    const second=Buffer.from("second version changed bytes");await page.getByLabel("文件",{exact:true}).setInputFiles({name:"same.html",mimeType:"text/html",buffer:second});
    await page.getByRole("button",{name:"追加到当前成果的新版本",exact:true}).click();await expect.poll(()=>page.getByLabel("版本",{exact:true}).textContent()).toContain("第 2 版（最新）");
    expect(await page.getByLabel("版本",{exact:true}).textContent()).toContain("第 1 版（已验收）");
    const download=page.waitForEvent("download");await page.getByRole("button",{name:"下载此版本",exact:true}).click();const saved=await download;expect(saved.suggestedFilename()).toBe("same.html");expect(readFileSync((await saved.path())!)).toEqual(second);
    await page.reload();await page.getByLabel("Gateway 地址").fill(gateway.url);await page.getByRole("button",{name:"连接",exact:true}).click();await login();await page.getByRole("button",{name:"读取成果",exact:true}).click();await page.getByRole("button",{name:"安全成果",exact:true}).click();
    await expect.poll(()=>page.getByLabel("版本",{exact:true}).textContent()).toContain("第 2 版（最新）");
    const folder=resolve("test-results/personal-artifacts-ui",engine);mkdirSync(folder,{recursive:true});await page.screenshot({path:resolve(folder,"artifact-mobile.png"),fullPage:true});
    await page.getByRole("button",{name:"删除成果记录",exact:true}).click();
    const confirmation=page.getByRole("group",{name:"确认删除成果",exact:true});expect(await confirmation.innerText()).toContain("全部版本记录");expect(await confirmation.innerText()).toContain("原始文件仍保留");
    await confirmation.getByRole("button",{name:"保留成果",exact:true}).click();expect(await page.getByRole("region",{name:"成果详情",exact:true}).count()).toBe(1);
    await page.getByRole("button",{name:"删除成果记录",exact:true}).click();await confirmation.getByRole("button",{name:"确认删除成果及全部版本记录",exact:true}).click();
    await expect.poll(()=>page.getByRole("region",{name:"成果详情",exact:true}).count()).toBe(0);
    await page.getByRole("button",{name:"锁定",exact:true}).click();expect(await page.getByRole("region",{name:"成果详情",exact:true}).count()).toBe(0);
  }catch(error){const folder=resolve("test-results/personal-artifacts-ui",engine);mkdirSync(folder,{recursive:true});writeFileSync(resolve(folder,"failure.txt"),await page.locator("body").innerText());await page.screenshot({path:resolve(folder,"failure.png"),fullPage:true});throw error;}finally{await browser.close();await gateway.close();await new Promise<void>(done=>server.close(()=>done()));}
});
