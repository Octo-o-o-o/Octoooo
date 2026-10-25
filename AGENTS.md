# AGENTS.md

给 AI 编码 Agent 的项目级说明。**产品事实以 `docs/` 为准**；本文只写「动手前必须知道、又不容易从代码里看出来」的部分。
最后核对：2026-10-22（快照会过期，结论自行复核）。

## 1. 这是什么

**Anyvia**（中文名「手边」；仓库目录仍叫 `Octoooo`），单人尺度的「设备 × AI 织网」：
网关把多台设备（iPhone、手表、Android/GM800 智慧屏、ESP32-P4 Tab5、AI Passport、macOS/Windows 桌面 App、Web）
与多个 Agent（本机 Codex / Claude Code / OpenCode，外部 A2A / ACP / MCP 对端）连成一张网——
任一设备作输入口，输出落到当下最合适的屏，一条事项在所有设备共享唯一的权威已读状态。

不是 SaaS、不是多人协作：owner 只有一个人，网关默认只监听本机/局域网，真实凭据留在 gitignored 私有层。

技术面：Node 22 + TypeScript（pnpm workspace）+ SQLite(WAL) + 自研 JSONL 事件日志 + WebSocket；原生端 Swift / Kotlin / ArkTS / C++(Qt) / ESP-IDF。

## 2. 命名不要「顺手统一」

2026-09-16 起对外显示名由 Octoooo 改为 Anyvia。以下**保持旧名，不要改**：
`octo` CLI、`OCTO_*` 环境变量、`Octoooo-Protocol-Version` 头、`org.octoooo.*` bundle/包名、`octoooo.*` 本地存储键、仓库目录名。
带日期的历史文档继续用当时的名字，那不是笔误。

## 3. 权威位置：改哪里，不要改哪里

| 内容 | 唯一权威 | 备注 |
|---|---|---|
| 协议 schema（68 份） | `protocol/docs/contracts` | 受控生成 mirror 到 `docs/contracts` 与包内；`manifest.json` 逐文件 SHA256 |
| schema 的 TS 语义 | `protocol/src/contracts.ts`、`protocol/src/contracts-r6.ts` | 浏览器 validator 由同一份 TS 权威经 esbuild 生成，不许另写一套 |
| Gateway 业务 | `apps/gateway/src` | `modules/` 内是 application/ports/domain，`adapters/` 是基础设施；根 `src/` 只是迁移期 facade |
| Agent Host | `apps/agent-host/src` | 外部 Agent 执行宿主 |
| Web | `apps/web/src` | React 的 Device / Owner 两个产品；`apps/web/legacy` 只是显式回退制品 |
| 公共包（npm 消费面） | `packages/client/src`、`packages/connector-api/src` | `src/client`、`src/agent-input.ts` 是兼容 facade |
| 原生端 | `surfaces/{mobile,desktop,linux,HuaWei_GT3}` | 各自的构建、签名、真机流程互不代表 |
| 固件 | `firmware/{tab5,ai-passport,round-175c}` | 独立 ESP-IDF 工具链 |
| 决策裁定 | [`docs/05-open-questions-and-next.md`](docs/05-open-questions-and-next.md) §1 | 全仓**唯一**裁定状态源 |
| 开发与门禁 | [`CONTRIBUTING.md`](CONTRIBUTING.md)、[`docs/architecture-development.md`](docs/architecture-development.md) | 历史执行清单不是额外门禁 |
| 运维 | [`docs/08-runbook.md`](docs/08-runbook.md) | 启动 / 配对 / 恢复 / launchd |
| 文档入口 | [`docs/README.md`](docs/README.md) | 541 份 md，从这里进 |

**不要手改生成物**：`web/client.js`、`protocol/docs/api/{openapi,asyncapi,contract-index}.json`、`docs/contracts` mirror、
`protocol/generated`、`*BrandAssets.generated.*`、`docs/brand/asset-manifest.json`。改源之后跑对应的 `pnpm build:*` / `pnpm check:*`。

## 4. 红线

1. **不要 reset / stash / clean / checkout 工作树。** 这个仓库经常同时压着大批在途未提交工作。要隔离就另开 clone 或 worktree，不要「清理干净再看」。
2. **不要碰** `.env*`（`.env.example` 除外）、`data/`、`backups/`、`docs/private/`、`*.local.*`、`artifacts/`（除非这一轮任务就是产出证据）。不把密钥、owner token、真实地址写进提交、日志、截图或示例。
3. **弱认证 Surface 的回发只能进内置 `test-inbox`**，`side_effect_allowed=false`；不存在把这条回程接到 shell / 文件 / 网络工具 / 真实 agent 会话的路径。这条安全不变量不许为方便放行。
4. **不要为了过测试改门禁**：不放宽认证、不删未决/未知状态记录、不删别人的备份或 native binding、不把 `⚠️` 写成 `✅`。
5. 动共享合同（`protocol/`、`packages/*`、导出面）一律跑完整检查，不看 diff 大小。
6. 迁移/升级的未知结果（DB 提交未知、回执未确认）只能保留并核实，**不许重放**。

## 5. 证据文化（外部 Agent 最容易违反的一条）

- 源码存在 ≠ 构建通过 ≠ 签名 ≠ 安装 ≠ 真机 ≠ 真实服务验收。**逐项分开记录，不互相顶替。**
- `docs/review/`、`docs/implementation/` 下带日期的文件是**当时的**证据与状态，不是当前状态；引用时必须带日期，不能把旧 FAIL 当现在，也不能把旧 PASS 当现在。
- 物理/真机/真实账号项保持 ⚠️ 或 NOT_RUN；证据 helper 不会自动把 ⚠️ 升成 ✅，人也不要。
- 合成 fixture、mock peer、单仓单元测试都不等于真实对端联调。
- 写结论时把「做了什么 / 验了什么 / 没验什么」分开；宁可写 NOT_RUN，也不要写成通过。
- 版本维度不要混：握手版本（1.0.0 / 1.1.0）与资源 schema 版本（1.2.0）是两回事。

## 6. 常用命令

`.node-version` = 22.23.4，`packageManager` = pnpm 11.20.0，需要 Python 3；Chromium 与 C11 编译器只在相应检查里需要。
上游文档默认 macOS 写法；Windows 见 [`AGENTS.local.md`](AGENTS.local.md)。

```sh
pnpm install --frozen-lockfile
pnpm dev                      # tsx src/index.ts，默认 127.0.0.1:8787
pnpm gate                     # 日常门禁：构建 + lint + types + web 客户端 + 边界 + 追踪 + Node 测试
pnpm gate:full                # 再加 tooling / smoke / native C / Chromium / e2e
pnpm test tests/<name>.test.ts # 编辑时只跑相关用例
pnpm typecheck                # 注意：它同时跑根 tsconfig、examples 和 @anyvia/web
python3 scripts/r6-isolated.py pnpm gate   # 剥离继承的 OCTO_*/DOTENV_*/NODE_OPTIONS 后再跑
git diff --check              # 收尾必跑
```

测试分 project：`node`（`tests/**/*.test.ts`，2 worker）、`native`（C/固件，串行）、`smoke`（跑已构建产物）、`tooling`；
浏览器用例在 `vitest.browser.config.ts` 的 `chromium` / `firefox` / `webkit`。
`gate` 只构建一次；改依赖或合同后需要重新 `pnpm build`。

## 7. Windows 本机

本机细节（Node/pnpm/Playwright/OpenSSL 绝对路径、当前红项）写在 **`AGENTS.local.md`**（命中 `.gitignore` 的 `*.local.md`，不入库）。
共性坑：`node` 走 PATH 时可能解析到 24.x（SQLite ABI 会炸），必须先固定 22.23.4；`pnpm` 可能根本不在 PATH 上。

## 8. 从哪读起（别一上来读 541 份 md）

- 第一次：本文件 → `README.md`「文档地图」 → `CONTRIBUTING.md`
- 改协议：`protocol/README.md` → `docs/contracts/README.md` → `docs/adr/0001-modular-foundation.md`
- 改网关业务：`docs/adr/0001-modular-foundation.md` → 目标 `apps/gateway/src/modules/<域>`
- 改 Web：`docs/14-frontend-surface-redesign.md` + `apps/web/src/shared/messages.zh-CN.ts`（中文文案键化，保留键不改编号）
- 跑起来 / 部署：`docs/08-runbook.md`、`docs/architecture-delivery.md`
- 现在进展到哪：`docs/README.md` 顶部（按最新日期），再核 `git log` 与工作树

## 9. 状态快照（2026-10-22，仅供定位，不作证据）

- `main` = `a65fa427`（2026-10-22 12:57）。工作树压着一个大候选：**158 个已修改 + 321 个未跟踪**，主题是品牌刷新（`design-demos/2026-10-22-brand01`、`docs/brand/*`）、**Anyvia × OctoDesk 接入**、桌面托盘状态、配对注意、搜索面板、统一页头/设置。
- OctoDesk 接入：联合合同有 **J01–J22**、协议 **P01–P08**；`docs/implementation/2026-10-22-anyvia-octodesk-integration/acceptance-ledger.json` 目前 `overall: IN_PROGRESS`，J01–J22 全 `NOT_RUN`。协议合同独立复核已到 1.3.0（`review-closure.md`），但**真实两仓联调、生产配对 UI、Memory 注入、72 小时长稳都没开始**。
- `docs/README.md` 还没收录 2026-10-22 这批新文档，加文档时记得补入口。
- 我核对时 `pnpm check:boundaries` 与 `pnpm typecheck` 均失败（细节见 `AGENTS.local.md`）→ 当时 `pnpm gate` 是红的，别假定绿。
