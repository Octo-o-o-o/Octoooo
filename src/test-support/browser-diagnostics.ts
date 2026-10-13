import { join } from "node:path";
import { redactSensitiveText } from "../redact.js";

export const BROWSER_ENGINES = ["chromium", "firefox", "webkit"] as const;
export type BrowserEngine = (typeof BROWSER_ENGINES)[number];
export const DEFAULT_PLAYWRIGHT_BROWSERS_PATH = ".playwright-browsers";

export function resolveBrowserEngine(
  value: string | undefined = process.env.OCTO_BROWSER_ENGINE,
): BrowserEngine {
  if (value === undefined) return "chromium";
  if (value === "chromium" || value === "firefox" || value === "webkit") {
    return value;
  }
  throw new Error(
    "浏览器引擎必须是 chromium、firefox 或 webkit；未安装或启动失败时必须失败，不可 skip",
  );
}

export function browserEngineLabel(engine: BrowserEngine): string {
  if (engine === "webkit") return "WebKit";
  if (engine === "firefox") return "Firefox";
  return "Chromium";
}

export function applyPlaywrightBrowsersPath(
  cwd = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
): string {
  const current = env.PLAYWRIGHT_BROWSERS_PATH;
  if (current !== undefined && current.length > 0) return current;
  const resolved = join(cwd, DEFAULT_PLAYWRIGHT_BROWSERS_PATH);
  env.PLAYWRIGHT_BROWSERS_PATH = resolved;
  return resolved;
}

export function playwrightInstallCommand(engine: BrowserEngine): string {
  return `PLAYWRIGHT_BROWSERS_PATH="\${PLAYWRIGHT_BROWSERS_PATH:-${DEFAULT_PLAYWRIGHT_BROWSERS_PATH}}" pnpm exec playwright install ${engine}`;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.length > 0 ? error.message : fallback;
}

export function sanitizeBrowserText(text: string, secrets: readonly string[] = []): string {
  return redactSensitiveText(text, secrets);
}

function stacklessError(message: string): Error {
  const sanitized = new Error(message);
  sanitized.stack = message;
  return sanitized;
}

export function sanitizeBrowserError(
  error: unknown,
  secrets: readonly string[] = [],
  fallback = "未知错误",
): Error {
  const message = sanitizeBrowserText(errorText(error, fallback), secrets);
  if (error instanceof Error && typeof error.stack === "string" && error.stack.length > 0) {
    const sanitized = new Error(message);
    sanitized.stack = sanitizeBrowserText(error.stack, secrets);
    return sanitized;
  }
  return stacklessError(message);
}

function withSanitizedStack(message: string, error: unknown, secrets: readonly string[]): Error {
  const sanitizedMessage = sanitizeBrowserText(message, secrets);
  if (error instanceof Error && typeof error.stack === "string" && error.stack.length > 0) {
    const wrapped = new Error(sanitizedMessage);
    wrapped.stack = sanitizeBrowserText(`${sanitizedMessage}\n${error.stack}`, secrets);
    return wrapped;
  }
  return stacklessError(sanitizedMessage);
}

export function browserLaunchFailure(
  error: unknown,
  secrets: readonly string[] = [],
  engine: BrowserEngine = resolveBrowserEngine(),
): Error {
  const raw = errorText(error, "未知启动错误");
  const label = browserEngineLabel(engine);
  return withSanitizedStack(
    `无法启动 Playwright ${label}：${raw}\n若尚未安装浏览器，运行 ${playwrightInstallCommand(engine)}\n安装与运行须使用同一 PLAYWRIGHT_BROWSERS_PATH；已显式设置时安装也必须带该变量\n未安装或启动失败必须失败，不可 skip`,
    error,
    secrets,
  );
}

export function browserSmokeFailure(
  error: unknown,
  pageDiagnostic: string,
  secrets: readonly string[] = [],
  fallback = "browser smoke 失败",
): Error {
  const page = sanitizeBrowserText(pageDiagnostic, secrets);
  return withSanitizedStack(
    `${errorText(error, fallback)}\n页面：\n${page}`,
    error,
    secrets,
  );
}

export async function runBrowserCleanup(
  steps: Array<() => unknown>,
  secrets: readonly string[] = [],
): Promise<void> {
  const failures: Error[] = [];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      failures.push(sanitizeBrowserError(error, secrets, "cleanup 失败"));
    }
  }
  if (failures.length === 1) {
    const only = failures[0];
    if (only !== undefined) throw only;
  }
  if (failures.length > 1) {
    throw sanitizeBrowserError(
      new Error(failures.map((failure) => failure.message).join("; ")),
      secrets,
      "cleanup 失败",
    );
  }
}
