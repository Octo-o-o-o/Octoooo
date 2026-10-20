import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { expect, it } from "vitest";

const page = readFileSync("surfaces/mobile/harmonyos/entry/src/main/ets/pages/Index.ets", "utf8");
const client = readFileSync("surfaces/mobile/harmonyos/entry/src/main/ets/model/SurfaceClient.ets", "utf8");
const pendingStore = readFileSync("surfaces/mobile/harmonyos/entry/src/main/ets/model/VoicePending.ets", "utf8");
function method(source: string, name: string): string {
  const value = source.match(new RegExp(`  (?:private )?(?:async )?${name}\\([\\s\\S]*?\\n  }`))?.[0];
  if (!value) throw new Error(`Missing production method ${name}`); return value;
}
const methods = ["invalidateVoice", "voicePick", "voiceProject", "voiceConfirm", "refreshVoicePending", "submitProject", "sendProjectBody", "retryVoicePending", "voiceSend"];
const fields = `
  voiceEpoch=1;queueEpoch=1;voiceAttemptCancelled=false;voiceAttempt='old';voiceTurn='turn';
  voiceCapture={cancel:async()=>{}};voiceTimer=-1;queueTimer=-1;voiceText='local draft';
  voiceProjects=[{id:'project-B',workspace_revision:'rev-B'}];voiceSessions=[];voiceQueue=[];voiceLines=[];
  voiceCatalogNote='';voiceSession='';voiceTargetId='anyvia';voiceTargetLabel='';voiceConfirmId='confirmation';
  voiceConfirmPrompt='prompt';voicePicker=false;voicePhase='ready';voiceElapsed=0;voiceLevel=0;voiceCancelHint=false;
  voiceSteer=false;voiceConversation='conversation';voiceStatus='';client;foreground=true;state={connected:true,mock:false};
  voicePendingLabel='';pending=null;prefStore={getSync:()=>''};
  voicePending={load:()=>this.pending,save:v=>{if(this.pending)throw Error('occupied');this.pending=JSON.parse(JSON.stringify(v));},clear:v=>{if(JSON.stringify(this.pending)!==JSON.stringify(v))throw Error('changed');this.pending=null;}};
  pushVoiceLine(role,text,source){this.voiceLines.push({role,text,source});}
  armQueuePoll(){};submitAssistant(){};
`;
async function scenario(body: string): Promise<Record<string, unknown>> {
  const script = `class Candidate {${fields}${methods.map(name => method(page, name)).join("\n")}}\n${body}`;
  const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let serial = 0;
  return vm.runInNewContext(`(async()=>{${compiled}})()`, { clearInterval, clearTimeout, util: { generateRandomUUID: () => `synthetic-${++serial}` } }) as Promise<Record<string, unknown>>;
}

it.each([false, true])("late confirmation settlement cannot repopulate an invalidated view (reject=%s)", async reject => {
  const result = await scenario(`
    let finish;const response=new Promise((ok,fail)=>{finish=${reject ? "fail" : "ok"};});
    const ui=new Candidate();ui.client={assistantConfirm:()=>response};ui.voiceConfirm('confirm');
    ui.foreground=false;ui.invalidateVoice();finish(${reject ? "Error('late failure')" : "{text:'late reply'}"});
    await Promise.resolve();await Promise.resolve();
    return {lines:ui.voiceLines,status:ui.voiceStatus,phase:ui.voicePhase};`);
  expect(result.lines).toEqual([]); expect(result.phase).toBe("ready"); expect(result.status).not.toMatch(/late/);
});
it("a new project clears the previous session before the captured body is persisted", async () => {
  const result = await scenario(`
    const sent=[];const ui=new Candidate();ui.client={agentBindingId:()=> 'binding-A',agentPost:(_,body)=>{sent.push(JSON.parse(body));return new Promise(()=>{});}};
    ui.voiceSession='session-A';ui.voiceText='new instruction';ui.voicePick('project-B','Project B',true);ui.voiceSend();
    return {sent,pending:ui.pending,draft:ui.voiceText};`);
  const sent = result.sent as Array<Record<string, unknown>>;
  expect(sent).toHaveLength(1); expect(sent[0]).toMatchObject({ project_id: "project-B", workspace_revision: "rev-B" });
  expect(sent[0]).not.toHaveProperty("session_id"); expect(result.draft).toBe("");
});
it("unknown preserves its immutable body; accepted lookup does not submit again", async () => {
  const result = await scenario(`
    const sent=[];const ui=new Candidate();ui.client={agentBindingId:()=> 'binding-A',agentPost:(_,body)=>{sent.push(JSON.parse(body));return Promise.reject(Error('response lost'));},agentOriginal:async()=>({session_id:'original-session'})};
    ui.voicePick('project-B','Project B',true);ui.voiceText='original';ui.voiceSend();await Promise.resolve();await Promise.resolve();
    const first=JSON.stringify(ui.pending);ui.voiceText='different local draft';ui.voiceSend();const retained=JSON.stringify(ui.pending)===first;
    ui.retryVoicePending();await Promise.resolve();await Promise.resolve();
    return {sent,retained,draft:ui.voiceText,pending:ui.pending,session:ui.voiceSession};`);
  expect(result.retained).toBe(true); expect(result.sent).toHaveLength(1); expect(result.draft).toBe("different local draft");
  expect(result.pending).toBeNull(); expect(result.session).toBe("original-session");
});
it("an explicit retry after not-found uses the original ID and recipient, and rejects another binding", async () => {
  const result = await scenario(`
    const sent=[];let binding='binding-A';const ui=new Candidate();ui.client={agentBindingId:()=>binding,agentPost:(_,body)=>{sent.push(JSON.parse(body));return Promise.reject(Error('response lost'));},agentOriginal:async()=>null};
    ui.voicePick('project-B','Project B',true);ui.voiceText='original';ui.voiceSend();await Promise.resolve();await Promise.resolve();
    ui.retryVoicePending();await Promise.resolve();await Promise.resolve();await Promise.resolve();
    binding='binding-other';ui.retryVoicePending();await Promise.resolve();
    return {sent,pending:ui.pending};`);
  const sent = result.sent as Array<Record<string, unknown>>; expect(sent).toHaveLength(2); expect(sent[1]).toEqual(sent[0]); expect(result.pending).not.toBeNull();
});
it("failed durable preparation keeps the local draft and performs no POST", async () => {
  const result = await scenario(`
    let posts=0;const ui=new Candidate();ui.client={agentBindingId:()=> 'binding-A',agentPost:()=>{posts++;return Promise.resolve('{}');}};
    ui.voicePending.save=()=>{throw Error('locked');};ui.voicePick('project-B','Project B',true);ui.voiceText='retain this';ui.voiceSend();
    return {posts,draft:ui.voiceText};`);
  expect(result.posts).toBe(0); expect(result.draft).toBe("retain this");
});
it("requests accept the production 202 contract while actions retain 200; stale HTTP completion rejects", async () => {
  const script = `class HttpFailure extends Error {constructor(public status:number){super();}}
    class Client {generation=1;endpoint='http://127.0.0.1:8787';credentials={token:'synthetic',deviceId:'synthetic'};requests=[];state={mock:false};
    ${["request", "agentPost"].map(name => method(client, name)).join("\n")}}
    const c=new Client();await c.agentPost('requests','{}');let actionRejected=false;try{await c.agentPost('actions','{}');}catch{actionRejected=true;}
    const late=c.agentPost('requests','{}');c.generation++;let staleRejected=false;try{await late;}catch{staleRejected=true;}return {actionRejected,staleRejected};`;
  const compiled = ts.transpileModule(script, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const result = await vm.runInNewContext(`(async()=>{${compiled}})()`, { http: { HttpRequestOptions: {}, RequestMethod: { GET: "GET", POST: "POST", DELETE: "DELETE" }, HttpDataType: { STRING: "STRING" }, createHttp: () => ({ request: async () => ({ responseCode: 202, result: '{"session_id":"synthetic"}' }), destroy() {} }) } }) as Record<string, unknown>;
  expect(result.actionRejected).toBe(true); expect(result.staleRejected).toBe(true);
});

it("the protected pending store spans 1 KiB assets and commits its marker last without overwriting unknown", () => {
  const records = new Map<string, Uint8Array>(); const writes: string[] = [];
  let locked = false; let failMarker = false;
  const asset = {
    Tag: { ALIAS: "alias", SECRET: "secret", RETURN_TYPE: "return", ACCESSIBILITY: "access", SYNC_TYPE: "sync", CONFLICT_RESOLUTION: "conflict" },
    ReturnType: { ALL: 1 }, Accessibility: { DEVICE_UNLOCKED: 1 }, SyncType: { NEVER: 0 }, ConflictResolution: { THROW_ERROR: 1 }, ErrorCode: { NOT_FOUND: 24000002 },
    querySync(query: Map<string, unknown>) {
      if (locked) throw { code: 24000005 };
      const key = new TextDecoder().decode(query.get("alias") as Uint8Array), value = records.get(key);
      if (!value) throw { code: 24000002 }; return [new Map([["secret", value]])];
    },
    addSync(attrs: Map<string, unknown>) {
      const key = new TextDecoder().decode(attrs.get("alias") as Uint8Array), value = attrs.get("secret") as Uint8Array;
      if (value.length > 1024 || records.has(key)) throw Error("asset contract");
      records.set(key, value); writes.push(key);
      if (failMarker && key === "anyvia-project-voice-pending-v1") throw Error("uncertain commit");
    },
    removeSync(query: Map<string, unknown>) { records.delete(new TextDecoder().decode(query.get("alias") as Uint8Array)); }
  };
  const source = pendingStore.replace(/^import .*;\r?\n/gm, "").replace(/export /g, "");
  const compiled = ts.transpileModule(`${source}\nnew VoicePendingStore()`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const store = vm.runInNewContext(compiled, { asset, util: { TextEncoder: class { encodeInto(s: string) { return new TextEncoder().encode(s); } }, TextDecoder: class { decodeToString(b: Uint8Array) { return new TextDecoder().decode(b); } }, generateRandomUUID: () => "00000000-0000-4000-8000-000000000001" } }) as { load(): unknown; save(value: unknown): void; clear(value: unknown): void };
  expect(store.load()).toBeNull(); locked = true; expect(() => store.load()).toThrow(); locked = false;
  const value = { version: 1, bindingId: "binding-A", targetLabel: "Original", body: { request_id: "request-A", text: "中文长稿".repeat(1000), project_id: "project-A", workspace_revision: "revision-A" } };
  failMarker = true; expect(() => store.save(value)).toThrow("uncertain commit"); failMarker = false;
  expect(writes.at(-1)).toBe("anyvia-project-voice-pending-v1"); expect(store.load()).toEqual(value);
  expect(() => store.save({ ...value, bindingId: "other" })).toThrow();
  expect(() => store.clear({ ...value, bindingId: "other" })).toThrow(); expect(store.load()).toEqual(value);
  store.clear(value); expect(store.load()).toBeNull(); expect(records.size).toBe(0);
});
