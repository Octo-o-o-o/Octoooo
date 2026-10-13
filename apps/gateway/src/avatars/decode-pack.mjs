import { readFileSync } from "node:fs";
import { connect } from "node:net";
import { buildVariants } from "./inspect-pack.mjs";

const compressedLimit = 16 * 1024 * 1024;

function send(message) {
  if (process.argv.includes("--stdio-json")) process.stdout.write(JSON.stringify(message));
  else if (typeof process.send === "function") process.send(message);
}

if (process.argv.includes("--self-check")) {
  const probes = process.argv.filter((item) => item.startsWith("--probe=")).map((item) => item.slice("--probe=".length));
  const fsDenied = probes.length > 0 && probes.every((probe) => {
    try { readFileSync(probe); return false; }
    catch (error) { return error?.code === "EPERM" || error?.code === "EACCES" || error?.code === "ERR_ACCESS_DENIED"; }
  });
  const unreachable = new Set(["EPERM", "ERR_ACCESS_DENIED", "EACCES", "ENETUNREACH", "EHOSTUNREACH", "ENETDOWN", "EADDRNOTAVAIL"]);
  const probePort = Number(process.argv.find((arg) => arg.startsWith("--probe-port="))?.slice(13));
  if (Number.isInteger(probePort) && probePort > 0 && probePort <= 65535) unreachable.add("ECONNREFUSED");
  const socket = connect(probePort || 1, "127.0.0.1");
  let finished = false;
  const finish = (netDenied) => {
    if (finished) return;
    finished = true;
    send({ fsDenied, netDenied, node: process.versions.node });
    socket.destroy();
    process.exitCode = 0;
  };
  socket.on("connect", () => finish(false));
  socket.on("error", (error) => finish(unreachable.has(error?.code)));
  setTimeout(() => finish(false), 400);
} else {
  await readPack();
}

async function readPack() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > compressedLimit) {
      send({ ok: false, message: "包超过压缩上限" });
      return;
    }
    chunks.push(chunk);
  }
  try {
    const variants = buildVariants(Buffer.concat(chunks)).map((variant) => ({
      tier: variant.tier,
      manifest: variant.manifest,
      files: variant.files.map((file) => ({ name: file.name, data: process.argv.includes("--stdio-json") ? { base64: file.data.toString("base64") } : file.data })),
    }));
    send({ ok: true, variants });
  } catch (error) {
    send({ ok: false, message: error instanceof Error ? error.message : "解码失败" });
  }
}
