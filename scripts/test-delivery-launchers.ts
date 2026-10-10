import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { join } from "node:path";

export async function testLaunchers(root: string, owner: string, source: string): Promise<void> {
  const children: ChildProcess[] = [];
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("OCTO_") && !key.startsWith("DOTENV_")));
  async function launch(file: string, extra: Record<string, string>): Promise<Record<string, unknown>> {
    const child = spawn(process.execPath, [file], { cwd: root, env: { ...env, ...extra }, stdio: ["ignore", "pipe", "pipe"] });
    children.push(child);
    return new Promise((resolve, reject) => {
      let output = ""; let errors = "";
      const timer = setTimeout(() => reject(new Error("Launcher ready timeout")), 15000);
      child.stderr!.on("data", (data: Buffer) => { errors += data.toString(); });
      child.stdout!.on("data", (data: Buffer) => {
        output += data.toString();
        if (output.includes("\n")) {
          clearTimeout(timer);
          try { resolve(JSON.parse(output.slice(0, output.indexOf("\n"))) as Record<string, unknown>); } catch (error) { reject(error); }
        }
      });
      child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Launcher exited ${code}: ${errors}`)); });
      child.once("error", (error) => { clearTimeout(timer); reject(error); });
    });
  }
  try {
    const reservation = createServer();
    await new Promise<void>((done) => reservation.listen(0, "127.0.0.1", done));
    const port = (reservation.address() as { port: number }).port;
    await new Promise<void>((done) => reservation.close(() => done()));
    const gateway = await launch(join(root, "gateway/start.mjs"), { OCTO_HOST: "127.0.0.1", OCTO_PORT: String(port), OCTO_OWNER_TOKEN: owner,
      OCTO_SOURCE_TOKEN: source, OCTO_QUOTA_OFFICIAL: "0", OCTO_DB_PATH: join(root, "launcher.sqlite"), OCTO_EVENT_LOG: join(root, "launcher-events.jsonl") });
    const url = gateway.url as string;
    assert.equal((await fetch(url)).status, 404);
    const web = await launch(join(root, "web/serve.mjs"), { PORT: "0", ANYVIA_GATEWAY_ORIGIN: url });
    const response = await fetch(`http://127.0.0.1:${String(web.port)}/`);
    assert.equal(response.status, 200); const html = await response.text(); assert(html.includes(`content="${url}"`));
    const script = /src="([^"]+\.js)"/.exec(html)?.[1]; assert(script);
    assert.equal((await fetch(new URL(script, `http://127.0.0.1:${String(web.port)}/`))).status, 200);
  } finally {
    for (const child of children.reverse()) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      const ended = once(child, "exit"); child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      try { await ended; } finally { clearTimeout(timer); }
    }
  }
}
