# 复现与证据

从仓库根运行；不接入真实资料或服务。Node 使用现有 `/opt/homebrew/opt/node@22/bin/node`，不执行安装。

- `pnpm --filter @anyvia/web build:owner` 后运行 `pnpm --filter @anyvia/web typecheck`。
- Node: `pnpm exec vitest run --project node --maxWorkers=2 tests/owner-client-cancellation.test.ts tests/personal-performance-safety.test.ts tests/web-static-cache.test.ts`。
- 浏览器: `pnpm exec vitest run --config vitest.browser.config.ts --project chromium --maxWorkers=2 tests/product-navigation-ui.test.ts tests/personal-search-ui.test.ts tests/personal-drafts-cold-ui.test.ts tests/personal-locked-poll-ui.test.ts tests/personal-cloud-backup-ui.test.ts`。
- 采样探针：`PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" pnpm exec tsx docs/implementation/2026-10-23-ux-performance-evidence/browser-probe.ts`。必须先准备基线 `test-results/ux-performance/baseline-source/dist/owner` 和候选 `apps/web/dist/owner`；基线取报告指定 commit 的 `apps/web` 源码独立复制构建，借用同一已安装依赖，不能覆盖当前候选。该路径保留了本轮原始基线。输出位于 `test-results/ux-performance/`。

`browser-verified/node-verified` 是并发静态资源替换前已完成的候选回归；`integrated-*-recheck` 是依赖生成完毕、manifest 重建后的通过。没有 recheck 后缀的 integrated 日志保留并发中间态的失败。`asset-comparison-final` 与 `browser-probe` 是同依赖 UX 对照，不把另外实施的压缩/协议变更算作本轮收益。`owner-build-sha256` 描述最终集成产物。
