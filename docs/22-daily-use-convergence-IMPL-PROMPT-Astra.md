# Octoooo 日用闭环实施 Prompt · Astra

> 用途：用户在新的 Codex 会话明确要求执行本文件后，启动监督交付。本文件的生成不代表施工、commit、部署或真实数据清理已经获得授权或已经完成。
> 方案：[21-daily-use-convergence-plan-Astra.md](/Users/wangyixiao/WorkSpace/Octoooo/docs/21-daily-use-convergence-plan-Astra.md)。正文中的验收 ID 是未来实施目标，不是通过证据。

## 1. 可直接交给新会话的任务

请完整阅读配套方案，按下文 S0–S4 实施并完成软件验收。你担任 supervisor，调度 Grok CLI 编写产品代码，组织独立、全新零上下文的 Codex CLI review；你负责核验 candidate、消费合法评审结果、运行验收门禁并完成交付，不亲自修改产品代码后自判 GREEN。

目标：修复旧消息和勿扰收件箱的可见性断点，提供受控 owner 详情，使 Web 正确消费 1.1，并交付一个真实通知信号接入包及可核对、可安全重试的 test-inbox 回发。优先把既有实现做成可信闭环，不扩成新 Agent 平台。

本次授权的软件范围是 S0–S4 的代码、测试、示例、文档与隔离验证。除用户在执行会话另有明确授权，不 commit、不 push、不晋升共享 checkout、不安装常驻服务、不改真实 `.env`／Claude settings、不撤销真实设备、不 dismiss 真实消息、不连真实 ntfy 发通知、不执行真实 Agent 会话操作。必要的准备、隔离修复和具体可审阅清单须先完成，不能以等待部署授权为由停掉软件工作。

维护当前唯一产品决策源 docs/05；Q7 的 iOS/Android 同期、Q8 手表优先、Q9 的 E1 前置保持。不得修改私有 cutover 任务的控制面，不把本轮方案当成已完成回执，不重新执行已经收口的 docs/20 升版施工。

## 2. 启动阅读与 RECONCILE

仓库默认位置为 `/Users/wangyixiao/WorkSpace/Octoooo`，若新会话已经位于其合法独立 clone，以实际路径为准。文档中的绝对链接可映射到同一 repo 相对路径，不能因此修改共享源仓。

依次核对：

1. 本地及上层 AGENTS；`docs/05-open-questions-and-next.md`；本方案与本 prompt；`docs/contracts/README.md`、三份 schema；`docs/08-runbook.md`。围绕变更回读 docs/11、16、19、20 的相关合同，先搜 canonical，不另建决策源。
2. `git status --short`、`git log`、实际 diff、当前工作树所属任务。写作时观察的 HEAD 是 `8611aee6196f4593a7c583bdbe49321a4dc249ce`，它是参考，不是强制回退点。若产品已有新改动，重新映射验收项，已修部分凭当前证据跳过；范围内且坐标可验证时继续，不把任何 hash 变化一律当作阻塞。
3. 如存在本任务活动 cycle，读取其 frozen policy、cycle-state、已用预算、验收矩阵、manifest 与 gate 状态，机械核对后续跑；不得因新会话、dirty fingerprint 改变或新文档而清零。否则按 live policy 初始化本任务。
4. 只读检查其他 cutover／发布任务的已有状态回执，确认不能干扰的工作。需要读取应用任务状态时使用相关只读工具；不要给其他任务发消息或停止它们。运行库只在必要时只读查结构、版本、聚合，不读出正文或 secret。
5. Grok 使用独立 clone 的 `codex/daily-use-convergence` 分支，分支如已存在先核验归属，不覆盖。共享原目录若有 dirty 成果，逐项记录并显式搬入需要承接的文件，校验 hash；普通 clone 不会携带它们。禁止复制真实 `.env`、data、logs、`.claude/worktrees` 或无关私有材料。

新 clone 初始化依赖时使用实际 packageManager 和 lockfile，先检查现有依赖链接。允许隔离环境中的必要依赖准备；不删除共享 node_modules，不顺便升级依赖／lockfile，不用真实运行环境变量跑测试。

## 3. 角色、预算与控制面

加载 `supervised-delivery` 与 `external-cli-orchestrator` 技能及其引用规范。活动 cycle 的模型和 provider 来自 frozen policy；新 cycle 来自 `~/.octoworkflow/v2-policy.json#roles`。本文生成时对应：Grok `grok-4.6 / xhigh` 实施；Codex `gpt-5.6-sol / max` 评审。不得为节省时间降档或把非配额故障换 provider。

任务 ID：`octoooo-daily-use-convergence`。阶段使用 S0、S1、S2、S3、S4；初始 cycle 名称由控制脚本创建并持久记录。不能把一次 repair 伪装成新的 stage／cycle 以补充预算。

控制面默认放在隔离 clone 的 `docs/plan/octoooo-daily-use-convergence/`；cycle-state 用同目录体系中的 canonical 路径。先检查已有路径，不复制多套 ledger。使用当前脚本 `--help` 获取输入 schema，不手写猜测字段：

- `candidate_fingerprint.py`：生成 `git-diff-v1` 身份；只引用脚本，不复制算法。
- `cycle_control.py`：freeze policy、launch preflight、coverage check、record-gate、finalize。
- `cycle_state.py`：机械维护计数及状态。
- `validate_handoff.py`：父 prompt 和实际发给 Grok 的阶段 prompt 均须校验。
- `validate_review_manifest.py`：每份评审消费前绑定真实 head／fingerprint／ordinal／task／stage／cycle／cycle-state／control-dir 校验。

通过冻结命令将控制面与 cycle-state 排除出 candidate，不把它们 git add 成产品文件。产品交付文档／测试仍属于 candidate。每次语义 CLI 启动前必须有 handoff、完整 preflight、acceptance-contract 和 coverage-matrix；缺失则补齐，不把 `--verify-freeze` 当作 launch preflight。

每个 candidate 只派一名 reviewer，同时最多一个语义 child。首次有效、范围内且不需 owner 决策的 P0/P1 RED 自动返工；后续按 validator 给出的 next_action、进展及预算继续。最多 3 次产品修复、3 次复审；同根因和策略重置上限按唯一 contract。第二次 RED 不自动等于询问用户。评审不递归，P2 默认只记唯一 `Deferred P2 ledger`，整个任务最终交付前一次 sweep。

## 4. 有限阶段验收合同

将下表转为本任务 canonical acceptance-contract 与 coverage-matrix。每行保留 ID、验证入口、真实证据路径和状态；新测试可写入已有测试文件或合理的新文件，先登记到矩阵。不可通过删条款或改变预期来掩盖失败。

### S0：门禁及文档基线

| ID | 可判定要求 |
| --- | --- |
| S0-01 | 独立 clone 内的正式 test 发现集合包含本仓应执行测试，排除嵌套 worktree；用隔离哨兵证明，不固定总测试数；保留现有 browser 专项入口 |
| S0-02 | 核查 ESLint 的正式扫描集合；若误收同类目录，一起排除；不删合法 source／examples 测试，不更改已有限定良好的 tsconfig 以凑改动 |
| S0-03 | README／docs/05 当前状态与实读代码一致；docs/11 历史回读保留并加注记；不将未实测部署、T0 或物理项标成完成 |
| S0-04 | 测试数据、运行端口、日志及凭证使用隔离配置；除本轮软件候选外不写共享源仓、真实运行库或其他任务 worktree |

### S1：恢复与主动消费

| ID | 可判定要求 |
| --- | --- |
| S1-01 | 用实际旧版本正式接口生成旧路由样例，迁移后同一仍获授权设备在 REST、WS sync、history 找到应有旧消息；覆盖 unread/read/dismissed、撤销与后来新增设备；不改写旧 routing 事件，不把通道等同所有未来设备 |
| S1-02 | 当前 1.1 新消息仍遵循 endpoint 路由；旧授权只能由实际历史投递／批准证据认定，无法证明的记录仅 owner 查阅；不能以全拒绝作为旧正例修复结果 |
| S1-03 | migration 使用实际生效 inventory，repo cwd／独立 cwd／自定义路径通过；未知 provider 或损坏 inventory 仍 fail-closed；隔离备份恢复后再查业务可见性、权限及撤销状态 |
| S1-04 | 实现 `GET /v1/owner/activities` 与 `GET /v1/owner/activities/:id`，仅 owner token；覆盖 dnd、仅存储、无匹配目标、failed、缺路由记录和历史；无效凭证拒绝，普通 device 不能获取 owner 数据 |
| S1-05 | owner 列表 status 闭集与默认值、limit 默认 50／上限 100、稳定游标及 next_cursor 正确；静态数据集跨页无重无漏；查询不写 delivery、不触发路由或通知；有可见 Web 入口、空／失败／更多状态 |
| S1-06 | Web owner 详情与普通设备 state 分离，API no-store；锁定清除特权 DOM／内存，SW 不缓存正文；Device auth_class 不因 owner 解锁变为 strong；read／dismiss 复用现有 device scope，无 scope 不操作 |
| S1-07 | 合法 owner 操作后权威状态收敛；未路由弱端不会因 owner 详情访问收到高敏数据；device 撤销阻止其在线动作；owner token 与 device token 的失效边界分开验证 |
| S1-08 | high 的 weak／通知投影使用固定公开文案，标题、正文、action label、嵌套 event payload 均不泄漏；授权 full／owner 详情保留应有内容，low 不无故降级；更新当前说明和 fixture，历史 schema 不改 |

S1 接口、分页与旧授权解释以配套方案 §5 为完整定义。权限争议若无法由历史合同解决，先完成独立可做项并准备具体差异，再报告需要 owner 裁决的最小问题；不得用简单放开所有设备消除测试失败。

### S2：输入示例与 Web 1.1

| ID | 可判定要求 |
| --- | --- |
| S2-01 | hello 选择共同支持协议；新配对、旧设备升级 auth、重连、持久化 device 协议和 REST/history 一致；capability 保持既有闭集，不自报 strong；未知协议／能力或认证失败不能静默降级绕过 |
| S2-02 | 1.1 Web 显示实际来源及必要紧急度；1.0 隐藏缺字段；兼容旧服务器时不抹凭证／重配对；支持字段变化后布局与三引擎交互通过 |
| S2-03 | Notification 仅纳入 permission_prompt、可选 idle_prompt；可选 Stop 表示“本轮响应结束”，SessionEnd 保留；不推导任务成功、后台完成或批准权限；源字段继续由认证上下文生成 webhook |
| S2-04 | mock hook JSON 中放入合成私密 message/title/transcript/cwd/session/last_assistant_message，最终 HTTP 不含它们；输入 32 KiB 上限，stdin 与网络有界，网络至多 5 秒；坏 JSON、未知类型、超限、服务不可达都有明确脱敏结果 |
| S2-05 | hook 无自动重试、不拿 correlation_id 去重、不输出阻止 Stop 的控制结果或 exit 2；失败不控制 Agent；文档写清接收结果未知与默认仅启用 permission_prompt 的建议 |
| S2-06 | 只交付 scripts／settings 示例与安装卸载说明；测试 mock 网关，未编辑真实 settings、未读取真实会话文件、未向真实服务发送事件；没实测的上游模式仍未验证 |

本轮不加 `X-Octo-Source-Id`，不把 ai-claude／ai-codex 等盘点行直接变成已接通来源。上游 hooks 文档必须按执行时安装版本再次核对；不把本文件列举的事件当作永久不变的外部 API。

### S3：接收回执与日志

| ID | 可判定要求 |
| --- | --- |
| S3-01 | `PUT /v1/reply-submissions/:UUID` 以 device_id＋UUID 唯一；认证 reply:create 后受理；同键同内容返回同一 reply/event、202；同键不同 text/activity_id 为 409；不同键或不同 device 不错误合并 |
| S3-02 | `GET /v1/reply-submissions/:UUID` 仅同一授权 device 可查，不存在 404；撤销或 scope 不足拒绝；不能查别人的回执；先鉴权后查缓存／记录 |
| S3-03 | Reply、reply.received Event、回执关联一次 SQLite transaction；预提交故障不残留部分结果；提交后 JSONL 失败仍能查到已接收事实，重启补写原 event_id，不重复 Reply/Event |
| S3-04 | 三处 Web 输入共用提交逻辑；发送后保留本次文本与 UUID，匹配回执才清除对应草稿；失联、响应丢失、明确失败、409、撤销和不支持均不假成功；旧响应不清空后来编辑的文本 |
| S3-05 | 结果未知可查询原回执并以原 UUID 重试；不建立离线自动队列，不把草稿正文永久存储；旧服务器不支持新资源时不自动回退为非幂等提交；旧 POST／WS 保留兼容和原子性，但不宣称它们幂等 |
| S3-06 | 回复仍只入 test-inbox，side_effect_allowed=false；事件 schema/payload 兼容，1.1 capability 闭集不扩大；没有工具执行／原 Agent 注入／批准动作 |
| S3-07 | JSONL 对账一次读取 ID 集合，不对每条历史重新全文件扫描；成功写后才更新集合；有限故障样例覆盖追加失败、重启、尾行及受支持的文件恢复方式；回执导出不丢不重，无外置队列 |

S3 的资源和回执定义见方案 §7。故障注入必须经过实际服务入口及真实 Store/EventJournal，而不是仅 mock 一句“成功”；使用隔离 fixture，不破坏真实日志。不同 token 的同一 device 权限轮换按当前 auth 合同判断，不能以 token 字符串本身充当逻辑提交的身份。

### S4：软件验收与运行准备

| ID | 可判定要求 |
| --- | --- |
| S4-01 | 最终软件 candidate 的集成门禁覆盖 lint/typecheck/test/三引擎 browser/e2e/build；结果绑定实际 head＋dirty fingerprint；没有用旧报告或 Grok 自述替代本次输出 |
| S4-02 | 在隔离数据下完成实际配置的备份恢复与升级后业务可见性；回退步骤具体可执行，保留私有文件权限与撤销状态；记录命令、退出码、有限脱敏原始结果 |
| S4-03 | 提交可审阅运行清单：精确清理 ID 和理由、cutover 状态、目标主机/用户/host/port/URL/路径、备份回滚、hook 合并差异；仅准备，不执行未经授权的运行修改 |
| S4-04 | 提交本轮 readback、唯一 P2 ledger、未验证项和启动 O1 的最短步骤；保持 Q7–Q9；不声称七天日用、手表、Tab5 或 T0 已通过 |

S4 最终集成 review 才使用 workflow-final 范围；在途阶段使用 step。只做一次最终 P2 sweep。O1 不包含在本次软件 GREEN 的含义里，不为等待 O1 强行延长语义评审或继续开新功能。

## 5. 门禁命令及证据规则

本仓实际入口来自 package.json，不假定存在 `scripts/check.sh`。以下命令均在独立 clone、合成配置与私有临时数据目录中运行。

阶段 focused gates：

| 阶段 | 既有入口；对应新增回归一并登记并执行 |
| --- | --- |
| S0 | test/lint 文件发现验证；`pnpm typecheck`；适当的配置回归 |
| S1 | `pnpm test tests/contracts.test.ts tests/core.test.ts tests/gateway.test.ts tests/routing.test.ts tests/ops.test.ts tests/private-fs.test.ts tests/adapters.test.ts`，以及对应 Web 场景 |
| S2 | `pnpm test tests/contracts.test.ts tests/gateway.test.ts tests/cli.test.ts tests/adapters.test.ts`，以及 hook 和协议兼容新增回归 |
| S3 | `pnpm test tests/core.test.ts tests/gateway.test.ts tests/convergence.test.ts`，以及回复故障、三处表单和 JSONL 回归 |
| S4 | 冻结的跨阶段恢复与闭环回归；最终软件 gate |

这些是最小入口集合，不是靠现有测试通过就证明新增行为完成。若新增单独测试文件，派发前将文件与命令加到本阶段矩阵；不能让 reviewer 临时编造未知 gate 命令。浏览器相关 focused 验证用既有 browser 配置选择场景，不在 unit runner 中误收所有旧 worktree。

每阶段语义 GREEN 后执行的完整软件门禁为以下顺序（这一组等价覆盖 `pnpm gate` 并把 browser 扩为三引擎）：

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm test:browser:all && pnpm e2e && pnpm build
```

如环境需要 CI 非交互及禁止 pnpm 为链接依赖重新安装，可在 runner 环境置 `CI=true`，并在各 pnpm 调用使用 `--config.verify-deps-before-run=false`；不能因此绕过实际依赖缺失。stage acceptance-contract 要记录实际执行形态。依赖与浏览器基础设施失败要与产品失败区分，但 required gate 未完成不得标软件完成。

同一未变化 candidate 不重复跑已经绑定的完整门禁；后续代码或发布 commit 会影响证据身份时按合同重跑。不要先跑 `pnpm gate` 再额外重复三引擎全集；直接使用上面的完整集合。当前无固件改动，本轮不强制 ESP-IDF 构建／刷机；若必须改固件才满足某项，先报告范围变化，不静默扩围。

在 FINAL candidate 记录每项 `name`、`exit_code`、`summary` 和完整原始日志路径，摘要不放 token／消息正文。任何失败均留证；不得通过删用例、跳过 failing test 或改变预期掩盖。完整 gate 产品 RED 共享剩余产品修复预算；瞬态复现与 retry、基础设施阻塞按冻结 policy 路由。

## 6. Grok CLI 派发形态

把当前阶段有限范围、验收项、文件边界和已有 candidate 身份写入独立 UTF-8 prompt 文件，带由有效 policy 生成的唯一 contract 与角色配置。先跑 `validate_handoff.py <stage-prompt.md> --policy <frozen-policy.json>`，非零不派发；然后完成 cycle_control launch preflight。

下列尖括号都是待 supervisor 填入的实际路径，不是原样执行的命令：

```text
python3 ~/.octoworkflow/await_external_cli.py --timeout-seconds 2700 --idle-timeout-seconds 900 --log <unique-grok-log> --summary <unique-grok-summary> --cwd <isolated-clone> -- grok --prompt-file <stage-prompt.md> --cwd <isolated-clone> --output-format streaming-json --model grok-4.6 --reasoning-effort xhigh --no-subagents --verbatim --always-approve --sandbox workspace
```

模型与 effort 以该 cycle roles 为准；上面是本文生成时的合法形态。没有让 Grok 修改用户主目录或真实服务的授权；独立 clone 和 workspace sandbox 必须成立。不要添加限制完成任务的单 turn 上限，不用 TUI、不用 resume 继承 reviewer 上下文。

Grok 完成后核对 runner exit code、`stopReason=end_turn`、实际模型信息与真正文件差异。其“已完成”“测试通过”只作为待核查叙述。若返回无改动，需要能从当前代码和验收逐项证明已经满足，不能仅凭解释跳过施工。

## 7. Codex 独立 review 形态

reviewer 获得中性的当前阶段验收摘录、必要 canonical、完整 candidate、测试入口及身份；不注入 Grok 解释、作者的完成结论或上一 reviewer 的推理。不要复用此前 agent／CLI 会话。旧评估可作为需求来源由 supervisor 转成验收目标，不能让其代替本次代码证据。

```text
python3 ~/.octoworkflow/await_external_cli.py --timeout-seconds 2700 --idle-timeout-seconds 900 --log <unique-review-log> --summary <unique-review-summary> --stdin-file <fresh-review-prompt.md> --cwd <candidate-clone> -- codex exec -s read-only -C <candidate-clone> -m gpt-5.6-sol -c 'model_reasoning_effort="max"' -c 'mcp_servers.openaiDeveloperDocs.enabled=false' -c 'mcp_servers.node_repl.enabled=false' -c 'mcp_servers.obsidian.enabled=false' -c 'mcp_servers.playwright.enabled=false' --json -o <unique-review-last.md> -
```

stdin 文件由 runner 发送并关闭；不能把 prompt 插入 shell 字符串导致命令替换。reviewer 只读产品代码，不安装服务、不写运行库、不自行修复。测试产物在隔离临时目录；若只读限制无法跑测试，明确记录，由 supervisor 执行原合同门禁，不能虚构 exit 0。不要给 reviewer 不完整源码快照而遗漏脚本／测试支持依赖。

要求报告：验收矩阵逐项结论、可复现 P0/P1 的正式路径与 file:line、唯一 P2 ledger 增量、未覆盖事项，以及末尾唯一一个语言标记为 `review-manifest` 的 fenced JSON。不能用普通标题加 json fence 替代。结构遵循当前 validator，至少包含 verdict、review_ordinal、candidate_head、diff_fingerprint、review_scope、blockers、p2_ledger_delta、focused_gates、stop_reason；head/fingerprint 必须为本次真实值。

`focused_gates` 条目只含 name/exit_code/summary；不输出待 supervisor 执行的任意命令。blocker 必须绑定本合同验收 ID，证明正式入口可达，区分真实不信任输入与超出 grammar 的手工变体。P2 默认只记账，不把启发式 linter 当安全边界，不做重复开放式 fuzz。

runner 完成及 `turn.completed` 不等于 GREEN。消费前执行 `validate_review_manifest.py`，绑定完整 expected 身份与 cycle-state，非零保留原报告并走 `plan_recovery.py`；不得覆盖旧 RED、手改 verdict、自判 GREEN 或另派 reviewer 的 reviewer。只消费 validator 的 next_action，执行命令仍来自本合同。

## 8. 长任务等待与故障恢复

实施 CLI、review CLI 和较长完整 gate 均使用 `await_external_cli.py`。启动与全部 terminal wait 放在同一个 functions.exec cell；使用非阻塞 55 秒 UI notify，并在退出后取消。模型只接收紧凑 summary，不能循环读 JSONL／轮询 terminal，也不能派 babysitter。

对上述 2700 秒任务，outer pragma 用 `yield_time_ms:2820000`，nested `write_stdin.yield_time_ms:300000`；host 提前 yield 后只用 functions.wait 恢复同一 cell。时间均按 hard timeout 加 120 秒缓冲计算。完整 gate 根据合理 hard timeout 计算自己的 outer window，不为缩短外层缓冲而降低执行预算。具体 JS 模板读取 external-cli-orchestrator 技能，不另造常驻调度系统。

只在配额／可用性信号下按 `plan_cli_recovery.py` 处理。非配额问题不换 provider；部分落地先固化 candidate 与预算。程序性故障按 `plan_recovery.py`，完整门禁瞬态最多一次 targeted reproduction 与一次 full retry；流程计数由脚本记录。首个 compaction、跨日、未知 usage 不自动停工；实际 hard context-limit 才 checkpoint/reconcile。

## 9. 交付物与停止条件

最终提供：

1. 隔离 candidate 路径、实际分支/HEAD/fingerprint、改动摘要与可审阅 diff；没有授权就不 commit/push/合并回共享分支。
2. 本任务一份 canonical readback（建议 `docs/review/2026-09-05-daily-use-convergence-readback-Astra.md`，若实际执行日期不同用真实日期，先搜是否已有）；包含 S0–S4 逐项状态、真实门禁、风险、范围外项，不覆盖原两份评估。
3. 一份唯一 Deferred P2 ledger，与控制面引用保持一致，不把旧报告的所有建议自动转成阻塞项。
4. 一份具体 O1 运行清单／hook 合并差异／备份回滚步骤；精确 ID 和敏感运行细节放私有层，公开文档只列脱敏摘要。
5. 简明最终状态：软件可交付时写 `SOFTWARE_READY`；未安排物理窗口写 `OWNER_WINDOW_PENDING`，列真实缺项。required gate 阻塞时据实写对应状态，不报全部完成。

O1 后续如获明确授权：先确认 cutover 已结束和操作清单仍匹配当前事实；真实清理仅 revoke/dismiss 精确对象并保留审计，不直接删库；安装前复用 env:init/preflight；commit/install 获授权后在干净 post-commit release HEAD 重跑完整门禁。真实 hook、外部通知与物理输入按该窗口约定执行，不能沿用过期授权。

真实试用至少有一个非测试信号和两个实际可提交权威 read 的配对 Surface。Watch 镜像另记，不冒充第二个读态端；七天是建议观察窗，不是唯一 gate。T0 原会话验证、T1 投影、T2 双端原生、T3 强确认、E1、固件容量专项均不因本轮结束自动获准开工。

遇到 owner 决策或不可逆操作边界时，先完成已授权且独立的工作，给出具体选项、证据和影响，再只问必要问题。不要把合法范围内首次 RED、可恢复工具错误、普通实现选择或未到日用天数当作停止理由。

## 10. 唯一策略契约

下面由本机 `validate_handoff.py --print-contract` 根据当前 policy 生成。新 cycle 若 policy 更新，先机械核对并重新生成对应块；活动 cycle 不用 live policy 覆盖 frozen policy。本文没有 owner override，不擅自补 override 理由。

```workflow-v2
{"policy_version":2,"policy_revision":"2.4.2","reviewers_per_candidate":1,"max_repair_rounds":3,"max_rereview_rounds":3,"max_semantic_children_per_parent":1,"second_red_action":"progress_gated_continue","full_gate_policy":"once_on_final_candidate_then_only_after_relevant_change","recursive_review_allowed":false,"p2_default_action":"record_and_defer_to_final_sweep","p2_immediate_fix_requires_owner":true,"max_final_p2_sweeps":1,"max_same_root_cause_repairs":2,"max_strategy_resets":1,"task_mode":"supervised_delivery","first_red_action":"auto_repair_once","rereview_context":"fresh_zero_context","full_gate_timing":"after_semantic_review_green","post_green_continue":"preaccepted_next_stage_only","reviewer_write_scope":"review_artifacts_only","review_manifest_validator_required":true}
```
```roles
{"implementation":{"cli":"grok","model":"grok-4.6","provider":"xai","reasoning_effort":"xhigh"},"review":{"cli":"codex","model":"gpt-5.6-sol","provider":"openai","reasoning_effort":"max"},"supervisor":{"model":"gpt-5.6-sol","provider":"openai","reasoning_effort":"xhigh"}}
```
