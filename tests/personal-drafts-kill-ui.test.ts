/** Actual owned-PID recovery; Windows Chromium only: kill exactly the process this test spawned.
 * Firefox/WebKit graceful restart is covered separately; do not claim their crash recovery.
 */
import { spawn,type ChildProcess } from "node:child_process";
import { readFileSync,writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium,type Browser } from "playwright";
import { expect,it } from "vitest";
import { resolveBrowserEngine } from "../src/test-support/browser-diagnostics.js";
import { ownedHeadlessChromium } from "../src/test-support/owned-browser-executable.js";
import { draftFixture,enableAndSave,profileDirectory,recoverOffline } from "./helpers/personal-drafts-web.js";
async function ownedChromium(profile:string){
 let prior="";try{prior=readFileSync(join(profile,"DevToolsActivePort"),"utf8");}catch{ /* Fresh profiles have no previous DevTools port file. */ }
 const executable=ownedHeadlessChromium();const child=spawn(executable,["--headless=new","--do-not-de-elevate","--enable-automation","--disable-background-networking","--disable-component-update","--disable-default-apps","--disable-sync","--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"--no-first-run","--no-default-browser-check","about:blank"],{windowsHide:true,stdio:["ignore","ignore","pipe"]});let stderr="";child.stderr?.on("data",data=>{stderr=(stderr+String(data)).slice(-4096);});
 const exited=new Promise<void>((resolve,reject)=>{child.once("exit",()=>resolve());child.once("error",reject);});let browser:Browser|null=null;
 try{let port=0;await expect.poll(()=>{try{const current=readFileSync(join(profile,"DevToolsActivePort"),"utf8");port=Number(current.split("\n")[0]);return current!==prior&&Number.isInteger(port)&&port>0;}catch{return false;}},{timeout:15000}).toBe(true);browser=await chromium.connectOverCDP("http://127.0.0.1:"+port);const session=await browser.newBrowserCDPSession();const info=await session.send("SystemInfo.getProcessInfo");await session.detach();if(info.processInfo.find(item=>item.type==="browser")?.id!==child.pid)throw new Error("Chromium relaunched outside the retained child handle; no crash claim. "+stderr);return{child,exited,browser,executable,profile};}
 catch(error){await browser?.close().catch(()=>undefined);await killOwned(child,exited);throw error;}
}
async function killOwned(child:ChildProcess,exited:Promise<void>){
 if(child.exitCode!==null||child.signalCode!==null)return;if(!child.pid)throw new Error("Owned browser has no PID");
 // PID belongs to the retained child handle; never enumerate/kill other browser processes.
 const killer=spawn("C:\\Windows\\System32\\taskkill.exe",["/PID",String(child.pid),"/T","/F"],{windowsHide:true,stdio:"pipe"});const code=await new Promise<number|null>((resolve,reject)=>{killer.once("exit",resolve);killer.once("error",reject);});if(code!==0&&child.exitCode===null)throw new Error("Unable to terminate the owned browser tree");
 await Promise.race([exited,new Promise<never>((_,reject)=>{const timer=setTimeout(()=>reject(new Error("Owned browser did not exit")),10000);timer.unref();})]);
}
it.skipIf(process.platform!=="win32"||resolveBrowserEngine()!=="chromium")("UPGRADE.T02.611 actual owned Chromium process kill then cold offline encrypted recovery",{timeout:120000},async()=>{
 const fixture=await draftFixture();let process:Awaited<ReturnType<typeof ownedChromium>>|null=null;
 try{const profile=profileDirectory("chromium-kill");process=await ownedChromium(profile);const context=process.browser.contexts()[0]!;await enableAndSave(context.pages()[0]??await context.newPage(),fixture);expect(process.child.exitCode).toBeNull();const killedPid=process.child.pid;console.info("OWNED_BROWSER_KILL",JSON.stringify({pid:killedPid,executable:process.executable,profile}));await killOwned(process.child,process.exited);expect(process.child.exitCode!==null||process.child.signalCode!==null).toBe(true);process=null;await fixture.close();
  process=await ownedChromium(profile);expect(process.child.pid).not.toBe(killedPid);console.info("OWNED_BROWSER_RESTART",JSON.stringify({killedPid,restartedPid:process.child.pid,oldExitConfirmed:true,serversStopped:true}));writeFileSync(join(fixture.evidence,"process-kill.json"),JSON.stringify({killedPid,restartedPid:process.child.pid,profile,oldExitConfirmed:true,serversStopped:true,executable:process.executable},null,2));const restarted=process.browser.contexts()[0]!;await restarted.setOffline(true);await recoverOffline(restarted.pages()[0]??await restarted.newPage(),fixture.url);
 }finally{if(process){await process.browser.close().catch(()=>undefined);await killOwned(process.child,process.exited);}await fixture.close();}
});
