import { defineConfig } from "vitest/config";
import { applyPlaywrightBrowsersPath } from "./src/test-support/browser-diagnostics.js";

applyPlaywrightBrowsersPath();

const engines = ["chromium", "firefox", "webkit"] as const;

export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    projects: engines.map((engine, index) => ({
      test: {
        setupFiles: process.platform === "win32" ? ["./tests/windows-setup.ts"] : [],
        name: engine,
        include: ["tests/browser.test.ts", "tests/browser-ui.test.ts", ...(engine === "chromium" ? ["tests/web-products.test.ts"] : [])],
        env: { OCTO_BROWSER_ENGINE: engine },
        testTimeout: 60_000,
        hookTimeout: 60_000,
        fileParallelism: false,
        sequence: { groupOrder: index + 1 },
      },
    })),
  },
});
