# 12 · 既有 Agent 接入验证准备（Luna / Max 实施）

> 2026-08-31 owner 新授权：继续推进；需要新会话时提供实施 Prompt；本轮开发实施临时改用 Codex **GPT-5.6-Luna / Max**，不用 Grok CLI。
> 本文接续 [docs/11](11-existing-agent-terminals-plan.md) 的 T0，把验证准备具体化；仅替代本轮的实施模型路由，不更改全局 policy、历史报告和预算。
> [docs/10](10-no-tab5-readiness-IMPL-PROMPT.md) 的软件门禁、安全边界和物理验收继续有效；本文不将其整体标绿，也不授权 T1–T3。
> 这是新会话执行入口。前一会话已触及首次上下文压缩交接条件，只生成本合同与保全记录，尚未启动本文的实施。

> **状态（2026-09-02 对账）**：本合同范围已于 2026-08-31 交付并关闭——`preparation_gate=PASS`、软件 `readiness_gate=LOCAL_GREEN`、`t0_connection_status=NOT_VERIFIED`；唯一 ledger 未结项仅 `T0-P2-003`（deferred）。本文自此**不再是可派发入口**，只作交接记录；真实会话探测须按 [docs/13](13-agent-connection-findings.md)「一次性授权所需坐标」另立合同。

> 恢复更新（2026-08-31）：owner 已确认同步当前 V2.2 并继续。A0 三引擎门禁已通过，A1–A5 实施已落盘；上轮 reviewer 在 policy 版本闸停止，未评估代码。当前 cycle=`owner-2026-08-31-v22-continue`，从独立复审恢复，不重做实施；上轮 RED 与计数保留在私有 state。下方初始交接状态仅为历史，当前坐标以 state/manifest 为准。Luna/Max 实施与 Sol/Max 复审安排、A1–A5 验收范围及质量预算不变。

> 收尾恢复（2026-08-31）：owner 已授权同步当前 V2.3 合同，并临时停止旧测试服务释放 18787。Normalization 的独立语义复审已 GREEN；本次从完整门禁恢复，不重做实施或通用复审。旧 cycle 的 1/1 计数与报告保留，不因规则升级清零。仅更新下方当前流程合同，A1–A5、Luna/Max 实施和真实会话权限不变。

## 1. 目标、角色与读取顺序

目标是把「用户已有 Codex / Claude Code，再增加多设备入口」变成可验证的接入选择。先核对尚未完成的软件门禁，再交付默认只读的探测入口、能力矩阵和具名会话验证清单。不要先造 Agent、聊天后端或双端 App。

主会话继续做 supervisor：核对候选、派发、运行门禁、保全证据。施工必须是全新零上下文的 Codex 会话，显式 `gpt-5.6-luna`、`model_reasoning_effort="max"`；不能因为主会话的模型不同而默默换回 Grok，也不能让施工会话同时给自己做独立复审。独立 reviewer 仍为 `gpt-5.6-sol/max`。

按顺序读取，不读取既往实施事件流、推理过程或自辩：

1. 当前适用的 AGENTS.md、当前 `~/.octoworkflow/v2-policy.json`。
2. 本文与 `docs/private/2026-08-31-agent-connection-t0/HANDOFF.md`、`state.local.json`。
3. `docs/private/2026-08-31-readiness/state.local.json`、`HANDOFF.md`、`DELIVERY.md` 及其唯一 ledger；只按需读对应门禁日志。
4. `docs/05` 的 Q7、docs/11 §5–§10、§12–§13，以及 docs/10 验收合同。
5. 当前 `package.json`、浏览器测试配置、`src/types.ts`、`src/gateway.ts`、`src/activity-service.ts`、现有 Claude SessionEnd 示例。以实际工作树为准，不把 HEAD 内容与 dirty 实现混为一谈。

读取真实宿主或接入信息前，遵守私有边界 runbook；不得读永久排除域、枚举所有日常会话或扫描用户主目录寻找凭据。

## 2. RECONCILE 与周期

交接前已核验 HEAD 为 `7ab4349e538870bae1c116e9d782e125fff55b2d`，分支为 `feat/tab5-firmware`。添加本文件前的完整 dirty fingerprint 为 `cfbb0189baa1c0d45d1881e795c7486a25eb51f19698dec86bf863fa71471837`；这不是新增交接文件之后的指纹。最终交接坐标与全部文件 hash 在私有交接目录中。

启动先运行 `git status --short --branch`、`git log -1`、`python3 ~/.octoworkflow/candidate_fingerprint.py .`，逐文件比较交接 manifest。保留所有既有 dirty 文件和未跟踪文件，不 commit、push、stash、reset、clean 或覆盖它们。只有未分类的实质变化才暂停核对，不能因正常的新交接文件就重做项目。

两条工作线分开记账：

- **旧软件门禁补验**继续引用 `docs/private/2026-08-31-readiness/` 的 state 和 ledger。旧 cycle 的 repair/rereview 已用 `1/1`、基础设施重试已用 `1`；不改写这些数字。本次 owner 明确继续推进，可在该 state 追加 `owner-2026-08-31-luna-continue` 恢复周期，只处理未完成的受影响门禁，保留旧历史。
- **新 T0 准备任务**：task=`agent-connection-t0`，stage=`read-only-probe-preparation`，cycle=`owner-2026-08-31-luna-continue`。初始状态 `NOT_STARTED`，repair/rereview=`0/0`，review ordinal=`1`；唯一 ledger 为 `docs/private/2026-08-31-agent-connection-t0/DEFERRED-P2.md`。这是新范围，不是给旧候选增加第三轮评审。

既有产品方案文档任务已经结束；其关闭的 P2 留在原 ledger，不复制成新任务的待办。尚未执行的 T0 不继承文档任务的 GREEN。

## 3. 预先约定的验收合同

### A0 · 补齐现有软件的 WebKit 门禁

交接时实际检查到 `.playwright-browsers/webkit-2336/pw_run.sh` 不存在，Chromium 与 Firefox 的对应可执行文件存在。既有记录的 `CI=true pnpm gate` 返回 0；三引擎命令返回 1，只有 Chromium/Firefox 的 10 项通过，WebKit 的 5 项没有运行。不能将前者代替后者。

1. 先核对锁定的 Playwright 版本和实际 browser cache。若匹配的 WebKit 已存在，直接补门禁；否则本恢复周期只允许**一次**有界的官方安装尝试，hard timeout 600 秒，不额外续开下载循环。
2. 安装和运行使用相同的 `PLAYWRIGHT_BROWSERS_PATH`。以下命令须经 external-cli-orchestrator 运行：

   ```sh
   PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" CI=true pnpm exec playwright install webkit
   PLAYWRIGHT_BROWSERS_PATH="$PWD/.playwright-browsers" CI=true pnpm test:browser:all
   ```

3. 不升级依赖、不用别的 WebKit 版本或系统 Safari 顶替，不 skip 引擎，不关闭 TLS，不更改已有代理、Serve/Funnel、防火墙或服务。
4. **Pass**：三个 project 均实际启动，全部用例通过。只修复安装环境且相关源码未变时，不重跑固件、不重开通用 review；既有日志只证明其原候选。
5. 若仍受环境阻塞，保持 `BLOCKED_REQUIRED_GATE`，记录真实退出码。可继续整理官方资料和探测材料，但不能宣称 docs/10 软件收口或 T0 已完成，不能进入真实会话探测或 T1。物理设备余项继续独立保留，不用编译冒充真机。

### A1 · 默认只读的接入探测入口

只允许新增一个小型、退出即结束的探测脚本 `scripts/agent-connection-probe.mjs`，以及必要测试 `tests/agent-connection-probe.test.ts`。不做通用探测框架、后台服务、任务调度或新的数据库。

预定命令接口（**交接时尚不存在，需本阶段实现**）：

```sh
node scripts/agent-connection-probe.mjs inspect --agent codex --output docs/private/2026-08-31-agent-connection-t0/codex-inspect.local.json
node scripts/agent-connection-probe.mjs inspect --agent claude --output docs/private/2026-08-31-agent-connection-t0/claude-inspect.local.json
node scripts/agent-connection-probe.mjs check --matrix docs/agent-connection-matrix.json
```

- `inspect` 只能调用固定 allowlist 中的官方 CLI 版本/帮助命令；Codex 可另读取该已安装版本生成的 app-server schema。先依据当前 `--help` 确认 schema 命令，不硬抄过期参数。禁止调用用户提供的任意 shell 字符串。
- 不发送模型 prompt、不启动 Agent 会话或远程服务、不安装/修改 hook、不 `resume`/`fork`，不读取 transcript、会话数据库、登录 token、SDK 凭据或全量配置。
- 找不到 CLI、命令超时、版本不识别或 schema 不支持时明确输出 `unavailable` / `unverified` 的原因，不换其他 Agent 补位。检查器自身错误返回非零；可选 CLI 不存在是探测事实，不伪装成项目门禁通过或产品失败。
- 输出只保留版本、命令类型、结构化结论和脱敏的证据引用；私有输出新建为 0600，禁止覆盖已有结果。公开矩阵不得带用户名、绝对本机路径、真实宿主地址、会话 ID 或任何凭据。
- 探测脚本的运行成功、`--help` 或 schema 生成成功，只证明这些检查能运行，**不证明原会话接入可用**。

实施线先运行这两个只读 inspect，再把实际结果写入矩阵；后续复跑选择新的输出文件名，保留先前记录。命令示例的固定路径不表示可以覆盖旧结果，恢复会话时先核对已完成的运行。

### A2 · 两家 Agent 的能力与证据矩阵

新增 `docs/agent-connection-matrix.json`，并在 `docs/13-agent-connection-findings.md` 写人读结论。它们记录接入证据，不新增第二份 owner 决策状态表；原有决定仍在 docs/05。

至少分别覆盖：Codex CLI exec、Codex TUI、独立 app-server、Codex Desktop、Claude CLI hooks、Claude Agent SDK、Claude 官方 Remote Control。不能把 app-server、SDK 与正在使用的 Desktop/TUI 合并为一个“已支持”。

每行至少记录产品、运行模式、已核查版本或未知、宿主别名、账号接入方式或未核查、官方来源与核查时间、候选能力、实测确认能力、证据档位、验证状态、阻塞原因和下一条验证步骤。

- 能力沿用 docs/11 的 `observe / official-handoff / resume-idle / live-control / unavailable`；**证据档位**另列，沿用「存在 / 上游声明支持 / 本项目实机构建通过 / 端到端通过」，不得混为一个枚举。
- 无实测时，`confirmed_capability` 为 `null`，状态为 `unverified` 或 `blocked`。既不能虚标支持，也不能把没试过写成上游不支持。
- 会话连续性证据分清 `fixture`、`probe-session`、`user-session`。fixture 不能升格为真实会话；一次性探测会话不能证明任意用户日常窗口都可接管。
- `resume-idle` 必须明确原进程退出后由新进程续同一持久 ID；`live-control` 必须有仍活跃的原进程、原会话/回合身份和官方接口证据。新 exec / SDK / fork 不得冒充原会话。
- Remote Control 作为官方多设备产品核查；没有公开第三方接口时只能列官方跳转候选。不要试图复制其私有协议。
- 原厂登录、SDK/API 账号、订阅适用范围分开记录；不提取或中转用户订阅凭据，不以新 API 账单替换原 Agent。遇到许可依据不足就保留阻塞。

`check --matrix` 必须拒绝：缺少必需模式、未知枚举、字段互相矛盾、fixture 冒充端到端、无具名证据却确认 live-control、把 resume/fork 归为活跃原进程控制，以及将命令失败记录为成功。矩阵结构通过只表示记录合规，不能作为 T0 接入成功的标志。

### A3 · 真正原会话验证的清单和授权边界

在 findings 中给出每个候选模式的最短验证步骤：先绑定产品/模式/宿主/版本与一个经允许的具名会话；记录源端 ID 和活跃进程；观察状态；按声明能力验证原会话连续性；断开后显示不可达；保留源端权限与审批。

对写入类验证还必须覆盖错误会话/回合、重复发送、超时结果未知、过期请求和并发原窗口。明确哪些只在本地 fixture 可验证、哪些必须等待真实源端。不要通过事后润色把未运行的步骤写成证据。

当前消息授权继续开发，没有指定要读取或控制的日常会话；原方案还要求一次性探测会话另行授权。因此本合同默认只做 A1 的只读环境检查和离线验证，**不自动创建、读取或写入真实 Agent 会话**。完成所有可做事项后，若需要继续实测，给出具体的产品/模式、宿主、拟创建的一次性会话、会访问的数据与会不会产生模型费用，集中请 owner 确认一次。不得先动日常会话再补授权。

只有带真实、经允许的具名会话证据的路径，才能让后续 T0 接入结论通过。A1/A2 工具与矩阵通过、甚至所有行诚实地标成未验证，都**不等于 T0 完成**。本次交付必须分别报告 `preparation_gate`、`readiness_gate` 和 `t0_connection_status`。

### A4 · 不破坏现有工程与双端产品方向

- 产品代码、DB schema、三份既有机器契约、gateway、Web、固件、配对、路由和 `test-inbox` 行为保持不变；不引入 `TaskStep`、`AgentRun`、自研 Orchestrator 或执行型 Capability Router。
- 不重建用户 Agent、换模型、换账号、改权限/MCP/技能来让探测“通过”。施工用 Luna 与被测 Agent 产品是不同层次，不能拿施工会话充当产品集成证据。
- 仅允许新增 A1/A2 文件、必要的纯虚构 fixture，以及最小更新 README 文档索引、docs/05 的实际进度和 docs/11 的探测命令/证据引用。不得重写历史评审结论。避免新增依赖或修改 lockfile；若确有必需性，先给出具体原因和范围判断。
- iOS 与 Android 仍为同一期交付目标；Pocket 对应小尺寸随身设备，Desk 对应餐桌 Pad。SwiftUI / Kotlin + Compose 仍是待验证建议；不把用户的 iPhone 13 mini 举例改成“已持有/已实测”。T0 不要求先买设备、签名账号或做 PWA 代用品。
- 为下一阶段列清输入：可用原会话路径、实际设备/OS、iOS 安装和更新方式、共享 Pad 隐私模式。未知就保留未知；T1 及双原生工程均不在本合同中抢跑。

### A5 · 测试与交付证据

实施阶段 focused gates：

```sh
CI=true pnpm typecheck
CI=true pnpm exec vitest run tests/agent-connection-probe.test.ts
node scripts/agent-connection-probe.mjs check --matrix docs/agent-connection-matrix.json
```

测试必须验证行为：未授权参数不会启动会话或访问敏感文件；缺少 CLI/超时不被记成通过；输出脱敏和已有文件不被覆盖；矩阵拒绝 A2 所列误报；完整的未验证记录可合法保存。外部命令使用合成 stub，不运行付费 Agent；fixture 明确是假数据。不要只写“函数返回与实现相同”的镜像测试。

语义 review GREEN 后由 supervisor 独立执行 `CI=true pnpm gate` 一次，并执行两个 `inspect`（输出另存为 `codex-inspect-final.local.json` / `claude-inspect-final.local.json`）和 `check` 命令；核对与矩阵相符，再依据真实输出给出结论。所有预计超过 30 秒的命令使用 external-cli-orchestrator。A0 三引擎结果单独记账；T0 未改浏览器时不重复已补绿的矩阵，不重跑固件。

最终以起始 manifest 完整比较所有文件，证明未越过 A4。交付包含新增/修改文件清单、真实命令/退出码、脱敏矩阵、仍缺的原会话证据和最小待确认项。未运行的命令不得写成 pass；文档/工具验证不能替代 Agent、iPhone、Android Pad 的端到端验收。

## 4. 派发、复审与停止规则

派发前运行 `python3 ~/.octoworkflow/validate_handoff.py docs/12-agent-connection-t0-IMPL-PROMPT.md`。非零先处理合同冲突，不派实施。全局模型路由由 owner 本次明确覆盖，预算没有 override。

supervisor 为施工线写独立子合同，包含 A1–A5、允许路径、实际起始坐标、唯一 ledger 和下方唯一 contract；再次校验。不给它父会话历史或既往施工 transcript，也不让它派自己的子 agent。采用当前 Codex 的独立会话；若用 CLI，固定形态为：

```sh
codex exec -s workspace-write -C <repo> -m gpt-5.6-luna -c 'model_reasoning_effort="max"' --json -o <implementation-last.md> '<读取施工子合同并执行>' < /dev/null > <implementation-events.jsonl> 2>&1
```

这是 CLI 参数形态，实际启动/全部等待必须封装进 external-cli-orchestrator 的一次 PTC；runner 负责关闭 stdin、日志和进程组。保留可恢复的施工 session ID，首轮返工回到这一条 Luna 会话。模型/档位从显式参数和可用的真实元数据核实；若当前运行环境拒绝 Luna/Max，固化状态并报告，不静默降档或转 Grok。不要修改全局配置来实现临时切换。

同一时刻最多拥有一个语义子会话。实施进程结束后才启动独立 Codex `gpt-5.6-sol/max` 只读 reviewer，输入只有实际 candidate、验收合同、唯一 ledger 和必要门禁证据；不输入施工理由、自评或完整输出。reviewer 只读产品文件，报告必须带唯一 `review-manifest`。

消费报告前，supervisor 按真实 HEAD、git-diff-v1 和 ordinal 运行 `validate_review_manifest.py`；V2.3 新 cycle 同时传入当前 policy、已核验 cycle-state 与 task/stage/cycle，只按有效 `next_action` 流转。新 cycle 默认最多 3 次产品修复、3 次复审，有可核验进展才在预算内继续；同因失败、停滞、越界或需 owner 决策按 validator 停止。旧 cycle 仍保留其冻结预算和已用次数，不因升级重开。实施沿原 Luna/Max 线，复审必须全新零上下文 Sol/Max；已有 A0 及当前代码 GREEN 不因环境恢复而加开通用 review。

P2 只进入本任务唯一 ledger，默认不触发当轮返工。整个本合同交付前仅一次最终 sweep；仍有效且在范围内的条目合并修复，仅跑受影响门禁，不追加通用复审。不得递归 review 检查器或扩建监督平台。

外部 CLI 建议 hard timeout 2700 秒、idle timeout 900 秒；外层 PTC buffer 为 2820000ms，全部等待在同一 cell 内。禁止模型层轮询。WebKit 安装按 A0 的 600 秒上限另设 runner。

工具层用 `notify()` 每 55 秒发布一次非阻塞进度通知；任务结束即取消定时器。这只更新可见状态，不唤醒模型。

上下文按当前 V2.3 执行：压缩、跨日或达到经济性阈值时保存 checkpoint 并 RECONCILE；已有继续授权且范围、预算与事实可恢复时有界继续，不单因这些信号强制换会话。独立 review 仍保持零上下文，预算不清零。完成 A1–A5 后停在 T0 准备交付：没有经允许的原会话证据，就明确 `t0_connection_status=NOT_VERIFIED`，不自动实施 T1/T2/T3。

```workflow-v2
{"policy_version":2,"policy_revision":"2.3","reviewers_per_candidate":1,"max_repair_rounds":3,"max_rereview_rounds":3,"max_semantic_children_per_parent":1,"second_red_action":"progress_gated_continue","full_gate_policy":"once_on_final_candidate_then_only_after_relevant_change","recursive_review_allowed":false,"p2_default_action":"record_and_defer_to_final_sweep","p2_immediate_fix_requires_owner":true,"max_final_p2_sweeps":1,"task_mode":"supervised_delivery","first_red_action":"auto_repair_once","rereview_context":"fresh_zero_context","full_gate_timing":"after_semantic_review_green","post_green_continue":"preaccepted_next_stage_only","reviewer_write_scope":"review_artifacts_only","review_manifest_validator_required":true}
```
