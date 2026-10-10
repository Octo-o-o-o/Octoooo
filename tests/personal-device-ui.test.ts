import {it,expect} from "vitest";
import {mkdtempSync,rmSync,mkdirSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {tmpdir} from "node:os";
import {join,sep} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium,firefox,webkit} from "playwright";
import {WebSocket} from "ws";
import {Gateway} from "../apps/gateway/src/gateway.js";
import {Inbox,owner} from "./helpers/r6-gateway.js";
import type {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import type {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
it("UPGRADE.T10.320 actual Owner page grants selected paired device summary and clears on lock",async()=>{
 const engine=process.env.OCTO_BROWSER_ENGINE as "chromium"|"firefox"|"webkit";expect(["chromium","firefox","webkit"]).toContain(engine);
 const dir=mkdtempSync(join(tmpdir(),"anyvia-native-owner-"));const gateway=new Gateway({host:"127.0.0.1",port:0,databasePath:join(dir,"state.sqlite"),eventLogPath:join(dir,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:"public-native-source",ownerToken:owner,allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,serveWeb:true,webRoot:pathToFileURL(join(process.cwd(),"apps/web/dist")+sep).href});
 const browser=await({chromium,firefox,webkit})[engine].launch({headless:true});let socket:WebSocket|undefined;
 try{const {url}=await gateway.start();const post=(path:string,body:object)=>fetch(url+path,{method:"POST",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json","Octoooo-Protocol-Version":"1.1.0"},body:JSON.stringify(body)});
 expect((await post("/v3/owner/personal/vault",{action:"initialize",passphrase:"public-native-ui-recovery"})).status).toBe(200);
 const services=gateway as unknown as {personal:PersonalVault;personalCases:PersonalCases};const s=services.personal.status();services.personalCases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Public fixture task for personal device",expectations:[],hardConstraints:[]},"owner",{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence});
 socket=new WebSocket(url.replace("http","ws")+"/ws");const inbox=new Inbox(socket);await inbox.next("hello");socket.send(JSON.stringify({type:"pair.request",device_id:"ui-native-phone",label:"Public test phone",protocol_version:"1.1.0",capabilities:["device_profile","presentation_tiers"]}));const challenge=await inbox.next("pairing.required");expect((await post(`/v1/pairings/${String(challenge.code)}/approve`,{role:"surface",target:"web-surface",scopes:["activity:view"]})).status).toBe(200);
 const page=await browser.newPage({viewport:{width:390,height:844}});await page.goto(url+"/owner#o-devices");await page.getByLabel("Owner Token").fill(owner);await page.getByRole("button",{name:"解锁",exact:true}).click();const panel=page.getByRole("region",{name:"设备资料共享"});await panel.getByLabel("接收设备").selectOption("ui-native-phone");await panel.getByLabel("当前空间的事项").selectOption({label:"Public fixture task for personal device"});await panel.getByLabel("你同意在该设备显示的标签").fill("Explicit safe screen label");expect(await panel.getByRole("button",{name:"授予此项只读摘要"}).isDisabled()).toBe(true);expect(await panel.getByRole("checkbox",{name:/另允许这项摘要变化/}).isChecked()).toBe(false);await panel.getByRole("checkbox",{name:/另允许这项摘要变化/}).check();await panel.getByRole("checkbox",{name:/我确认将上面的标签/}).check();await panel.getByRole("button",{name:"授予此项只读摘要"}).click();await panel.getByRole("button",{name:"撤销摘要读取"}).waitFor();const stored=(gateway as unknown as {personalDeviceAccess:{ownerList(id:string,expected:unknown):{grants:Array<{grant:{notifyUpdates?:boolean}}>}}}).personalDeviceAccess.ownerList("ui-native-phone",{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence});expect(stored.grants[0]?.grant.notifyUpdates).toBe(true);
 const evidence=join("artifacts/w13-native-root-integration/browser-evidence",engine);mkdirSync(evidence,{recursive:true});await page.screenshot({path:join(evidence,"explicit-grant.png"),fullPage:true});
 await panel.getByRole("button",{name:"撤销摘要读取"}).click();await expect.poll(()=>panel.getByRole("button",{name:"撤销摘要读取"}).isDisabled()).toBe(true);
 expect((await post("/v3/owner/personal/vault",{action:"lock"})).status).toBe(200);await panel.getByText("请在可信设备解锁资料库、完成恢复核对并选择空间。",{exact:true}).waitFor();expect(await panel.getByLabel("你同意在该设备显示的标签").count()).toBe(0);
 }finally{socket?.terminate();await browser.close();await gateway.stop();rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},90000);
