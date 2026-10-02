import { configDefaults, defineConfig } from "vitest/config";
import { applyPlaywrightBrowsersPath } from "./src/test-support/browser-diagnostics.js";

applyPlaywrightBrowsersPath();

const requestedBrowser = process.argv.some((arg) => arg.includes("tests/browser.test.ts"));

export default defineConfig({
  test: {
    setupFiles: process.platform === "win32" ? ["./tests/windows-setup.ts"] : [],
    coverage: {
      reporter: ["text", "json-summary"],
    },
    exclude: [
      ...configDefaults.exclude,
      "**/dist/**",
      "artifacts/**",
      ".pnpm-store/**",
      ".claude/worktrees/**",
      "surfaces/**",
      ...(requestedBrowser ? [] : ["tests/browser.test.ts"]),
    ],
    testTimeout: requestedBrowser ? 60_000 : process.platform === "win32" ? 30_000 : 10_000,
    hookTimeout: requestedBrowser ? 60_000 : process.platform === "win32" ? 30_000 : 10_000,
  },
});
