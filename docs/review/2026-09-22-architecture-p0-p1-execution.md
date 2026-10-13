# Anyvia 架构首轮 P0＋P1 实施记录

> 后续复核已修复样例和证据问题，当前包、指纹与门禁限制见 [复核与修复记录](2026-09-22-architecture-p0-p1-review.md)。以下保留实施时历史结果，不代表修复后的当前候选。

2026-09-22。**S1/S2 已形成未提交本地候选，仓外包验收与本地完整 gate 已执行通过；结论为实施者自检。** 不代表独立 review、真实 Agent、真机、部署或全架构通过。2 项现有条件性固件测试 skip 单列，不计为通过。

## 候选与范围

- Worktree：`/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`。
- 分支：`codex/architecture-p0-p1`；起始/当前 HEAD：`251f7134dd29623b29090979e996958b108d069f`。未 commit、push、merge、publish、部署或启动真实 Agent。
- Node `v22.23.2`、pnpm `11.20.0`；候选内依赖，未安装全局工具。
- 授权输入全文读取；主仓终稿、实施交接、专项可靠性方案和文档入口的原始 SHA256 在 [baseline.json](../../artifacts/architecture-p0-p1/baseline.json)。只复制终稿/交接到候选保持文档链可读，内容未修改，不计为本轮新设计。
- [完整补丁](../../artifacts/architecture-p0-p1/candidate.patch) 包含 tracked diff 与全部非忽略的新文件；[候选指纹/文件清单](../../artifacts/architecture-p0-p1/candidate.json) 记录 HEAD、`git-diff-v1` 的具体计算方式、逐文件 SHA256 和补丁 SHA256。制品/日志在 ignored artifacts，不能用 HEAD 单独代表此候选。

没有修改 `src/`、AgentInput/CodexControl、原生/生产固件、Web 产品 UI、schema 内容/版本或真实配置/数据。授权、设备安装身份、队列正文隔离、wire 闭集和旧 WS 版本集合均保持原实现。未开展 P2–P8。

## S1：来源与公共入口

13 份 canonical schema（1.0 历史 3、1.1 当前 4、1.2 资源 6）全部按字节导出；shared contracts 的既有相对 symlink 保留，逐文件 hash 一致。shared fixtures 的既有 `sha256.json` 三项全匹配；Apple/Android GoldenTests 已有分页/增量/撤销/gap，未宣称从零创建共同测试。

公共说明在 [合同二开与本地检查](../architecture-development.md) 与 [包说明](../../protocol/README.md)，复用终稿全平台矩阵登记可定位入口、工具链/证据边界，Windows/macOS 独立工程及维护者/许可证仍待登记；不搜全盘、不移动制品或真实数据。

构建与工具链：新增固定版本 esbuild `0.28.2` 为直接开发依赖（与原锁中传递版本相同）；Node 包依赖固定 ajv `8.20.0`、ajv-formats `3.0.1`。`pnpm-workspace.yaml` 使用 pnpm 11 的 `storeDir: .pnpm-store`，保持候选依赖 store 独立于临时 HOME。root build 仍输出 `dist/cli.js` / `dist/index.js`，没有漂移成 `dist/src/*`。

## S2：实际交付

- `scripts/build-architecture-package.ts` 从 canonical validator 单源编译 Node entry，浏览器构建仅替换资源装载，所有语义代码仍由原源生成；无第二份手工 validator。包内 browser ESM 不需要 Node fs，Node entry 从包相对位置读 schema。包 files/exports/runtime、历史兼容范围和相互独立的版本轴已说明。
- 包含 schema、21 个原有合同 fixtures、原生共享 golden vectors、语义索引和三种消费模式的行为向量；page-only payload 从紧凑 catalogue 与共享 wire 数据确定性生成，不手工维护重复 JSON。
- `examples/architecture/browser` 是独立只读参考消费者：终页前 staging 不可见、同代际终页原子提交、delta/read、错序/重复/缺页、快照/授权/watermark 变化、撤权/迟到、gap/过期、未知版本/字段与恢复。projection 输入由合成 fixture server 预裁剪，普通页面没有 owner 凭据；不冒充真实授权服务或完整 SDK。
- C 包逐字节导出现有 `octo_page.c/h` 与原 host test；独立 wrapper 处理租约、epoch 和当前页清除，最多 16 条标题，terminal cursor 不保留。cJSON `1.7.19` 的原源、MIT LICENSE、官方 URL 与 SHA256 随包，不依赖 IDF。浏览器 bundle 的第三方 license 也随包保留；未为项目自定许可证。
- `pnpm test:architecture-package` 在仓外 mkdtemp，使用 tgz 与声明依赖，锁定 npm 依赖 integrity 后 `npm ci`；临时 HOME，不读原仓源码/私有配置。Node realpath、清单/hash、浏览器本地请求、C 编译/运行均有记录。每个子进程 timeout、进程组清理；浏览器/server finally 关闭，正常和信号中断均清理本次临时消费者。
- 新 TS 与 MJS 显式纳入 lint/typecheck，新增根 tests 检查原合同 oracle 和原 SyncCache golden 行为；原 required gate 没有删除或弱化。

## 最终验收证据

最终包：[tgz](../../artifacts/architecture-package-TZm4NU/anyvia-contracts-0.1.0-local.1.tgz)。SHA256：`f1345af9c1570b1428436b828303c8ed6481b9c00dd03daf4a3ec6481fc2ddf5`。

包共 69 文件，包含 `manifest.json` 自身；manifest 对另 68 文件逐项记 SHA256。[包文件清单](../../artifacts/architecture-package-TZm4NU/package-files.json)、[来源及文件校验](../../artifacts/architecture-package-TZm4NU/manifest.json)、[仓外子进程终态](../../artifacts/architecture-package-TZm4NU/result.json)、[实际消费者依赖锁](../../artifacts/architecture-package-TZm4NU/consumer-package-lock.json)。

| 检查 | 实际结果与证据 |
|---|---|
| 起始 frozen install | 退出 0；[install.json](../../artifacts/architecture-p0-p1/install.json) |
| 修改前原合同 baseline | `contracts.test.ts` + `r6-contract.test.ts`：57/57，退出 0；[baseline-check.log](../../artifacts/architecture-p0-p1/baseline-check.log) |
| 最终候选 clean frozen install | 退出 0；只重建本任务 node_modules，未删锁；[clean-install.json](../../artifacts/architecture-p0-p1/clean-install.json) |
| `pnpm test:architecture-package` | 最终 14 个子步骤全部退出 0；[package-locked.json](../../artifacts/architecture-p0-p1/package-locked.json) |
| 确定性/完整性 | 两次生成 manifest 完全相同；所有包文件 hash 匹配；缺历史 schema、缺 1.2 schema、错误相对资源目录均产生预期 ENOENT，不回退原仓 |
| Node 仓外语义 | 21 个原 fixtures oracle 与补充未知字段/版本、uniqueBy、targets keyset 反例通过；真实 entry/cwd realpath 均在仓外消费者；[node.log](../../artifacts/architecture-package-TZm4NU/node.log) |
| 仓外 Chromium | 19 场景、44 步真实点击/渲染断言，包含 bundle 语义断言；无外部网络请求；[详细结果](../../artifacts/architecture-package-TZm4NU/browser-results.json)、[截图](../../artifacts/architecture-package-TZm4NU/browser-snapshot.png)，截图已查看 |
| C host | 原 Tab5 host test 与新 15 场景实际编译运行；AddressSanitizer/UBSan 开启；当前页 state 4540 bytes、capacity 16；[c-consumer.log](../../artifacts/architecture-package-TZm4NU/c-consumer.log)；不代表整机内存预算 |
| `pnpm gate` | 完整命令退出 0；[verified-checks.json](../../artifacts/architecture-p0-p1/verified-checks.json)、[gate-verified.log](../../artifacts/architecture-p0-p1/gate-verified.log) |
| 根 lint/typecheck | 完整 gate 中通过；后续仅安装脚本/打包依赖锁及说明调整后，普通 HOME 下两项再跑退出 0（含 MJS checkJs），[收尾检查](../../artifacts/architecture-p0-p1/closeout-checks.json) |
| 根 Node tests | 68 文件：67 passed、1 skipped；1286 项：1284 passed、2 skipped，无失败 |
| 根 Chromium | 2 文件、47 passed，无 skip；其中 browser-ui 的 26 项也在默认 Node 测试集合，不能相加冒充独立用例数 |
| 根合成 e2e/build | gate 中均通过；e2e 仅 source→gateway→双 WS→test-inbox。已核 `dist/cli.js` / `dist/index.js`，未启动生产入口 |
| diff/保护路径/主仓 | [收尾检查](../../artifacts/architecture-p0-p1/closeout-checks.json)，[主仓保护核对](../../artifacts/architecture-p0-p1/main-preservation.json) |

最后一次完整 gate 之后的改动仅涉及样例依赖锁、包中附带该锁、安装脚本与说明；受影响的包完整验收、lint/typecheck 均重新通过，未无故重复产品全套测试。`verified-checks.json` 中当时 package 步骤为失败（安装超时），不能将该批 runner 说成一次全绿；最终 package 终态看 `package-locked.json`。

## 失败历史、skip 和未运行

- 首次以及后一次仓外 npm install 超时（退出 null，由 hard timeout 终止）；记录分别在 `package-first.json` 与 `verified-checks.json`，没有报通过。中间有效包运行已经通过；最终改为锁定外部依赖的 `npm ci` 后本次最终验收通过。
- 首次完整 gate 在 lint 失败：新增 document 全局声明影响既有脚本。已缩到新样例路径；后两次完整 gate 退出 0。这是本次引入并修复，不算基线失败。
- 新 MJS checkJs 初次发现 4 处类型问题，修正后通过。未隐藏 lint/typecheck。
- 临时 HOME 与 pnpm store 元数据导致普通 pnpm 非 TTY 下请求依赖重链接；`.npmrc` 在该 pnpm 11 不生效，已改用 workspace 的 storeDir，并只删除/重建本任务生成的 node_modules。现在元数据指向候选 `.pnpm-store/v11`，普通命令已实测通过。
- skipped：`tests/firmware-assistant-client.test.ts` 的 2 项。隔离 HOME 未提供 IDF/cJSON，原测试按原条件 skip；新仓外 C 自带依赖并全部通过。未将 skip 升级为通过。
- 未运行：原生 UI/固件全平台构建、签名安装、真机/真实来源/真实 Agent、Firefox/WebKit、远端 required checks、部署与持续运行。本轮不声称 merge-ready 或产品整体 GREEN。

## 主仓与下一阶段

主仓只读。收尾校验：AgentInput、两份相关测试、根 README、docs/README、MusicPlayer.cpp 及四份任务输入 hash 与起始一致。Linux `main.cpp` 在会话期间出现并行变更，主仓另新增已修改的 Linux 方案状态；本任务没有写这些路径，没有回退并行修改。Harmony `.idea/` 原有内容未操作。候选 protected paths 与起始 HEAD 完全一致。

P2 前置：明确衔接主仓 AgentInput 可靠性候选（含末端 TTL/授权复核及实际测试状态），再进行中立端口/Codex adapter 归一化；无 cwd connector 属 P2。本次到此停止。许可、独立桌面工程、维护责任和真实第二来源仍需届时信息，不能凭本地包补造结论。
