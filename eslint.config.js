import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "firmware/**",
      "experiments/ipad2-monitor/public/**",
      ".playwright-browsers/**",
      ".pnpm-store/**",
      "test-results/**",
      "playwright-report/**",
      ".claude/worktrees/**",
      // Watch Lite W0 固化的 Aindle 只读参考副本，非产品代码、位于 gitignore 内；eslint 不读 .gitignore，故单独最小排除。
      "docs/plan/octoooo-watch-lite/aindle-reference/**",
      // owner 私有层（真实环境信息与本地门禁脚本），位于 gitignore 内、永不入库；同上单独最小排除。
      "docs/private/**",
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    files: ["web/**/*.js"],
    languageOptions: {
      globals: {
        caches: "readonly",
        clearInterval: "readonly",
        clearTimeout: "readonly",
        clients: "readonly",
        confirm: "readonly",
        crypto: "readonly",
        document: "readonly",
        fetch: "readonly",
        history: "readonly",
        localStorage: "readonly",
        location: "readonly",
        navigator: "readonly",
        Response: "readonly",
        self: "readonly",
        sessionStorage: "readonly",
        setInterval: "readonly",
        setTimeout: "readonly",
        Uint8Array: "readonly",
        URL: "readonly",
        WebSocket: "readonly",
        window: "readonly",
      },
    },
  },
  {
    files: ["scripts/**/*.mjs", "examples/**/*.mjs", "experiments/**/*.mjs"],
    languageOptions: {
      globals: {
        AbortSignal: "readonly",
        Buffer: "readonly",
        fetch: "readonly",
        process: "readonly",
        URL: "readonly",
      },
    },
  },
);
