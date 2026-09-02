import { defineConfig } from "vitest/config";
import { applyPlaywrightBrowsersPath } from "./src/test-support/browser-diagnostics.js";

applyPlaywrightBrowsersPath();

const requestedBrowser = process.argv.some((arg) => arg.includes("tests/browser.test.ts"));

export default defineConfig({
  test: {
    coverage: {
      reporter: ["text", "json-summary"],
    },
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      ...(requestedBrowser ? [] : ["tests/browser.test.ts"]),
    ],
    testTimeout: requestedBrowser ? 60_000 : 10_000,
    hookTimeout: requestedBrowser ? 60_000 : 10_000,
  },
});
