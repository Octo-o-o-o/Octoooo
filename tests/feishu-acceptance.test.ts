import type * as ChildProcess from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { acceptedNewSession } from "../src/channels/feishu/control-acceptance.js";
import { digest } from "../src/channels/feishu/protocol.js";
import { loadConfig } from "../src/config.js";
import { owner, source } from "./helpers/r6-gateway.js";
const execute=vi.hoisted(()=>vi.fn());
const runtime=vi.hoisted(()=>vi.fn());
vi.mock("../apps/gateway/src/adapters/codex-stdio.js",()=>({ownedRuntime:runtime}));
vi.mock("node:child_process",async(importOriginal)=>({...await importOriginal<typeof ChildProcess>(),execFileSync:execute}));
const directories:string[]=[];
afterEach(()=>{for(const path of directories.splice(0))rmSync(path,{recursive:true,force:true});execute.mockReset();runtime.mockReset();});
it("native acceptance fails closed on missing, changed, expired, insecure or foreign evidence",()=>{
  const directory=mkdtempSync(join(tmpdir(),"feishu-receipt-fixture-"));directories.push(directory);
  const path=join(directory,"receipt.json"),artifact=join(directory,"evidence.txt");writeFileSync(artifact,"synthetic fixture, never real acceptance");
  const installation={appId:"synthetic",tenant:"test",audiences:[{actor:"a",chat:"c"}]};
  const project={id:"project",name:"fixture",cwd:directory,endpoint:"ws://127.0.0.1:19999/",workspace:"revision"};
  const receipt={schema_version:2,kind:"owner-reviewed-real-feishu-native-validation",app_id:installation.appId,tenant:installation.tenant,audience_digest:digest(installation.audiences),project_id:project.id,endpoint:project.endpoint,workspace_revision:project.workspace,operation:"new-session",reviewed_at:Date.now()-1000,expires_at:Date.now()+10000,
    checks:Object.fromEntries(["private_query_revoke","durable_ack","outbox_unknown_recovery","native_readonly_network_disabled","external_tools_disabled","exact_native_turn","exclusive_owned_runtime"].map(key=>[key,true])),runtime:{pid:12345,generation:"fixture-generation",profile_digest:"fixture-digest"},artifact:{path:artifact,sha256:createHash("sha256").update("synthetic fixture, never real acceptance").digest("hex")}};
  const save=()=>{writeFileSync(path,JSON.stringify(receipt),{mode:0o600});chmodSync(path,0o600);};save();
  runtime.mockReturnValue({pid:12345,generation:"fixture-generation",profile_digest:"fixture-digest",cwd:directory});
  expect(acceptedNewSession(undefined,installation,project)).toBe(false);expect(acceptedNewSession(path,installation,project)).toBe(true);
  expect(acceptedNewSession(path,{...installation,tenant:"other"},project)).toBe(false);
  expect(acceptedNewSession(path,{...installation,audiences:[{actor:"another",chat:"c"}]},project)).toBe(false);
  chmodSync(path,0o644);expect(acceptedNewSession(path,installation,project)).toBe(false);save();
  runtime.mockReturnValue(null);expect(acceptedNewSession(path,installation,project)).toBe(false);
  runtime.mockReturnValue({pid:12345,generation:"fixture-generation",profile_digest:"fixture-digest",cwd:directory});
  receipt.expires_at=1;save();expect(acceptedNewSession(path,installation,project)).toBe(false);
  receipt.expires_at=Date.now()+10000;save();writeFileSync(artifact,"changed");expect(acceptedNewSession(path,installation,project)).toBe(false);
});
it("invalid optional Feishu configuration does not prevent the ordinary gateway configuration",()=>{
  const config=loadConfig({OCTO_SOURCE_TOKEN:source,OCTO_OWNER_TOKEN:owner,OCTO_FEISHU_APP_ID:"fixture",OCTO_FEISHU_TEST_AUDIENCES:"not-json",OCTO_SESSION_SCAN:"false"});
  expect(config.feishu).toBeUndefined();expect(config.feishuError).toBe("invalid_feishu_configuration");
});

it("rejects a real loopback listener and PID without Gateway-owned child identity",async()=>{
  const actual=await vi.importActual<typeof ChildProcess>("node:child_process");execute.mockImplementation(actual.execFileSync);
  const directory=mkdtempSync(join(tmpdir(),"feishu-process-fixture-"));directories.push(directory);
  const listener=createServer();await new Promise<void>(resolve=>listener.listen(0,"127.0.0.1",resolve));
  const path=join(directory,"receipt.json"),artifact=join(directory,"evidence.txt");writeFileSync(artifact,"synthetic local listener only");
  const installation={appId:"fixture",tenant:"fixture",audiences:[]};
  const project={id:"fixture",name:"fixture",cwd:directory,endpoint:`ws://127.0.0.1:${(listener.address() as {port:number}).port}/`,workspace:"fixture"};
  const receipt={schema_version:2,kind:"owner-reviewed-real-feishu-native-validation",app_id:installation.appId,tenant:installation.tenant,audience_digest:digest(installation.audiences),project_id:project.id,endpoint:project.endpoint,workspace_revision:project.workspace,operation:"new-session",reviewed_at:Date.now()-1000,expires_at:Date.now()+10000,
    checks:Object.fromEntries(["private_query_revoke","durable_ack","outbox_unknown_recovery","native_readonly_network_disabled","external_tools_disabled","exact_native_turn","exclusive_owned_runtime"].map(key=>[key,true])),runtime:{pid:process.pid,started:process.platform === "win32" ? new Date(Date.now()-process.uptime()*1000).toISOString() : actual.execFileSync("ps",["-p",String(process.pid),"-o","lstart="],{encoding:"utf8"}).trim()},artifact:{path:artifact,sha256:createHash("sha256").update("synthetic local listener only").digest("hex")}};
  writeFileSync(path,JSON.stringify(receipt),{mode:0o600});
  try {expect(acceptedNewSession(path,installation,project)).toBe(false);}
  finally {await new Promise<void>((resolve,reject)=>listener.close(error=>error?reject(error):resolve()));}
  expect(acceptedNewSession(path,installation,project)).toBe(false);
});
