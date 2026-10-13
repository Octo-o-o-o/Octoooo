import { pathToFileURL } from "node:url";
import { startCallbackProxy } from "../apps/gateway/src/platform/callback-proxy.mjs";
export * from "../apps/gateway/src/platform/callback-proxy.mjs";

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2]);
  const upstream = process.argv[3];
  if (!Number.isInteger(port) || port < 1 || port > 65535 || upstream === undefined) {
    process.stderr.write("用法: node scripts/callback-proxy.mjs <listen-port> <gateway-origin>\n");
    process.exit(2);
  }
  const log = (entry) => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  startCallbackProxy({ port, upstream, log }).then(
    () => log({ ready: true, port, upstream: new URL(upstream).origin }),
    (error) => {
      process.stderr.write(`${String(error)}\n`);
      process.exit(1);
    },
  );
}
