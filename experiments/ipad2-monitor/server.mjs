import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.IPAD2_MONITOR_PORT || 8788);
const HOST = process.env.IPAD2_MONITOR_HOST || "0.0.0.0";
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");

const FILES = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/styles.css": { file: "styles.css", type: "text/css; charset=utf-8" },
};

const AGENT_STATES = ["running", "done", "waiting", "idle"];
const AGENT_DETAILS = {
  running: ["Refactoring payment_service.py", "Reading tests", "Waiting for compile"],
  done: ["Architecture review", "32 files changed", "Draft ready"],
  waiting: ["Need owner confirm", "Queued behind CI", "Idle until next prompt"],
  idle: ["No active turn", "Session closed", "Waiting for input"],
};

let revision = 0;

function pick(list, seed) {
  return list[Math.abs(seed) % list.length];
}

function buildSnapshot() {
  revision += 1;
  const now = new Date();
  const iso = now.toISOString();
  const tick = Math.floor(now.getTime() / 15000);
  const codexState = pick(AGENT_STATES, tick);
  const claudeState = pick(AGENT_STATES, tick + 1);
  return {
    revision,
    server_time: iso,
    generated_at: iso,
    agents: [
      {
        id: "codex",
        label: "Codex",
        state: codexState,
        detail: pick(AGENT_DETAILS[codexState], tick + 2),
      },
      {
        id: "claude",
        label: "Claude",
        state: claudeState,
        detail: pick(AGENT_DETAILS[claudeState], tick + 3),
      },
    ],
    system: {
      host: "mac-mini-fake",
      cpu_percent: 12 + (tick % 17),
      memory_gb: 10 + ((tick % 9) / 10),
      note: "fake snapshot · no tokens · iPad 2 soak test",
    },
  };
}

function setNoStore(response) {
  response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Expires", "0");
}

function send(response, status, type, body) {
  setNoStore(response);
  response.statusCode = status;
  response.setHeader("Content-Type", type);
  response.end(body);
}

function lanAddresses() {
  const nets = os.networkInterfaces();
  const found = [];
  Object.keys(nets).forEach((name) => {
    (nets[name] || []).forEach((entry) => {
      if (entry.internal || (entry.family !== "IPv4" && entry.family !== 4)) return;
      found.push(entry.address);
    });
  });
  return found;
}

const server = http.createServer((request, response) => {
  const url = new URL(request.url || "/", "http://127.0.0.1");
  if (request.method !== "GET") {
    send(response, 405, "text/plain; charset=utf-8", "method not allowed\n");
    return;
  }

  if (url.pathname === "/api/status") {
    send(
      response,
      200,
      "application/json; charset=utf-8",
      `${JSON.stringify(buildSnapshot())}\n`,
    );
    return;
  }

  const file = FILES[url.pathname];
  if (!file) {
    send(response, 404, "text/plain; charset=utf-8", "not found\n");
    return;
  }

  try {
    send(response, 200, file.type, fs.readFileSync(path.join(PUBLIC_DIR, file.file)));
  } catch {
    send(response, 500, "text/plain; charset=utf-8", "read failed\n");
  }
});

server.listen(PORT, HOST, () => {
  const locals = lanAddresses();
  process.stdout.write(`iPad 2 monitor on http://${HOST}:${PORT}/\n`);
  process.stdout.write("Open one of these from the iPad (same origin for page + API):\n");
  if (locals.length === 0) {
    process.stdout.write(`  http://127.0.0.1:${PORT}/\n`);
  } else {
    locals.forEach((ip) => {
      process.stdout.write(`  http://${ip}:${PORT}/\n`);
    });
  }
  process.stdout.write("Fake JSON only. No Octoooo / Codex / Claude tokens.\n");
});
