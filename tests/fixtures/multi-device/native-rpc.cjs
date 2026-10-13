/* global require, process, setTimeout */
/* eslint-disable @typescript-eslint/no-require-imports */
/* Synthetic protocol fixture. It never authenticates to a provider or starts model work. */
const readline = require("node:readline");
let sessions = 0, turns = 0;
const send = value => process.stdout.write(JSON.stringify(value) + "\n");
readline.createInterface({ input: process.stdin }).on("line", line => {
  const message = JSON.parse(line);
  if (message.method === "initialize") send({ jsonrpc: "2.0", id: message.id, result: { serverInfo: { name: "Anyvia protocol fixture", version: "test" } } });
  else if (message.method === "thread/start") send({ jsonrpc: "2.0", id: message.id, result: { thread: { id: "fixture-session-" + ++sessions } } });
  else if (message.method === "thread/resume") send({ jsonrpc: "2.0", id: message.id, result: { thread: { id: message.params.threadId } } });
  else if (message.method === "turn/start") {
    const id = "fixture-turn-" + ++turns;
    if (process.argv.includes("--same-chunk")) {
      const frames = [{ jsonrpc: "2.0", id: message.id, result: { turn: { id } } }, { method: "item/completed", params: { threadId: message.params.threadId, turnId: id, item: { type: "agentMessage", text: "同一读取里的合成结果。" } } }, { method: "turn/completed", params: { threadId: message.params.threadId, turn: { id, status: "completed" } } }];
      process.stdout.write(frames.map(frame => JSON.stringify(frame)).join("\n") + "\n"); return;
    }
    send({ jsonrpc: "2.0", id: message.id, result: { turn: { id } } });
    setTimeout(() => {
      send({ method: "item/completed", params: { threadId: message.params.threadId, turnId: id, item: { type: "agentMessage", text: "来自独占原生协议 fixture 的合成结果。" } } });
      send({ method: "turn/completed", params: { threadId: message.params.threadId, turn: { id, status: "completed" } } });
    }, 100);
  } else if (message.method === "turn/interrupt") send({ id: message.id, result: {} });
  else if (message.id !== undefined && message.method) send({ id: message.id, error: { code: -32601, message: "fixture unsupported" } });
});
