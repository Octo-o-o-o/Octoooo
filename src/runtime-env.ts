import { resolve } from "node:path";
import { parse as parseDotenv } from "dotenv";
import {
  inspectPersistentPath,
  readPrivateFileSync,
  type InspectedPath,
} from "./private-fs.js";

export interface RuntimeEnvReadHooks {
  afterValidate?(): void;
}

export function resolveRuntimeEnvFile(
  cwd = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
): string {
  return resolve(cwd, env.DOTENV_CONFIG_PATH ?? ".env");
}

export function assertRuntimeEnvFile(path: string): InspectedPath | null {
  const inspected = inspectPersistentPath(path);
  if (!inspected.exists) return null;
  if (inspected.stats === null || inspected.stats.isSymbolicLink() || !inspected.stats.isFile()) {
    throw new Error("环境文件不是普通文件");
  }
  if ((inspected.stats.mode & 0o777) !== 0o600 || inspected.stats.nlink !== 1) {
    throw new Error("环境文件不安全");
  }
  return inspected;
}

export function loadRuntimeEnvFile(
  path: string,
  hooks: RuntimeEnvReadHooks = {},
): Record<string, string> | null {
  if (assertRuntimeEnvFile(path) === null) return null;
  hooks.afterValidate?.();
  return parseDotenv(readPrivateFileSync(path));
}

export function applyRuntimeEnv(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
  envFile = resolveRuntimeEnvFile(cwd, env),
): string {
  const parsed = loadRuntimeEnvFile(envFile);
  if (parsed === null) return envFile;
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) {
      env[key] = value;
    }
  }
  return envFile;
}
