import { defineConfig } from "vitest/config";
import { applyPlaywrightBrowsersPath } from "./src/test-support/browser-diagnostics.js";

applyPlaywrightBrowsersPath();

const engines = ["chromium", "firefox", "webkit"] as const;

export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    maxWorkers: 2,
    projects: engines.map((engine, index) => ({
      test: {
        setupFiles: process.platform === "win32" ? ["./tests/windows-setup.ts"] : process.platform === "darwin" ? ["./tests/macos-setup.ts"] : [],
        name: engine,
        include: ["tests/on-demand-ui.test.ts","tests/integration-execution-ui.test.ts","tests/pairing-attention-ui.test.ts","tests/acp-history-ui.test.ts","tests/saydo-business-owner-ui.test.ts","tests/personal-cloud-backup-ui.test.ts","tests/personal-artifacts-ui.test.ts","tests/attention/attention-ui.test.ts","tests/media/personal-device-media-ui.test.ts","tests/openclaw/integration/owner-ui.test.ts","tests/saydo-owner-ui.test.ts","tests/personal-device-input-owner-ui.test.ts","tests/personal-device-ui.test.ts","tests/opencode-linux-owner-model-ui.test.ts","tests/opencode-task-owner-answer-ui.test.ts","tests/opencode-task-owner-boundary-ui.test.ts","tests/opencode-task-owner-protocol-ui.test.ts","tests/claude-sdk-owner-answer-ui.test.ts","tests/claude-sdk-owner-human-ui.test.ts","tests/personal-onboarding-ui.test.ts", "tests/personal-workspace-ui.test.ts", "tests/personal-controlled-tools-ui.test.ts", "tests/personal-key-rotation-owner-ui.test.ts", "tests/browser.test.ts", "tests/browser-ui.test.ts", "tests/personal-vault-ui.test.ts", "tests/personal-import-ui.test.ts", "tests/personal-history-ui.test.ts", "tests/personal-search-ui.test.ts", "tests/personal-locked-poll-ui.test.ts", "tests/personal-attachments-ui.test.ts", "tests/personal-local-unlock-ui.test.ts", "tests/personal-export-ui.test.ts", "tests/personal-export-large-ui.test.ts", "tests/personal-cases-ui.test.ts", "tests/product-navigation-ui.test.ts", "tests/personal-obligations-ui.test.ts", "tests/personal-human-ui.test.ts", "tests/personal-human-native-ui.test.ts", "tests/personal-native-status-ui.test.ts", "tests/personal-data-owner-ui.test.ts", "tests/personal-mcp-identity-ui.test.ts", "tests/personal-mandate-owner-ui.test.ts", "tests/personal-focus-ui.test.ts", "tests/personal-drafts-storage-ui.test.ts", "tests/personal-drafts-owner-ui.test.ts", "tests/personal-drafts-cold-ui.test.ts", "tests/personal-drafts-kill-ui.test.ts", ...(engine === "chromium" ? ["tests/web-products.test.ts"] : [])],
        env: { OCTO_BROWSER_ENGINE: engine },
        testTimeout: 60_000,
        hookTimeout: 60_000,
        maxWorkers: 2,
        sequence: { groupOrder: index + 1 },
      },
    })),
  },
});
