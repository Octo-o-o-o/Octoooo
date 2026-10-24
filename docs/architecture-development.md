# 合同二开与本地检查

P0/P1 合同候选及 P2 中立控制端口均已于 2026-09-27 整合到 main；历史设计见 [终稿](review/2026-09-22-architecture-consolidated-final.md) 与 [交接](review/2026-09-22-architecture-consolidated-final-IMPL-PROMPT.md)。日常检查以 [CONTRIBUTING](../CONTRIBUTING.md) 的现行命令为准，不叠加历史执行清单。包说明是 [protocol/README](../protocol/README.md)，P0/P1 历史结果见 [实施记录](review/2026-09-22-architecture-p0-p1-execution.md)，P2 实施历史见 [实施记录](review/2026-09-22-architecture-p2-execution.md)，P2 历史复核见 [P2 复核](review/2026-09-22-architecture-p2-review.md)，当前整合结果见 [09-27 核对](review/2026-09-27-main-reconciliation.md)。

## 当前 workspace 候选

09-29迁移状态统一见[AF执行记录](review/2026-09-29-modular-foundation-execution.md)。源码权威是 `protocol/src`、`protocol/docs/contracts`、`packages/client/src`、`packages/connector-api/src`、`apps/gateway/src`；根 `src` 仅为迁移期命令/导入 facade。Gateway编译至 `apps/gateway/dist`，根 `dist`由同一输出复制生成。Web源码权威为`apps/web/src`，Device/Owner两个入口分别构建；`apps/web/legacy`仅作为显式回退制品。完整迁移验收状态仍以AF执行记录为准。

`pnpm build:packages`构建三个公共包；`pnpm --filter @anyvia/gateway build`独立构建Gateway；`pnpm --filter @anyvia/web build`输出独立React Device/Owner候选；默认静态服务与本地安装候选使用这两个React制品，仓外Web服务器通过`ANYVIA_WEB_PRODUCT=device|owner`选择产品。旧制品回归显式设置legacy根目录，并且不能替代React验收。`pnpm test:workspace-packages`打包并在无仓库cwd下用npm `--prefer-offline`消费client/connector-api及其contracts依赖。`pnpm check:boundaries`检查真实import图、exports、manifest及core禁边；负例纳入tests。

编译CLI采用TS7.0.2，解析工具的兼容API别名保留`@typescript/typescript6@6.0.2`。开发 Node 版本以根目录 `.node-version` 为准，包管理器以 `package.json#packageManager` 为准；Node24+SQLite12原生崩溃及SQLite13最低版本兼容限制详见执行记录；未缩小原Node>=22.13支持范围。PowerShell 与本机前置条件见 [Windows 开发](development-windows.md)，候选、失败归属和复验规则见 [贡献指南](../CONTRIBUTING.md#candidate-and-merge-completion)。

## 公共最小入口

需 Node >=22.13、pnpm 11.20.0、npm、Python 3；pnpm store 固定为候选内 `.pnpm-store`，隔离 HOME 不会将依赖绑定到稍后删除的临时 store。C 样例需 C11 compiler；浏览器样例需 Chromium。项目不依赖全局 IDF 才能验证合同包。不要为合成测试运行 `env:init` 或复制真实 `.env`。

```sh
pnpm install --frozen-lockfile
PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" pnpm exec playwright install chromium
python3 scripts/r6-isolated.py pnpm gate:full
# 修改合同包或其导出时，再验证仓外消费者：
python3 scripts/r6-isolated.py pnpm test:architecture-package
git diff --check
```

`build` 生成 `dist/cli.js` 与 `dist/index.js`。日常 `gate` 只完整构建一次，再运行 lint、typecheck、Web bundle/依赖边界检查和 Node 测试；浏览器、原生 C 与制品测试各有入口，完整核心门禁为 `gate:full`。Node 测试保持 2 worker；浏览器文件最多使用 2 worker 并行，多引擎保持顺序，不混入日常测试。分层、前置条件和按需打包验证见 [CONTRIBUTING](../CONTRIBUTING.md)。

原生 C host 使用仓库固定的 cJSON；显式运行 `test:native` 时缺编译器或输入会失败，不静默跳过。旧 1.0 迁移测试消费实际旧 Gateway 生成的[固定快照](../tests/fixtures/migrations/captured-1.0/README.md)，不再要求完整 Git 历史或在 Windows 回补旧文件系统实现。受控设备、签名、真实来源与持续运行仍需相应环境验证。

## 权威与生成

| 内容 | 唯一维护位置 | 生成/校验 |
|---|---|---|
| 68 份 schema（65 份现行 + `history/` 3 份 1.0 历史文件，以 `protocol/docs/contracts` 实际清单及生成索引为准）| `protocol/docs/contracts` | 受控生成mirror至docs/contracts及包；`manifest.json` 逐文件 SHA256；不改 `$id` 或版本 |
| Node schema/语义实现 | `protocol/src/contracts.ts`、`protocol/src/contracts-r6.ts` | TypeScript 编译；原 import/API 不变 |
| browser validator | 同一 TS 权威 | 仅将 fs/module 资源装载适配成包内嵌 schema，esbuild 生成 ESM；同一语义逻辑 |
| 共享 1.2 contracts | `surfaces/mobile/shared/contracts` 既有 symlink | 逐 schema hash 比对；不移动或改写原生引用 |
| 原 Apple/Android golden vectors | `surfaces/mobile/shared/fixtures` | 原 bytes + `sha256.json` 校验；新索引仅描述和引用 |
| 新行为向量 | `tests/fixtures/architecture` | validation/scenarios/page-only-catalogue：行为 ID、协议、mode、能力及预期 |
| C parser | `firmware/tab5/main/octo_page.c/h` | 逐字节导出到包，不修改生产固件；host wrapper 属样例 |

包路径和名称不产生授权；所有输入必须先由服务端裁剪/授权。完整副本与逐页不同：前者终页原子换缓存并接 delta，后者当前页可见、固定容量、terminal cursor 不保存。projection 场景只证明已裁剪数据的呈现和失效，实际对象授权由原 HTTP/WS 门禁覆盖。

## 产品开发入口登记

复用终稿 §5.3 的全平台归属，不新造 SDK/安装工程。下表是已定位的开发入口；命令存在不等于本轮执行，维护者/支持设备/公开许可待所有者确认。

| 产品/目标 | 已有源码或文档入口 | 可运行入口与证据范围 |
|---|---|---|
| Gateway、Web；Linux/Windows 桌面 Web | `apps/gateway`、`apps/web` | 上述根 build/gate；合成浏览器，不是独立桌面安装包 |
| 仓外 browser/C 参考消费者 | `examples/architecture` | `pnpm test:architecture-package`，每次独立证据目录 |
| iOS/iPadOS、watchOS | `surfaces/mobile/apple` | `cd surfaces/mobile/apple && swift test`；App/Watch 工程与签名流程见 `surfaces/README.md`；本次 Swift 25 项、iOS/watch 构建与任务专属 iPad/watch 合成 UI 已运行，详见连续实施记录 |
| Android 手机/平板、display、Wear OS | `surfaces/mobile/android` | `bash surfaces/scripts/verify-surfaces.sh --platform android --mode mock`；须 SDK/local.properties；本次三产品构建/lint、core 和 companion 合成 UI 已运行 |
| HarmonyOS 手机/平板、完整 wearable | `surfaces/mobile/harmonyos` | `bash surfaces/scripts/verify-surfaces.sh --platform harmony --mode mock`；具体 wearable 设备和 SDK 仍待确认 |
| GT3 Lite/伴机 bridge | `surfaces/HuaWei_GT3` | `node --test surfaces/HuaWei_GT3/tests/bridge.test.mjs`；完整 SDK/真机未验 |
| Linux GM800 显示屏 | `surfaces/linux/display` | `cmake -S surfaces/linux/display -B /tmp/anyvia-display-build`，再 `cmake --build /tmp/anyvia-display-build`；host 核心及 Debian ARM64 容器 Qt5/Qt6 构建、四项 offscreen 测试已运行；GM800 LinuxFB/ALSA/实体输入未验 |
| Tab5、AI Passport | `firmware/tab5`、`firmware/ai-passport` | `firmware/README.md` 的独立工具链说明；当前已有 parser C host 和各板型配置构建证据；未刷写真机，详见 AF 执行记录 |
| macOS 通知消费者 | `src/adapters/mac-surface.ts` | `pnpm surface:mac` 是可信宿主工具，依赖 callback secret；本轮不运行，不是普通独立 App |
| Windows/macOS 独立桌面 App | `surfaces/desktop/macos` 与 `surfaces/desktop/windows` | Mac 本地 ad-hoc 原生走查单列；Windows 源码已于 2026-10-01 合入 main（`surfaces/desktop/windows`、`scripts/build-windows.ps1`、CI `windows-desktop.yml`），Windows 11 x64 宿主验证见 [验证记录](2026-09-27-windows-validation.md)（1518 测试），签名、干净 VM 与物理验收仍缺，不能由 Web 测试代验 |
| 圆形 ESP32、其他外仓设备 | 终稿 §5.3 的外仓/bridge 归属 | Round Agent Monitor 外仓已定位且存在在途 dirty 工作，只读登记；见连续实施记录，不覆盖外仓 |

制品/运行数据仍留原处：根 `dist` 由 build 生成；`artifacts` 保存具名检查/制品记录；设备制品依各原生工程说明生成；`data`、`backups` 的生产者/恢复方式沿用 `scripts/backup.mjs` 与运行手册。本轮没有搬迁、清理或核验私人运行数据。源码、构建、签名、安装、真机与持续使用证据分别记录。

贡献从受影响合同/fixture 和消费者开始：不直接编辑 generated；先运行定向检查，提交前运行日常 `gate`；共享协议、浏览器或原生行为改动再运行相应完整检查。独立打包消费者按受影响产物运行，公开 CI 保留其完整验证。当前没有项目公开许可证，不推定再分发权利；本地包内第三方 license 单独保留。P2 已衔接前序 TTL 修复；中立端口位于 `packages/connector-api/src/index.ts`，Codex适配位于 `apps/gateway/src/adapters/codex-connector.ts`。`src/agent-input.ts` 保留旧导入与构造器 facade，生产组合在 Gateway。外部 Connector 注册、生命周期、source/instance/host 绑定及权限由 `adapters/external-connectors.ts` 承载；Ticket fixture 仍不是第二真实 Agent 验收。

## 连续实施后的模块入口

- Gateway 组合 `apps/gateway/src/gateway/composition.ts`，HTTP/WS `transport.ts`，Origin/CORS `origin.ts`，静态托管 `static.ts`，设备续问 HTTP 用例 `agent-input-http.ts`。服务仍由原 Gateway 统一授权和审计，不是第二套业务。
- 无 DOM TS SDK `packages/client/src` 由生产 React `apps/web/src` 与显式 legacy 回退消费；旧 `src/sync-cache.ts`、`src/sync.ts` 保持导出兼容。`pnpm build:web-client` 同步浏览器制品。
- 现行注意力提醒由 AgentAttention 负责请求级去重、tombstone 和新鲜期；ActivityService 提供显式事务 API，JSONL/网络在外层提交后。旧 AttentionIntents 的 pending 记录在启动时迁移，sending/uncertain 保持未知且不重播；旧表保留。
- Apple App/Watch 继续共用 OctoCore；SurfaceStore 只依赖 Combine。Android companion/display/wear 共用 `:core`；Firebase 仅 companion，AudioRecord 由 companion/display 共用，通过运行时麦克风授权开始录音。原架构候选的 companion 无录音边界已被 09-24/25 语音 UI 实施取代；Wear 仍不因此获得录音能力。
- Claude hook observer、Aindle usage 接入 `src/connectors/registry.ts`；control 沿 `agent-input/port.ts` 注入，InteractionProvider 尚无已授权真实来源，未做空实现。
- 三类贡献示例及新门禁见 [CONTRIBUTING](../CONTRIBUTING.md)。当前结果与阻塞见 [AF 执行记录](review/2026-09-29-modular-foundation-execution.md)，旧段落中的历史验收不等于当前产品已发布。

Activity、AgentInput、身份/授权、来源/用量、路由/同步、渠道、语音/呈现等 application/ports 位于 `apps/gateway/src/modules`，SQLite/日志/媒体和 Connector 由 composition 注入；禁边由 AST 检查与失败反例约束。具体调用和证据见 [架构决策](adr/0001-modular-foundation.md)，目录存在本身不是验收。`Store.runInTransaction` 使用同步 UnitOfWork，嵌套 afterCommit 只在外层提交后执行；回滚丢弃对应副作用。afterCommit 失败不能当作数据库回滚后自动重放命令。协议公共值类型位于 `@anyvia/contracts/types`，私有 token hash 与配对存储列不进入公共包。

## Web messages and native embedding

`apps/web/src/shared/messages.zh-CN.ts`保存稳定消息键；编辑既有值时保留键，不重新编号。当前声明支持`zh-CN`；服务端错误码、用户正文和来源名称不翻译。文档英文快速入门不代表英文界面已获支持。`shared/i18n.ts`在缺少动态参数时失败，TS校验消息键；日期呈现不改服务端统计日界。

原生macOS仅向已核验实例的精确`/owner`主frame注入一次性内存bridge；Owner Token不进Web Storage。桌面Device与Owner SDK分开持有凭据，批准桌面配对必须点击，仍只授予事项查看/已读/测试回发。切换Owner页不切断已配对Device会话，离开媒体界面则释放播放组件。外部导航、iframe、popup和非受信页面bridge调用继续拒绝。

React Owner 的“操作设备”是单独配对的 Device 身份：Owner Token 仅用于管理/全文查询，已读与关闭经 Device SDK 与原有授权检查执行，随后以 Owner GET 回读权威状态。初始详情迟到不得覆盖操作后的回读；回读失败保留未知结果，不自动重发。仅同 Origin、带嵌入标记的旧 Web 可迁移无 Gateway 绑定的旧设备凭据；跨 Origin 仍显式配对。迁移成功后清除旧凭据键；回退 legacy Web 时重新配对，不回滚业务库。旧未决 Agent 请求只迁移与原 Token 匹配的记录并查询回执，重置/撤权清除本身份记录。


### Operation indices and old-Gateway Web verification

`pnpm build:api-index` regenerates HTTP/WS operation descriptions and the canonical schema reference/hash index. `pnpm check:api-index` and package build reject drift. See [OpenAPI](../protocol/docs/api/openapi.json), [AsyncAPI](../protocol/docs/api/asyncapi.json), and [contract index](../protocol/docs/api/contract-index.json). These descriptions distinguish indexed operations from complete wire-schema coverage; schema-less operations retain a visible coverage gap.

After building the current Web and preparing dependencies in a separate supported previous Gateway checkout, run `python3 scripts/r6-isolated.py pnpm exec tsx scripts/test-web-compat.ts ../gateway-previous artifacts/web-compat`. The runner creates temporary Gateway state, separate Device/Owner origins and an owned native protocol fixture; it does not touch an installed runtime or authenticate to a real provider. Evidence records the supplied previous entry hash and exact tested flow. Keep the previous checkout distinct from the current repository. This command complements, rather than replaces, required current-candidate delivery and platform gates.

Web production builds run through `scripts/build-react-web.mjs`, which sets `NODE_ENV=production` for the child Vite process. An inherited test environment must not erase production-only Service Worker registration or emit React development runtime into delivery artifacts. Dev servers keep their normal development environment.


## Fresh source export verification

Run `python3 scripts/test-clean-source.py --output artifacts/clean-source-check` with a new output directory after installing the locked workspace once. It copies all existing tracked and non-ignored untracked source files, preserves tracked deletions and internal symlinks, omits Git metadata and generated/ignored runtime state, records content hashes, then executes an offline frozen-lock install, complete build and all workspace typechecks. The dependency cache is reused; node_modules and compiled output are fresh. It is a clean source build on the current host, not a clean physical machine or signed release HEAD. Each command has a bounded timeout and saves its exit code; failed exports remain available for diagnosis.

Gateway bootstrap assembles persistence, application services, ports, workers and `GatewayProtocolAdapter`. That adapter owns HTTP/WS negotiation, sessions and late-response checks through a typed repository port without a database handle. Device Activity queries/commands, quota authorization projection, channel queries and pairing transactions live in their corresponding application modules; protocol adapters do not create a second business writer.
