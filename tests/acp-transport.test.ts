import { afterEach, expect, test } from "vitest";
import { resolve } from "node:path";
import { AcpTransport, type AcpPermission } from "../apps/gateway/src/adapters/acp-transport.js";
import { AcpHumanRequests } from "../apps/gateway/src/adapters/acp-human-requests.js";
const transports: AcpTransport[] = [];
afterEach(async () => { for (const item of transports.splice(0)) { item.close(); await item.closed; } });
async function setup() {
  const transport = new AcpTransport({ executable: process.execPath, args: [resolve("tests/helpers/acp-software-agent.mjs")], cwd: process.cwd(), env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH } });
  transports.push(transport);
  await transport.initialize();
  return { transport, sessionId: await transport.createSession(process.cwd()) };
}
function permission(transport: AcpTransport): Promise<AcpPermission> {
  return new Promise((resolvePermission) => { const off = transport.subscribe((value) => { if (value.state === "pending") { off(); resolvePermission(value); } }); });
}
test("UPGRADE.T06.900 actual SDK child preserves request and tool identity, exact offered response and late terminal evidence", async () => {
  const { transport, sessionId } = await setup();
  const pending = permission(transport);
  expect(transport.begin("durable-dispatch-1", sessionId, "question", (write)=>write())).toMatchObject({ state: "local_started", remoteAcceptance: "unknown" });
  const request = await pending;
  expect(request.ref).toMatchObject({ protocol: "acp-v1", sessionId, toolCallId: "tool-原生", local: { invocationId: "durable-dispatch-1" } });
  expect(request.ref.requestId).not.toBeNull();
  expect(request.ref).not.toHaveProperty("turnId");
  expect(() => transport.validateResponse(request.ref, { outcome: { outcome: "selected", optionId: "invented" } })).toThrow();
  expect(await transport.respond(request.ref, { outcome: { outcome: "selected", optionId: "source-choice-no" } }, write=>write())).toEqual({ state: "sent", execution: "unknown" });
  await expect.poll(() => transport.inspect("durable-dispatch-1")?.state).toBe("terminal");
  expect(transport.inspect("durable-dispatch-1")?.stopReason).toBe("refusal");
  expect(() => transport.validateResponse(request.ref, { outcome: { outcome: "cancelled" } })).toThrow();
});
test("UPGRADE.T06.901 same session cannot overlap or replay an invocation; cancellation is not remote completion", async () => {
  const { transport, sessionId } = await setup();
  const pending = permission(transport);
  transport.begin("durable-1", sessionId, "question", (write)=>write());
  await pending;
  expect(() => transport.begin("durable-2", sessionId, "question", (write)=>write())).toThrow();
  expect(await transport.cancel(sessionId)).toEqual({ sent: true, remoteStopped: "unknown" });
  await expect.poll(() => transport.inspect("durable-1")?.state).toBe("terminal");
  expect(() => transport.begin("durable-1", sessionId, "question", (write)=>write())).toThrow();
});
test("UPGRADE.T06.902 process exit leaves unknown and never restarts or silently resends prompt", async () => {
  const { transport, sessionId } = await setup();
  transport.begin("durable-disconnect", sessionId, "disconnect", (write)=>write());
  await transport.closed;
  expect(transport.inspect("durable-disconnect")?.state).toBe("unknown");
  expect(() => transport.begin("fresh-local-id", sessionId, "question", (write)=>write())).toThrow();
});
test("UPGRADE.T06.904 real SDK peer cannot use unadvertised filesystem callbacks", async () => {
  const { transport, sessionId } = await setup();
  transport.begin("durable-disabled-fs", sessionId, "unavailable-file-callback", (write)=>write());
  await expect.poll(() => transport.inspect("durable-disabled-fs")?.state).toBe("terminal");
  expect(transport.inspect("durable-disabled-fs")?.stopReason).toBe("refusal");
  // This verifies host callback denial only, not isolation of agent-internal tools.
});
test("UPGRADE.T06.905 native tool parameter update invalidates the Owner's old response ref", async () => {
  const { transport, sessionId } = await setup();
  const human = new AcpHumanRequests(transport);
  const pending = permission(transport);
  transport.begin("durable-changing", sessionId, "changing-tool", (write)=>write());
  const old = await pending;
  await expect.poll(() => human.snapshot().requests[0]?.ref.revision).toBe(2);
  expect(() => human.validateResponse(old.ref, { outcome: { outcome: "selected", optionId: "source-choice-一" } })).toThrow();
  const current = human.snapshot().requests[0]!;
  expect(current.params.toolCall).toMatchObject({ rawInput: { opaque: "changed" } });
  expect(await human.respond(current.ref, { outcome: { outcome: "cancelled" } }, write=>write())).toEqual({ state: "sent", execution: "unknown" });
});

test("UPGRADE.T06.915 malformed source options cannot be silently dropped by SDK normalization", async()=>{
 const {transport,sessionId}=await setup();transport.begin("durable-malformed",sessionId,"malformed-permission", (write)=>write());
 await expect.poll(()=>transport.inspect("durable-malformed")?.state).toBe("unknown");
 expect(transport.snapshot().some(p=>p.state==="pending")).toBe(false);
 transport.close();await transport.closed;
 expect(transport.sessionStatus(sessionId).connected).toBe(false);
});

test("UPGRADE.T06.917 standard authenticate is exact-source offered, once per fresh process and never account proof",async()=>{
 const transport=new AcpTransport({executable:process.execPath,args:[resolve("tests/helpers/acp-software-agent.mjs")],cwd:process.cwd(),env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH}});transports.push(transport);await transport.initialize();expect(transport.authenticationMethods()).toContainEqual({id:"synthetic-terminal",name:"Synthetic terminal",mode:"terminal",supported:false});await expect(transport.authenticate("synthetic-terminal")).rejects.toThrow("unsupported interactive terminal");await expect(transport.authenticate("invented")).rejects.toThrow();expect(await transport.authenticate("synthetic-login")).toEqual({state:"protocol_completed",account:"unverified"});await expect(transport.authenticate("synthetic-login")).rejects.toThrow("fresh exclusive instance");
});
