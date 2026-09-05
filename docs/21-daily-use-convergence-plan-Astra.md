# Octoooo 日用闭环收敛方案 · Astra

日期：2026-09-05。本文比较两份评估，并给出下一轮建议范围；不是已实施回执，不改变既有 owner 裁定。

配套执行入口：[22-daily-use-convergence-IMPL-PROMPT-Astra.md](/Users/wangyixiao/WorkSpace/Octoooo/docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md)。当前产品决策源仍是 [docs/05](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md)。只有用户在新会话明确要求实施，才进入配套 prompt 的施工流程。

## 1. 谁的方案更好

**作为下一轮工程实施的底稿，Astra 更完整；作为推动真实使用的优先级提醒，Fable 更直接。推荐以 Astra 的正确性边界为底，采用 Fable 的日用导向，并收窄本轮范围。** 两份都不宜原样变成施工清单。

| 比较项 | Fable | Astra 原评估 | 本方案的取舍 |
| --- | --- | --- | --- |
| 项目价值 | 抓住统一读态、契约和真实使用不足；推进欲望强 | 把存储、可见、可消费、可处理拆开，价值判据更具体 | 用真实注意力闭环衡量投入，避免以协议字段或文档数量代替价值 |
| 正确性发现 | 找到了门禁误收 worktree、运行数据污染和环境阻塞 | 复现旧消息不可见、dnd 缺查询出口、配置迁移失败、回复部分提交与重复接收 | 先修会让用户找不到消息或误以为已发送的问题 |
| 最小实施 | 很多建议足够小；但来源头、Web 协商、CSP 并非一行即可安全完成 | 边界较严谨，但把容量、重试、状态、Agent 接入一起阅读，容易拉长首轮 | 明确本轮必做、条件触发和后续立项，避免全部变成上线前置 |
| 证据 | 有较广的测试运行与本机运行库观察；部分结论超出证据 | 有独立快照、正式入口探测、故障注入及独立文档复核；没有完整门禁与真机结果 | 保留各自的证据范围，不用 812 与 179 的测试数量判断谁验证得更好 |
| 风险 | “先 install”“唯一七天指标”偏急；共享 token 的 source 头不构成身份认证 | 首次闭环范围偏宽；遗漏了 Fable 的门禁发现与维护收尾 | 正确性修复 → 一条真实输入 → 两个读态端 → 真实使用反馈 |

Fable 的完整原文见 [Fable 评估](/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-09-05-project-assessment.fable.md)；Astra 的原始证据、12 项建议和独立复核回执见 [Astra 评估](/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-09-05-project-value-and-roadmap-Astra.md)。本方案没有把 Fable 的建议数量、措辞风格或自审次数作为质量评分依据。

## 2. 事实边界与本次新增核查

### 2.1 基线

两份原评估的代码基线均为 `7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`。本次 `git log` 返回当前 HEAD `8611aee6196f4593a7c583bdbe49321a4dc249ce`；其间两次提交收录、修订评估文档，产品代码没有变化。工作树原有 Astra 文档修改保留，本次只新增本方案和配套 prompt。

因此，旧报告中的代码复现仍有参考意义，但其运行库数量、并发任务状态和部署状态必须在实施时重新读取。旧评估不是新 candidate 的验收凭证。

### 2.2 本次实际观察

| 检查 | 本会话实际结果 | 能说明什么 |
| --- | --- | --- |
| `git status --short`、`git log`、基线间文件差异 | 当前 HEAD 如上；已有 dirty 项是 Astra 评估文档 | 不应在共享目录切分支、覆盖其他任务成果 |
| `launchctl print gui/<uid>/com.octoooo.gateway` | exit 113，当前用户域未加载该服务 | 不能推出“从未安装”“从未使用”，也不证明其他主机的状态 |
| `lsof -nP -iTCP:8787 -sTCP:LISTEN` | node，PID 7834，监听 `*:8787` | 该时刻默认端口有冲突；不是仓库默认端口设计错误 |
| `better-sqlite3` 以 `readonly:true` 只查聚合 | Activity 80、Event 468、Device 98、test-inbox 0；`s2gate-*` 96 台且未撤销；source 全为 `webhook` | Fable 的 60/348/73/71 是更早快照，不能拿来自动执行清理 |
| 同一只读聚合的设备协议 | 1.0.0 为 19 台，1.1.0 为 79 台 | 有 1.1 登记设备，不等于已有真实日用 Surface 消费者 |
| 配置与入口回读 | Vitest 未排除嵌套 worktree；ESLint 的全仓扫描也未显式排除该目录；`scripts/e2e.ts` 使用临时目录和端口 0 | 应检查正式门禁的发现范围；不能说所有测试都会污染真实库 |
| CLI 帮助与 workflow 模板 | `grok --help`、`codex exec --help`、`validate_handoff.py --print-contract` 可用 | 支持配套 prompt 的调用形态；本次没有启动 Grok 实施或 Codex 产品评审 |

本次未重跑产品测试、完整 gate、浏览器、固件或真机试验。Fable 的 812 项通过来自其文档自报；Astra 的 179 项通过和八组探测来自前一轮实际取证，本次不重新声明为新门禁通过。运行数据只读取聚合，没有读出正文、token 或真实会话内容，也没有清理数据。

### 2.3 需要修正的推论

- “生态没有现成实现”缺少系统市场研究。可以说这个组合对 owner 有明确使用价值，不能据此认定商业壁垒已经成立。
- 三份 schema 有助于互操作；完整接入还需要语义校验、认证、REST/WS 协商、呈现及运行约定，不是只拿三个 JSON 文件就完成。
- Web 按 1.0 协商是原合同允许的后置行为，不能倒推契约施工不合格。事属性仍可能影响服务端路由；“1.1 只有通知摘要有作用”过于绝对。
- [docs/11 §2](/Users/wangyixiao/WorkSpace/Octoooo/docs/11-existing-agent-terminals-plan.md:34) 明确是旧日期、旧 HEAD 的历史回读。采用 Fable A1 的“补当前状态注记”，保留历史事实；README 与 docs/05 的当前状态则需更新。
- `auth_class=strong` 已有 owner override 写入路径；默认消息又是 high，不能等待“第一条高敏消息”才考虑全文消费。也不能把 `presentation_cap=full` 理解为每次实际都收到 full。

## 3. 本轮目标与明确边界

本轮交付一个可以进入真实试用的闭环：**消息接收后有授权入口找回；默认高敏内容有受控详情；至少一个实际可安装的输入示例提供有意义的信号；Web 正确消费 1.1；回复有可核对的接收结果。**

软件完成与真实使用分别验收。软件 GREEN 不能替代部署、手表或原 Agent 实测；物理窗口暂未安排，也不应阻止已授权的软件修复交付。

不增加新 Agent 引擎、消息队列服务、ORM、路由插件系统、全套 token 管理平台、自动 presence、自动消息重投、移动原生应用或新的手表代码。保留 Q7 的 iOS/Android 同期方向、Q8 的手表优先与 Q9 对 E1 的前置约束。

### 阶段顺序

| 阶段 | 内容 | 出口 |
| --- | --- | --- |
| S0 | 并发基线确认、隔离施工、门禁发现范围、当前文档状态 | 正式门禁只覆盖本 candidate，既有决策未被改写 |
| S1 | 旧消息兼容可见性、实际 inventory 迁移、owner 主动收件箱与详情、隐私投影 | 旧消息、dnd、仅存储和失败投递可查，弱端不扩权 |
| S2 | Claude Code 有界通知示例、Web 1.1 正确协商 | 一个真实信号接入包、一个完整的 1.1 Web 消费端；部署前仍只在隔离环境验证 |
| S3 | 回复原子接收与幂等回执、三处 Web 草稿确认、有限 JSONL 对账优化 | 回发到 test-inbox 的结果可核对，响应丢失不迫使用户盲目重发 |
| S4 | 集成门禁、恢复证据、具体部署与清理清单、最终交付 | `SOFTWARE_READY`，明确列出尚待 owner 窗口的事项 |
| O1 | 用户另行确认的运行环境操作与物理验证 | 真实来源、两个读态 Surface、手表镜像证据分别记账 |

S0–S4 是配套 prompt 的拟授权软件范围。O1 的清理、安装、真实 hook 绑定和外部通知不是本轮文档生成时已获授权的动作。若后续只先试通知与已读，S2 后可准备接收试用包；S3 是开启可靠回发／Q8 轻输入前的门槛，不把它说成手表单纯镜像的前置。监督线仍按既定阶段串行推进，不同时启动另一条实施线。

## 4. S0：先得到可信基线和门禁

1. 新会话先核对当前分支、HEAD、dirty diff、已有 cutover 回执和是否仍有任务写运行库。只读确认，不发送消息给其他任务，不中断它们。
2. Grok 优先在独立 clone 的 `codex/` 分支施工；显式包含本方案、配套 prompt 和用户确认需要承接的未提交变化。不要依赖 clone 自动携带 dirty 文件，不复制真实 `.env`、数据库、运行日志或他人的 worktree。
3. Vitest 增加有边界的 worktree 排除，保留现有默认排除与浏览器入口语义；同时核查 ESLint 的发现范围。对只在 `tests/` 下测试的本仓，也可以采用根测试目录 include，但必须确认没有漏掉合法测试。不要为了绿色删测试或固定“应当恰好 812 项”。[Vitest 官方 exclude 说明](https://vitest.dev/config/exclude) 明确配置级 exclude 会覆盖默认值，CLI exclude 才是追加。
4. 用临时嵌套 worktree 哨兵验证其不会被正式命令发现，同时证明根目录测试仍被发现。哨兵只放在隔离 clone，验证后移除自己创建的临时文件。ESLint 的潜在误收必须以实际发现结果决定是否修改，不凭配置缺项宣称已复现 lint 失败。
5. 最小更新 README、docs/05 的当前版本／阶段状态；docs/11 只补当前注记。保留决策历史与未完成真机项，不改 `/health.version` 的既有含义，不顺便整理全部文档。

## 5. S1：可恢复、可查阅、可安全消费

### 5.1 旧路由兼容与配置一致性

旧路由中的通道目标与新路由的 `device:<id>` 不相等，当前 [同步／历史过滤](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1529) 会让迁移后的旧消息不可见。最小修复是在读取侧统一有效可见性判断，保留原事件：

- 首先要求当前 device 存在、未撤销且具有对应 scope；新 1.1 endpoint 决策继续按原规则处理。
- 旧记录用实际旧投递记录、历史批准记录及当时 target 绑定证明可见资格。不能仅因今天属于同一 target，就向所有后来加入的设备开放旧消息。
- 历史资格无法证明的项目保留给 owner 主动收件箱，不伪造旧授权、不改写 `routing.decided`。回归必须包含旧版本正式创建并已可见的正例，避免以“全拒绝”冒充修复。
- list、history、WS sync 和相关更新采用同一解释，不能只修一个 UI 查询。

迁移从实际 `providerInventoryPath`／已验证 registry 取 inventory，修复 [Store 中的 cwd 假设](/Users/wangyixiao/WorkSpace/Octoooo/src/store.ts:796)。保持 fail-closed。验证 repo cwd、自定义 cwd、自定义 inventory 和坏 inventory；备份／恢复应使用真正生效的 inventory。如果备份核查没有发现错误，只补回归证据，不强行重构。

### 5.2 一个 owner 主动收件箱，承接多个缺口

在现有 Web 内新增 owner 收件箱入口，复用现有 owner 解锁；不要再造应用。建议明确采用以下 HTTP 接口，实施时先检查路径冲突：

| 接口 | 合同 |
| --- | --- |
| `GET /v1/owner/activities` | 仅 owner token；`status=unread\|read\|dismissed\|all`，默认 unread；`limit` 默认 50、最大 100；按 `(created_at,id)` 降序游标分页；返回 `activities` 与 `next_cursor` |
| `GET /v1/owner/activities/:id` | 仅 owner token；显式查看该条完整内容和投递状态；不存在返回 404 |
| read／dismiss | 复用现有配对 device 的有 scope 接口；owner 查看权限不自动扩展 device 权限。无相应 scope 时可看但不可操作，并说明原因 |

此处路径为拟新增接口，不是当前已经存在的功能。owner 查询不按投递目标过滤，覆盖 dnd、无匹配设备、仅存储、投递失败、未生成路由记录和历史消息。它只读时不记录“设备已投递”，不重新路由，不触发通知；翻页不改变 Activity 状态。空结果、加载失败、更多记录和当前筛选范围必须可辨认。列表中的失败状态应能定位到具体条目，不用一个看不见明细的全局计数代替。

分页只保证静态数据集的完整遍历；并发新消息通过刷新获取，不承诺跨多个请求的数据库快照。列表可只显示摘要，完整正文在详情打开时获取，降低不必要的明文驻留。

owner 解锁是一次特权读取上下文，不把 Device 的 `auth_class` 改为 strong。鉴权走 Authorization 头，不把 secret 放 URL；数据响应 `Cache-Control: no-store`。owner 数据与普通 `state.activities` 分开保存；锁定／退出时清理特权 DOM 和内存，Service Worker 不缓存 API。已展示或被用户复制的数据不能承诺远程撤回。

**边界验收：** owner 能主动找回并通过有权限的 device 标 read／dismiss；原应接收状态更新的 Surface 收敛。未被路由的弱端不因 owner 打开详情而收到正文或整条高敏更新。owner token 无效时拒绝；device 撤销后其在线操作失效，独立 owner 凭证不因此自动失效，两类身份不要混写。

### 5.3 高敏标题与详情

high 消息在 weak Surface 和通知通道使用固定公开标题及正文摘要；需要摘要的提示也不能携带私密 action label。原始标题／正文保留在权威存储，仅通过既有明确授权的 full 投影或 owner 详情返回。low 消息保持现有合理呈现。

这是呈现策略调整，不是“当前 adapter 违反旧合同”的修复。更新当前合同说明和兼容 fixture，保留历史版本 schema。测试应检查最终出站对象、通知参数、DOM 和嵌套 event payload，避免只替换卡片文字而在另一层泄露内容。不要增加 LLM 脱敏、默认降成 low 或批量 strong。

## 6. S2：真实信号和 Web 1.1 消费

### 6.1 保留 source 的可信含义

暂不采纳 `X-Octo-Source-Id`。共享 source token 加 inventory allowlist 只能约束可选择的名字，不能证明具体 Agent 身份；[docs/19](/Users/wangyixiao/WorkSpace/Octoooo/docs/19-routing-presentation-dimensions-plan.md:509) 已规定 source 来自认证上下文。把相同自报信息从 body 移到 header，不满足这个约定。

本轮仍记录 `source.id=webhook`，UI 诚实显示为接入来源。hook 的固定公开文案可以提示“Claude Code 有更新”，但不能用于授权、按可信 Agent 分配能力或批准执行。不把尚未实测的 Claude/Codex inventory 行直接置为 allowlisted。

以后 T0/T1 证明真实 producer 后，再用受控网关配置将凭证绑定 Provider。若只需一个专用 producer，可以增加一个专用凭证映射；不先建注册平台。是否迁移已有共享凭证届时写入明确接入合同。

### 6.2 有限 hook 示例

在现有 `examples/claude-code/` 模式内扩展；本轮生成脚本、配置示例与安装／卸载说明，不写用户实际 settings。

| 信号 | 本轮处理 | 不能推导的状态 |
| --- | --- | --- |
| Notification `permission_prompt` | 固定标题“Claude Code 需要确认”，固定枚举原因 | Octoooo 不因此获得批准权限 |
| Notification `idle_prompt` | 可选启用，固定“Claude Code 等待输入”提示 | 不等于任务完成或故障 |
| Stop | 可选启用，固定“Claude Code 本轮响应结束”；主会话正常响应结束的观察 | 不等于所有后台任务完成、验收通过或源任务成功 |
| SessionEnd | 保留既有退出原因示例 | 不替代 Stop，不等于任务成功 |

默认建议先只绑定 permission_prompt；idle／Stop 按实际噪声选择，避免每轮结束都打断人。对未知 Notification 类型忽略并给脱敏本地诊断，不扩成无限事件 taxonomy。上游语义与字段以安装版本及 [Claude Code 官方 hooks 文档](https://code.claude.com/docs/en/hooks) 为准；官方能力存在仍需真实事件验证。

只读取本轮所需的事件名、通知枚举和必要的 Stop 控制布尔值；不转发 message、title、last_assistant_message、transcript、cwd、session id 或后台任务描述。复用 32 KiB 输入上限、URL 构造与脱敏工具；输入读取及网络请求都要有有界时间，网络请求上限 5 秒。通知失败写脱敏本地诊断，不输出 `decision:block`、不使用会阻止 Stop 的 exit 2，不让通知故障控制原 Agent。

不自动重试，不用 `correlation_id` 当幂等键，不宣称可靠恰好一次输入。HTTP 响应丢失时记录结果未知，owner 收件箱提供找回路径。这一限制是本轮明确接受的 observe 边界；可靠 source 重试须在来源稳定事件键与接收回执一起设计后再启用。

### 6.3 Web 协商完整实现

读取服务器 hello 的版本集合和既有 capability 闭集，选择实际共同支持的协议；1.1 pair/auth、已配对设备重新认证、服务端持久化结果、REST 历史查询保持一致。仅支持 1.0 的服务器继续合法只读／既有兼容交互，不因为协商失败而丢弃凭证或静默重配对。认证错误不以降版本绕过。

不新增 capability 名称；现有闭集为 `device_profile`、`presentation_tiers`。不接受客户端自报 strong。1.1 字段可用时显示来源和必要的高紧急度提示；1.0 时隐藏缺失字段，不显示假值。固件和 Mac 消费端继续保留当前兼容路径，不要求同步全部升版。

至少覆盖新配对、原 1.0 设备升级认证、断线重连、旧服务器、未知版本／capability、REST 与 WS 一致性。三个浏览器引擎实际跑过后才报告 Web 完整门禁通过。

## 7. S3：回复可靠接收与日志恢复

### 7.1 用有限的新入口保证提交身份

现有 `POST /v1/replies` 和 WS `reply.submit` 不承诺幂等；直接给旧服务器可能忽略的可选字段加上“可靠重试”文案不够。新增两个专用入口，既有入口保留兼容：

| 拟新增接口 | 行为 |
| --- | --- |
| `PUT /v1/reply-submissions/:submission_id` | device 认证且有 `reply:create`；submission_id 为客户端 UUID；body 仍为 text 与可选 activity_id；首次／相同请求重放均返回已持久化的同一 reply、event、destination，HTTP 202 |
| `GET /v1/reply-submissions/:submission_id` | 同一认证 device 查询该次接收回执；不存在 404，不能读取其他 device 的回执 |

唯一键是 `(device_id, submission_id)`；同键同规范化内容重放同一结果，同键不同 text／activity_id 返回 409。不同提交即使文本相同也不合并。认证及撤销检查先于回执查询，token 轮换不能绕过身份和 scope。

在一个 SQLite transaction 内提交 Reply、`reply.received` Event 和回执关联，复用现有 Store/EventJournal；预提交失败不留半条。JSONL 是可恢复导出，导出失败不能把已经持久化的回复说成未接收；保留可见诊断，重启补写同一 event_id。权威库提交成功与文件已导出是两个事实，回执不得混淆。

保持事件类型、payload 形状和 `side_effect_allowed=false`；回复只到 test-inbox，不调用工具、不注入原 Agent、不把 202 写成任务已执行。新 API 增加 HTTP 资源，不扩大当前 capability 闭集或篡改历史 schema。

旧 POST／WS 路径也复用原子持久化，避免留下孤立 Reply；没有稳定 submission_id 的旧请求仍不保证重试去重，文档明确其限制。新 Web 遇到旧服务器对此资源返回不支持时保留草稿并提示能力限制，不自动回退到会重复创建的入口。

### 7.2 三处输入统一确认行为

详情回复、独立回发、desk 快速输入统一调用上述入口。每次逻辑提交只生成一次 UUID，在结果未知时保留原 UUID 和文本；成功回执对应本次提交才清除相应草稿，不能被旧响应清空用户后来输入的新内容。

待提交／正在发送／结果未知／已接收／明确失败是 UI 状态，不新增产品状态机。断线后允许查询原回执；确认未接收后仍使用原 ID 重试。冲突、撤销、权限不足、旧服务器不支持时不得显示成功。不增加后台离线队列，草稿默认只留本页内存；关闭页面前的提示及限制写清，不把私密文本写入永久本地存储。

### 7.3 JSONL 的有限优化

[当前 EventJournal](/Users/wangyixiao/WorkSpace/Octoooo/src/events.ts:128) 每次写入都重新扫描文件，reconcile 又逐条调用，存在随历史增长的重复扫描。原 Astra 的小样本测量只能证明增长趋势，不能作为生产 SLA。

本轮限定为：一次对账读取已有 event_id 集合一次，单网关 writer 下复用去重结果；成功追加后才更新已写集合；失败、重启、截断尾行和文件替换的处理不得比原恢复保证更弱。不要只加一个永不失效的全局 Set，也不要引入 outbox 平台。若实现需要明确禁止运行中手工替换日志，在 runbook 写出停机恢复流程。

验收既看固定负载下扫描次数／增长趋势，也看回复故障后同一 event_id 可补写且不重复。计时样本不设随机器漂移的毫秒硬门槛。高频 source 接入前再依据实际数据决定 retention、分批扫描和调度；“journal 永不删”不是本轮保留策略。

## 8. S4 与 O1：软件交付和真实运行分开

S4 应把 owner 需要批准的动作准备成具体清单，而不是抛出“是否继续部署”：

1. **维护清单：** 重读 cutover 是否结束、当前数据库版本和聚合；列出经任务回执／创建记录确认的测试 device、Activity 的精确 ID、数量、拟 revoke／dismiss 动作。不能仅按 `s2gate-*` 前缀全部处理，不能删 SQLite 行或改 journal。清理走现有授权 API，保留审计。
2. **部署参数：** 目标主机、运行用户、代码版本、inventory、data/log 路径、host／port／URL／callback 的一致配置。端口冲突时不杀另一服务，不因一台机器占用而修改项目默认端口。复用 [runbook](/Users/wangyixiao/WorkSpace/Octoooo/docs/08-runbook.md)、`env:init`、`preflight` 和 `scripts/launchd.mjs`；保留原密钥，不直接覆盖 `.env`。
3. **备份与回退：** 先用隔离数据完成备份恢复和业务可见性验证；真实操作前准备救援副本、停机及回滚步骤。没有 commit 授权时交付 candidate，不自行制造 release commit。若后续授权 commit／install，需在干净的 post-commit release HEAD 重跑合同要求的完整门禁，再部署。
4. **实际输入绑定：** 给出合并后的 hook 配置差异与卸载差异，保留已有 hooks。将要发送到哪个网关、什么固定内容写清；审批只覆盖具体窗口和具体操作。

得到当前窗口授权后才进入 O1。若用户还没安排，交付状态写 `SOFTWARE_READY / OWNER_WINDOW_PENDING`；不得写“项目全部完成”“已日用”或把物理项涂绿。不能因等待物理窗口继续增加不必要的软件范围。

### 8.1 真实使用验收

首次验证采用一个真实 Claude Code permission_prompt／合适的 Stop 信号，至少两个实际配对且能提交权威 read 的 Surface（例如桌面 Web 与手机 Web）。两个浏览器测试 context 是软件证据，不能冒充两台真实设备。

至少一次真实 Activity 在一端标 read，另一端收到相同 Activity 的权威状态更新；dnd 期间保存后可主动找回；网关重启后仍可查；实际重复提醒与失败投递如实记录。故障、旧数据和极端 payload 场景继续在隔离环境用合成数据验证，不强迫真实日用制造故障。

Apple Watch 按 Q8 和 [docs/16](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md) 的既有清单先验证镜像，单列设备／OS／手机锁定状态及腕上结果。**receiver-only 镜像不能充当第二个权威读态端**；OS 清除通知也不是 Octoooo 的 read。轻输入先受 S3 约束，裁决按钮仍属后续 draft 合同。

建议观察一周，记录非测试 Activity 数、实际需要人工注意的次数、误打断／漏查、读态不一致、回到正确原会话的步骤及维护时间。没有真实工作的一天不补造事件。七天是采样窗口建议，不是唯一合格指标，不是自动启动原生开发的日期门槛，也不代替 docs/11 的 T0/T1 出口。

### 8.2 之后再投入什么

优先验证一条用户指定的原 Agent 会话路径，按 T0 的产品／宿主／模式／版本／原会话身份和能力档位留证。hook 收到通知仅证明一段 observe 输入，不等于七格接入矩阵通过，更不授权 T1–T3。

T0 通过再进入 T1 只读投影；投影有实际价值且原进入条件满足后按 Q7 开启 iOS 与 Android 同期终端。Q9 未决前不实施 E1；v1.5b／T3 的请求绑定、nonce、过期、同组互斥和强确认单独立项。

## 9. Fable 全部建议的处置表

以下覆盖原文 A1–A6、B1–B12、C1–C4、D1–D4 共 26 项；“后置”不是遗漏，也不表示已修复。

| Fable 项 | 判断 | 新方案中的位置与修正 |
| --- | --- | --- |
| A1 文档漂移 | 采纳 | S0；当前状态更新，历史回读加注记，符合其最小动作本意 |
| A2 Vitest 误收 worktree | 采纳并补全 | S0；核查 ESLint，保留合法测试及默认排除，不固定测试数量 |
| A3 真实库测试污染 | 采纳但限制执行 | S4 准备精确清单，O1 确认后清理；不按前缀自动撤销所有设备 |
| A4 评审投入与日用错配 | 采纳方向，拒绝降预算 | 不采用表中“纯文档／契约降为一轮”的建议；它与自审中的“不降标准”也不一致。保留现有 3/3 预算，用有限范围减少无效评审 |
| A5 docs/05 减法 | 可做的小维护 | 状态同步时仅清楚过期项；不拆 canonical，不整轮归档重排 |
| A6 review 索引 | 后置 P3 | 查找成本成为实际障碍再做，不阻塞日用 |
| B1 source 头 | 不按原方案实施 | S2 保留真实 webhook 身份；共享凭证不能认证客户端选择的来源，T0/T1 再绑定 producer 凭证 |
| B2 Notification／Stop | 采纳并限定语义 | S2；不把 Stop 当成功，不读原始文本，不阻止 Agent；Codex 通知能力仍按版本实测后另接 |
| B3 Web 1.1 | 采纳并补全 | S2；不能只加 pair/auth 字段，必须覆盖 hello、持久化、REST、重连与兼容 |
| B4 路由暂不抽象 | 采纳 | 不建插件架构；Watch 镜像、Tab5 复用 Web target 不必新建 target；真正新增时核查所有合同引用，不能把“三处”当完备清单 |
| B5 分页／retention 后置 | 部分采纳 | owner 新查询本轮有界；旧 Surface 全量同步专项按容量触发，不机械等 30 天；不承诺 journal 永久保留 |
| B6 失败投递可见 | 采纳并合并 | S1 owner 收件箱显示具体失败，解决原目标过滤导致看不到的问题；本轮不保证 durable 重投 |
| B7 回调 HMAC 后续收紧 | 采纳 | 保留 v1.5b 门槛；当前 ack 虽不执行工具，仍会写入持久态，勿表述成完全没有状态影响 |
| B8 pairing 限速 | 后置条件项 | E1／扩大网络暴露前处理；仅每连接限额可被重连绕过，不作为完整滥用防护，需结合去重和总量限制 |
| B9 Tab5 身份／容量 | 采纳身份解释，修正推论 | Provider 盘点与配对 Device 分开；full 是上限，实际可能 summary。降低 presentation 不能修复 16 条行数上限 |
| B10 Store 封装 | 后置 P2 | 未证明特定不变量被绕过；仅为直接承担本轮事务或配置修复所需的封装而改，不因碰 gateway 就搬 SQL |
| B11 health 版本 | 后置 P3 | 先确定已有 version 语义与消费者；必要时兼容新增 build/protocol 字段，不能当作“零风险顺手改” |
| B12 CSP 收窄 | 目标合理，原技术前提错误 | `'self'` 不能保证所有浏览器 WebSocket；日后按可信部署 origin 精确配置并验证 HTTP/WS、HTTPS/WSS 与三引擎，不直接替换 |
| C1 常驻 install | 采纳日用目标，修正排序 | 先必要正确性与软件门禁；S4 准备，O1 授权执行。当前未加载服务不证明从未使用 |
| C2 端口冲突 | 采纳环境处理 | S4/O1；具体环境选空闲端口，保留其他服务；现有 preflight 已能安全失败 |
| C3 自动备份 | 条件后置 | 在开始积累不可替代数据前落实备份责任与频率；恢复演练先于自动化，不因有模板就宣称备份可用 |
| C4 日志轮转 | 后置 P3 | 看实际增长与保留要求再做，不预设一种 OS 轮转工具适合全部部署 |
| D1 T1 先于双端原生 | 采纳依赖，拒绝任意天数硬门槛 | 原 T1 出口与用户价值证据决定 T2；不擅自增加 14 天硬门槛或取消 Q7 同期方向 |
| D2 E1 后置 | 采纳 | Q9 保留；E0 足够首轮，不自动批准或扩 scope |
| D3 手表先实测 | 采纳并修正计数 | Q8 优先，独立物理证据；不承诺半小时，也不以镜像冒充第二个权威读态端 |
| D4 strong 槽暂不开 | 部分采纳 | 不开放执行或自动 strong；S1 提供特权只读详情，承认已有 owner override，不能等“首条 high”才处理 |

CSP 依据：[MDN connect-src 文档](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src)；这是跨浏览器兼容提醒，不是已经复现本仓存在 CSP 漏洞的报告。

## 10. 范围覆盖与条件后置

| Astra 项 | 本轮处理 | 保留的边界／触发条件 |
| --- | --- | --- |
| A01 旧可见性 | S1 必做 | 以真实旧版本正式路径生成回归 |
| A02 dnd 查询 | S1 必做 | 主动查询，不补发通知 |
| A03 全文与标题 | S1 必做 | 只读 owner 上下文与普通 Device 分开 |
| A04 实际 inventory | S1 必做 | 恢复回归，未证实的备份问题先核查 |
| A05 source 幂等 | 本轮限制为不重试、结果未知如实表达 | source 有稳定事件键、要启用重试或进入 T1 时补接收回执及中间态恢复；不把 correlation_id 唯一化 |
| A06 回复可靠性 | S3 必做 | 同一提交去重，不扩到 Agent 执行 |
| A07 全量同步容量 | 新 owner 查询有界；旧协议专项后置 | Tab5 参与正式试用前必须验证第 17 条、最大合法正文与 32 KiB 帧边界，不能等“感觉慢” |
| A08 JSONL／保留 | S3 仅做有限去重与恢复优化 | retention、轮转、定时备份按数据价值与增长触发 |
| A09 重连打断／状态 | O1 记录，后续按结果修 | Mac 或其他通知端一旦进入日用，先验证重连不把存量全当新通知；未验证端不计入可靠提醒承诺。自动 presence 后置 |
| A10 原 Agent 接入 | 后续 T0 独立立项 | 具体原会话与实际能力证明，hook 不代替矩阵 |
| A11 Watch／双端 | O1 按 Q8；T2 按 Q7 | 镜像、轻输入、权威读态分别验收 |
| A12 当前文档 | S0 与各阶段回执 | 保留唯一决策源，不覆盖其他任务状态 |

本任务实施期只创建一份 `Deferred P2 ledger`。上表是范围和触发条件，不能另外复制成多个处置账本。可访问性细节、运行概况、日志轮转、retention、索引和纯封装等若未构成当前验收失败，进入该唯一 ledger；最终只做一次 P2 sweep。触发项需要新的正式范围时，再获对应授权，不因首次日用完成而全部自动开工。

## 11. 如何调度和验收

配套 prompt 将新会话定位为 supervisor：由 Grok CLI 按当前冻结 policy 的实施角色施工；Codex CLI 按 review 角色做全新零上下文只读评估。**“由我调度、由我组织 review”不等于 supervisor 自己修改代码后自判 GREEN。**

当前配置为实施 `grok-4.6 / xhigh`、评审 `gpt-5.6-sol / max`；活动 cycle 读 frozen policy，新 cycle 才读 live policy。每个 candidate 一名 reviewer，同时最多一个语义 child；保留 3 次修复、3 次复审及同根因／策略重置限制。首次范围内 RED 自动修复，后续由合法 manifest、进展和预算决定，不把第二次 RED 固定变成询问用户。

各阶段先有可判定合同、focused 验证、独立语义评审，再运行合同内完整门禁。最终门禁来自现有 package scripts；Web 改动覆盖三引擎，不能把只跑 Chromium 的 `pnpm gate` 当成三引擎通过。没有固件改动，不为了这份软件方案强制构建或刷写固件；Tab5 物理项明确保持未验证。

产品证据必须绑定本次 HEAD、完整 dirty fingerprint、stage、cycle、ordinal。历史报告、Grok 的完成叙述和未来 prompt 中的验收目标都不是证据。语义 GREEN 后才消费完整门禁结果；失败按现有有界恢复规则处理，不通过删测、降档或修改验收目标获得绿色。

## 12. 文档核对与外部依据

本次逐项覆盖 Fable 26 项及 Astra 12 项，并针对范围、来源认证、默认高敏、旧版本兼容、回复故障窗口、物理证据和既有 Q7–Q9 做了交叉核对。对无法由现有证据证明的“从未使用”“唯一市场实现”“零风险半小时”“全库没有 producer”均改为有边界的判断。

这属于作者的方案复核，不是新一轮独立产品实施评审，不给未来代码预授 GREEN，也不声称已经排除所有潜在缺陷。新会话在派发前仍须按当时有效 policy 再校验。

本次交付前实际执行 `python3 /Users/wangyixiao/.octoworkflow/validate_handoff.py docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md`，返回 `status: valid`，`contract_errors`、`risk_violations`、`unapproved_violations` 均为空。额外文件核查确认 26 个 Fable 编号、12 个 Astra 编号均有处置，29 个阶段验收 ID 无重复，两份新文档的本地链接存在、代码围栏闭合，新增文件 whitespace 检查通过。原 Astra 评估文件 SHA-256 仍为 `70732e321f8b2818ffbc21e82fc772e7dff3c8d01ecc56457bafb5393bc850a4`，没有在本轮覆盖旧文档。

外部资料均于本次通过浏览工具打开核对：

- [Claude Code hooks reference](https://code.claude.com/docs/en/hooks)：用于 Notification／Stop 含义、输入和控制输出边界；实际可用性仍取决于安装版本及实测。
- [Vitest exclude](https://vitest.dev/config/exclude)：用于配置默认排除和 CLI 追加行为。
- [MDN Content-Security-Policy connect-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src)：明确提示 `'self'` 的 WebSocket 跨浏览器兼容差异。
