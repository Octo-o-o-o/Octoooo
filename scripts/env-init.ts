import { initLocalEnv, parseEnvInitArgs } from "../src/local-env.js";
import { redactErrorMessage } from "../src/redact.js";

try {
  initLocalEnv(parseEnvInitArgs(process.argv.slice(2)));
} catch (error) {
  process.stderr.write(`${redactErrorMessage(error, "本地配置生成失败")}\n`);
  process.exitCode = 1;
}
