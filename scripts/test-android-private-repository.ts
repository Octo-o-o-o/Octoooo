import { createServer } from "node:http";
import { request } from "node:https";
import { spawn } from "node:child_process";
import { HttpsProxyAgent } from "https-proxy-agent";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve, join } from "node:path";
async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-android-private-repository.ts --output <new-directory> --gradle-home <private-cache> --proxy <http://127.0.0.1:port> --timeout-seconds <60..1800>\nRead-only loopback proxy to official Google/Maven/Gradle repositories; verifies remote TLS, retains exact bytes and hashes. Executes Android debug build/unit tests with a private Gradle cache. No SDK/global changes or device install.\n"); return; }
  const arg = (key: string) => process.argv[process.argv.indexOf(key) + 1]!, output = arg("--output"), gradleHome = arg("--gradle-home"), proxy = new URL(arg("--proxy")), seconds = Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !isAbsolute(gradleHome) || proxy.protocol !== "http:" || proxy.hostname !== "127.0.0.1" || proxy.username || proxy.password || seconds < 60 || seconds > 1800) throw new Error("Invalid private test bounds");
  mkdirSync(output, { recursive: false, mode: 0o700 }); const agent = new HttpsProxyAgent(proxy, { keepAlive: false }), records: Array<unknown> = [];
  const hosts = { google: "https://dl.google.com/dl/android/maven2/", central: "https://repo.maven.apache.org/maven2/", plugins: "https://plugins.gradle.org/m2/" };
  const server = createServer((incoming, response) => {
    const parts = (incoming.url ?? "").split("/"); const repository = parts[1] as keyof typeof hosts, path = parts.slice(2).join("/");
    if (!["GET", "HEAD"].includes(incoming.method!) || !Object.hasOwn(hosts, repository) || path.includes("?") || path.includes("%") || path.split("/").some(part => !part || part === "." || part === ".." || !/^[a-zA-Z0-9_.+-]+$/.test(part))) { response.writeHead(400); response.end(); return; }
    const fetch = (url: URL, redirects: number, retry: boolean) => {
      if (!["dl.google.com", "repo.maven.apache.org", "plugins.gradle.org", "plugins-artifacts.gradle.org"].includes(url.hostname) || url.protocol !== "https:" || url.username || url.password || redirects > 3) { response.writeHead(502); response.end(); return; }
      const remote = request(url, { agent, method: incoming.method, timeout: 30000, rejectUnauthorized: true }, result => {
        if (result.statusCode && [301, 302, 307, 308].includes(result.statusCode) && result.headers.location) { result.resume(); fetch(new URL(result.headers.location, url), redirects + 1, retry); return; }
        if (retry && result.statusCode && result.statusCode >= 500) { result.resume(); fetch(url, redirects, false); return; }
        const chunks: Buffer[] = []; let count = 0; result.on("data", (bytes: Buffer) => { count += bytes.length; if (count > 256 * 1048576) remote.destroy(); else chunks.push(bytes); });
        result.once("end", () => { const bytes = Buffer.concat(chunks); records.push({ url: url.href, method: incoming.method, status: result.statusCode, bytes: count, sha256: createHash("sha256").update(bytes).digest("hex") }); if (response.destroyed) return; response.writeHead(result.statusCode ?? 502, { "content-type": String(result.headers["content-type"] ?? "application/octet-stream"), "content-length": incoming.method === "HEAD" ? String(result.headers["content-length"] ?? 0) : bytes.length }); response.end(bytes); });
        result.once("error", () => { if (!response.headersSent) response.writeHead(502); response.end(); });
      }); remote.once("timeout", () => remote.destroy()); remote.once("error", () => { if (retry && !response.destroyed) fetch(url, redirects, false); else { if (!response.headersSent) response.writeHead(502); response.end(); } }); remote.end();
    };
    fetch(new URL(path, hosts[repository]), 0, true);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); const port = (server.address() as { port: number }).port, init = join(output, "official-read-through.gradle");
  writeFileSync(init, [
    "def redirect = { repo ->",
    " if (repo instanceof org.gradle.api.artifacts.repositories.MavenArtifactRepository) {",
    "  def old = repo.url.toString()",
    "  def group = old.contains('google') || old.contains('android') ? 'google' : old.contains('plugins.gradle.org') ? 'plugins' : old.contains('maven') ? 'central' : null",
    "  if (group != null) { repo.url = uri('http://127.0.0.1:" + port + "/' + group + '/'); repo.allowInsecureProtocol = true }",
    " }",
    "}",
    "settingsEvaluated { settings -> settings.pluginManagement.repositories.all(redirect); settings.dependencyResolutionManagement.repositories.all(redirect) }",
    "allprojects { repositories.all(redirect); buildscript.repositories.all(redirect) }"
  ].join("\n"), { mode: 0o600, flag: "wx" });
  const started = new Date().toISOString(), child = spawn("./gradlew", ["--no-daemon", ":core:testDebugUnitTest", ":app:assembleCompanionDebug", ":app:assembleDisplayDebug", ":wear:assembleDebug", ":app:lintCompanionDebug", ":app:lintDisplayDebug", ":wear:lintDebug", "-I", init], { cwd: resolve("surfaces/mobile/android"), env: { ...process.env, GRADLE_USER_HOME: gradleHome }, stdio: ["ignore", "inherit", "inherit"] });
  const hard = setTimeout(() => child.kill("SIGTERM"), seconds * 1000); process.once("SIGTERM", () => child.kill("SIGTERM"));
  try { const code = await new Promise<number>((resolve, reject) => { child.once("error", reject); child.once("exit", code => resolve(code ?? 1)); }); writeFileSync(join(output, "results.json"), JSON.stringify({ status: code === 0 ? "PASS" : "FAIL", started_at: started, ended_at: new Date().toISOString(), repository_transport: "private loopback only; remote official HTTPS verified", requests: records, device_installation: "NOT_RUN" }, null, 2)); process.exitCode = code; }
  finally { clearTimeout(hard); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); agent.destroy(); }
}
void main().catch(() => { process.stderr.write("Private Android repository test failed\n"); process.exitCode = 1; });
