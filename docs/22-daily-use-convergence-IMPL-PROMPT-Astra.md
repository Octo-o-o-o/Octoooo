# Octoooo 日用闭环与轻量手表入口实施 Prompt · Astra

> 2026-09-13 状态索引：本文件保留 r3 历史方案/交接。W0 已于 `0f3dace` 提交，CORE 修复已并入本次 main 候选；后续 r6 实施见 [当前文档入口](README.md)。旧“未实施”或默认入口不作为重复施工依据；真实设备与来源验收仍须分别证明。


> 用途：用户在新的 Codex 会话明确要求执行本文件后，启动监督交付。本文件的生成不代表施工、commit、部署或真实数据清理已经获得授权或已经完成。
> 方案：[21-daily-use-convergence-plan-Astra.md](/Users/wangyixiao/WorkSpace/Octoooo/docs/21-daily-use-convergence-plan-Astra.md)。正文中的验收 ID 是未来实施目标，不是通过证据。
> 修订 r3：加入 Watch Lite 和 Aindle 复用路线。**新的执行任务默认只做 W0 只读原型；只有用户明确选择 CORE，才做 S0→S1→S2→S4。两者不自动串行，W1/W2/W3 和 S3 都不是默认预接受阶段。** 已运行的 r1/r2 cycle 先对账，不追改 frozen acceptance、不删旧 RED、不清零预算。

## 1. 可直接交给新会话的任务

请完整阅读配套方案，按本文件完成所选入口的软件交付。新的任务没有另行指定时采用 `WATCH_LITE / W0`；只有用户明确说执行核心日用修复时采用 `CORE / S0→S1→S2→S4`。如果已有授权的活动 cycle，按原范围继续，不因读到 r3 自动换轨。你担任 supervisor，调度 Grok CLI 编写代码，组织独立、全新零上下文的 Codex CLI review；核验 candidate、合法评审及实际门禁，不亲自修改产品代码后自判 GREEN。

W0 目标：在隔离实验目录交付一个 Aindle v2 合成快照的最小只读投影、可构建运行的 SwiftUI watchOS 演示 App 和一个 WidgetKit complication，验证限额、任务状态和过期信息在小屏上的表达；提交真实来源与连接的下一阶段具体接入清单。**本阶段不连接真实来源或发送决定，不满足真实审批目标，也不是可上架成品。** W0 不以先完成全部 CORE、完整 T1/T2 或 E1 为前置。

CORE 目标保持 r2：修复消息可见性和 inventory，提供受控 owner 查阅，Web 消费 1.1，新增一个 permission_prompt 接入示例；既有回复仅修 Reply/Event 原子性，不交付可靠重试或原 Agent 控制。下文 S0–S4 合同仅适用于 CORE。

授权的软件范围只包括**所选入口**的代码、测试、示例、文档与隔离验证。本文件的生成不是施工授权；用户在执行会话明确要求按 r3 实施，才授权对应入口。除执行会话另有明确授权，不 commit/push/晋升共享 checkout，不安装常驻服务，不改真实 `.env`／Claude settings，不撤销真实设备或 dismiss 消息，不连真实 ntfy、不操作真实 Agent。先完成已授权且独立的准备，不因需要后续运行窗口而提前停止软件工作。

Aindle `/Users/wangyixiao/WorkSpace/Aindle` 是只读参考，有其他任务并行修改。W0 不编辑、提交、运行它的 collector（含 `--dry-run`）、OAuth 刷新或真实 Hub，不读取用户的 auth／registry／会话文件；只用仓库合成 fixtures 与源码。未来 W1 若需要修改 Aindle，另行形成跨仓范围，不在 W0 越界。

维护 docs/05 为唯一产品决策源。W0 在隔离 candidate 中给 docs/05、16 增补“只读原型实验”的状态和本方案回指，保留原 Q8 镜像历史；不能把实验启动写成真人验收或改写 R5。Q7 完整 iOS/Android 同期方向、Q9 的 E1 前置、Q4 公开发布决定保持。不修改私有 cutover 控制面，不重做已收口的 docs/20。

## 2. 启动阅读与 RECONCILE

仓库默认位置为 `/Users/wangyixiao/WorkSpace/Octoooo`，若新会话已经位于其合法独立 clone，以实际路径为准。文档中的绝对链接可映射到同一 repo 相对路径，不能因此修改共享源仓。

依次核对：

1. 本地及上层 AGENTS；`docs/05-open-questions-and-next.md`；本方案与本 prompt；`docs/contracts/README.md`、三份 schema；`docs/08-runbook.md`。围绕变更回读 docs/11、16、19、20 的相关合同，先搜 canonical，不另建决策源。W0 重点读方案 §13 与 Aindle 的 README、schema、Hub 鉴权、quota／wait 采集源码及合成 fixtures；对实际引用文件记录 HEAD 与内容 hash，不将另一任务的 dirty 状态当作可覆盖授权。
2. `git status --short`、`git log`、实际 diff、当前工作树所属任务。r3 修订时观察的 HEAD 是 `3befa9ec11966d3a16da8deac74df772e2d89ae7`，它是参考，不是强制回退点。若产品已有新改动，重新映射验收项，已修部分凭当前证据跳过；范围内且坐标可验证时继续，不把任何 hash 变化一律当作阻塞。
3. 如存在本任务活动 cycle，读取其 frozen policy、cycle-state、已用预算、验收矩阵、manifest 与 gate 状态，机械核对后续跑；不得因新会话、dirty fingerprint 改变或新文档而清零。否则按 live policy 初始化本任务。
4. 只读检查其他 cutover／发布任务的已有状态回执，确认不能干扰的工作。需要读取应用任务状态时使用相关只读工具；不要给其他任务发消息或停止它们。运行库只在必要时只读查结构、版本、聚合，不读出正文或 secret。
5. Grok 使用独立 clone：WATCH_LITE 分支 `codex/watch-lite-prototype`，CORE 分支 `codex/daily-use-convergence`，分支如已存在先核验归属，不覆盖。共享原目录若有 dirty 成果，逐项记录并显式搬入需要承接的文件，校验 hash；普通 clone 不会携带它们。禁止复制真实 `.env`、data、logs、`.claude/worktrees` 或无关私有材料。

新 clone 初始化依赖时使用实际 packageManager 和 lockfile，先检查现有依赖链接。允许隔离环境中的必要依赖准备；不删除共享 node_modules，不顺便升级依赖／lockfile，不用真实运行环境变量跑测试。

## 3. 角色、预算与控制面

加载 `supervised-delivery` 与 `external-cli-orchestrator` 技能及其引用规范。活动 cycle 的模型和 provider 来自 frozen policy；新 cycle 来自 `~/.octoworkflow/v2-policy.json#roles`。本文生成时对应：Grok `grok-4.6 / xhigh` 实施；Codex `gpt-5.6-sol / max` 评审。不得为节省时间降档或把非配额故障换 provider。

任务 ID：新 WATCH_LITE 任务为 `octoooo-watch-lite`，仅 W0；CORE 为 `octoooo-daily-use-convergence`，活动阶段 S0/S1/S2/S4，S3 后置。只初始化所选任务。初始 cycle 名称由控制脚本创建并持久记录；不能把已有 W0／CORE 的 repair 伪装成新 task/stage/cycle 补预算，也不能借换轨遗忘旧结果。

控制面默认放在隔离 clone 的 `docs/plan/<所选任务ID>/`；cycle-state 用同目录体系中的 canonical 路径。先检查已有路径，不复制多套 ledger。使用当前脚本 `--help` 获取输入 schema，不手写猜测字段：

- `candidate_fingerprint.py`：生成 `git-diff-v1` 身份；只引用脚本，不复制算法。
- `cycle_control.py`：freeze policy、launch preflight、coverage check、record-gate、finalize。
- `cycle_state.py`：机械维护计数及状态。
- `validate_handoff.py`：父 prompt 和实际发给 Grok 的阶段 prompt 均须校验。
- `validate_review_manifest.py`：每份评审消费前绑定真实 head／fingerprint／ordinal／task／stage／cycle／cycle-state／control-dir 校验。

通过冻结命令将控制面与 cycle-state 排除出 candidate，不把它们 git add 成产品文件。产品交付文档／测试仍属于 candidate。每次语义 CLI 启动前必须有 handoff、完整 preflight、acceptance-contract 和 coverage-matrix；缺失则补齐，不把 `--verify-freeze` 当作 launch preflight。

每个 candidate 只派一名 reviewer，同时最多一个语义 child。首次有效、范围内且不需 owner 决策的 P0/P1 RED 自动返工；后续按 validator 给出的 next_action、进展及预算继续。最多 3 次产品修复、3 次复审；同根因和策略重置上限按唯一 contract。第二次 RED 不自动等于询问用户。评审不递归，P2 默认只记唯一 `Deferred P2 ledger`，整个任务最终交付前一次 sweep。

## 4. 有限阶段验收合同

将下表转为本任务 canonical acceptance-contract 与 coverage-matrix。每行保留 ID、验证入口、真实证据路径和状态；新测试可写入已有测试文件或合理的新文件，先登记到矩阵。不可通过删条款或改变预期来掩盖失败。

### W0：轻量手表只读原型（WATCH_LITE 唯一阶段）

此合同采用方案 §13；S0–S4 不自动成为 W0 验收。W0 只交付软件原型与准备材料，真实来源、真机、手机 relay、云服务、审批与商店发行均后置。

| ID | 可判定要求 |
| --- | --- |
| W0-01 | 在独立 clone 的 `experiments/watch-lite/` 内交付一个 Aindle snapshot.v2→最小演示投影适配器和合成 fixtures；使用输入版本校验与字段白名单，不整份转发 Snapshot、不复制 collector；无生产服务入口、真实凭证／会话读取或上游请求；引用版本／文件 hash 和必要许可说明完整 |
| W0-02 | 限额只在方向／窗口有证据时显示对应百分比和单位；unknown/null/error 不变成 0，跨账号不相加，真实分钟窗口不强换为 5h/7d；保留最后有效采样及 confidence，generatedAt／抓取成功不能伪造 source freshness；合成旧快照和缺字段均有可见结果 |
| W0-03 | 任务展示保留来源 direct/derived；wait/needs_input 不映射为 permission approval，idle 不自动等于成功，最近活动不变成进度百分比；不下发 title/project/detail 或未知自由文本，源身份映射为不透明 ID，标签仅取固定枚举或显式合成公开别名；含合成 secret 的 fixture 验证最终投影不含这些源值，畸形字段不崩溃、不输出原始对象 |
| W0-04 | 新建原生 SwiftUI watchOS 工程和一个 WidgetKit complication，可从 complication 打开主界面；页面仅包含选定额度、任务／待输入状态、数据有效性与必要说明，适配目标屏幕和可读字号；fresh/stale/offline/unknown 四组场景可复现且明确为 Demo；没有伪审批按钮或假 handoff；模拟器构建运行证据与未测真机明确分开 |
| W0-05 | 原型按注入的时钟／数据展示过期，不因进程重新打开把旧数据变新；App 与 complication 使用一致投影语义，过期的待处理数不伪装当前值；缓存／样例不含原账号、任务名或路径；不轮询上游、不申请不相关后台权限、不用常驻连接保活 |
| W0-06 | 提交 W1 可审阅准备清单：首个 Aindle 来源、原字段方向／时间证据缺口、拟归属的跨仓文件与只读鉴权边界、配对／撤销和最少上手步骤；默认 Apple 应用层 HTTPS，手机只辅助配置／机会同步；说明私网与跨网区别，不把现有 Hub 共用读写 token 发给手表、不另建第三个后端 |
| W0-07 | 同一清单内有设备／手机／OS／地区／安装渠道／网络矩阵，Apple S9 待真机验证，华为未指定型号保留待定；记录官方原请求控制候选及未验证原会话连续性；保留 R5，通知 ack/read/draft 不冒充批准或拒绝，所有真实操作继续后置 |
| W0-08 | 交付该入口逐项 readback、唯一 P2 ledger 和本次真实门禁；补充最小试用记录及退出步骤、App／表盘发行区别、来源主机依赖与持续成本；docs/05、16 仅增补实验状态／回指，不改既有验收、Q4/Q7/Q9 或别的任务完成状态；最终仅报告 PROTOTYPE_READY 或有证据的未完成状态 |

实现落点：TypeScript 投影与合成数据在 `experiments/watch-lite/`；回归入口拟新增 `tests/watch-lite.test.ts`；原生工程拟新增 `experiments/watch-lite/native/WatchLite.xcodeproj`、shared scheme `WatchLite`。这些是拟交付路径，不是仓库当前已有文件。允许按真实 SDK 必要调整工程组织，但派发前把确定路径、构建命令和检查场景冻结到矩阵，不让 reviewer 临时增删验收。

Aindle v2 缺少明确方向／源采样时间时，适配器不能凭空补齐。为验证 fresh 与窗口显示，可在合成 fixture 旁提供显式来源证据（方向、实际窗口、采样时间）；文档明确这是模拟上游证据，不是当前 Hub 已有字段。没有这份证据的 v2 输入必须展示未知或旧值，不能让演示成功掩盖 W1 的来源缺口。

W0 不增加设备 scope、正式 REST/WS API 或三份核心 schema 版本；演示投影只在实验边界验证。未来 W1 需要独立只读授权、TLS、配对／撤销及兼容合同，不能把本原型直接挂到当前无 token 的 Hub 上发布。W0 也不构建完整 iOS/Android companion、推送服务、主题引擎或通用 provider 框架。

W1/W2/W3 保留在方案中，未预接受。完成 W0 后给出具体下一步和仍需的设备／真实操作范围；软件 GREEN 不自动进入下一阶段。CORE 是另一入口，也不在 W0 结束后自动启动。

### CORE 合同（仅明确选择 CORE 时启用）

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
| S1-05 | owner 列表 status 闭集与默认值、limit 默认 50／上限 100、稳定游标及 next_cursor 正确；静态数据集跨页无重无漏；查询不写 delivery、不触发路由或通知；复用现有收件箱的“本设备／全部”范围切换与详情，不新增独立工作台；空／失败／更多状态明确 |
| S1-06 | Web owner 详情与普通设备 state 分离，API no-store；锁定清除特权 DOM／内存，SW 不缓存正文；Device auth_class 不因 owner 解锁变为 strong；普通读态操作不要求 owner 解锁，read／dismiss 复用现有 device scope，无 scope 不操作 |
| S1-07 | 合法 owner 操作后权威状态收敛；未路由弱端不会因 owner 详情访问收到高敏数据；device 撤销阻止其在线动作；owner token 与 device token 的失效边界分开验证 |
| S1-08 | high 的 weak／通知投影使用固定公开文案，标题、正文、action label、嵌套 event payload 均不泄漏；授权 full／owner 详情保留应有内容，low 不无故降级；更新当前说明和 fixture，历史 schema 不改 |
| S1-09 | 既有 POST／WS 回复将 Reply 与 reply.received Event 在单次 SQLite transaction 提交；预提交故障不留半条；提交后 JSONL 故障不否认已提交事实，脱敏诊断且重启补写原 event_id；响应形状、test-inbox 和 side_effect_allowed=false 保持；不新增回执表／接口／提交 ID，不宣称解决响应丢失重试或草稿确认 |

S1 接口、分页与旧授权解释以配套方案 §5 为完整定义。权限争议若无法由历史合同解决，先完成独立可做项并准备具体差异，再报告需要 owner 裁决的最小问题；不得用简单放开所有设备消除测试失败。

### S2：输入示例与 Web 1.1

| ID | 可判定要求 |
| --- | --- |
| S2-01 | hello 选择共同支持协议；新配对、旧设备升级 auth、重连、持久化 device 协议和 REST/history 一致；capability 保持既有闭集，不自报 strong；未知协议／能力或认证失败不能静默降级绕过 |
| S2-02 | 1.1 Web 的既有来源展示使用实际数据；1.0 隐藏缺字段；兼容旧服务器时不抹凭证／重配对；三引擎交互通过；不新增徽标体系／筛选／统计 widget 或改版 |
| S2-03 | 只新增 Notification permission_prompt 固定文案／枚举示例；其他 Notification 类型忽略；不新增 idle／Stop，不自动绑定既有 SessionEnd；不推导任务成功或批准权限；source 继续由认证上下文生成 webhook |
| S2-04 | mock hook JSON 中放入合成私密 message/title/transcript/cwd/session/last_assistant_message，最终 HTTP 不含它们；输入 32 KiB 上限，stdin 与网络有界，网络至多 5 秒；坏 JSON、未知类型、超限、服务不可达都有明确脱敏结果 |
| S2-05 | hook 无自动重试、不拿 correlation_id 去重、不输出 Agent 控制／唤醒结果；文档写清结果未知、同步等待上限及异步可能丢送的限制；在执行时安装版本支持并验证后优先采用官方 async:true；未证实支持用明确有界的同步形态，不增加常驻传输进程或队列 |
| S2-06 | 只交付 scripts／settings 示例与安装卸载说明；测试 mock 网关，未编辑真实 settings、未读取真实会话文件、未向真实服务发送事件；没实测的上游模式仍未验证 |

本轮不加 `X-Octo-Source-Id`，不把 ai-claude／ai-codex 等盘点行直接变成已接通来源。上游 hooks 文档必须按执行时安装版本再次核对；不把本文件列举的事件当作永久不变的外部 API。

### S3：后置范围，不派发

r1 的 S3 不再属于本轮预接受阶段；其必要的 Reply/Event 原子性部分由 S1-09 覆盖。不要新增 reply-submissions 接口、回执表、客户端提交 ID、三处草稿状态流程或 JSONL 跨写入缓存；它们未做不是本轮缺项，也不能把原评估 A06 报成完全修复。

owner 明确选择日用速记／回发后，另行形成合同，同时定义真实调用端、回执保留期、去重窗口、过期响应、清理／恢复和旧客户端迁移。只改 Web 不代表旧手表 Shortcut 已可靠。原 Agent 执行仍受 T3 限制。

本轮通过实际入口和真实 Store/EventJournal 在隔离数据上验证 S1-09 的故障窗口及恢复；不把未承诺的去重性质当作已有保证。JSONL 性能优化按配套方案 §7.3 的实测触发条件后置；恢复正确性失败仍需按当前验收修复，不能借“性能后置”忽略真实恢复失败。

### S4：软件验收与运行准备

| ID | 可判定要求 |
| --- | --- |
| S4-01 | 最终软件 candidate 的集成门禁覆盖 lint/typecheck/test/三引擎 browser/e2e/build；结果绑定实际 head＋dirty fingerprint；没有用旧报告或 Grok 自述替代本次输出 |
| S4-02 | 在隔离数据下完成实际配置的备份恢复与升级后业务可见性；回退步骤具体可执行，保留私有文件权限与撤销状态；记录命令、退出码、有限脱敏原始结果 |
| S4-03 | 提交可审阅运行清单：精确清理 ID 和理由、cutover 状态、目标主机/用户/host/port/URL/路径、备份回滚、hook 合并差异；仅准备，不执行未经授权的运行修改 |
| S4-04 | 提交本轮 readback、唯一 P2 ledger、未验证项和启动 O1 的最短步骤；保持 Q7–Q9；不声称七天日用、手表、Tab5 或 T0 已通过 |
| S4-05 | 同一运行清单明确单主机／单来源／两个 Web 端／一个通知通道、维护负责人、现有备份命令与检查节奏、数据增长记录；给出只撤销本次 hook 绑定、停用本服务、保留数据并恢复原流程的步骤；不新增备份或监控常驻服务，不执行真实停用 |
| S4-06 | 提交一份简短试用记录模板：实际收益、重复提醒、解锁与找到原会话的步骤、维护时间、数据增长；写明有收益实例且 owner 认为成本可接受并愿继续才建议扩围，否则保留修复、先定位成本来源；无样本记价值未验证，不以完成七天或软件 GREEN 自动启动下一产品阶段 |

所选入口最终 candidate 的 review 使用 workflow-final：WATCH_LITE 为 W0，CORE 为 S4；在途 review 用 step。同一 candidate 不为改 scope 重派 reviewer；派发前确定最终范围，并在所选任务最终交付前只做一次 P2 sweep。O1 不包含在本次软件 GREEN 的含义里，不为等待 O1 强行延长语义评审或继续开新功能。

## 5. 门禁命令及证据规则

门禁按所选入口确定，不能把 Node 测试通过说成原生手表已验证。所有命令在独立 clone、合成配置和临时输出目录运行，不启动真实来源。

**WATCH_LITE / W0：** 派发前用本机 `xcodebuild -version`、`xcodebuild -showsdks`、`xcrun simctl list devices available` 核对已安装工具链，选择可用的 watchOS Simulator 与真实 UDID／输出路径，登记到 acceptance-contract。没有 SDK 仍完成可独立的适配器／源码／清单，明确 native required gate 阻塞；不下载整套 SDK、不改全局 xcode-select，不以 Web mock 替代。

W0 最终门禁包含：

1. `pnpm exec vitest run tests/watch-lite.test.ts`：投影数值／窗口／时效、异常输入、公开别名和敏感字段边界；覆盖正常及声明 grammar 内的失败输入。
2. `pnpm lint`、`pnpm typecheck`、`pnpm build`：保证实验文件与既有工具链兼容；若全仓 lint 误收其他 worktree，只在隔离 clone 做最小排除并证明扫描范围，不借 W0 启动全 CORE。
3. `xcodebuild -project experiments/watch-lite/native/WatchLite.xcodeproj -scheme WatchLite -sdk watchsimulator -destination 'generic/platform=watchOS Simulator' CODE_SIGNING_ALLOWED=NO build`：必须实际覆盖 watch App 和 Widget extension target；DerivedData 放隔离临时目录并记录实际命令。方案名和依赖 target 必须用实际工程确认。
4. 使用已安装模拟器，在目标屏幕上运行四组 fixture，留截图并实际检查截断、可读性、Demo 标识、过期提示、complication→App 跳转。执行命令以已验证 simctl／官方工具能力为准，提前写入矩阵；不假定本机有 watchOS UI 自动化 runner。不能仅凭 SwiftUI Preview 或编译成功声明此项通过。

未改 gateway/Web 运行代码时，W0 不跑 CORE 的完整 browser/e2e 集合，也不跑 Aindle collector／整个 Aindle gate。若适配器或工程确实要求修改共享运行路径，先列具体必要性、补相应既有回归并冻结范围；不能借此顺手实现 API 或上游采集。W0 的一次最终门禁在独立语义 GREEN 后运行，源码不变不重复全集；实际相关变化后重跑受影响门禁。

**以下为 CORE 门禁：** 本仓实际入口来自 package.json，不假定存在 `scripts/check.sh`。

阶段 focused gates：

| 阶段 | 既有入口；对应新增回归一并登记并执行 |
| --- | --- |
| S0 | test/lint 文件发现验证；`pnpm typecheck`；适当的配置回归 |
| S1 | `pnpm test tests/contracts.test.ts tests/core.test.ts tests/gateway.test.ts tests/routing.test.ts tests/ops.test.ts tests/private-fs.test.ts tests/adapters.test.ts`，以及既有回复原子性／恢复和对应 Web 场景 |
| S2 | `pnpm test tests/contracts.test.ts tests/gateway.test.ts tests/cli.test.ts tests/adapters.test.ts`，以及 hook 和协议兼容新增回归 |
| S4 | 冻结的跨阶段恢复与闭环回归；最终软件 gate |

这些是最小入口集合，不是靠现有测试通过就证明新增行为完成。若新增单独测试文件，派发前将文件与命令加到本阶段矩阵；不能让 reviewer 临时编造未知 gate 命令。浏览器相关 focused 验证用既有 browser 配置选择场景，不在 unit runner 中误收所有旧 worktree。

CORE 的各阶段运行对应 focused gate；S4 最终 candidate 在语义 GREEN 后执行一次以下完整集合（等价覆盖 `pnpm gate` 并把 browser 扩为三引擎），不在 S0/S1/S2 每阶段重复全集：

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
2. 本任务一份 canonical readback（建议 `docs/review/2026-09-05-daily-use-convergence-readback-Astra.md`，若实际执行日期不同用真实日期，先搜是否已有）；CORE 包含 S0、S1、S2、S4 逐项状态和 S3 后置；WATCH_LITE 在同样唯一的 readback（文件名改为 watch-lite-readback-Astra）记录 W0-01–08、W1–W3 后置、真实原生／投影门禁、风险和未测项，不覆盖原两份评估。
3. 一份唯一 Deferred P2 ledger，与控制面引用保持一致，不把旧报告的所有建议自动转成阻塞项。
4. 一份所选入口的准备清单：W0 交付 W1 来源／只读接口／连接／设备／上手与成本清单，CORE 交付 O1 hook 合并差异、备份回滚、运行责任、停用办法和收益／成本记录模板；精确 ID 和敏感运行细节放私有层，公开文档只列脱敏摘要，不另建管理平台。
5. 简明最终状态：W0 原型交付写 `PROTOTYPE_READY`，并明确真机／真实接入／审批未验证；CORE 软件可交付时写 `SOFTWARE_READY`；未安排物理窗口写 `OWNER_WINDOW_PENDING`，列真实缺项。required gate 阻塞时据实写对应状态，不报全部完成。

W0 完成就停止默认扩围。下一次用户选择 W1 时，再冻结一个真实来源、一个设备组合和一种网络路径的有限合同；选择 W2 时才验证一条原请求的真实控制，选择 W3 时才准备实际发行。没有物理样本不宣称价值验证；只读 Lite 可独立试用，不强制等 W2。

以下仅适用于 CORE。O1 后续如获明确授权：先确认 cutover 已结束和操作清单仍匹配当前事实；真实清理仅 revoke/dismiss 精确对象并保留审计，不直接删库；安装前复用 env:init/preflight；commit/install 获授权后在干净 post-commit release HEAD 重跑完整门禁。真实 hook、外部通知与物理输入按该窗口约定执行，不能沿用过期授权。

真实试用只选一个 permission_prompt 来源、两个实际可提交权威 read 的 Web 端和一个通知通道；保留原 Agent 提示兜底并记录重复成本。Watch 按 Q8 优先镜像实测，另记，不冒充第二个读态端；可靠轻输入待实际调用端的 S3 合同。没有会话 ID 的 hook 不保证定位原会话，应记录手工查找步骤。若定位成本成为主要障碍，在原 T0 前置和授权满足后优先验证一条具名 observe／official-handoff 路径，不先造新输入系统。

软件交付即停止默认扩围；O1 的收益判断不是本轮 required 软件 gate。七天是建议观察窗，不是硬期限；没有样本如实保持未验证。有真实收益、负担可接受且 owner 愿继续，再建议相应下一阶段；S3、T0–T3、E1、固件专项不因软件 GREEN 或时间到达自动获准。产品预算与模型档位保持现有 policy，减少的是预接受功能范围。

遇到 owner 决策或不可逆操作边界时，先完成已授权且独立的工作，给出具体选项、证据和影响，再只问必要问题。不要把合法范围内首次 RED、可恢复工具错误、普通实现选择或未到日用天数当作停止理由。

## 10. 唯一策略契约

下面由本机 `validate_handoff.py --print-contract` 根据当前 policy 生成。新 cycle 若 policy 更新，先机械核对并重新生成对应块；活动 cycle 不用 live policy 覆盖 frozen policy。本文没有 owner override，不擅自补 override 理由。

```workflow-v2
{"policy_version":2,"policy_revision":"2.4.2","reviewers_per_candidate":1,"max_repair_rounds":3,"max_rereview_rounds":3,"max_semantic_children_per_parent":1,"second_red_action":"progress_gated_continue","full_gate_policy":"once_on_final_candidate_then_only_after_relevant_change","recursive_review_allowed":false,"p2_default_action":"record_and_defer_to_final_sweep","p2_immediate_fix_requires_owner":true,"max_final_p2_sweeps":1,"max_same_root_cause_repairs":2,"max_strategy_resets":1,"task_mode":"supervised_delivery","first_red_action":"auto_repair_once","rereview_context":"fresh_zero_context","full_gate_timing":"after_semantic_review_green","post_green_continue":"preaccepted_next_stage_only","reviewer_write_scope":"review_artifacts_only","review_manifest_validator_required":true}
```
```roles
{"implementation":{"cli":"grok","model":"grok-4.6","provider":"xai","reasoning_effort":"xhigh"},"review":{"cli":"codex","model":"gpt-5.6-sol","provider":"openai","reasoning_effort":"max"},"supervisor":{"model":"gpt-5.6-sol","provider":"openai","reasoning_effort":"xhigh"}}
```
