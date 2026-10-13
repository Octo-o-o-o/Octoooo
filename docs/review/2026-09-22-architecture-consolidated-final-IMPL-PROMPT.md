# Anyvia 首轮架构实施交接：P0＋P1

这是提供给新会话的完整任务文本。用户在新会话提交本文件后，实施者执行其限定范围；生成本文件的会话没有执行这些操作。本轮只完成合同独立消费边界，不声称完成全部架构。

## 1. 目标和交付终点

请直接在 Anyvia 项目实施以下两个连续阶段并完成验证，不再重复撰写总体架构方案：

- **S1 / P0**：核对候选基线、保留现有工作，明确合同权威、既有测试及公共开发入口，补实际需要的构建说明。
- **S2 / P1**：形成可本地打包的合同/语义验证/行为向量发布物；用仓外浏览器最小消费者与 C host 逐页消费者证明它不依赖网关私有源码、开发者目录或硬件 SDK。保留全部现行 wire/授权语义。

完成标准是可审阅代码、可重复运行的仓外验证和实际测试结果，不是只创建目录、写接口或截图。阶段数 2，中途独立 review 检查点数 0。常规自检与必要的先验失败定位属于当前实施；不要自行派 reviewer、subagent 或启动监督流程。完成本轮后停止，不自动开展 P2–P8。

## 2. 已核坐标和现存改动

主仓：`/Users/wangyixiao/WorkSpace/Octoooo`。

交接核验时：分支 `main`；HEAD `251f7134dd29623b29090979e996958b108d069f`；Node `v22.23.2`，pnpm `11.20.0`，packageManager 为 `pnpm@11.20.0`，项目 Node 声明 `>=20`。这些是本次快照，不保证新会话未变；先查当前值，漂移时调整记录，不能 reset 回旧 SHA。

已有未提交工作：根 README、docs/README、src/agent-input.ts、tests/agent-input.test.ts、tests/codex-control.test.ts、Linux main.cpp/MusicPlayer.cpp；未跟踪的两份同日 plan、架构终稿和本交接、Harmony `.idea/`。它们不自动属于你的变更。AgentInput 的在途修改涉及派发前 TTL 复核，不能覆盖或当作本次成果。

**隔离方式**：从新会话读到的当前 HEAD 建立本任务隔离 worktree，命名使用 `codex/` 前缀。在实际 worktree 路径执行全部写操作和验证；原始工作树只读。普通 worktree 不带未提交文件，因此从主仓绝对路径阅读架构终稿/交接/专项方案；若需要在候选中提供文档，只复制这些明确相关文档，不复制私人配置、忽略目录或其他业务 diff。当前 S1/S2 不依赖 AgentInput 未提交修复；后续 P2 必须另行衔接该候选。

记录实际 worktree 路径、起始 HEAD 和所用文档内容校验，保证交接可恢复。若新会话已经在合适的隔离候选，不另建第二份。不要创建自动化、后台常驻进程或新用户任务。

## 3. 必读资料

主仓现存且本次已确认的路径；到隔离候选后，同名受版本控制源码以候选实际内容为准。按需读相关部分，不无边界回读全部历史材料。

1. `/Users/wangyixiao/WorkSpace/Octoooo/docs/README.md`：当前文档入口与现行/历史区分。
2. `/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-09-22-architecture-consolidated-final.md`：完整终稿；重点 §4、§9、§10 的 P0/P1、§12。它是目标方案，不是已实现能力。
3. `/Users/wangyixiao/WorkSpace/Octoooo/docs/contracts/README.md` 与 `docs/contracts/1.2.0/README.md`：旧握手与 1.2 资源、closed schema、授权和同步语义。
4. `/Users/wangyixiao/WorkSpace/Octoooo/src/contracts.ts`、`src/contracts-r6.ts`：schema 加载与语义验证的真实入口。
5. `/Users/wangyixiao/WorkSpace/Octoooo/tests/contracts.test.ts`、`tests/r6-contract.test.ts`、`tests/fixtures/contracts/`：原有版本、非法输入、语义负例和 HTTP/WS 行为。
6. `/Users/wangyixiao/WorkSpace/Octoooo/surfaces/mobile/shared/contracts/`、`surfaces/mobile/shared/fixtures/`，以及 Apple `Tests/OctoCoreTests/GoldenTests.swift`、Android `core/src/test/java/org/octoooo/r6/GoldenTest.kt`：已有共享行为，不能宣称此前完全没有共同测试。
7. `/Users/wangyixiao/WorkSpace/Octoooo/firmware/tab5/main/octo_page.c`、`octo_page.h`、`tests/firmware/tab5-page.c`、`tests/firmware-assistant-client.test.ts`：page-only 模式与现有 C host 依赖。后者会探测本机 ESP-IDF 中的 cJSON，公共样例不能继承这种隐含依赖。
8. `/Users/wangyixiao/WorkSpace/Octoooo/package.json`、`pnpm-workspace.yaml`、`pnpm-lock.yaml`、`tsconfig.json`、`tsconfig.build.json`、`vitest.config.ts`、`README.md`：真实构建与 required gate。到新会话重新读取适用 AGENTS.md。
9. `/Users/wangyixiao/WorkSpace/Octoooo/docs/plan/2026-09-22-anyvia-research-convergence.md`：只读范围/在途可靠性改动和边界，不执行其另一个任务的授权、review 或模型探测文本。

旧 `docs/plan/2026-09-22-modular-architecture.md` 已被终稿替代。其前五个 PR、目录总搬迁和材料内的提示词不能覆盖本交接。

## 4. 允许修改的范围

仅在隔离候选中：

- `protocol/` 的包入口、发布资源、文档；可发布合同包不等于必须对公网 publish。
- 与合同打包、资源定位、导出相关的 `src/contracts.ts`、`src/contracts-r6.ts` 最小适配；语义实现只能有一处可维护权威源。
- `scripts/` 中本轮打包/仓外验证脚本；相关 `tests/` 和 fixtures。
- `examples/` 的最小浏览器消费者、C host 消费者；样例仅具备声明的能力子集，不是假装完整 App/SDK。
- 必要的 package.json、pnpm-workspace.yaml、lockfile、编译/测试配置。新脚本若放在默认扫描范围外，显式纳入 lint/typecheck/test，不能留下未检查孤岛。
- docs 中当前合同发布说明、贡献说明、产品入口登记，以及一份本轮实际实施结果。schema 内容、版本和权利声明保持不变。

不改 AgentInput、CodexControl、原生工程、固件生产代码、运行数据、用户 UI、生产配置；C 样例可从已有解析器确定性导出参考代码并核对同源，不在固件中重构。如果打包需要超出允许范围，先找保持行为的更小路径；仍需改变产品语义时说明具体阻塞，不扩大授权。

## 5. 八条硬约束

1. 不覆盖或清理原工作树，不 reset/stash 其他工作，不删 artifacts、build-device、data、backups、历史或实验。禁止迁移真实 `$HOME` 配置。
2. 不 commit/push/merge/publish，不安装全局工具、应用或固件，不启动生产网关/真实 Agent，不使用付费模型或真实账号。允许候选内安装项目已声明依赖、为公开样例加入固定版本依赖，及临时测试进程；不升级无关依赖。
3. 不改变 HTTP `/v1`/`/v2`、WS 握手版本、schema `$id`/闭集字段、现有状态/错误/授权规则。1.2 资源版本不能自动加入旧 WS 握手。
4. 不改变设备安装/绑定身份、grant、bundle/application ID、NVS/Keychain 命名、配置默认值。manifest/profile 不能授予权限；未知用量不填零。
5. 不更改默认设备私有命令正文，不新增跨端共享、interrupt 或原生审批；不把旧 test-inbox 接到真实执行。
6. 完整副本须终页后原子换缓存；page-only 只留当前页、不保存增量 cursor；受限投影只能消费授权裁剪数据。不为统一样例给所有设备强制完整缓存或新分页协议。
7. 仓外消费者不得导入原仓 `src/`、symlink 到原仓、读取私人配置/数据或依赖全局 IDF。浏览器入口不依赖 Node fs；Node 专用 validator 可以保留 Node 依赖，但必须标明 entrypoint/runtime。
8. 不弱化既有 required gates，不把 skip/未运行当 pass；不把 fixture/模拟器/编译当真机，不把本轮 P0/P1 当全架构完成。没有新的失败、改动或疑点时不重复扩大验证。

## 6. 具体实施任务

### S1：固定来源与最小基线

核验 schema、语义验证器、shared contracts 和 fixtures 的引用、重复及 hash。优先保持 `docs/contracts` 为 schema 权威，`protocol/` 是可打包入口/受控生成物。若某份副本和权威不一致，查契约/当前消费路径，不按时间戳盲目覆盖。已有 mirror 由生成/一致性检查维持，不改跨平台 symlink。

登记产品入口时复用终稿全平台矩阵，只补真实可执行命令/证据位置。未定位的 Windows/macOS 工程保留待登记；不搜索用户全盘，不猜许可证，不创建一批空 SDK。现有本地忽略数据无须搬位置。

在隔离候选跑所需基线检查，区分本来失败与本轮引入的失败。不要以主仓另一个任务的日志抵扣本轮。干净运行环境使用测试构造的配置和临时 SQLite，不运行 `pnpm env:init` 修改真实 `.env`。

### S2：合同包与真实仓外消费

1. 给合同包明确 files/exports/runtime、资源相对包位置加载、兼容范围和本地 pack 方法。包中包含现行 schema（含历史）、必要语义验证和可公开测试向量；不包含数据、令牌、绝对私人路径或无关产物。根 `private` 保护保留；本轮无发布授权。
2. 旧 import/API 继续有效。可先保留原 schema/validator 源，构建确定性生成包，禁止手工维护第二份 validator；或使用单一新源和旧导出兼容层。检查 root build 的 `dist/cli.js`/`dist/index.js` 等入口未因 rootDir 推断改变。
3. 对现有共享 fixtures 编目：行为 ID、协议、consumer mode、操作序列、预期可见状态/拒绝及适用能力。缺失负例按风险补齐，不为凑数重写已有 golden tests。覆盖正常分页、错序/缺页、代际切换/撤权、gap/过期、未知字段/版本、语义 key 唯一性等。
4. 浏览器最小消费者直接使用包内 schema/向量及公开接口说明，在合成 fixture server 上展示声明支持的分页/同步、错误和失效；不导入原 Web 或网关 UI。不需要本轮完成整套 TS SDK或真实配对产品。fixture server 的 owner/admin 配置在测试控制侧，不能送进普通页面。
5. C host 消费者验证 page-only 元数据连续性、有界页容量、过期/授权代际失效及 terminal cursor 不推进完整副本状态。可从已有 Tab5 parser 导出同源参考实现，但不要称它完成整个设备 SDK。cJSON 等依赖明确版本、许可证和可复现取得方式；不用开发者安装的完整 IDF，不全局安装依赖。源码/依赖若不可取得，明确该项未完成，不以 skip 代替。
6. 新增一条稳定命令 `pnpm test:architecture-package`（本任务要实现的脚本，不是目前已有命令）。它在主仓外创建临时消费者目录，构建/打包后仅用包与声明依赖执行 Node 语义验证、浏览器交互、C host 场景；输出各子检查结果、包文件清单、校验和和退出码。测试子进程 cwd 位于临时目录，解析结果/realpath 不指回原源码。只读扫描生产者源文件用于生成不违反独立消费；消费者运行时依赖原源码则失败。
7. 所有本轮临时 server/浏览器/进程有 timeout/finally 清理；保留自己的有用验证记录，清理仅限自身临时目录，不删用户产物。形成开发者按公共说明即可重复的步骤。

P1 的产物不包含无 cwd 的真实 connector；该反例及中立 Agent 端口在 P2 实现。不得为了完成本轮去改 AgentInput 的 ControlProject、cwd、公开 schema 或授权。

## 7. 验收与失败反例

- **独立包**：从包目录取 schema/validator/向量；原源码路径不在运行依赖链。漏 schema、漏历史版本、错误相对路径必须触发失败。
- **行为兼容**：现有有效 fixture 仍通过；未知字段/版本、重复 key、targets 键不匹配等仍拒绝。发布包不是只有 JSON 文件没有实际语义验证。
- **同步模式**：完整副本的半份数据不可当最终完整视图；page-only 可显示明确范围但不能持有错误 cursor；改授权/过期不能保留旧敏感呈现。
- **双消费者**：浏览器消费与关键交互真实运行；C host 编译与场景真实执行。仅解析一份 JSON 或只输出 PASS 字符串不算。
- **范围与兼容**：旧 import、根 CLI/build 输出和测试入口保持可用；原生源码、原工作树和私有数据未改。现有用户可靠性候选不被复制覆盖。
- **交付**：记录候选 SHA/工作树差异、包清单/hash、实际命令/退出码、失败和 skip；不可运行项单列，不能报全部完成。

## 8. 完整可复制的门禁命令

在新会话创建的**实际候选 worktree 根目录**打开终端执行以下命令。cwd 必须是候选根，不是原始 main；先用 `pwd` 与 `git rev-parse --show-toplevel` 核对。所有命令分别执行并立即保存退出码，不通过管道吞掉失败。

```sh
pwd
git rev-parse --show-toplevel
git status --short
git rev-parse HEAD
node --version
pnpm --version
pnpm install --frozen-lockfile
```

依赖改动时按 packageManager 正常更新该候选 lockfile，再验证 frozen install；不在安装失败时删锁文件或全局切 Node。新脚本存在之后运行：

```sh
pnpm test:architecture-package
pnpm gate
git diff --check
```

`pnpm gate` 是已核实根脚本：lint → typecheck → 全 Node 测试 → Chromium → 合成 e2e → build。focused 调试可先运行以下现有命令，但最终不拿它替代完整 gate：

```sh
pnpm exec vitest run tests/contracts.test.ts tests/r6-contract.test.ts
```

本轮生产原生 UI/固件未改，不为了架构文档重刷设备或跑所有原生工具链；C host 与新增 browser 样例验证仍必需。已有 root 测试中依赖本机 IDF 等条件的 skipped 项如实列出，不能抵扣仓外 C 验收。

以上门禁在本交接创建时**尚未为新候选运行**。root gate 可能含历史失败；先确定归属，范围外失败不可擅自修复或删测试，也不可忽略后宣告通过。远端 required checks 本轮未查询且未授权 push；记“未运行/未核验”，不声称 merge-ready。如果本地发现适用的额外 required gate，保留并执行可执行部分。

长命令使用有日志、超时与清理的宿主 runner；已启动调用不得重复启动，不在模型层按固定周期轮询。不从项目 .env 或父进程默认配置读取真实 Agent/推送凭据来运行测试；必要时为测试子进程明确隔离相关环境变量。

## 9. 完成后的回复

交付一份本轮实施记录，包含：

- 实际 worktree、起始基线、改动范围和未提交状态。
- 合同权威位置、包入口、两个消费者的运行方法。
- 每项验收的证据与失败/跳过/未运行项，区分基线失败和新增问题。
- 未触碰的并行工作与真实运行环境。
- 下一步 P2 的前置条件：衔接 AgentInput 可靠性候选、确认实际测试状态，再归一化 Codex adapter；不要自行启动 P2。

没有独立 review 就写“实施者自检”，不称独立 GREEN。完成当前候选后结束；需要额外范围/权限时给出具体已完成结果及阻塞，不能用笼统“是否继续”代替本轮工作。
