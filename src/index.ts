import "dotenv/config";
import { loadConfig } from "./config.js";
import { Gateway } from "./gateway.js";

async function main(): Promise<void> {
  const gateway = new Gateway(loadConfig());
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

  process.once("SIGINT", () => {
    void shutdown("SIGINT").then(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM").then(() => process.exit(0));
  });
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "未知启动错误";
  process.stderr.write(
    `${JSON.stringify({ level: "error", event: "gateway.failed", message })}\n`,
  );
  process.exitCode = 1;
});
