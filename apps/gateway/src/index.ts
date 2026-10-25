import { isEntrypoint } from "./entrypoint.js";
import { redactErrorMessage } from "./redact.js";
import { applyRuntimeEnv } from "./runtime-env.js";

async function main(): Promise<void> {
  if (process.argv[2] === '--recovery-authority') {
    const path = process.argv[3]; if (!path || process.argv.length !== 4) throw new Error('Expected one private recovery authority configuration');
    const { composeRecoveryAuthority } = await import('./recovery-authority/main.js');
    const service = composeRecoveryAuthority(path), address = await service.start();
    process.stdout.write(JSON.stringify({ event: 'recovery.authority.started', ...address }) + '\n');
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void service.stop().then(() => process.exit(0), () => { process.exitCode = 1; }); });
    return;
  }
  if (process.argv[2] === "--execution-config") {
    const path = process.argv[3]; if (!path || process.argv.length !== 4) throw new Error("Expected one absolute execution configuration path");
    const { composeExecutionGateway } = await import("./gateway/execution-composition.js");
    const gateway = await composeExecutionGateway(path); const address = await gateway.start();
    process.stdout.write(`${JSON.stringify({ event: "execution.gateway.started", ...address })}\n`);
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { void gateway.stop().then(() => process.exit(0), () => { process.exitCode = 1; }); }); return;
  }
  const envFile = applyRuntimeEnv();
  const [{ loadConfig }, { Gateway }] = await Promise.all([import("./config.js"), import("./gateway.js")]);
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
  isEntrypoint(import.meta.url)
) {
  void main().catch((error: unknown) => {
    const message = redactErrorMessage(error, "未知启动错误");
    process.stderr.write(
      `${JSON.stringify({ level: "error", event: "gateway.failed", message })}\n`,
    );
    process.exitCode = 1;
  });
}
