/* global require, process */
/* eslint-disable @typescript-eslint/no-require-imports */
/* Created before the load opens thousands of descriptors. No arbitrary commands. */
const { execFile } = require("node:child_process");
const { setTimeout } = require("node:timers");
const { request, Agent } = require("node:http"), { performance } = require("node:perf_hooks");
const socket = String(process.env.DOCKER_HOST ?? "");
const dockerAgent = new Agent({ keepAlive: true, maxSockets: 1 });
const api = (method, path) => new Promise((resolve, reject) => {
  if (!socket.startsWith("unix:///")) { reject(new Error("local daemon required")); return; }
  const req = request({ socketPath: socket.slice(7), path, method, agent: dockerAgent, timeout: 10000 }, response => {
    let body = ""; response.setEncoding("utf8"); response.on("data", chunk => { body += chunk; if (body.length > 1048576) response.destroy(); });
    response.once("error", reject); response.once("end", () => response.statusCode === 200 || response.statusCode === 204 ? resolve(body) : reject(new Error("daemon rejected bounded operation")));
  }); req.once("error", reject); req.once("timeout", () => req.destroy()); req.end();
});
const name = process.argv[2];
if (!/^anyvia-md-load-[a-f0-9]{12}$/.test(name)) process.exit(2);
process.on("message", value => {
  if (!value || !Number.isSafeInteger(value.id) || !["pause", "unpause", "stats", "native", "logs", "pause-for"].includes(value.kind)) return;
  if (value.kind === "pause-for") {
    if (value.duration_ms !== 500) { process.send?.({ id: value.id, error: "FAULT_DURATION_INVALID" }); return; }
    void (async () => {
      const identity = JSON.parse(await api("GET", `/containers/${name}/json`));
      if (identity.Config.Labels["anyvia.task"] !== name || !/^[a-f0-9]{64}$/.test(identity.Id)) throw new Error("ownership unavailable");
      // The immutable full container ID is retained across both operations.
      // The worker owns the timer; the simulated Host's fsync cannot extend it.
      await api("POST", `/containers/${identity.Id}/pause`); const started = performance.now(), pausedAt = Date.now();
      await new Promise(resolve => setTimeout(resolve, 500)); await api("POST", `/containers/${identity.Id}/unpause`);
      process.send?.({ id: value.id, error: null, stats: { target_ms: "500", actual_ms: String(performance.now() - started), paused_at: String(pausedAt), container_id: identity.Id } });
    })().catch(() => process.send?.({ id: value.id, error: "TIMED_FAULT_FAILED" })); return;
  }
  execFile("docker", ["inspect", name, "--format", '{{index .Config.Labels "anyvia.task"}}'], { timeout: 10000 }, (error, stdout) => {
    if (error || stdout.trim() !== name) { process.send?.({ id: value.id, error: "OWNERSHIP_UNVERIFIED" }); return; }
    if (value.kind === "logs") {
      execFile("docker", ["logs", name], { timeout: 10000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => process.send?.({ id: value.id, error: error ? "LOGS_UNAVAILABLE" : null, stats: error ? null : { log: stdout + stderr } })); return;
    }
    if (value.kind === "stats") {
      execFile("docker", ["stats", "--no-stream", "--format", "{{json .}}", name], { timeout: 8000 }, (error, stdout) => { let stats; try { stats = JSON.parse(stdout.trim()); } catch { error ??= new Error("invalid stats"); } process.send?.({ id: value.id, error: error ? "STATS_UNAVAILABLE" : null, stats: error ? null : stats }); }); return;
    }
    if (value.kind === "native") {
      // Fixed, read-only Linux counters in this exact labelled synthetic PG.
      // No SQL, environment, command lines or arbitrary shell input is read.
      const script = 'for file in /proc/uptime /sys/fs/cgroup/cpu.stat /sys/fs/cgroup/cpu.pressure /sys/fs/cgroup/io.pressure /sys/fs/cgroup/memory.events /sys/fs/cgroup/memory.current; do printf "FILE %s\\n" "$file"; cat "$file" || exit 1; done; for dir in /proc/[0-9]*; do IFS= read -r stat < "$dir/stat" 2>/dev/null || continue; case "$stat" in *"(postgres)"*) IFS= read -r sched < "$dir/schedstat" 2>/dev/null || sched=unavailable; printf "BACKEND %s | %s | %s\\n" "${dir##*/}" "$stat" "$sched";; esac; done';
      execFile("docker", ["exec", name, "sh", "-c", script], { timeout: 8000, maxBuffer: 256 * 1024 }, (error, stdout) => process.send?.({ id: value.id, error: error ? "NATIVE_COUNTERS_UNAVAILABLE" : null, stats: error ? null : { native: stdout } })); return;
    }
    execFile("docker", [value.kind, name], { timeout: 10000 }, error => process.send?.({ id: value.id, error: error ? "FAULT_CONTROL_FAILED" : null }));
  });
});
process.on("disconnect", () => { dockerAgent.destroy(); process.exit(0); });
