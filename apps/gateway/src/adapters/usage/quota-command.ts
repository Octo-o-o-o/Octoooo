import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { QuotaCommand } from "../../modules/usage/ports/quota.js";
const execute = promisify(execFile);
export function splitCommandLine(line: string): string[] {
  const argv: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let hasToken = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? "";
    if (quote === "'") {
      if (char === "'") {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (quote === '"') {
      if (char === '"') {
        quote = null;
      } else if (char === "\\" && index + 1 < line.length && '\\"'.includes(line[index + 1] ?? "")) {
        current += line[index + 1];
        index += 1;
      } else {
        current += char;
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      hasToken = true;
      continue;
    }
    if (char === "\\" && index + 1 < line.length && (process.platform !== "win32" || /[\s\\'"]/.test(line[index + 1]!))) {
      const escaped = line[index + 1];
      if (escaped !== undefined) {
        current += escaped;
        index += 1;
      }
      continue;
    }
    if (/\s/u.test(char)) {
      if (hasToken || current.length > 0) {
        argv.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    current += char;
  }
  if (quote !== null) {
    throw new Error("OCTO_QUOTA_COMMAND 引号未闭合");
  }
  if (hasToken || current.length > 0) {
    argv.push(current);
  }
  return argv;
}

export const quotaCommand: QuotaCommand = { async run(command, timeoutMs, signal) {
  const argv = splitCommandLine(command);
  if (!argv.length || !argv[0]) throw Error("OCTO_QUOTA_COMMAND 为空");
  try { return (await execute(argv[0], argv.slice(1), { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, windowsHide: true, signal })).stdout; }
  catch (error) {
    if (signal.aborted) throw error;
    const recovered = error && typeof error === "object" && "stdout" in error && typeof error.stdout === "string" ? error.stdout : "";
    if (!recovered.trim()) throw error;
    return recovered;
  }
} };
