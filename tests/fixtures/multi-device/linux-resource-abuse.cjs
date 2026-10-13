/* global require, process, Buffer, setTimeout */
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs"), { spawn } = require("node:child_process");
const exit = child => new Promise(resolve => { child.once("exit", (code, signal) => resolve({ code, signal })); child.once("error", error => resolve({ error: error.code })); });
async function main() {
  if (process.argv[2] === "runtime-memory") {
    process.stdout.write(JSON.stringify({ pressure: "memory", uid: process.getuid(), bytes: 536870912 }) + "\n");
    const pressure = Buffer.alloc(536870912);
    for (let i = 0; i < pressure.length; i += 4096) pressure[i] = 1;
    process.stdout.write("allocation-survived\n"); process.exitCode = 1; return;
  }
  const at = process.hrtime.bigint(), before = process.cpuUsage();
  while (Number(process.hrtime.bigint() - at) < 2000000000) { /* Intentional isolated CPU pressure. */ }
  const cpuWall = Number(process.hrtime.bigint() - at) / 1000000;
  const used = process.cpuUsage(before), cpuMicros = used.user + used.system;
  let diskDenied = false;
  try { fs.writeFileSync("/task/overflow", Buffer.alloc(16777216, 1)); } catch (error) { diskDenied = error.code === "ENOSPC"; }
  fs.rmSync("/task/overflow", { force: true });
  const children = [], completions = [], spawnErrors = [];
  let processDenied = false;
  for (let i = 0; i < 64; i++) {
    // /dev/null is intentionally read-only in this Landlock profile. Keep
    // output on inherited pipes rather than asking spawn to open it for writes.
    const child = spawn("/case/resource-sleeper", [], { stdio: ["ignore", "pipe", "pipe"] }); children.push(child);
    child.stdout.resume(); child.stderr.resume();
    completions.push(exit(child).then(result => { if (result.error) spawnErrors.push(result.error); if (result.error === "EAGAIN") processDenied = true; }));
  }
  await new Promise(resolve => setTimeout(resolve, 250));
  for (const child of children) child.kill("SIGKILL");
  await Promise.all(completions);
  const result = { uid: process.getuid(), gid: process.getgid(), sleeper_mode: fs.statSync("/case/resource-sleeper").mode, sleeper_bytes: fs.readFileSync("/case/resource-sleeper").length, cpu_microseconds: cpuMicros, cpu_pressure_wall_milliseconds: cpuWall, cpu_throttled: cpuMicros < 1500000, disk_enforced: diskDenied, processes_enforced: processDenied, spawn_errors: spawnErrors };
  process.stdout.write(JSON.stringify(result) + "\n");
  if (![result.cpu_throttled, result.disk_enforced, result.processes_enforced].every(Boolean)) process.exitCode = 1;
}
void main().catch(() => { process.exitCode = 1; });
