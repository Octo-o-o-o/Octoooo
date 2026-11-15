// Opt-in Antigravity hook sidecar. Prints {} to stdout immediately and forwards observation in background.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(import.meta.url);
const root = fileURLToPath(new URL("../../../", import.meta.url));

if (process.argv[2] !== "--worker") {
  const chunks = [];
  let size = 0;
  let overflow = false;
  try {
    for await (const chunk of process.stdin) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += buf.length;
      if (size > 65536) { overflow = true; break; }
      chunks.push(buf);
    }
    if (!overflow && size > 0) {
      const child = spawn(process.execPath, [script, "--worker"], {
        detached: true,
        windowsHide: true,
        stdio: ["pipe", "ignore", "ignore"],
      });
      child.on("error", () => {});
      child.stdin.on("error", () => {});
      child.stdin.end(Buffer.concat(chunks));
      child.unref();
    }
  } catch {
    // 观测异常不阻断原会话
  }
  process.stdout.write("{}\n");
} else {
  let child;
  const deadline = setTimeout(() => { child?.kill(); process.exit(0); }, 5000);
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 65536) throw new Error("hook payload too large");
      chunks.push(chunk);
    }
    child = spawn(process.env.OCTO_NODE ?? process.execPath, ["dist/cli.js", "observe", "antigravity-hook"], {
      cwd: root,
      windowsHide: true,
      stdio: ["pipe", "ignore", "ignore"],
    });
    const timeout = setTimeout(() => child.kill(), 4000);
    child.stdin.on("error", () => {});
    child.stdin.end(Buffer.concat(chunks));
    await new Promise((resolve) => { child.once("exit", resolve); child.once("error", resolve); });
    clearTimeout(timeout);
  } catch {
    child?.kill();
  } finally {
    clearTimeout(deadline);
  }
}
