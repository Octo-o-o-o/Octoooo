import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "packages/*/dist/**",
      "apps/*/dist/**",
      "protocol/generated/**",
      "web/client.js",
      "apps/web/legacy/client.js",
      "coverage/**",
      "artifacts/**",
      "data/**",
      "firmware/**",
      "surfaces/**",
      "experiments/ipad2-monitor/public/**",
      ".playwright-browsers/**",
      ".pnpm-store/**",
      "test-results/**",
      // User-supplied design reference prototypes, never production inputs.
      "design-demos/2026-10-09/**",
      "design-demos/2026-10-09-ai-native/**",
      "playwright-report/**",
      ".claude/worktrees/**",
      // Watch Lite W0 固化的 Aindle 只读参考副本，非产品代码、位于 gitignore 内；eslint 不读 .gitignore，故单独最小排除。
      "docs/plan/octoooo-watch-lite/aindle-reference/**",
      // owner 私有层（真实环境信息与本地门禁脚本），位于 gitignore 内、永不入库；同上单独最小排除。
      "docs/private/**",
      // Frozen synthetic performance probes and independent review reproductions; product tests remain linted.
      "docs/plan/2026-10-23-gateway-performance-evidence/**",
      "docs/implementation/2026-10-23-gateway-performance-evidence/**",
      // Frozen independent review transcripts and reproduction evidence, not product inputs.
      "docs/review/2026-10-20-main-reconciliation/evidence/**",
      "docs/review/2026-10-20-main-reconciliation/reviews/**",
    ],
  },
  {
    files: ["design-demos/2026-10-12-multidevice/**/*.mjs"],
    languageOptions: {
      globals: { process: "readonly", console: "readonly", App: "readonly", document: "readonly", location: "readonly", history: "readonly", Event: "readonly", getComputedStyle: "readonly", window: "readonly", URL: "readonly" },
    },
  },
  {
    files: ["docs/implementation/2026-10-13/windows-ipc2-webkit/fixtures/*.mjs"],
    languageOptions: {
      globals: { process: "readonly", console: "readonly", Buffer: "readonly", URL: "readonly", performance: "readonly", setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly", clearInterval: "readonly", TextEncoder: "readonly" },
    },
  },
  {
    files: ["docs/implementation/2026-10-13/windows-ipc2-webkit/fixtures/webkit-blob-native-acceptance-v3.mjs"],
    languageOptions: {
      globals: { window: "readonly", document: "readonly", parent: "readonly", location: "readonly", Blob: "readonly", fetch: "readonly" },
    },
  },
  eslint.configs.recommended,
  {
    files: ["tests/fixtures/migrations/execution-schema1-main-a65fa427/adapters/**/*.js"],
    // This captured original producer executes in Node; its bytes are separately hash-bound.
    languageOptions: { globals: { Buffer: "readonly", process: "readonly" } },
  },
  {
    files: ["scripts/verify-ai-native-focus.mjs"],
    languageOptions: {
      // Playwright callbacks execute in the fixture page, not in Node.
      globals: Object.fromEntries([
        "window", "document", "navigator", "Event", "innerWidth", "scrollTo",
        "sessionStorage", "location", "crypto", "requestAnimationFrame",
        "captureFixture", "focusFixture", "presentationFixture", "ownerFocusFixture",
      ].map((name) => [name, "readonly"])),
    },
  },
  ...tseslint.configs.recommended,
  {
    files: ["apps/gateway/src/modules/execution/application/scheduler-coordinator.ts"],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
    },
  },
  {
    files: ["design-demos/2026-10-11-website/**/*.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { __dirname: "readonly", console: "readonly", process: "readonly" },
    },
  },
  {
    files: ["tests/w13-software-native-trial-child.cjs"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { Buffer: "readonly", process: "readonly" },
    },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    files: ["src/avatars/**/*.mjs", "apps/gateway/src/avatars/**/*.mjs"],
    languageOptions: {
      globals: {
        Buffer: "readonly",
        process: "readonly",
        setTimeout: "readonly",
      },
    },
  },
  {
    files: ["**/*.ts"],
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["web/**/*.js", "apps/web/legacy/**/*.js", "docs/device-surface-kit/html/**/*.js", "anyvia-site/**/*.js", "design-demos/2026-10-11-website/**/*.js", "design-demos/2026-11-21-anyvia-website-redesign/**/*.js"],
    languageOptions: {
      globals: {
        AbortController: "readonly",
        Audio: "readonly",
        Blob: "readonly",
        caches: "readonly",
        clearInterval: "readonly",
        clearTimeout: "readonly",
        clients: "readonly",
        confirm: "readonly",
        crypto: "readonly",
        CustomEvent: "readonly",
        document: "readonly",
        Event: "readonly",
        fetch: "readonly",
        history: "readonly",
        HTMLButtonElement: "readonly",
        HTMLCanvasElement: "readonly",
        HTMLImageElement: "readonly",
        HTMLInputElement: "readonly",
        HTMLSelectElement: "readonly",
        Image: "readonly",
        localStorage: "readonly",
        matchMedia: "readonly",
        MutationObserver: "readonly",
        location: "readonly",
        navigator: "readonly",
        NodeFilter: "readonly",
        ResizeObserver: "readonly",
        Response: "readonly",
        self: "readonly",
        sessionStorage: "readonly",
        structuredClone: "readonly",
        setInterval: "readonly",
        setTimeout: "readonly",
        TextDecoder: "readonly",
        TextEncoder: "readonly",
        Uint8Array: "readonly",
        URL: "readonly",
        URLSearchParams: "readonly",
        WebSocket: "readonly",
        window: "readonly",
      },
    },
  },
  {
    files: ["design-demos/2026-10-11-website/*.mjs"],
    languageOptions: {
      // 浏览器回调由 Playwright 在页面内执行，其余脚本使用 Node。
      globals: {
        console: "readonly", process: "readonly", URL: "readonly",
        document: "readonly", window: "readonly", innerWidth: "readonly",
        getComputedStyle: "readonly", NodeFilter: "readonly",
      },
    },
  },
  {
    files: ["scripts/**/*.mjs", "apps/gateway/src/platform/**/*.mjs", "examples/**/*.mjs", "experiments/**/*.mjs", "tests/**/*.mjs"],
    languageOptions: {
      globals: {
        AbortSignal: "readonly",
        AbortController: "readonly",
        Buffer: "readonly",
        clearTimeout: "readonly",
        console: "readonly",
        fetch: "readonly",
        performance: "readonly",
        process: "readonly",
        setTimeout: "readonly",
        URL: "readonly",
        WebSocket: "readonly",
      },
    },
  },
  {
    files: ["docs/device-surface-kit/html/**/*.js"],
    languageOptions: {
      globals: {
        document: "readonly",
      },
    },
  },
  {
    files: ["examples/architecture/*.mjs"],
    languageOptions: { globals: { document: "readonly", structuredClone: "readonly" } },
  },
  {
    files: ["scripts/recordings/core-walkthrough.mjs"],
    languageOptions: {
      globals: {
        document: "readonly",
        localStorage: "readonly",
        location: "readonly",
      },
    },
  },
  {
    files: ["web/design-demos/octoooo-surfaces/*.mjs"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        window: "readonly",
      },
    },
  },
);
