# Octoooo CORE 日用修复 · 新会话实施交接

生成日期：2026-09-08。本文只是一份交接；用户在新会话明确要求执行后才启动。推荐入口为 **CORE**，不是旧 docs/22 默认的 W0。

## 1. 给新会话的任务

请按 supervised-delivery 完成 Octoooo 的 CORE 日用软件修复。你是 Codex supervisor，负责核对范围、派发、核验发现、组织独立 review 与最终交付；**产品代码由 Grok CLI 实施**。独立 review 使用全新、零实施上下文、只读的 Codex CLI 会话；review 默认跟随当前 supervisor 模型，具体模型、effort、预算只读取本任务生效配置。你不能亲自修改产品代码后代替独立 reviewer 判 GREEN。

本次明确选择 docs/21–22 的 **CORE：S0→S1→S2→S4**，四个实施阶段作为一个完整软件验收包。不要重新实施 W0，不推进 W1/W2/W3、S3、E1、T0–T3 或真实部署。默认中途独立 review 检查点 **0 个**，实施调用内按阶段做 focused 验证，完成整个候选后统一独立 review。若恢复到已有任务，其有效阶段门禁与预算继续有效，不以此新交接撤销旧 required gate。

授权范围内连续完成，不逐步问是否继续；遇到真实权限、改变验收的业务分歧或有效预算耗尽时，先完成独立可做事项，再交付具体事实与最小待决问题。不要把普通失败、文件多或任务复杂当作额外检查点。

## 2. 已核实基线与必读材料

源仓：repository root。本次生成时分支 `main`，HEAD `96d2605da609d660dc0d2b5539fb0c8c3f61614a`。该 SHA 只是观察基线，不要求回退。remote 为 `https://github.com/Octo-o-o-o/Octoooo.git`，未查询远端 CI 状态。

源仓已有未跟踪材料：`docs/device-surface-kit/`、`docs/plan/`、本分析报告；当前交接也尚未提交。普通 clone 不会包含它们。不要覆盖、清理或擅自提交这些成果。没有 `docs/README.md`，现行文档入口是根 README，决策源仍是 docs/05。

以下路径均相对源仓；在合法独立 clone 中按同一相对路径读取：

| 文件 | 必读内容 |
|---|---|
| `docs/review/2026-09-08-implementation-gap-analysis.md` | G01–G03、G08–G14、G22 是本次主要落点；分类、反证及后置范围防止重复施工。它是报告，不替代产品合同。 |
| `docs/05-open-questions-and-next.md` | 唯一决策源；Q4/Q5/Q7/Q8/Q9、物理未验与历史状态。 |
| `docs/21-daily-use-convergence-plan-Astra.md` | CORE §3–11 完整接口与行为定义，特别是旧资格、owner 主动查阅、投影隐私、Reply/Event 原子性及后置边界。 |
| `docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md` | CORE S0/S1/S2/S4 的全部验收 ID 与门禁；不得删减。旧 W0 默认、V2 控制面、硬编码模型/预算不作为新任务流程依据。 |
| `docs/contracts/README.md`、`docs/contracts/*.schema.json`、`docs/19-routing-presentation-dimensions-plan.md`、`docs/20-contract-upgrade-IMPL-PROMPT.md` | 当前 1.1.0、历史兼容、source 来自认证上下文、ack/read/draft 边界；不重做已完成契约升版。 |
| `docs/08-runbook.md`、`docs/11-existing-agent-terminals-plan.md`、`docs/16-watch-surface-plan.md` | 运维、原 Agent 未验、手表镜像与 W0 分离；仅按本范围同步状态。 |
| `docs/review/2026-09-05-watch-lite-readback-Astra.md`、`docs/review/2026-09-05-watch-lite-deferred-p2-Astra.md` | W0 历史记录与缺失最终证据指针；不把补档变成重跑 W0。 |
| `docs/device-surface-kit/README.md`、`docs/device-surface-kit/html/_kit.js` | 独立设计资料及本次实际 lint 冲突；不实施 48 个设备面。 |

新会话还须读取适用 AGENTS，以及本机的 `supervised-delivery.md`、`delivery-schema.md`、`cli-forms.md`，使用 external-cli-orchestrator 技能。本机新任务配置源为 `~/.octoworkflow/policy.json` 及适用 overlay；已有任务以其生效 `task.json` 为准。不要照抄 docs/22 的旧 V2 contract 块或另造一套 ledger。

## 3. RECONCILE 与隔离

1. 读取当前 HEAD、status、diff、已有任务归属和持久任务记录。若存在同一 CORE 活动任务，恢复其 active_call、终态、候选、旧 RED 与预算；不得换任务名重置。未确认旧调用退出，不重复启动。
2. 在独立 clone 的 `codex/` 分支施工。可用 `codex/daily-use-convergence`；若已存在先核归属，不覆盖。记录实际绝对路径，禁止 Grok 修改共享源仓。
3. 将分析报告、此交接及 `docs/device-surface-kit/` 作为明确承接的未跟踪输入逐文件复制到 clone 并校验内容 hash。kit 纳入候选清单与检查范围，保留独立设计资料地位，仅改必要 lint 配置，不重写其产品主张。`docs/plan/` 的无关评估不批量复制；本次私有测试日志仅在需要复现时按文件只读引用，不复制真实 `.env`、data、logs 或其他任务 worktree。
4. 当前单元及浏览器结果是历史观察：902/54 项及 e2e 通过、lint 因 `_kit.js` 的 11 个 `document no-undef` 失败；本交接生成未重新跑产品门禁。不得把计数固定成新验收标准，也不能在 clone 漏掉 kit 后报告 lint 已修。
5. 根据现状更新验收映射，已修项用证据关闭，不制造同样改动。Vitest/ESLint 对 `.claude/worktrees` 的排除已经实现；当前待补是文档脚本浏览器环境及状态同步。

## 4. 实施阶段与全部验收

完整验收集合为 docs/22：**S0-01～04、S1-01～09、S2-01～06、S4-01～06**，共 25 项；以下列重点和本次增补，不取代原条款。

### S0：基线和文档集成

- 保留合法测试与原排除边界；用隔离哨兵证明测试发现范围，ESLint 对 kit 配置必要浏览器 globals，不关闭全仓 no-undef，不忽略整个 docs 来凑绿。
- 同步 README/docs/05 当前状态，以及 docs/06、docs/16、runbook 的相关过时入口。W0 已有演示实现，CORE 未完成前不能提前写 SOFTWARE_READY；T0、真机、实际来源仍分别记未验。
- 尝试从已知 W0 交付位置只读恢复脱敏最终回执与有效指针。若缺原证据，保留“历史报告通过，当前证据未归档”及明确缺项，不能伪造附件或重开 W0 验收；此档案缺口不阻塞无关 CORE 软件修复。

### S1：可恢复、可找回、受控消费

- 旧 channel routing 消息在迁移后，对原来仍有资格的设备可见；list/history/sync/update 解释一致。旧版本正式创建的正例必须通过，后来加入同 target 的设备、已撤销设备不得获得旧资格；资格不明只留给 owner，不改写历史路由。
- migration 使用实际生效 inventory；repo cwd、独立 cwd、自定义路径、未知 provider、损坏 inventory及隔离恢复全部覆盖。没有证据不重构备份系统。
- 实现 owner Activity 列表/详情、稳定分页、默认 50/上限 100、no-store、只读无副作用；复用现有界面切换。包含 dnd、无目标、失败投递和历史；普通 device 不能访问 owner 数据，锁定清特权 DOM/内存，owner 解锁不提升 device auth_class。
- high 在 weak/通知侧使用固定公开文案；最终对象、嵌套 event、action label、通知参数和 DOM 都检查，授权 full/owner 保留应有内容。不能把全部消息设 low 或批量 strong。
- Reply 与 reply.received Event 在同一 SQLite transaction 提交。故障注入必须证明预提交 Reply/Event 均不残留；提交后 JSONL 故障不否认接收，恢复补写同 event_id。既有 POST/WS 形状、test-inbox 与 side_effect_allowed=false 不变。

### S2：最小输入示例和 Web 1.1

- 完整 hello 协商、pair/auth、旧设备升级、持久化协议、REST/WS/history 一致；覆盖断线重连、旧服务器、未知能力、认证失败不降级绕过，不丢原凭证。
- 只新增 permission_prompt 固定公开文案示例，输入上限 32 KiB，stdin 有界、网络至多 5 秒；未知类型忽略、错误脱敏。敏感合成字段不能外发。只操作测试 mock 服务，不写真实 settings。
- 上游 hook 字段与 async 形态按安装版本及官方资料核验，不凭旧文档猜支持。不扩展 idle/Stop，不自动重试，不以 correlation_id 去重，不添加 source 自报头证明身份。

### S4：集成和可审阅运行准备

- 固定最终候选，独立语义 review 后运行完整门禁、隔离备份恢复及业务可见性检查。实际浏览器验证 owner 查阅/锁定、普通读态收敛、隐私投影、旧端兼容和离线提示；截图对应当前 candidate。
- 编写 O1 运行清单、hook 合并草稿、备份回退、维护责任与退出方法、收益/成本记录模板。只在必要时读取真实配置的非敏感元信息及数据库结构/聚合；不输出 secret 或消息正文。若精确清理 ID 不能安全确定，写“未确认、不执行”，不得按历史前缀拼造对象。
- 人的维护偏好、收益和继续使用意愿不能代填。未确认事实明确列出；软件交付与运行准备未完成项分开判定，不把未经确认的 O1 清单说成已可执行。
- G15 的可靠回发、G20 Tab5 容量、G21 系统通知重连、W1 实接等继续按报告条件后置，不借 CORE 顺手施工。

## 5. 六条红线

1. 弱认证回程只能写 test-inbox/draft，read/ack 不等于 approve，不注入真实 Agent 会话、shell 或工具。
2. 不改 Aindle 或其他仓，不运行真实 collector、OAuth、会话探测；不新增模型网关、计费、全局任务队列或多境身份系统。
3. 不编辑真实 `.env`、Claude settings、全局配置；不安装服务、变更网络、发真实通知、撤销真实设备、刷机或操作真实数据。
4. 不 commit、push、合并或晋升共享 checkout；允许隔离候选的软件文件、依赖准备、测试和文档。交付时明确未 commit。
5. 不删测试、不放宽预期、不伪造证据、不把旧 GREEN、mock、模拟器或浏览器测试当真机/日用/真实来源证明。
6. 不扩至 S3、W1/W2/W3、E1、T0–T3；不改历史任务预算、根因 ID、旧 RED 或 required gate。若存在真实冲突，保留事实并提出最小决定。

## 6. 角色、调用与评审

按当前 supervised-delivery 规范保存唯一任务记录、生效配置、候选 HEAD + git-diff-v1 身份和证据绑定；未授权 commit 时使用流程支持的 snapshot 固定候选。流程字段从当前工具 help/schema 读取，不按旧 V2 名字猜造。

Grok 一次实施完整范围，调试与 focused 测试留在同次调用；完成后真实结束，既不派 reviewer 也不自判 GREEN。supervisor 再派一个全新只读 Codex reviewer，只提供验收、固定代码、原始检查日志与稳定 blocker ID，不提供实施者自辩。review 负责全部累积改动，不仅最后一段 diff。

有效范围内 P0/P1 按生效配置自动有界修复并 fresh 复审；程序故障、产品 RED 与外部阻塞分别记账，非配额错误不触发 provider 回落。P2 只在一处记录并遵守当前任务的收口次数，改候选后原审查/门禁身份不得冒用。不执行 reviewer 报告中临时给出的命令，门禁来自预先冻结的任务卡。

长 Grok/Codex CLI 调用使用 external-cli-orchestrator 的同一个 functions.exec cell：runner 有 hard/idle timeout、所属进程组清理、唯一日志；outer 等待窗按技能设置，提前 yield 只用 functions.wait 恢复同一 cell。Grok 用已验证 one-shot `--prompt-file` 形态，Codex exec 关闭 stdin；模型值从任务配置填入，不启动付费模型探针。

## 7. 门禁命令与结果

所有命令在上述实际独立 clone 根目录执行，环境 `CI=true`，使用合成配置/临时数据。依赖按 packageManager 与 frozen lockfile 准备，不升级依赖，不删除共享 node_modules。每项命令由 runner 单独捕获退出码和日志。

S1/S2 focused 的既有基础集合（新增行为测试必须一起纳入，不能只跑旧用例）：

```sh
pnpm --config.verify-deps-before-run=false exec vitest run tests/contracts.test.ts tests/core.test.ts tests/gateway.test.ts tests/routing.test.ts tests/ops.test.ts tests/private-fs.test.ts tests/adapters.test.ts tests/cli.test.ts
pnpm --config.verify-deps-before-run=false typecheck
```

最终稳定候选在独立语义 GREEN 后执行一次完整集合；不先跑 pnpm gate 再重复这组：

```sh
pnpm --config.verify-deps-before-run=false lint
pnpm --config.verify-deps-before-run=false typecheck
pnpm --config.verify-deps-before-run=false test
pnpm --config.verify-deps-before-run=false test:browser:all
pnpm --config.verify-deps-before-run=false e2e
pnpm --config.verify-deps-before-run=false build
```

每条独立记录退出码；不能只取最后 build 的结果代表全绿。备份恢复、旧版本正式路径 fixture、错误注入、新增 hook 与 browser 交互命令在派发前按现有项目入口实体化到验收映射。当前不改固件/native，因此不要求重新构建 ESP-IDF 或 watchOS。

只读核查与本候选实际相关的远端 required checks；没有 PR/远端候选时如实记不适用，不创建 PR 凑流程。若已有 required CI pending/RED，未完成前不能报最终交付。等待走有界 runner 或平台完成通知，不做模型短周期轮询。

## 8. 交付与结束

最终给出：实际 candidate 路径和身份、25 项验收逐项结果、独立 review、各完整门禁退出码及日志、代码/文档变更摘要、O1 可审阅清单与其缺失事实、后置问题及真实未验项、未 commit/未部署说明。required 软件条件未完成时报告部分交付及明确阻塞，不把缺门禁写成完成。

软件候选完成即停止实施线；不为了等物理窗口继续扩围，也不在最终 GREEN 后顺手改候选。用户后续确认部署时再按干净 release HEAD 和实际运行清单执行，不借本次 prompt 预先授权。
