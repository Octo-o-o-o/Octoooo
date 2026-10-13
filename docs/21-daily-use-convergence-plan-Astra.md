# Octoooo 日用闭环与轻量手表入口方案 · Astra

> 2026-09-13 状态索引：本文件保留 r3 历史方案/交接。W0 已于 `0f3dace` 提交，CORE 修复已并入本次 main 候选；后续 r6 实施见 [当前文档入口](README.md)。旧“未实施”或默认入口不作为重复施工依据；真实设备与来源验收仍须分别证明。


日期：2026-09-05。本文比较两份评估，并给出下一轮建议范围；不是已实施回执，不改变既有 owner 裁定。

修订：r3（同日，加入用户提出的轻量手表入口，并核对 Aindle）。**建议增加独立的 Watch Lite 入口：先看限额与任务状态，再按原 Agent 能力开放处理。新任务默认只做 W0 只读原型验证，不再要求先做完整消息闭环或双移动端。** 核心修复仍保留为 CORE：S0→S1→S2→S4，S3 后置；两条入口不默认串行全部执行。具体产品、连接、推广和成本判断见 §13。

r3 核查时 Octoooo HEAD 为 `3befa9ec11966d3a16da8deac74df772e2d89ae7`，已有 dirty 项是本方案和 prompt 的 r2 修改。Aindle HEAD 为 `d86597620fba63e13459e76923cc11bbd76796a5`，另有其他任务的未提交变化；本文引用实际工作树源码，不把 HEAD 当成全部文件的身份。本次只修订 docs/21、22，不修改 Aindle。已按 r1/r2 启动的 cycle 保持原 frozen acceptance 与预算，不能用新入口删除旧 RED 或补充重试次数。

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

两份原评估的代码基线均为 `7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`。r1 写作时 `git log` 返回 HEAD `8611aee6196f4593a7c583bdbe49321a4dc249ce`；其间两次提交收录、修订评估文档，产品代码没有变化。r1 保留原有 Astra 文档修改，只新增本方案和配套 prompt。下面 §2.2 是 r1 的观察记录；r2 没有重查运行库或部署状态，不能把旧聚合当成执行时的当前值。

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

**入口选择：** 新会话明确执行 r3 prompt 时，默认 W0（§13.8）的隔离只读手表原型；用户明确选择 CORE 时，才执行下列 S0/S1/S2/S4。已授权在途 CORE 继续原范围，不因文档更新自动切换。本文 §4–11 的“本轮”均指 CORE，不能拿其中全部功能作为 W0 的前置。

CORE 交付一个可以进入真实试用的闭环：**消息接收后有授权入口找回；默认高敏内容有受控详情；一个 permission_prompt 输入示例；Web 正确消费 1.1 并同步读态。** 回复只修复既有持久化的原子性，不交付“可安全重试的回发”或原 Agent 控制能力。

软件完成与真实使用分别验收。软件 GREEN 不能替代部署、手表或原 Agent 实测；物理窗口暂未安排，也不应阻止已授权的软件修复交付。

CORE 不增加新 Agent 引擎、消息队列服务、ORM、路由插件系统、全套 token 管理平台、自动 presence、自动消息重投、移动原生应用或新的手表代码。W0 单独允许隔离的原生只读演示代码，既不执行 Agent，也不连接真实账号。Q7 完整 iOS/Android 终端方向、Q9 对 E1 的前置约束保持；Q8 的“零手表代码”是已有镜像阶段边界，§13 提出新增实验阶段，不篡改旧阶段的验收或宣布新阶段已经授权实施。

### 阶段顺序

| 阶段 | 内容 | 出口 |
| --- | --- | --- |
| S0 | 并发基线确认、隔离施工、门禁发现范围、当前文档状态 | 正式门禁只覆盖本 candidate，既有决策未被改写 |
| S1 | 旧消息兼容可见性、实际 inventory 迁移、主动查阅与隐私投影；既有 Reply/Event 原子写入 | 消息可查、弱端不扩权；回复不留孤立存储记录 |
| S2 | 只新增 permission_prompt 示例、Web 1.1 正确协商 | 一条信号、两个 Web 读态端的试用准备；不改版前端 |
| S3（后置） | 完整回复回执、三处草稿确认；日志性能专项另按测量触发 | 不在本轮授权；真实回发需求及长期数据约定明确后再立项 |
| S4 | 集成门禁、恢复证据、部署清单、运行责任和停用办法 | `SOFTWARE_READY`；物理及用户价值仍待验证 |
| O1 | 用户另行确认的运行操作、小规模试用和收益判断 | 真实来源、两个读态 Surface、手表镜像分开记账；决定是否继续投入 |

配套 prompt 的 CORE 入口只预接受 S0、S1、S2、S4，保留原编号便于对账；默认 W0 入口与 CORE 二选一，不自动启动 S3。O1 的清理、安装、真实 hook 绑定和外部通知仍需具体窗口授权。Q8 镜像仍优先，既有轻输入实验不改成“已可靠交付”；若 owner 选择立即日用轻输入，应在软件实施前明确纳入后置回发合同及实际调用端，不只补 Web 就宣布 Watch 同样可靠。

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

在现有收件箱中增加“本设备／全部（需 owner 解锁）”范围切换，复用同一列表与详情；不增加第三套导航、工作台或需单独清理的收件箱。底层 owner 数据与普通 device 数据仍隔离。只在用户主动选择“全部”或特权详情时解锁，不要求普通已读操作输入 owner token。采用以下两个 HTTP 接口，实施时先检查路径冲突：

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

### 5.4 既有回复仅修持久化正确性

[当前 recordReply](/Users/wangyixiao/WorkSpace/Octoooo/src/activity-service.ts:249) 先存 Reply 再写 Event。将 Reply 与 `reply.received` Event 在同一 SQLite transaction 中提交，保持现有 POST／WS 入口、返回形状及 test-inbox 目的地，不新增回执表、API 或客户端提交 ID。

预提交失败不残留半条；提交后 JSONL 导出失败不得把已提交事实当成未接收，保留脱敏诊断并通过既有恢复路径补写同一 event_id。只在确认 SQLite 已提交的分支处理导出异常，不吞掉数据库错误。现有成功响应只表示本地 test-inbox 已接收，不表示工具执行。

这不能解决响应丢失后重发去重或 Web 发送后过早清空草稿；两项仍明确未解决，原评估 A06 只能记“部分处理”。首轮价值验收不依赖回复，不启用自动重试。CLI／Web／手表的可靠回发统一留到 §7，避免只修服务端就宣称端到端可靠。

## 6. S2：真实信号和 Web 1.1 消费

### 6.1 保留 source 的可信含义

暂不采纳 `X-Octo-Source-Id`。共享 source token 加 inventory allowlist 只能约束可选择的名字，不能证明具体 Agent 身份；[docs/19](/Users/wangyixiao/WorkSpace/Octoooo/docs/19-routing-presentation-dimensions-plan.md:509) 已规定 source 来自认证上下文。把相同自报信息从 body 移到 header，不满足这个约定。

本轮仍记录 `source.id=webhook`，UI 诚实显示为接入来源。hook 的固定公开文案可以提示“Claude Code 有更新”，但不能用于授权、按可信 Agent 分配能力或批准执行。不把尚未实测的 Claude/Codex inventory 行直接置为 allowlisted。

以后 T0/T1 证明真实 producer 后，再用受控网关配置将凭证绑定 Provider。若只需一个专用 producer，可以增加一个专用凭证映射；不先建注册平台。是否迁移已有共享凭证届时写入明确接入合同。

### 6.2 只新增一种需要人处理的信号

在现有 `examples/claude-code/` 模式内扩展；本轮生成脚本、配置示例与安装／卸载说明，不写用户实际 settings。

| 信号 | 本轮处理 | 不能推导的状态 |
| --- | --- | --- |
| Notification `permission_prompt` | 固定标题“Claude Code 需要确认”，固定枚举原因 | Octoooo 不因此获得批准权限 |
| Notification `idle_prompt` | 本轮不新增或绑定，按真实漏提醒需求后置 | 不等于任务完成或故障 |
| Stop | 本轮不新增或绑定，按实际需求后置 | 不等于所有后台任务完成、验收通过或源任务成功 |
| SessionEnd | 保留既有退出原因示例，不自动绑定进首轮试用 | 不替代 Stop，不等于任务成功 |

首轮只绑定 permission_prompt，不先实现一批默认关闭的事件。其余 Notification 类型忽略，不把正常忽略刷成用户告警。上游语义与字段以安装版本及 [Claude Code 官方 hooks 文档](https://code.claude.com/docs/en/hooks) 为准；官方能力存在仍需真实事件验证。

只读取事件名和通知枚举，不转发 message、title、last_assistant_message、transcript、cwd、session id 或后台任务描述。复用 32 KiB 输入上限、URL 构造与脱敏工具；输入读取及网络请求都要有有界时间，网络请求上限 5 秒。通知失败只写脱敏诊断，不输出 Agent 决策控制或会唤醒 Agent 的结果。

安装说明明确同步／异步执行形态和等待上限。已验证安装版本支持时优先用官方 command hook 的 `async:true`；它不等待传输完成，但不提供可靠投递，进程退出或会话结束仍可能丢掉未完成发送。未证实支持时给出有界同步形态及等待成本，不静默假设支持，不增加后台队列或脱离生命周期的常驻进程。[官方 async hooks 说明](https://code.claude.com/docs/en/hooks#run-hooks-in-the-background)

不自动重试，不用 `correlation_id` 当幂等键，不宣称可靠恰好一次输入。HTTP 响应丢失时记录结果未知，owner 收件箱提供找回路径。这一限制是本轮明确接受的 observe 边界；可靠 source 重试须在来源稳定事件键与接收回执一起设计后再启用。

### 6.3 Web 协商完整实现

读取服务器 hello 的版本集合和既有 capability 闭集，选择实际共同支持的协议；1.1 pair/auth、已配对设备重新认证、服务端持久化结果、REST 历史查询保持一致。仅支持 1.0 的服务器继续合法只读／既有兼容交互，不因为协商失败而丢弃凭证或静默重配对。认证错误不以降版本绕过。

不新增 capability 名称；现有闭集为 `device_profile`、`presentation_tiers`。不接受客户端自报 strong。让既有来源展示能消费实际 1.1 数据；1.0 时隐藏缺失字段，不显示假值。本轮不另做徽标体系、来源筛选、统计 widget 或布局改版。固件和 Mac 消费端继续保留当前兼容路径，不要求同步全部升版。

至少覆盖新配对、原 1.0 设备升级认证、断线重连、旧服务器、未知版本／capability、REST 与 WS 一致性。三个浏览器引擎实际跑过后才报告 Web 完整门禁通过。

## 7. S3 后置：只有实际使用需要时再承担成本

### 7.1 可靠回发的进入条件

只有 owner 明确选择日常速记／回发，或已授权的原 Agent 输入链确实需要接收回执时，才立项 S3。先确定真正的调用端是 Web、CLI 还是手表 Shortcut，再定接口；不因已有 test-inbox 就默认投入全部可靠回发。

届时必须一起定义：稳定的逻辑提交 ID、认证主体内去重、同键不同内容冲突、Reply/Event/回执原子提交、结果未知查询、草稿匹配确认、旧服务器不支持时的行为及实际调用端迁移。只改新 Web，旧手表 Shortcut 仍走非幂等 POST，不能称为 Q8 轻输入已可靠。目的地仍为 test-inbox；注入原 Agent 或执行工具需要原有 T3 强确认合同。

r1 的两个 reply-submissions 接口保留为历史候选，本轮不新增它们、回执表或提交 ID。不能仅给旧入口加可能被忽略的可选字段就承诺安全重试；也不在新的后置合同形成前锁死 API 形态。

### 7.2 立项时补全长期数据约定

明确回执保留多久、去重保证覆盖多久、过期 ID 如何响应、清理后重试是否可能再次创建，以及 token 轮换／设备撤销的行为。窗口与过期行为必须互相一致，不能一面清回执，一面仍承诺永久去重。数据量上限、备份／恢复与清理责任一并验收，不以默认永久存储回避设计。

### 7.3 JSONL 性能优化单独按证据触发

[当前 EventJournal](/Users/wangyixiao/WorkSpace/Octoooo/src/events.ts:128) 的重复扫描仍是已知增长问题。本轮保留恢复正确性验证，不新增跨写入缓存、缓存失效规则或轮转机制。若实际恢复验证失败，修复范围内的正确性问题；单纯性能优化等实际试用出现可归因卡顿，或下一阶段预期数据量验证超出该阶段预先约定的恢复预算时再立项，不按任意“30 天”计时。

届时优先一次对账只读一遍已有 ID，证明收益后再考虑缓存。不要用整套缓存替代一次遍历优化；不能以小样本计时承诺 SLA，也不能因为后置就承诺日志永远不用清理。

## 8. S4 与 O1：软件交付和真实运行分开

S4 应把 owner 需要批准的动作准备成具体清单，而不是抛出“是否继续部署”：

1. **维护清单：** 重读 cutover 是否结束、当前数据库版本和聚合；列出经任务回执／创建记录确认的测试 device、Activity 的精确 ID、数量、拟 revoke／dismiss 动作。不能仅按 `s2gate-*` 前缀全部处理，不能删 SQLite 行或改 journal。清理走现有授权 API，保留审计。
2. **部署参数：** 目标主机、运行用户、代码版本、inventory、data/log 路径、host／port／URL／callback 的一致配置。端口冲突时不杀另一服务，不因一台机器占用而修改项目默认端口。复用 [runbook](/Users/wangyixiao/WorkSpace/Octoooo/docs/08-runbook.md)、`env:init`、`preflight` 和 `scripts/launchd.mjs`；保留原密钥，不直接覆盖 `.env`。
3. **备份与回退：** 先用隔离数据完成备份恢复和业务可见性验证；真实操作前准备救援副本、停机及回滚步骤。没有 commit 授权时交付 candidate，不自行制造 release commit。若后续授权 commit／install，需在干净的 post-commit release HEAD 重跑合同要求的完整门禁，再部署。
4. **实际输入绑定：** 给出合并后的 hook 配置差异与卸载差异，保留已有 hooks。将要发送到哪个网关、什么固定内容写清；审批只覆盖具体窗口和具体操作。
5. **运行责任与退出：** 在同一清单内记录唯一试用主机、一个来源、两个 Web 端、一个选定通知通道及其成本归属；写明现有备份命令、备份位置、检查节奏和维护负责人。安装变更前及试用结束各备份一次是短试用的起始安排；开始保存不可替代数据前还需按可接受损失明确周期，不把新增定时服务当作试用前置。记录 DB／JSONL／备份大小的起止值，不自动删除历史。
6. **停用步骤：** 先移除本次新增 hook 绑定，再按现有 launchd stop/uninstall 路径停用本服务；核对不影响其他 hooks／服务。清单写明哪些数据和备份保留、怎样恢复原通知流程；数据删除需单独确认。用既有状态／健康检查和 Web 断线提示诊断，不新增监控平台。软件能停、数据能留、原工作方式能继续，才是低成本试用。

得到当前窗口授权后才进入 O1。若用户还没安排，交付状态写 `SOFTWARE_READY / OWNER_WINDOW_PENDING`；不得写“项目全部完成”“已日用”或把物理项涂绿。不能因等待物理窗口继续增加不必要的软件范围。

### 8.1 真实使用验收

首次验证采用一个真实 Claude Code permission_prompt 信号，至少两个实际配对且能提交权威 read 的 Surface（桌面 Web 与手机 Web）。两个浏览器测试 context 是软件证据，不能冒充两台真实设备。只选一条实际来源路径；通知尚未证明可靠时保留原 Agent 的兜底提示，同时记录新增的重复提醒成本，不把 Octoooo 直接替换为唯一提醒渠道。

至少一次真实 Activity 在一端标 read，另一端收到相同 Activity 的权威状态更新；dnd 期间保存后可主动找回；网关重启后仍可查；实际重复提醒与失败投递如实记录。故障、旧数据和极端 payload 场景继续在隔离环境用合成数据验证，不强迫真实日用制造故障。

Apple Watch 按 Q8 和 [docs/16](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md) 的既有清单优先验证镜像，单列设备／OS／手机锁定状态及腕上结果。**receiver-only 镜像不能充当第二个权威读态端**；OS 清除通知也不是 Octoooo 的 read。日用可靠轻输入需要 §7 的实际调用端闭环，不能拿本轮 Reply/Event 原子写入替代；裁决按钮仍属后续 draft 合同。

建议观察一周，使用同一份简短记录：非测试 Activity 数、减少了什么反复检查／漏处理、新增提醒次数、解锁及找到原会话的步骤、维护时间，以及数据增长。没有真实工作的一天不补造事件；这不是七天硬门禁，不做新遥测系统。

**新增的使用价值出口：** 至少有一项真实收益实例，并由 owner 判断解锁、跳转、重复收件与维护负担可接受，且愿意继续使用，才建议扩大范围。若仅复制通知、反而增加操作，保留已完成的正确性修复，暂停功能扩围；先诊断原会话定位或通知选择问题。没有足够使用样本就写“价值未验证”，不自动认定产品无价值，也不靠追加功能替代验证。

原 hook 不携带会话 ID，首次体验不保证直接回到正确原会话。实际试用要记录这一步；若它是主要成本，在满足 docs/11 原进入条件并得到授权后，优先用已有探测工具验证一条具名原会话的 observe／official-handoff 路径，再投入回发或原生客户端。不能通过擅自读取 transcript 或新建会话来伪造连续性。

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
| B2 Notification／Stop | 部分采纳 | S2 只新增 permission_prompt；idle／Stop 按需求后置，不新增默认关闭的适配代码；Codex 通知另按版本实测 |
| B3 Web 1.1 | 采纳协议，减少界面范围 | S2 覆盖 hello、持久化、REST、重连与兼容；复用既有展示，不新增徽标／筛选／widget |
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
| A06 回复可靠性 | S1 只修 Reply/Event 原子性，其余后置 S3 | 不报 A06 完成；可靠重试、草稿确认及真实调用端一起立项 |
| A07 全量同步容量 | 新 owner 查询有界；旧协议专项后置 | Tab5 参与正式试用前必须验证第 17 条、最大合法正文与 32 KiB 帧边界，不能等“感觉慢” |
| A08 JSONL／保留 | 本轮验证恢复正确性；性能优化后置 | 对账扫描／缓存按实测触发，保留及备份责任在运行清单写清，不新增常驻组件 |
| A09 重连打断／状态 | O1 记录，后续按结果修 | Mac 或其他通知端一旦进入日用，先验证重连不把存量全当新通知；未验证端不计入可靠提醒承诺。自动 presence 后置 |
| A10 原 Agent 接入 | CORE 后续 T0；Watch Lite 按 §13 的单来源验证 | 具体原会话与实际能力证明，Aindle 日志观察不代替原请求控制 |
| A11 Watch／双端 | CORE 的 O1 按原 Q8；新增 W0–W3 见 §13 | 轻量只读入口可提前；镜像、原生展示、权威读态和真实审批分别验收，完整双端仍按 Q7 |
| A12 当前文档 | S0 与各阶段回执 | 保留唯一决策源，不覆盖其他任务状态 |

本任务实施期只创建一份 `Deferred P2 ledger`。上表是范围和触发条件，不能另外复制成多个处置账本。可访问性细节、运行概况、日志轮转、retention、索引和纯封装等若未构成当前验收失败，进入该唯一 ledger；最终只做一次 P2 sweep。触发项需要新的正式范围时，再获对应授权，不因首次日用完成而全部自动开工。

## 11. 如何调度和验收

配套 prompt 将新会话定位为 supervisor：由 Grok CLI 按当前冻结 policy 的实施角色施工；Codex CLI 按 review 角色做全新零上下文只读评估。**“由我调度、由我组织 review”不等于 supervisor 自己修改代码后自判 GREEN。**

当前配置为实施 `grok-4.6 / xhigh`、评审 `gpt-5.6-sol / max`；活动 cycle 读 frozen policy，新 cycle 才读 live policy。每个 candidate 一名 reviewer，同时最多一个语义 child；保留 3 次修复、3 次复审及同根因／策略重置限制。首次范围内 RED 自动修复，后续由合法 manifest、进展和预算决定，不把第二次 RED 固定变成询问用户。

各阶段先有可判定合同、focused 验证、独立语义评审；所选入口最终 candidate 再运行一次合同内完整门禁，相关改动后才重跑。CORE 最终门禁来自现有 package scripts；W0 使用配套 prompt 定义的原生构建、投影和 UI 门禁，不能用 Node 测试替代 watchOS 验证。Web 改动覆盖三引擎，不能把只跑 Chromium 的 `pnpm gate` 当成三引擎通过。没有固件改动，不为了这份软件方案强制构建或刷写固件；Tab5 物理项明确保持未验证。

产品证据必须绑定本次 HEAD、完整 dirty fingerprint、stage、cycle、ordinal。历史报告、Grok 的完成叙述和未来 prompt 中的验收目标都不是证据。语义 GREEN 后才消费完整门禁结果；失败按现有有界恢复规则处理，不通过删测、降档或修改验收目标获得绿色。

## 12. 文档核对与外部依据

本次逐项覆盖 Fable 26 项及 Astra 12 项，并针对范围、来源认证、默认高敏、旧版本兼容、回复故障窗口、物理证据和既有 Q7–Q9 做了交叉核对。对无法由现有证据证明的“从未使用”“唯一市场实现”“零风险半小时”“全库没有 producer”均改为有边界的判断。r2 进一步减少可靠回发、通知类型、UI 和日志优化的首轮范围，并补充运行责任、停用路径、原会话定位成本与继续投入条件。

这属于作者的方案复核，不是新一轮独立产品实施评审，不给未来代码预授 GREEN，也不声称已经排除所有潜在缺陷。新会话在派发前仍须按当时有效 policy 再校验。

r1 交付前实际执行 `python3 /Users/wangyixiao/.octoworkflow/validate_handoff.py docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md`，返回 `status: valid`，`contract_errors`、`risk_violations`、`unapproved_violations` 均为空。当时 29 个阶段验收 ID、链接、围栏及 whitespace 检查通过。该记录只对应 r1；r2 需要重新校验，不能沿用旧结果。原 Astra 评估文件没有纳入 r2 修改范围。

r2 本次重新运行同一 validator，返回 `status: valid`，三类错误数组仍为空；`git diff --check` exit 0。文件检查确认当前有 25 个唯一验收 ID，活动阶段仅 S0、S1、S2、S4，Fable 26 项与 Astra 12 项映射仍完整；本地链接／围栏检查通过，workflow-v2 与 roles 块和修订前逐字相同。没有启动产品实施或运行产品测试，以上不是代码验收结果。

外部资料均于本次通过浏览工具打开核对：

- [Claude Code hooks reference](https://code.claude.com/docs/en/hooks)：用于 Notification／Stop 含义、输入和控制输出边界；实际可用性仍取决于安装版本及实测。
- [Vitest exclude](https://vitest.dev/config/exclude)：用于配置默认排除和 CLI 追加行为。
- [MDN Content-Security-Policy connect-src](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src)：明确提示 `'self'` 的 WebSocket 跨浏览器兼容差异。


## 13. 新增入口：Watch Lite，而不是先安装整套 Octoooo

### 13.1 缺口存在，价值值得小规模验证

**现状是“零散能力存在，可上手的轻量产品不存在”。** Octoooo 已有 Activity／读态、通知镜像路径和进入 test-inbox 的有限回发；没有限额数据合同、原 Agent 任务状态投影或原生手表产品。[docs/16](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:16) 的镜像／轻输入规划不能等同本次提出的产品；本次对 `src`、`examples`、`docs/contracts` 搜索 quota／rateLimit／subscription／RunState 未找到对应实现。不是从“未找到关键词”单独推出缺口，而是结合已读类型、路由、回程和接入矩阵判断。

用户分层应按使用需求，而非按设备数量收费或强迫升级：

| 用户 | 第一次得到什么 | 不应成为上手前置 |
| --- | --- | --- |
| 只想少打开电脑／手机的 AI 工具用户 | 选一个订阅，看限额、当前状态、是否需要自己处理 | Tab5、所有来源配置、完整收件箱、读态同步、自己的 Agent 引擎 |
| 希望离开电脑也能处理的人 | 有支持的原请求时安全地确认／拒绝，复杂请求回原端 | 任意自然语言远程控制、全套聊天终端、所有工具同时接通 |
| 多主机、多 Agent、多设备的资深用户 | 再启用 Octoooo 的统一通知、读态、路由与受控处理 | 另注册一套重复身份、重复采集同一订阅、重复维护两份任务状态 |

这使产品更容易解释和演示，也降低初次配置成本；但首批仍是**已经使用 AI 编程工具、愿意连接数据来源的用户**，并非只戴手表的所有大众用户。限额卡片可能只是偶尔查看，“等我处理”更可能形成持续价值，需实测频率，不能把下载量当留存或收益。原有官方手机端／通知可能已满足需求，试用要比较用户原流程；不以“市场唯一”作为立项理由。

### 13.2 Aindle 是可复用底座，但不是现成手表后端

本次只读检查 Aindle 的 README、数据源说明、schema、Hub、合并与会话／限额采集关键路径；不是对它全部实现的独立审计，也没有运行 collector、`--dry-run`、凭证刷新、真实请求或产品测试。

| 实读证据 | 能复用什么 | 需保留的边界 |
| --- | --- | --- |
| [README.zh-CN](/Users/wangyixiao/WorkSpace/Aindle/README.zh-CN.md:59)、[schema](/Users/wangyixiao/WorkSpace/Aindle/packages/core/src/schema.ts:24) | agent→Hub→只读显示的划分，订阅窗口、任务状态、confidence、mock 数据 | 目前是私网看板和 Kindle 消费路径，未找到原生 watchOS／华为工程；演示默认 mock 不是真实账号 |
| [Run](/Users/wangyixiao/WorkSpace/Aindle/packages/core/src/schema.ts:117)、[wait-scan](/Users/wangyixiao/WorkSpace/Aindle/packages/agent/src/collectors/wait-scan.ts:96) | active/wait/idle/done/fail 及直接／推断来源 | `wait` 主要识别 AskUserQuestion、request_user_input 的待输入，不是权限批准请求，也没有审批 ID／回执接口 |
| [Hub 鉴权](/Users/wangyixiao/WorkSpace/Aindle/packages/hub/src/server.ts:64)、[ingest](/Users/wangyixiao/WorkSpace/Aindle/packages/hub/src/server.ts:192) | 可在受控主机侧消费已有 snapshot | token 可不设，读写共用；不能把 Hub token 发给手表并称为只读授权，也不能直接把当前 Hub 暴露公网 |
| [Codex 窗口适配](/Users/wangyixiao/WorkSpace/Aindle/packages/agent/src/collectors/codex.ts:235)、[app-server 解析](/Users/wangyixiao/WorkSpace/Aindle/packages/agent/src/collectors/codex.ts:279) | 来源接入经验和测试素材 | Pro 分支会筛选／改名窗口，分钟数也被映射成固定 5h/7d；旧解析读 fiveHour/sevenDay，不能直接承诺匹配当前官方 primary/secondary 数据 |
| [Claude collector](/Users/wangyixiao/WorkSpace/Aindle/packages/agent/src/collectors/claude.ts:98) | 现有用户在本机运行的来源采集 | 包含 OAuth 刷新及写回凭证；“展示只读”不代表执行采集无副作用。首个手表适配器只消费输出，不复制或自动启动这条凭证链 |
| [HubStore](/Users/wangyixiao/WorkSpace/Aindle/packages/hub/src/store.ts:29)、[敏感键检查](/Users/wangyixiao/WorkSpace/Aindle/packages/core/src/schema.ts:177) | 聚合与结构校验经验 | generatedAt 是快照生成时间，不证明限额刚采集；排除敏感键名不保证 title/project/detail 的值没有隐私 |

**复用方向：Aindle 继续负责来源采集；Watch Lite 消费一个最小只读投影；Octoooo 在用户需要统一通知、读态、处理时再接入。** 首个适配器只选 Aindle，不同时建设两个后端，不把高频限额快照写成 Activity/Event 日志。限额状态与 Activity 已读状态不是同一种数据。

W0 在 Octoooo 的隔离实验目录验证此边界，不修改正在并行开发的 Aindle。W1 真正接入时，优先由 Aindle 的既有 Hub 增加受限投影出口，避免新用户同时运行 Aindle Hub、Octoooo Gateway 和第三个 relay；该跨仓实现需纳入 W1 的明确文件范围后再做。已有 Octoooo 用户的兼容适配可后续增加。尽量复用版本化接口而非整仓 fork；如复制 Aindle 的 MIT 代码，保留 [LICENSE](/Users/wangyixiao/WorkSpace/Aindle/LICENSE) 及版权说明，不能由此推定 Octoooo 的 Q4 已决。

### 13.3 最小产品包含什么

| 功能 | 首个只读版本 | 后续处理版本 |
| --- | --- | --- |
| 限额 | 一个已验证来源／选定账号；明确“已用”或“剩余”、真实窗口、重置时间、最后有效采样和过期状态 | 按真实需求增加账号或来源；不先做计费对账、套餐推荐、付费购买／重置 |
| 当前任务 | 进行中数量、需要输入数量、最近一次可信状态；列表只用用户选定公开别名 | 一个实际原会话的安全定位／处理入口，不另建对话历史 |
| 进展 | 有来源证据才显示阶段或状态；推断状态标“推测”，离线与未知可辨认 | 只有上游确实提供分母和完成语义时才显示进度百分比；不编造 ETA |
| 待处理 | 显示“需要输入／需到原端处理”；没有已验证 handoff 就说明在哪里处理，不放无效按钮 | 有正式权限请求且认证允许时显示“仅本次允许／拒绝”；普通问答走其实际选项语义，不硬套二选一 |
| 表盘入口 | 一个 WidgetKit complication，显示选定限额或待处理数量；点击打开 App | 真实用户需要时再加样式，始终保留隐私与过期表达 |
| 确认回执 | 首个版本不写回、不显示审批已完成 | 区分待发送、已提交、原端已处理、过期／已在别端处理、结果未知；不以 HTTP 2xx 代替原任务生效 |

只读版已经有独立效用，可以先试用；**它尚未满足用户提出的完整“确认／拒绝”目标**。不能把“确认收到”“标已读”“记录 draft”包装成批准执行；拒绝也会影响原任务，不因看似保守就绕过认证。

投影只保留必要字段：版本、订阅／任务不透明 ID、公开别名、窗口数值与单位／方向、来源证据、采样时间及有效性、任务状态／原因。W0 定义一个小的演示投影，避免把 Aindle 完整 Snapshot 原样下发；W1 再冻结网络 API 与只读权限。未知 quota 不显示 0；窗口和 used/remaining 不明时不展示有误导性的百分比；额度不能跨账号简单相加。不能用抓取成功时间覆盖源数据年龄，当前 v2 缺少必要字段时显示未知或补充来源证据，不能凭 collector 名字保证实时。W0 的 fresh 演示使用明确标记的合成来源证据；它不证明当前 Aindle Hub 已提供源采样时间。Codex 官方文档明确有多 bucket 和实际窗口长度，需按安装版本核对。[Codex app-server](https://learn.chatgpt.com/docs/app-server)

首次支持一台来源主机、一个账号和一个选定来源模式。源主机休眠／断网后显示最后已知值与时间；缓存过期时待处理数也可能失效，不自动清零。前台打开可刷新，表盘按系统机会更新；不做每秒轮询、永久 WebSocket 或借音频／运动后台模式保活。刷新预算由系统决定，不能承诺抬腕即刻出现最新任务。[Apple 后台与联网说明](https://developer.apple.com/documentation/watchos-apps/keeping-your-watchos-app-s-content-up-to-date)、[WidgetKit 更新机制](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date)

### 13.4 真正确认／拒绝：有官方路径，但须验证原会话

上游能力比旧镜像方案丰富，值得把**一个来源的真实审批可行性**提前研究，避免无限后置；研究通过不等于执行已获授权。

- Claude Code 的 channels 已提供 permission relay，关联 open request ID，原端与远端先到的裁决生效；不是所有对话框都可转发，还受版本、会话 opt-in 和组织控制约束。优先核对它能否服务目标原会话，再考虑 PermissionRequest hook 的有界等待方式；`Notification permission_prompt` 只有通知能力，不是审批 RPC。[Claude channels reference](https://code.claude.com/docs/en/channels-reference)、[Hooks reference](https://code.claude.com/docs/en/hooks)
- Codex app-server 有结构化 requestApproval 和请求消解／item 结果；但这不证明启动另一个 app-server 就能接管任意正在运行的 Codex Desktop／CLI 请求。必须证明产品、宿主、原 thread/turn/item/request 及承载连接连续一致，不能新建任务或续跑副本充当原任务。[Codex app-server approvals](https://learn.chatgpt.com/docs/app-server#approvals)
- Aindle 日志里的问答等待只支持“观察到需输入”的展示；缺少请求权威生命周期时，不合成审批请求、不模拟键盘敲 yes、不修改日志或打开 bypass-permissions。

W2 只选择一个通过具名 T0 验证的来源及一种正式请求类型。绑定原请求、会话、动作和有效期，处理重复点击、过期、撤销、断线、电脑先处理和互斥选项；源端缺少权威结果时如实保留“未知”，不得把桥接层已收到视为执行成功。复用上游已有请求状态和 Octoooo 必要回执，不先造通用工作流引擎、任意命令通道或无限期重试队列。S3 的文本回发接口不能直接冒充审批协议。

当前 weak Watch／通知回调仍遵守 R5：只能形成 draft，实际生效须强确认。原生 App 和一次本地解锁也不自动得到 strong 身份。默认提供回强认证端处理的路线；若要实现真正腕上直接批准，W2 合同必须补齐可验证的设备认证、用户在场、权限边界、丢失撤销，以及足以知情决定的请求展示并经 owner 确认。不在此宣布已解决。复杂命令／敏感正文小屏看不清时回原端，不能用一句模型摘要让用户盲批；只授予本次请求，不顺带扩大整会话或将来权限。

### 13.5 手表直连还是手机中转

建议是**Apple 以手表 App 的只读 HTTPS 请求为主，手机辅助配置和机会性同步；华为按型号选择首条已验证通路。** 首个原型不同时实现直连、手机 relay、云 relay 三套系统。

| 方式 | 收益 | 后续代价与限制 | 推荐用途 |
| --- | --- | --- | --- |
| 手表 App→已认证 HTTPS 数据端 | 手机 App 不必常驻；有网络和源数据时可独立查看 | 需要源端确实可达、TLS、只读凭证、安全配对；Wi‑Fi／蜂窝、电量、后台刷新都有限 | Apple 首选应用层路径；具备能力的华为具体型号再验证 |
| 手机 App→数据端，再经 WatchConnectivity／Wear Engine 同步 | 手机方便扫码／设置，手表请求更小，可复用手机缓存 | 新增手机 App、配对、后台和权限支持成本；手机断连或被系统挂起时会旧，不能承诺随叫随醒 | 配置和缓存优化；部分华为设备的候选主通路 |
| 来源主机→托管中转→手机／手表 | 可降低公网地址、NAT、跨网配置门槛；有机会真正服务商店新用户 | 长期托管、隔离、数据保留／删除、可用性、滥用防护、推送与客服责任 | 本地试用证明需求后才立项；不混进首个原型 |

Apple 的 URLSession 请求由系统选择经配对 iPhone 代理、已知 Wi‑Fi 或具备条件的蜂窝传输；**系统借用手机网络，不等于我们必须开发一个手机常驻转发服务**。WatchConnectivity 可优化同步，独立 watchOS App 不应把它当唯一数据来源。[Apple 联网文档](https://developer.apple.com/documentation/watchos-apps/keeping-your-watchos-app-s-content-up-to-date)

手机中转也不自动解决“手机在外、电脑在家”的可达性。桌面 localhost、私网地址和 NAT 不因 eSIM 或 WatchConnectivity 就变成公网服务；也不能假设手表继承手机 VPN 路由。首轮明确只承诺验证过的私网场景，离开网络展示旧值。公开版如果定位离桌／外出使用，必须验证一种用户能完成的跨网方案并明确由谁付费维护；否则只发布真实的局域网定位，不以“随时随地”推广。

设备矩阵至少区分：watch 型号／OS、手机型号／OS、地区／账号、安装渠道、网络和后台行为。当前以已有 S9 为第一验证候选，配对 iPhone／系统和是否蜂窝仍需执行时记录。华为具体设备尚未收到用户补充，保持待定，不因此阻断 Apple 的隔离原型。官方对独立 WATCH 与 GT/FIT 的安装渠道分别说明；GT 系列的 iOS 安装及第三方功能也要逐项核验，不能照旧印象写“华为+iPhone 一律不能装”。[华为智能手表应用分类](https://consumer.huawei.com/cn/support/content/zh-cn15876333/)、[GT 系列应用支持](https://consumer.huawei.com/cn/support/content/zh-cn15878302/)

Wear Engine 提供手机与表端通信，但其 iOS ping 文档明确不能由表端 ping 拉起手机 App；页面所述消息大小也有限制，需按所用接口设计小投影或受支持传输方式，不能照搬整份 Snapshot。具体设备后台是否可用仍需真机，不能由 SDK 存在推导成功。[Wear Engine iOS 通信](https://developer.huawei.com/consumer/en/doc/connectivity-guides/phone-send-message-ios-0000001875158886)

### 13.6 推广：App 是产品，表盘是入口

Apple 推荐交付有独立效用的 watchOS App 与一个 WidgetKit complication；可分享配置了该 complication 的系统表盘，引导用户安装 App。这支持用户提出的推广思路，但不等同于发布能任意执行代码的自定义系统表盘。共享表盘中的配置、图片、预览和 userInfo 不放账号、token、任务或主机私密信息。实际导入、商店／TestFlight 构建身份和 OS 兼容仍须验证。[Apple 表盘设计与分享](https://developer.apple.com/design/human-interface-guidelines/watch-faces)、[Watch face sharing](https://developer.apple.com/documentation/clockkit/sharing-an-apple-watch-face)、[WidgetKit 迁移说明](https://developer.apple.com/documentation/clockkit)

华为应将“手表应用的发行”和“主题／表盘发行”分开核对。没有证据证明目标型号的第三方表盘可读取任意业务数据或执行审批；先以支持的手表应用为产品载体，表盘只做已证实可用的展示／入口。不为未知能力提前做两套表盘框架，不承诺所有华为应用市场／运动健康／主题入口互通。

**安装 App 不等于接入数据。** 免费演示可以立即看明白用途，但真实数据仍需一个已有 Aindle 来源或桌面 helper。新用户只选一个来源、一个账号，经引导连接只读设备；不能让他先理解 inventory、scope、ntfy 或在表上输入上游 token。演示与真实数据明显区分，广告和商店描述提前说明主机常开、支持的工具／设备和网络条件。简化 UI 但保留十步命令行安装，不能算降低门槛。

公开发布前再处理：Q4 许可及商标使用、开发者身份与签名、隐私政策和数据删除／解绑、来源 API 合法可用性、支持渠道、适配矩阵、可复现审核环境及必要演示。内置 demo 对试用有价值，但不能假设能自动替代 App Review 要求的账号／环境。商店审核要求实际效用、完整功能和可供评审的配置；不以一个外链壳或待接入空屏承诺上架。[Apple App Review](https://developer.apple.com/app-store/review/)、[Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

无需在原型阶段建设计费、订阅墙、营销自动化、渠道归因 SDK、多租户云平台或两套完整手机 App；也不预先承诺免费云服务。可先准备不发布的应用演示和说明，再邀请有目标设备的用户试用；邀请、上传和发布都在获得相应授权后做。

### 13.7 回报、持续成本与继续条件

| 方案层次 | 项目和用户可能获得的回报 | 开发测试之外的持续成本 |
| --- | --- | --- |
| 私网只读 Lite | 更易演示；抬腕少打开原工具；收集真实上手障碍 | 用户来源主机运行、一次配对、源账号重认证、网络和电量；维护者适配上游变化与误报反馈 |
| 加手机 companion | 降低配置难度、可辅助同步与回原端 | 另一平台的安装／更新、蓝牙和权限指导、后台差异客服；用户仍不能免除桌面来源 |
| 加真实批准／拒绝 | 离开电脑也可能推进正在等人的工作，通常比只看图更有行动价值 | 身份与权限管理、过期／冲突／结果未知处理、丢表撤销、事故定位和原 Agent 版本兼容；不能用弱认证省掉这些责任 |
| 商店公开且跨网 | 更容易被发现、用户不必自配公网 | 开发者账号和签名维护、审核／隐私／支持；若提供云端，再加服务器、推送、数据和持续运营成本 |

限额查询／状态投影本身不需要新增模型推理或 LLM 费用；来源服务可能有访问、节流或授权限制，不保证所有来源免费稳定。首轮不以月费估算掩盖未知基础设施、设备数和查询量；先记实际请求量、故障／重认证次数与维护时间，再定托管／收费。

建议先用 S9 验证交互，再以约 3–5 位此前未配置 Octoooo 的目标用户做小样本引导试用（建议样本，不是统计证明或硬门禁）。记录首次看到真实数据的耗时／卡点、是否真的减少查看手机、是否理解已用与剩余／过期／待输入、漏提醒／重复提醒、每日维护投入、是否自愿继续用。若多数人只需要现有官方通知，应减少范围；若主要诉求是立即批准，提前验证 W2 单来源而不是增加十种 quota；若最大的障碍是连接配置，先改接入，不堆界面。

没有真机／新用户样本就标价值未验证；软件原型成功不自动授权云服务、上架或强认证改造。试用退出只需解绑／撤销 Lite 只读设备、移除本次连接并停用本次 helper；不注销原 AI 账号、不改原会话、不删除原历史，不把安装变成工作流锁定。

### 13.8 调整后的实施顺序与有限出口

| 阶段 | 实际交付与验收 | 是否由 r3 默认 prompt 预接受 |
| --- | --- | --- |
| W0 只读原型 | 隔离目录内一个 Aindle v2→最小投影适配器（合成输入），一个 SwiftUI watchOS App + 一个 complication；可切换新鲜／过期／离线／未知场景，无真实凭证和写回；附来源差异、连接矩阵和 W1 准备清单 | 是；新会话明确执行 r3 后只做这一阶段 |
| W1 私人可用 Lite | 一个真实来源、一个明确网络场景、受限只读端点与配对／撤销、必要的最小配置辅助；真机查看、断网、主机休眠及过期反馈；新用户上手记录 | 否；W0 完成后以准备好的具体范围进入下一次授权；不要求先做全 CORE 或 T2 |
| W2 一种原请求的处理 | 按 §13.4 单来源证明原请求连续性、强确认与结果回读；不将普通问答伪装审批 | 否；不必等完整聊天／语音终端，但不能跳过具名 T0 和 R5/T3 必要边界 |
| W3 公开发行 | 选一个平台和地区完成上架材料、真实接入／审核体验、隐私与支持；华为有目标设备和需求后单独增加 | 否；只读 Lite 达到 W1 出口也可先进入 W3，不强制等待 W2；发布是独立操作 |
| CORE 核心修复 | 保留 §4–8 的 S0/S1/S2/S4 和 O1，不把全部工程投入隐藏在 Lite 里 | 仅用户明确选择 CORE；在途 CORE 不被 r3 中断 |

W0 不是只再写一份计划：未来实施应交付可构建、可运行的原生演示与可测试的投影；但只能报告 `PROTOTYPE_READY`，不能称为真人日用、watch 联网通过或可上架成品。没有 Xcode／watchOS SDK 时先完成独立的投影与源码、给出具体缺口，不用浏览器手表尺寸页面冒充原生构建成功，也不擅自下载整套 SDK。模拟器不能证明蓝牙、蜂窝、腕上通知或耗电。

W0 不带生产网络入口、账号登录、上游采集、真实审批或手机 relay；因此可以在 Q9 未决和原 Agent T0 未完成时做隔离实验。执行 r3 时仅同步 docs/05、16 的新增实验状态和回指，保留原 Q7/Q8 历史与物理未验证项；本次写方案没有先替用户把这些 canonical 决策改为“已裁定／已实现”。若未来要改变强认证或公开发布边界，必须给出对应新合同。

### 13.9 r3 复核范围

本修订保留 Fable 26 项、Astra 12 项映射和 CORE 的 25 个验收 ID；新增 W0 的有限合同在配套 prompt。重点反查：轻量版是否仍被完整系统绑住、只读是否夹带上游凭证／写权限、quota 是否乱换单位、推断状态是否冒充审批、phone relay 是否被误称常驻可靠、华为是否按品牌一概而论、demo 是否冒充真实用户价值、是否为商店推广先造 SaaS。

平台资料于 2026-09-05 查询；官方文档只证明上游声明，Aindle 和 Octoooo 均未在本轮做真实接入或手表测试。对于市场价值、默认连接和首发顺序，本文明确给的是建议和待验证假设。本次是作者的方案复核与文档检查，没有启动产品实施或新一轮独立产品评审，不给代码预授 GREEN。


r3 交付检查（本会话实际执行）：

- `python3 /Users/wangyixiao/.octoworkflow/validate_handoff.py docs/22-daily-use-convergence-IMPL-PROMPT-Astra.md` exit 0，原始输出为 `{"contract_errors": [], "owner_override_reason": null, "owner_override_rules": [], "policy_version": 2, "risk_violations": [], "status": "valid", "unapproved_violations": []}`。
- `git diff --check` exit 0，无输出；文件检查返回 `total_ids: 33`、`core_ids_preserved: true`、`fable_mappings: 26`、`astra_mappings: 12`、`errors: []`。其中 W0 为 8 项、CORE 为原 25 项；实际执行只采用所选入口。
- 两个策略围栏均唯一，workflow-v2／roles 与 r2 逐字一致；本地链接及行号存在、Markdown 围栏成对。只修改 docs/21、22，没有修改 Aindle、canonical 决策文档、产品代码或真实配置，没有运行产品／原生／真机测试，也没有 commit、push 或对外发布。
