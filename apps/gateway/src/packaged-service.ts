import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { Gateway } from "./gateway.js";
import { applyRuntimeEnv } from "./runtime-env.js";
import { redactErrorMessage } from "./redact.js";

/** Launchd/systemd entry for an existing private runtime directory. The working
 * directory and DOTENV_CONFIG_PATH retain the existing node's data and identity;
 * immutable resources and web assets come from this installed package. */
async function main(): Promise<void> {
  const envFile = applyRuntimeEnv();
  const resourcesRoot = fileURLToPath(new URL("../", import.meta.url));
  const config = loadConfig(process.env, process.cwd(), { envFile, resourcesRoot });
  config.webRoot = new URL("../web/", import.meta.url).href;
  const gateway = new Gateway(config);
  const address = await gateway.start();
  process.stdout.write(JSON.stringify({ level: "info", event: "gateway.started", ...address }) + "\n");
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void gateway.stop().then(() => process.exit(0), fail);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
function fail(error: unknown): void {
  process.stderr.write(JSON.stringify({ level: "error", event: "gateway.failed", message: redactErrorMessage(error, "Packaged service failed") }) + "\n");
  process.exitCode = 1;
}
void main().catch(fail);
