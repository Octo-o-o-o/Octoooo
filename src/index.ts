import { pathToFileURL } from "node:url";
import { loadConfig } from "./config.js";
import { Gateway } from "./gateway.js";
import { redactErrorMessage } from "./redact.js";
import { applyRuntimeEnv } from "./runtime-env.js";

async function main(): Promise<void> {
  const envFile = applyRuntimeEnv();
  const gateway = new Gateway(loadConfig(process.env, process.cwd(), { envFile }));
  const address = await gateway.start();
  process.stdout.write(
    `${JSON.stringify({ level: "info", event: "gateway.started", ...address })}\n`,
  );

  const shutdown = async (signal: string): Promise<void> => {
    process.stdout.write(
      `${JSON.stringify({ level: "info", event: "gateway.stopping", signal })}\n`,
    );
    await gateway.stop();
  };

  const failStop = (error: unknown): void => {
    const message = redactErrorMessage(error, "网关停止失败");
    process.stderr.write(
      `${JSON.stringify({ level: "error", event: "gateway.failed", message })}\n`,
    );
    process.exitCode = 1;
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT").then(() => process.exit(0), failStop);
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM").then(() => process.exit(0), failStop);
  });
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  void main().catch((error: unknown) => {
    const message = redactErrorMessage(error, "未知启动错误");
    process.stderr.write(
      `${JSON.stringify({ level: "error", event: "gateway.failed", message })}\n`,
    );
    process.exitCode = 1;
  });
}
