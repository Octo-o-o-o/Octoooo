import { pathToFileURL } from "node:url";
import { afterEach, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CodexControl } from "../src/adapters/codex-control.js";
import { ownedRuntime } from "../src/adapters/codex-stdio.js";
import { acceptedNewSession } from "../src/channels/feishu/control-acceptance.js";
import { digest } from "../src/channels/feishu/protocol.js";
import { createHash } from "node:crypto";
import Database from "better-sqlite3";
import { AgentInput } from "../src/agent-input.js";
const dirs:string[]=[]; const adapters:CodexControl[]=[];
afterEach(async()=>{const list=adapters.splice(0);for(const a of list)a.close();await Promise.all(list.map(a=>a.stopped));for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true,maxRetries:10,retryDelay:50});});
function setup() {
  const dir=realpathSync(mkdtempSync(join(tmpdir(),"anyvia-stdio-"))); dirs.push(dir);
  const home=join(dir,"home"),cwd=join(dir,"project");
  mkdirSync(home,{mode:0o700});mkdirSync(cwd,{mode:0o700});
  writeFileSync(join(home,"config.toml"),"",{mode:0o600});
  const binary=join(dir,process.platform==="win32"?"codex.exe":"codex");
  writeFileSync(binary,'#!'+process.execPath+'\n'+`
const readline=require('node:readline');
if(['image_generation','goals','multi_agent_v2','memories','tool_suggest'].some(k=>!process.argv.includes('features.'+k+'=false')))process.exit(1);
readline.createInterface({input:process.stdin}).on('line',line=>{
 const v=JSON.parse(line);if(v.id===undefined)return;
 let result={};
 if(v.method==='thread/read')result={thread:{id:'thread',cwd:${JSON.stringify(cwd)},status:{type:'idle'}}};
 if(v.method==='config/read')result={config:{model:'fixture',sandbox_mode:'read-only',approval_policy:'never',secret:'must not return'}};
 if(v.method==='mcpServerStatus/list')result={data:[],nextCursor:null};
 if(v.method==='turn/start')result={turn:{id:v.params.sandboxPolicy?.type==='readOnly'&&v.params.approvalPolicy==='never'?'safe-turn':'unsafe-turn'}};
 process.stdout.write(JSON.stringify({id:v.id,result})+'\\n');
});
`,{mode:0o700});
  const profile=join(dir,"runtime.json");
  writeFileSync(profile,JSON.stringify({executable:binary,home,cwd}),{mode:0o600});
  const endpoint=pathToFileURL(profile).href.replace(/^file:/,"stdio:"), control=new CodexControl(endpoint);adapters.push(control);
  return {dir,home,cwd,profile,endpoint,control};
}
it("uses a single owned pipe, filters diagnostics, fixes turn policy and releases only after exit",async()=>{
  const f=setup();const prepared=await f.control.prepare();
  expect(JSON.stringify(prepared)).not.toContain("must not return");
  expect(ownedRuntime(f.endpoint)?.pid).toBeGreaterThan(0);
  expect(()=>new CodexControl(f.endpoint)).toThrow("占用");
  expect((await f.control.inspect("thread")).id).toBe("thread");
  expect(await f.control.append("thread","fixture")).toBe("safe-turn");
  f.control.close();expect(ownedRuntime(f.endpoint)).toBeNull();
  await f.control.stopped;expect(existsSync(join(f.home,"anyvia-writer.lock"))).toBe(false);
});
it("invalidates ownership when config changes and never steals a stale lock",async()=>{
  const f=setup();await f.control.prepare();
  writeFileSync(join(f.home,"config.toml"),'# changed\n',{mode:0o600});
  expect(ownedRuntime(f.endpoint)).toBeNull();
  await expect(f.control.inspect("thread")).rejects.toThrow();
  await f.control.stopped;
  writeFileSync(join(f.home,"anyvia-writer.lock"),"unreconciled",{mode:0o600});
  expect(()=>new CodexControl(f.endpoint)).toThrow("锁已存在");
});
it("rejects insecure configuration before starting a process",async()=>{
  const f=setup();await f.control.prepare();f.control.close();await f.control.stopped;
  chmodSync(f.profile,0o644);expect(()=>new CodexControl(f.endpoint)).toThrow("私有");
});
it("binds a receipt to this live process generation, never a prior run or websocket listener",async()=>{
  const f=setup();await f.control.prepare();
  const runtime=ownedRuntime(f.endpoint)!;
  const artifact=join(f.dir,"evidence.txt"),path=join(f.dir,"receipt.json");
  writeFileSync(artifact,"fixture only");
  const installation={appId:"fixture",tenant:"fixture",audiences:[]};
  const project={id:"p",name:"fixture",cwd:f.cwd,endpoint:f.endpoint,workspace:"w"};
  const receipt={schema_version:2,kind:"owner-reviewed-real-feishu-native-validation",app_id:installation.appId,tenant:installation.tenant,
    audience_digest:digest([]),project_id:"p",endpoint:f.endpoint,workspace_revision:"w",operation:"new-session",reviewed_at:Date.now(),expires_at:Date.now()+10000,
    runtime,artifact:{path:artifact,sha256:createHash("sha256").update("fixture only").digest("hex")},
    checks:Object.fromEntries(["private_query_revoke","durable_ack","outbox_unknown_recovery","native_readonly_network_disabled","external_tools_disabled","exact_native_turn","exclusive_owned_runtime"].map(k=>[k,true]))};
  const save=()=>writeFileSync(path,JSON.stringify(receipt),{mode:0o600});save();
  expect(acceptedNewSession(path,installation,project)).toBe(true);
  receipt.schema_version=1;save();expect(acceptedNewSession(path,installation,project)).toBe(false);
  receipt.schema_version=2;save();f.control.close();await f.control.stopped;
  const restarted=new CodexControl(f.endpoint);adapters.push(restarted);await restarted.prepare();
  expect(acceptedNewSession(path,installation,project)).toBe(false);
});
it("prepares through AgentInput without a turn or device grant and waits for child shutdown",async()=>{
  const f=setup();f.control.close();await f.control.stopped;
  const db=new Database(":memory:"),input=new AgentInput(db,()=>null);
  try {
    const p=input.register({name:"private",cwd:f.cwd,endpoint:f.endpoint,exclusive_runtime:true});
    expect(await input.prepare({project_id:p.id})).toMatchObject({mcp:{count:0,complete:true}});
    expect(db.prepare("SELECT count(*) n FROM agent_messages").get()).toEqual({n:0});
    await input.stop();expect(ownedRuntime(f.endpoint)).toBeNull();
    expect(existsSync(join(f.home,"anyvia-writer.lock"))).toBe(false);
  } finally {await input.stop();db.close();}
});
