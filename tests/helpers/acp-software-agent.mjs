// Synthetic protocol peer. This is not an official provider or account verification.
import { Readable, Writable } from "node:stream";
import * as acp from "@agentclientprotocol/sdk";
let count = 0;
const client = acp.agent({ name: "anyvia-conformance-peer" })
  .onRequest("initialize", (ctx) => {
    const caps = ctx.params.clientCapabilities;
    if (caps.fs?.readTextFile || caps.fs?.writeTextFile || caps.terminal) throw new Error("unexpected client authority");
    return { protocolVersion: acp.PROTOCOL_VERSION, agentCapabilities: { loadSession: false }, authMethods: [{id:"synthetic-login",name:"Synthetic login"},{id:"synthetic-terminal",name:"Synthetic terminal",type:"terminal",args:["--never-run-this"]}] };
  })
  .onRequest("authenticate", (ctx) => { if(ctx.params.methodId!=="synthetic-login") throw new Error("invalid login method"); return {}; })
  .onRequest("session/new", () => ({ sessionId: `session-${++count}` }))
  .onRequest("session/prompt", async (ctx) => {
    const text = ctx.params.prompt[0].text;
    if (text === "disconnect") { process.exit(0); }
    if (text === "malformed-permission") { process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:"malformed-native",method:"session/request_permission",params:{sessionId:ctx.params.sessionId,toolCall:{toolCallId:"raw-tool",rawInput:{original:true}},options:[{optionId:"valid",kind:"allow_once",name:"Allow"},{optionId:"invalid",kind:"unrecognized",name:"Original must not disappear"}]}})+"\n");await new Promise(()=>{}); }
    if (text === "unavailable-file-callback") {
      try {
        await ctx.client.request("fs/read_text_file", { sessionId: ctx.params.sessionId, path: "/synthetic-file-that-must-not-be-read" });
        throw new Error("file capability was unexpectedly exposed");
      } catch (error) {
        if (error.code !== -32601) throw error;
        return { stopReason: "refusal" };
      }
    }
    const response = ctx.client.request("session/request_permission", {
      sessionId: ctx.params.sessionId,
      toolCall: { toolCallId: "tool-原生", title: "A label is not an effect compiler", kind: "other", rawInput: { opaque: true } },
      options: [
        { optionId: "source-choice-一", name: "Allow once", kind: "allow_once" },
        { optionId: "source-choice-always", name: "Allow always", kind: "allow_always" },
        { optionId: "source-choice-no", name: "Reject", kind: "reject_once" },
      ],
    });
    if (text === "changing-tool") {
      await new Promise((resolve) => setTimeout(resolve, 50));
      await ctx.client.notify("session/update", { sessionId: ctx.params.sessionId, update: { sessionUpdate: "tool_call_update", toolCallId: "tool-原生", rawInput: { opaque: "changed" } } });
    }
    const answer = await response;
    if (answer.outcome.outcome === "selected" && answer.outcome.optionId === "source-choice-no") return { stopReason: "refusal" };
    return { stopReason: answer.outcome.outcome === "cancelled" ? "cancelled" : "end_turn" };
  })
  .onNotification("session/cancel", () => undefined)
  .connect(acp.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
await client.closed;
