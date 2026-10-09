# W02：仓库兼容入口与原型 lint 边界修复

2026-10-09。变更文件：`scripts/build-legacy-entrypoints.mjs`、`eslint.config.js`、`tests/legacy-entrypoints.test.ts`。没有修改 package.json、依赖、个人节点领域或生产运行配置。

## 问题与修复

原构建将 `apps/gateway/dist` 原样复制到根 `dist`，而 Fastify 的依赖所有者是 `@anyvia/gateway`。在 pnpm 的包依赖边界下，复制后的代码从根目录解析依赖会找不到 Fastify，导致 `pnpm start` 在应用启动前抛模块错误。

现在根 `dist/**/*.js` 是导向对应 `apps/gateway/dist/**/*.js` 的兼容导出 facade。真正执行的代码留在 gateway 包，依赖解析和模块实例身份一致。保留 CLI hashbang，保持 `process.argv` 不变，使用现有 `isEntrypoint` 的兼容 URL 匹配；直接调用 index/cli/mac-surface 启动一次，作为模块 import 时不会误启动。声明与非 JS 资源继续复制。本修改不删除用户路径，不以根 package 增加 Fastify 或依赖 hoist 隐藏问题。

已检查 `scripts/build-delivery.ts`、`build-installer.ts`、`build-desktop.ts`：独立分发使用 gateway 源码 esbuild bundle、native runtime 与自己的启动器，不依赖根 dist facade。新的根 dist 是仓库布局兼容层，不能单独复制 dist 后声称可独立安装；真实安装制品仍按原专用构建及验收流程处理。本次未运行平台安装或打包。

`eslint.config.js` 仅新增两个明确参考目录排除：`design-demos/2026-10-09/**`、`design-demos/2026-10-09-ai-native/**`。其他原型目录及全部生产路径规则不变。原基线 670 个原型 no-undef/no-empty 错误消除后，全仓 lint exit 0。

## 验证与证据

本次显式 Node22.23.2、`scripts/r6-isolated.py`；测试创建空临时 cwd 并清除 OCTO_/DOTENV_/ANYVIA_/NODE_OPTIONS，未打开个人 .env 或日用数据库，未监听日用端口。

| 检查 | 结果 | 证据 |
|---|---|---|
| 新增兼容入口 artifact 测试 | 4/4 pass；CLI usage、只读 voice doctor、gateway 安全配置失败、import 同实例且不启动 | `test-results/complete-upgrade-baseline/legacy-entrypoints.log`、`legacy-entrypoints-result.json` |
| 既有编译 Mac Surface smoke | 1/1 pass；单条脱敏启动错误 | `test-results/complete-upgrade-baseline/legacy-mac-smoke.log` |
| 全仓 ESLint | exit 0 | `test-results/complete-upgrade-baseline/toolchain-eslint-full.log`、`toolchain-eslint-full-result.json` |

第一次入口测试撞到并行合同生成的中间态（generated/node 临时缺失），未将其误归为生产逻辑缺陷。主线确认重新生成完成后，重跑得到上述结果。结果绑定当时共享工作区和已有 gateway 编译输出，不代替主线随后完整 build/gate 或最终签名候选验证。

仍待其他工作包处理：完整启动/真实账户/多平台安装、Owner ServiceWorker 同源清理、最终候选运行与制品 hash。没有宣称上述能力已验收。
