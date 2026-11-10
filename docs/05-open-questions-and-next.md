# 05 · 待决问题与路线草案

> 地位：本项目的**调度与决策记录**。§1 决策状态表是全仓唯一的裁定状态源；
> 待决问题每条附 Claude 推荐；路线（§3）是草案，定稿前不排产。2026-08-28。

## 当前增量（截至 2026-09-27）

**2026-09-27 核对**：本地分支与工作树已整合。下方带日期的运行态和设备结果是历史记录，GM800 后续真实闭环见 [09-25 走查](plan/2026-09-24-voice-ui-surface-alignment.md)，当前源码验证见 [本轮记录](review/2026-09-27-main-reconciliation.md)。`surfaces/artifacts/` 已于 09-25 改为主仓内本地目录，旧符号链接描述仅对应迁入时。

**2026-09-21 GM800 Linux 智慧屏**：已定稿见 [方案](plan/2026-09-21-gm800-linux-display-plan.md)。方向定为 **`cw270`**（无变换偏 90°，`cw90` 偏 180°）。真机已跑四页壳与独立 `display-*`，未配对。网关可达。空闲 PCM 不是真人声。批准必须 `--preset weak-display`。

**2026-09-21 本机任务历史**：来源任务不再只靠 Claude/Codex/Cursor hook。网关默认同机扫描近 3 天会话元数据（Claude Code、Codex、Cursor、Grok、官方 Kimi Code / ZCode，Claude 包装器作回退，以及 DeepSeek Harness、CodeBuddy、WorkBuddy、OpenCode、Qwen、Qoder、Devin），写入既有 `source-observations`；事项仍只在进入 `needs_attention` 时桥一条。进行中超过 5 分钟未更新才标过期；空闲/未知/已完成/失败不因年龄标 stale，任何状态超过 3 天不再列出。hook 通用标题不会盖掉会话文件里的任务名。没有本机 jsonl 的 Claude/Kimi/GLM hook 残留不列出。Devin 扫 `~/.local/share/devin/cli/sessions.db`，按 `session_locks` PID + 存活进程命令行判 running，锁文件残留不误报。来源任务统一按 待处理>进行中>已完成>其他、同级按观测时间降序，各端事项页同源。Kimi / GLM 走订阅百分比，不投影本机 token。无订阅百分比的本机 agent（DeepSeek Harness、CodeBuddy、OpenCode、Qwen、Qoder）写滚动 `token:24h` / `token:7d` token 用量，agent 内多模型厂商记在 `account`。同会话子会话写入可选 `parent_native_id`，任务列表挂在主会话下默认折叠。智慧屏事项页可切到「任务」列表。新来源需把身份 key 写入设备 grant。

**2026-09-20 GLM 用量**：用量投影纳入 CodexBar `zai`（标签 GLM）。助手可按 GLM / 智谱 / Z.ai 过滤。智慧屏用量板把 `zai`/`glm` 合成一张 GLM 卡。现网 CodexBar `zai` 仍报无 fetch strategy，因此投影里还没有 GLM 窗口。

**2026-09-20 Grok Build 用量**：用量投影纳入 CodexBar `grok`（积分窗口，标签 Grok Build）。官方 `grok usage` 只报会话；CodexBar `xai` 不启用。助手可按 Grok / Grok Build 过滤。现网 `.env.ai-passport` 已重载，owner `/v1/quota` 已见 Grok Build。

**2026-09-20 Devin 用量**：用量投影纳入 CodexBar `devin`（日/周窗口）。官方 Devin CLI 无账户额度命令；助手可按 Devin 过滤。静态盘点增加 `ai-devin`（未 allowlist）。采样容忍 CodexBar 因个别 provider 失败而 exit 1。现网 `.env.ai-passport` 已重启，owner `/v1/quota` 已见 Devin。

**2026-09-20 可选管理面**：按用户授权在现有 OWNER Web 管理面补齐设备/AI 来源清单、可恢复启停和权限配置，范围与验收见 [方案](plan/2026-09-20-optional-management-console.md)。管理面保持可选，已配对设备无需打开它；来源暂停仅影响新的任务观测接入，不控制外部 Agent。当前为本地候选，不表示现网已升级。

本节是下方时间线之后的最新状态。1.1 契约与 W0 已提交；CORE 修复和 r6 的对象授权、观察/用量事实、一致同步、设备 TLS/推送服务及 Tab5 分页已并入当前 main 工作树。Passport 已有独立固件与历史实机记录，不再处于“Tab5 未到货”的项目阶段。主线整合/审查/发布状态以 [本轮记录](review/2026-09-27-main-reconciliation.md) 为准。

**2026-09-15 r7 增量**：按 [r7 方案](plan/2026-09-15-real-loop-r7-plan.md) 完成运维对齐（网关运行新代码、端点一致、历史测试设备撤销）、三台真实设备显式授权、注意力桥接与 Web 已读/勿扰的真机回放、隔离恢复演练与公网签名回调入口；修复 hook 经 REST 上报时来源健康恒为 unknown，并把 `needs_attention` 新鲜期放宽到 30 分钟。新增本机设备入口中继承载原生 App 的 HTTPS 接入，iPhone 真机完成配对、显示与撤销后清屏；真实 ntfy 100 事件测量完成。Apple Watch、弱屏真实投影与七天日用仍未完成，逐项见 [r7 执行记录](review/2026-09-15-r7-execution.md)。

**2026-09-16 Siri / 快捷指令增量**：按 [Siri 方案](plan/2026-09-16-siri-shortcuts-plan.md) 在网关增加设备鉴权 HTTP 文本助手入口与可选 `speech`，文本助手进入设备入口白名单（音频仍排除）；iOS 增加 App Intents 扩展与共享 Keychain。P2 已在 iPhone Air 上跑通事项查询。

**2026-09-19 安卓智慧屏**：国美云 GM800 从普通 Android 设备桶拆出，记为 `gm800-smart-display`（`kind:ambient`，布局 L49）。独立 flavor `display` / 包名 `org.octoooo.r6.display`，配对身份 `ambient` + `fixed` + `weak`，设备 id 前缀 `display-`。局域网 HTTP 仅允许 RFC1918；不接 FCM；BOOT/HOME/常亮只在智慧屏壳。companion 手机/平板壳保持原包名。系统层休眠/旋转/双启动不改。docs/11 的餐桌 Android Pad 规划仍是另一条线。

**2026-09-16 助手用量查询**：按 [用量方案](plan/2026-09-16-assistant-usage-plan.md) 给文本助手增加只读 `usage.overview`，与用量页共用 `quota:view` 和用量 key；不重置额度。

**2026-09-15 仓库整合**：原 AI_Monitor r6 候选（Apple / Android / HarmonyOS / Wear / GT3 原生工程与验证脚本）已并入主仓 [surfaces/](../surfaces/README.md)，共享合同改为符号链接指向 `docs/contracts/1.2.0`，12 GB 制品留在原候选目录经符号链接访问；09-09 评估中“现在不移动”的建议自此改为已合并。原 `~/WorkSpace/AI_Monitor`（09-09 GT3 原型）已被 r6 版本完全覆盖，移入 `~/WorkSpace/_archive/`。Aindle / Q10 / 圆屏仍各自独立。

r6 的跨项目原生端与弱屏软件实现中，原生手机/手表部分现已在本仓 `surfaces/`，Aindle / Q10 / 圆屏仍不在本仓；现行合同见 [1.2.0 增量](contracts/1.2.0/README.md)，跨仓边界见 [平台表](profiles/r6-surfaces.md)。GT3 暂缓；真实来源、生产签名/推送、实体安装、恢复与七天验收未完成。下方旧“未实施/未派发”按其标注日期保留，禁止据此重新施工已吸收部分。

## 0. 当前阶段与流程分级（owner 2026-08-28 裁定）

> **范围修订（owner 2026-08-28 晚）**：owner 裁定不再按 Spike→M0→M1 分段设闸，
> 改为**一次性连续施工到"完整织网 v1"**（范围与阶段见
> [07-IMPL-PROMPT-full-v1.md](07-IMPL-PROMPT-full-v1.md) §4-§5，执行主体为 Codex）。
> 本节及 §2 的 spike 计划（S2/S3 取消，S0/S1 实质并入其 P6）与 §3 的 M0/M1 分段
> 自此仅作历史记录；安全不变量、红线、验收口径（可见行为+门禁）全部继续有效。
> Q1/Q2/Q3 已依此指令实施（见 §1 决策状态表）。

- **基调**：不设上线预期，"慢而正"优先于"快而糙"（见 [01-background.md](01-background.md) §6）；
  不设日历排期，推进窗口由 owner 掌握，文档与会话不设 deadline、不催办。
- **当前阶段 = 完整织网 v1 收口**：P1-P5 的网关、契约、Surface、路由与 Ledger 已完成；P6
  固件与三套真实构建已完成，但 Tab5 未到货，实机项 ⚠️；P7 运维包与全门禁已完成，Mac mini
  的真实 launchd 注册仍等待 owner 选择部署窗口。现行证据以 `docs/review/` 的阶段报告和 full-v1
  readback 为准。
- **当前阶段续（2026-08-31）= Tab5 到货前软件收口与现有设备预演**：执行入口为
  [10-no-tab5-readiness-IMPL-PROMPT.md](10-no-tab5-readiness-IMPL-PROMPT.md)；
  [09-cross-device-hardening-IMPL-PROMPT.md](09-cross-device-hardening-IMPL-PROMPT.md)
  仅历史记录，已被 docs/10 supersede。编译、历史 `pnpm gate` 或既有 ntfy 真机链不等于
  Mac mini / iPad / Windows / Harmony / Tab5 实机端到端交付。WebKit 兼容预演不是 Safari/iPad 真机。
- **剩余协作点**：Tab5 到货后的 P4/C6 刷写、上屏与触摸；目标 Mac mini 的 launchd
  install/kill/reboot 验收；iPad/Windows/Harmony 真机点击证据。它们不阻塞代码收口，但在完成前
  不得标成端到端通过。正式系统激活、真实 ntfy 推送与网络变更不在本轮自动实施。
- **产品规划（2026-08-31）≠ 当前施工入口**：既有 Agent 的 iOS/Android 同期终端以
  [11-existing-agent-terminals-plan.md](11-existing-agent-terminals-plan.md) 为 canonical。
  它不自动承接代码实施，也不能把 docs/10 未完成项报绿。此前下一可执行步是边界受控的 T0 验证立项，
  须单独有效的 workflow-v2 合同；本轮只按该独立合同推进只读准备，仍未授权读真实会话、改 hook、买账号或上架。
- **T0 只读准备进度（owner 2026-08-31）**：在独立的 [docs/12](12-agent-connection-t0-IMPL-PROMPT.md)
  合同下已实体化退出即结束的 inspect/check 工具、七模式矩阵和 findings；只核查固定版本/帮助/schema
  命令与离线 fixture。没有创建、读取或写入真实 Agent 会话，故 `t0_connection_status=NOT_VERIFIED`；
  这项准备不替代 docs/10 的最终软件/物理验收，也不授权 T1–T3。
- **2026-09-02 对账收口**：docs/10 软件出口已达（2026-08-31 A0 三引擎 15/15 补绿，`LOCAL_GREEN`）；
  docs/14 前端重设计与 docs/17 W-fix 已实施；本会话对全部工作包做了文档 ↔ 实施双向对账、完整门禁与
  零上下文 Codex 交叉评审，逐轮结果与收口提交记录见
  [2026-09-02-docs-vs-implementation-readback.fable.md](review/2026-09-02-docs-vs-implementation-readback.fable.md)。当前**没有在途施工合同**：下一份合同按 §3.1
  总序由 owner 在三个候选中裁决；物理协作项（Tab5 实机、Mac mini launchd、iPad/Windows/Harmony
  真机、S9 手表实测）照旧 ⚠️。
- **2026-09-02 W-fix-2 已交付**：docs/18 七项 backlog 软件修复已完成，证据
  [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)；不把 Tab5 实机或真实 ntfy 写成已验证。
  同日 [docs/19](19-routing-presentation-dimensions-plan.md) 契约方案经 c2 有效 RED、c3 两轮修复后
  ordinal 3 有效 GREEN 定稿；owner 裁 D1=S1 / D2=A（docs/19 §9）；据此生成的施工合同
  [docs/20](20-contract-upgrade-IMPL-PROMPT.md) 经 S3 c2 有效 GREEN、`validate_handoff.py` valid。
  **契约升版施工本身尚未派发**：三份 schema、`devices.yaml` 与代码仍为 1.0.0。
- **当前阶段续（2026-09-08）= CORE 日用软件候选施工中，W0 不重做**：
  owner 已明确选择 docs/21–22 **CORE：S0→S1→S2→S4**。独立 clone
  `/Users/wangyixiao/WorkSpace/Octoooo-core-daily-20260908`、分支
  `codex/daily-use-convergence`。实施 readback
  [2026-09-08-core-daily-readback-Astra.md](review/2026-09-08-core-daily-readback-Astra.md)；
  独立评审与完整门禁完成前**不得**写成 `SOFTWARE_READY`。不重做 W0、不复开 final sweep；
  W0 历史证据指针见
  [2026-09-08-watch-lite-w0-history-archive-Astra.md](review/2026-09-08-watch-lite-w0-history-archive-Astra.md)。
  T0、真机、实际来源、Tab5 实机、Mac mini launchd 仍分别未验。Q4/Q7/Q8/Q9 不变。
  O1 运行清单可审阅但人的偏好与精确清理 ID 未确认，不把 O1 写成已可执行。
- **当前阶段续（2026-09-05）= 契约 1.1.0 已落盘，开发代码可整合，下一入口未派发**：
  升版实施提交 `d492d04b7e8206811ddbe08705dca6dba2f90098`，唯一 final P2 sweep 提交
  `7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`；历史 sweep 与仍 deferred 的三项见
  [triage §7](review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md)，
  不得开第二次 sweep。docs/10 软件出口与 docs/20 施工合同均为历史阶段，其测试与门禁只称历史，
  不宣称是此次整合的新门禁通过。
  [docs/21](21-daily-use-convergence-plan-Astra.md) /
  [docs/22](22-daily-use-convergence-IMPL-PROMPT-Astra.md) 为 r3 方案与施工合同。
  本条为 2026-09-05 整合当日记录：当时尚未实施 W0/CORE，默认 W0、CORE 须明确选择。
  其后 W0 已交付只读原型；2026-09-08 已明确选择 CORE（见上条）。整合边界见
  [2026-09-05 整合说明](review/2026-09-05-main-consolidation-Astra.md)。
  真实库测试数据、Mac mini install、实际 ntfy / 设备 / 原 Agent 连接继续未验。
  开发代码可以整合，不等于生产就绪或项目全部完成。
- **隔离实验状态（2026-09-05，独立 clone，不改上表裁定）**：Watch Lite W0 只读原型在
  独立 clone / 分支 `codex/watch-lite-prototype` 施工，代码落在
  [`experiments/watch-lite/`](../experiments/watch-lite/README.md)，方案回指
  [docs/21 §13](21-daily-use-convergence-plan-Astra.md) 与
  [docs/22 W0](22-daily-use-convergence-IMPL-PROMPT-Astra.md)。不改三份核心 schema、
  Device scope、gateway/Web 运行代码。Q4 仍待决；Q7 双端同期与不自建 loop 不变；Q8 既有
  v1/v1.5 **零手表端代码**裁定与 [docs/16](16-watch-surface-plan.md) 镜像验收不变，本实验是
  另立入口；Q9 仍待决并继续阻塞 E1。真机、真实来源、审批、上架均未验证。本条目不把实施会话
  写成 `PROTOTYPE_READY`，最终状态待独立评审与 supervisor 门禁。2026-09-06 repair-3
  仅修补投影：额度 lastValid 绑定账号+实际窗口+方向；缺失/畸形 `runs` 不再当作可信空集。
  2026-09-06 repair-4 续修：缺当前 quota evidence 时保留 lastValid 自身的窗口/方向身份；
  按 Aindle Run 必填字段拒绝“合法 id 但缺字段”的假 current 0。2026-09-06 repair-5
  续修：离线/无效早返回先绑定请求账号；缺证据时不把 lastValidPct 升成当前 pct；
  畸形 freshness/staleHosts 不再当成可信空集。2026-09-06 repair-6
  续修：host.status 与 staleHosts 取并集，空 staleHosts 不能覆盖 status=stale；
  同身份 quota/task-source 证据冲突降为未知，完全相同重复去重，不按数组顺序改含义。
  2026-09-06 repair-8 续修：同一 snapshot 内相同 subscription.id 先唯一化再绑定窗口，
  完全相同重复去重，冲突则当前样本未知且与数组顺序无关。
  2026-09-06 repair-10 续修：同一 snapshot 内相同 run.id 完全相同重复去重，字段冲突则
  整个 runs 集合不可信，不按数组顺序把同一身份计两次。
  2026-09-06 repair-11 续修：旧缓存 previous.tasks 按 opaqueId 唯一化，完全相同重复去重，
  同 id 字段冲突则任务集合不可信（计数 unknown，不伪装 0 或历史值），与数组顺序无关。
  2026-09-06 repair-12 续修：snapshot.hosts 按 id 唯一化，完全相同重复去重，同 id 字段冲突则
  hosts 集合不可信；hostSeenAt 改为可信集合的最新 seenAt，不再取数组首项。
  2026-09-06 repair-13 续修：投影 tasks 输出顺序在正式路径与缓存回退路径按 lastActivityAt
  降序、opaqueId 升序规范化，与输入排列无关。
  2026-09-06 repair-14 续修：时间字段只接受与 Aindle datetime({offset:true}) 等价的严格
  ISO-8601，其余为 null，不经 Date.parse 宽松解析。
  本条仍不宣称 READY。2026-09-06 supervisor 收口：W0 软件原型经独立评审 GREEN 与六项冻结门禁
  （含模拟器 native-ui：四场景、重开、表盘 complication 真实点击）后报告 PROTOTYPE_READY；
  Apple S9 真机、真实来源、审批、上架仍未验证，Q4/Q7/Q8/Q9 与 R5 不变。
- **历史流程分级（标准的分层，不是折扣）**：
  1. spike：轻流程，可由会话直接实施——spike 的使命是廉价回答技术问题，代码允许丢弃重写，
     但**结论必须落档**（回填本文档 §2 对应条目，附证据），供后续决策引用；
  2. 三份核心契约（Provider 清单格式 / Activity 语义 / 事件信封 schema）：
     定稿前必须过外部对抗评审（codex）——它们是通用性的承重墙，返工成本最高；
  3. M0 起的一切留存代码：走"方案 → 对抗评审 → 实施 → 验收"全流程，测试与门禁随 M0 建立。
- **范围泄压阀**：任何超出当前阶段范围的好想法一律记入 backlog（§5），不立即执行。
- **范围判定与晋升规则（2026-08-28 评审补）**：只有直接通过既定 Pass criteria 或门禁所必需的
  工作才属于当前范围；新发现的 blocker 必须暂停并由 owner 修订计划，非 blocker 直接入 backlog——
  "必要前置"不是自我授权的理由。**Spike 代码不得直接晋升为 M0 留存代码**：只有结论与证据可以
  转移，M0 代码按流程分级③重新实施（可参考 spike 代码）。

## 1. 待决问题（owner 拍板项）

**决策状态表（全仓唯一裁定状态源；2026-08-28 依交叉评审 A1 建立）**

| # | 状态 | 阻塞关系 |
|---|---|---|
| Q1 连接层策略 | **已执行：A 自建薄网关**（owner 2026-08-28 完整实施指令；未来仍可演进） | 已实现；esp-openclaw-node 未使用，Tab5 走裸 ESP-IDF WS client |
| Q2 首屏场景 | **已执行：Web surface 先行、Tab5 为并列 adapter**（同上依据） | Web/Mac/ntfy 有历史链路证据；Tab5 已有固件、分页与渲染验证，实体证据按 firmware/README.md 分开记录 |
| Q3 宿主与技术栈 | **已执行：TS/Node + SQLite + ESP-IDF/C，交付 Mac mini 部署包**（同上依据） | 部署包已实现；目标 Mac mini 注册待 owner 选择窗口 |
| Q4 开源与许可 | **待决** | 仅阻塞公开发布，不阻塞开发（可开源卫生标准已即时生效） |
| Q5 SayDo 边界 ADR | **缓议**（owner 2026-08-28） | M1 后重开；期间 Octoooo 单方自律（03 R2）。2026-08-31：SayDo 为可选来源/执行端，仍不完成本 ADR |
| Q6 家庭/团队 | **已裁定**（owner 2026-08-28：单人优先、仅留 `owner` 字段，见 01 §4） | 无 |
| Q7 既有 Agent × 双移动端 | **已裁定**（owner 2026-08-31：先有满意的原 Agent；iOS 与 Android 均为第一期；不自建 reasoning loop） | 不阻塞 docs/10 收口；T0 前不授权新产品代码。canonical：[11](11-existing-agent-terminals-plan.md) |
| Q8 手表优先 | **已裁定**（owner 2026-09-01：手表为最优先注意力面提前实施；Apple Watch S9 先行实测，安卓系手表逐家验证；v1 = 通知镜像面 + v1.5 轻输入面【腕上语音速记走现有 `/v1/replies`、裁决按钮一律 draft】，均零手表端代码） | 不阻塞 docs/10/11 既有阶段；canonical：[16](16-watch-surface-plan.md) |
| Q9 接入 E1 前置三问 | **待决**（2026-09-02 从 docs/15 §9 升格：①伪造网关防护形态【fp 校验 / PAKE / 强制 wss】；②自动批默认 role/target/scope 档位及与呈现档位联动；③`octoooo://join` URI 规范实体化） | **阻塞 docs/15 E1 施工合同**；不阻塞 E0/手表 spike |
| Q10 个人多端外网试用 | **两批视觉方向已认可，r6 软件实现已整合**（owner 2026-09-09：任务＋用量常驻；原14目标＋Q10兼容；已有设备优先） | [多端计划 r6](plan/2026-09-09-personal-multi-surface-integration-plan.md)及[平台边界](profiles/r6-surfaces.md)：主仓软件已整合，原生端源码分属其他项目。GT3 暂缓；真实来源、签名/推送、实体安装和七天验收仍待完成。Q7 延续、Q8 历史不改、Q9 仍限制 E1 |
| Q11 Anyvia × OctoDesk 追加一次测试许可 | **Source15公共整链、确认框显示及Windows 87项专项通过；原实例管理和真实追加测试待决（2026-10-29）**，暂不开真实45分钟窗口 | [最新结果及后续安排](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-29-source15-renewal-ui-offline-result.md)：新case12同GUI两次准备、实际续期、旧准备失效及正常停止通过，独立核七表/预留及四图长摘要完整显示；0真实新Task/provider，旧任务不重放、不自动调度。Windows原87项专项映射通过，非完整gate重跑。原目录设备号变化后的受限恢复管理入口尚待补齐/核实，不能直接让本人重复picker；原实例证书/184迁移/系统凭据及真实模型/账单仍未验，`READY_FOR_OWNER_TEST=false`。原操作包和HOLD保留，待管理路径可用再形成新操作包和集中本人步骤。72小时collector接线另列，不加入单次Task必经门禁，不从单次许可推导长稳执行 |

**方案引用（2026-09-08，不改上表裁定）**：[docs/21](21-daily-use-convergence-plan-Astra.md) /
[docs/22](22-daily-use-convergence-IMPL-PROMPT-Astra.md) 为 r3 日用闭环与 Watch Lite 方案及施工合同。
W0 只读原型已实现；CORE 已明确选择并在独立 clone 施工，独立评审前不称 `SOFTWARE_READY`。
Q4 仍待决；Q7 双端同期与不自建 loop 不变；Q8 既有 v1 / v1.5 零手表端代码裁定不变，
Watch Lite 是另立实验入口；Q9 仍待决并继续阻塞 E1。真实腕上 / 审批 / 上架不在 W0/CORE。

### Q1 · 连接层策略：怎么"参考"OpenClaw？

| 选项 | 内容 | 得 | 失 |
|---|---|---|---|
| A | 只抄概念，自建薄网关（WS 控制面 + adapter 插件 + 配对模型） | 完全自主、按需极简、无上游税 | 自己写配对/鉴权/重连这些"无聊但要对"的代码 |
| B | 自建网关，但**兼容 OpenClaw 的 node 协议** | 白捡 esp-openclaw-node 等设备端官方生态 | 协议受上游演进牵引，兼容是持续成本 |
| C | 引入 OpenClaw 作为可选组件承担渠道层，Octoooo 只做其上的 Activity/路由 | 起步最快 | owner 刚清理过一套；深度绑定风险（03 R3） |

**推荐**：先跑 Spike S1/S2（见 §2），用实测数据在 A 与 B 之间选——直觉是 B（协议薄则兼容，
协议厚则纯自建）；C 不作为默认路径，但允许某个 adapter 内部用它。

实施裁定（2026-08-28）：按 owner 的完整织网 v1 指令采用 A；协议、安全边界与实测结果见
`src/gateway.ts`、`firmware/tab5/` 与阶段证据。S2/Q1-B 不再是当前施工前置。

### Q2 · M0 场景确认

**推荐**：Tab5 golden path（03 §4 分歧二）——
"桌上的 Tab5 显示来自接入源（实现 source-adapter 契约的具名来源）的一条消息 + 触摸送回一条输入"
（语音后置到 M4+）。
备选（若 Tab5 硬件路线受阻）：先用一台安卓设备或 Mac 菜单栏作为第一块"非发起地 Surface"，
链路相同、硬件风险为零。
约束（2026-08-28 评审）：本问题须在 M0 动工前裁定 primary 或明确具名的 fallback；
裁定 fallback 后须**同步替换 §3 M0 行的验收行为**，不得只留在本推荐段。

实施结果（2026-08-28）：Web Surface 先行完成全链，Tab5 作为并列 adapter 已完成固件与构建；
硬件未到货，因此它的实机证据仍挂起。

### Q3 · 核心宿主与技术栈

**推荐**：常驻核心跑在 Mac mini（7×24、在家、算力够）；技术栈 TypeScript/Node
（与 SayDo 同栈，契约/工具/技能直接复用），设备端 ESP-IDF/C（Tab5）。
云服务器仅作公网中继/推送出口，不放核心状态。
注（2026-08-28 评审）：本问题未裁定前，spike 按 §0"丢弃型临时栈"规则先行，
不构成对本问题的预决；M0 留存代码动工前必须裁定。

实施结果（2026-08-28）：网关采用 TypeScript/Node + SQLite，Tab5 采用 ESP-IDF/C；Mac mini
LaunchAgent 模板、安装工具与运行手册已交付，尚未在目标机注册。

### Q4 · 开源与许可

**推荐**：现在不决定"是否/何时"开源，但仓库从第一个 commit 起按可开源卫生标准维护；
若开源，默认 Apache 2.0 + 品牌资产除外（复用 SayDo 的许可与"私有开发→公开快照"发布模式）。

### Q5 · 与 SayDo 的边界（需双方文档互认）

**推荐**：Octoooo 三不做——不做对话、不做就绪判定、不做项目记忆；
SayDo 三不做——不做设备注册、不做呈现路由、不做跨设备已读。
接口：SayDo 的回叫/通知作为一种 Activity 来源接入 Octoooo；Octoooo 的任意输入面可以把
语音/文字转给 SayDo 会话。定稿后各自落一条 ADR。

**裁定（owner 2026-08-28）：缓议**——边界 ADR 推迟到 M1 之后再互认；现在不动 SayDo、不给它加设计票。

### Q6 · 家庭/团队扩展

**推荐**：维持 owner 裁定（01 §4）：数据结构留 `owner` 字段，功能一概不做。不再讨论，直到单人版跑满一个季度。

### Q7 · 既有 Agent 的 iOS / Android 终端

**owner 已定（2026-08-31）**：用户先有长期满意的 Codex、Claude Code 或其他 Agent，再在多设备上使用它们；
不能以更换 Agent 或重建工作流为前提。Android 与 iOS 都是第一期；SayDo 可选。不自建 Agent loop /
调度器 / Task 引擎。详细合同见 [11-existing-agent-terminals-plan.md](11-existing-agent-terminals-plan.md)。
本条只授权方案修订。

**T0 准备进度（owner 2026-08-31）**：只读探测命令、脱敏矩阵与验证清单见
[docs/13-agent-connection-findings.md](13-agent-connection-findings.md)；尚无具名原会话证据，
不把 `observe`、`resume-idle` 或 `live-control` 写成已确认能力。

**作者建议（待 T0 技术验证，不是 owner 指定）**：SwiftUI + Kotlin/Compose；共用协议与 fixture，
不强求通用 UI 引擎；Host Bridge 只做具名协议接入；默认前台 PTT；Codex app-server 与 Claude
官方 Remote Control 按档位验证，官方接口存在不代表本项目接通。这些建议失败时停在 T0，不降级成
「换一个 Agent 也能用」。

## 2. 先行 Spike（当前阶段的全部 spike 范围；结论与证据回填本节对应条目，见 §0 流程分级①）

| # | 问题 | 做法 | 产出 |
|---|---|---|---|
| S0 | Tab5 硬件可玩吗？（到货后、先于 S1） | 刷 M5Stack 官方 demo 走一遍确认硬件可玩。半小时级，零方案含量 | 硬件完好性确认 |
| S1 | Tab5（ESP32-P4）能否低成本接入 WS 网关？ | 砍薄目标（2026-08-28）：连 Wi-Fi → 连本机 WS server → 收一行文本上屏；拆为 **Q1-A / Q1-B 两条严格同构路线**（见下方验收与证据规格）。P4 是较新平台，"≤1 天"偏乐观，允许溢出 | 可行性结论 + 决定 Q1 的关键输入 |
| S1.5 | Tab5 触摸回发（S1 的子验收） | S1 达成后追加：触摸把一条文字回发到**无工具测试端**（安全约束见 03 R5） | 输入面可行性 |
| S2 | OpenClaw node 协议耦合度 | 读其 node 协议与 pairing 源码，评估"只实现其 node 握手子集"的工作量 | Q1 的 A/B 裁决依据 |
| S3 | 薄网关全链（不依赖 Tab5，**当前即可开工**；Tab5 在途期间的主线） | WS server + 事件信封 v0 + 一个模拟 surface（Mac 上的小窗口或本地网页），打通"模拟 source → 网关 → WS 推送 → surface 渲染"全链。范围纪律：链路通即达成 spike 目标，网关功能扩展一律进 backlog（§5），待 M0 定案后统一取舍 | Q2 备选路径（"硬件风险为零"）的落实；对 Tab5 是**候选复用路径**——适配差异由 S1 量化，不预设"只是替换端点" |

### 验收与证据规格（2026-08-28 评审补；Pass 未达且无 owner waiver 时，依赖它的下游不得开工）

- **S0** — Pass：官方 demo 在实机点亮并可交互。Stop：硬件故障 → 走售后，S1 挂起。
  Evidence：照片/录像 + 硬件批次、屏/触摸面板 IC、出厂固件、所刷 demo 版本、ESP-IDF 版本、
  C6 固件版本，回填本节。消费方：S1。
- **S1** — 两条严格同构路线各自独立判定（依评审 A8，两者回答不同问题）：
  - **Q1-A（自建路线成本）**：裸 ESP-IDF WebSocket client 连 Octoooo 测试 server；
  - **Q1-B（协议兼容路线成本）**：esp-openclaw-node 连**固定版本**的真实 OpenClaw Gateway
    （或协议兼容 harness）。
  - Pass：Tab5 实机经 C6 连上 Wi-Fi（P4 无原生 Wi-Fi，须走 Wi-Fi remote/expansion 栈）→
    建立 WS 连接 → 收到一行文本并上屏。Stop：单条路线累计投入超约 2 个专注日仍未 Pass →
    挂起该路线、记录卡点，回到 Q2 fallback 决策。
  - Evidence：串口日志 + 屏幕照片 + 组件与 IDF 版本清单 + 各路线适配工作量记录。消费方：Q1。
  - 注：ESP-Claw 不在 S1 路径中——它是设备端本地 agent 框架，不是 gateway-node 组件，仅作能力参考。
- **S1.5**（S1 子验收）— Pass：一次固定触摸动作产生一条文本回程事件，到达无工具测试端（03 R5）。
  Evidence：测试端收包日志 + 现场录像。消费方：M0 方案。
- **S2** — Pass：产出协议耦合度备忘：握手/签名/challenge/node 调用面清单 +
  "只实现 node 握手子集"工作量评估 + 所读源码版本（commit）。Evidence：备忘落
  docs/review/ 并回链本节。消费方：Q1。
- **S3** — Pass：模拟 source 触发一条事件 → 网关 → WS 推送 → 模拟 surface 渲染，
  全链共享 correlation_id 并落 append-only 日志。**只证明双方在线时的 live delivery；
  不证明 durable delivery、重放、排序或去重**——该组取舍在 M0 方案中显式决定。
  Evidence：运行录屏或截图 + 日志文件 + 事件信封 v0 草案。消费方：M0 方案与三份契约草案。

### 依赖与阶段出口

- 依赖：S0 → S1（→ S1.5）；S2、S3 互相独立、可并行、不依赖 Tab5。S1+S2 → Q1 裁决；
  Q1+Q2+Q3 全部裁定 → M0 动工。
- 跳过任何必需项须 owner 显式 waiver，并记录于 §4。
- **阶段出口 = 必需 spike 完成（或获 waiver）+ M0 通过其验收与门禁**。

## 3. 路线草案 v0（供讨论，非排产）

**铁律（03 R1）：每个里程碑的验收 = 某台真实设备上肉眼可见的行为。**

| 里程碑 | 内容 | 验收行为 |
|---|---|---|
| M0 · 第一块砖 | 薄网关（配对+WS+事件信封）+ Tab5 surface adapter + 一个**具名且固定版本**的 source adapter + 无工具回程测试端 | 具名 source adapter 发出一条带 `message_id` 的文本事件 → Tab5 精确显示该文本；Tab5 上一次固定触摸动作生成回程事件，到达**无工具测试端（或强认证设备上的待确认 draft）**，全链共享 correlation_id 并落 append-only 日志。**语音不属于 M0**；回程不得注入带工具的真实 agent 会话（03 R5）。承诺范围是"任何实现 source-adapter 契约的来源"，不是自动接管所有现有会话。若 Q2 裁定 fallback，本行验收行为同步替换为该 surface（2026-08-28 评审修订） |
| M1 · 统一已读 | Activity 数据模型 + 两个自建 surface（Tab5 / Mac 小窗）+ receiver-only 推送下发 | 同一条通知在两个自建 surface 可见，任一处标记已读后另一处随即消失——验收测的是 **Activity 权威状态收敛**，"消失"是默认 presentation policy 的可见表现（06 术语表）；方案批准前须固定在线收敛时间上限与离线重连后的收敛语义（B7）。receiver-only 通道仅 best-effort 下发：点击/回调记 `acknowledged` 不等同 `read`，不参与已读收敛（03 R7） |
| M2 · 清单与路由 | 02 清单机读化（YAML）+ 规则路由 + Decision Ledger 完整化（路由决策可解释） | 用**人工注入的 3 个 context fixture**（如"在家+屏前"/"离家"/"勿扰"）验收规则命中：fixture A → 只上大屏，fixture B → 改推手机——不为 M2 顺手建设真实感知系统，context 信号来源另行立项（B7） |
| M3 · SayDo 接入 | SayDo 回叫作为一种 source adapter 走 Octoooo 路由 | 给定固定 fixture（如：在家 + Mac 活跃 + 勿扰关 → 命中 Mac），SayDo 回叫按规则命中预期 Surface；"最合适"以规则命中判定，不作主观判断（B7） |
| M4+ · 按需生长 | 更多 surface（音箱 TTS/墨水屏）、HA 物理层、Artifact 引用、语音输入面 | 每项各自立项，遵守演进式正规化（03 §4 分歧三） |

（M1 及以后为**非授权路线图示意**：动工前逐个立项走流程分级③，本表不构成排产。）

### 3.1 注意力面与接入的优先序修订（owner 2026-09-01 裁定，短期/长期分层；
2026-09-01 Codex 交叉评审后补可执行总序）

**可执行总序（评审 P1 补；二轮补 owner choice gate）**：当前已授权施工入口
**仍是 docs/10**，本节不改变它。手表 S9 实测（下第 1 项）是**零代码、owner 亲测的
spike**，不阻塞也不占用 docs/10。docs/10 出口后的**下一份施工合同在三个候选中由
owner 届时裁决，本文不预设唯一顺序**：docs/11 T0（Host Bridge 主链）、路由与呈现
维度扩展（下第 2 项）、接入 E1（下第 3 项）——三者无硬技术依赖可并行择一，
但有已裁定的**联动约束**：E1 另有 Q9 三问为前置，且其自动批开放程度与呈现档位
立项（第 2 项）联动（docs/15 §7-4）；涉契约的各自走 §0 流程分级②。

**状态更新（2026-09-05）**：docs/10 软件收口与 docs/20 契约升版均为已完成的历史阶段
（提交 `d492d04b7e8206811ddbe08705dca6dba2f90098` /
`7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`）。本节 2026-09-01 写下的「当前已授权施工入口
仍是 docs/10」不再是当前施工入口描述。docs/22 r3 prompt 原文与策略合同仍有效，但本整合轮
**没有**派发 W0 或 CORE；真实腕上 / 审批 / 上架不在 W0。Q4 / Q7 / Q8 / Q9 原裁定不变。

**短期（提前实施 / 优先立项）**：

1. **手表 receiver + 轻输入面（Q8，owner 可立即实测）**：canonical
   [docs/16](16-watch-surface-plan.md)。v1 = 通知镜像；v1.5 = 腕上语音速记
   （快捷指令 → 现有 `POST /v1/replies` → test-inbox）与裁决按钮预研；
   均零手表端代码，S9 实测清单就绪；「腕上可交互闭环」仍归 T2+/v2；
2. **路由与呈现的维度扩展**（短期候选，立项走 §0 现行范围规则；涉 Activity schema
   变更过契约评审）：现状 [src/routing.ts](../src/routing.ts) 的决策仅由
   context + providers 决定，`candidatesByContext` 硬编码，Activity 属性不参与。
   扩展为三维模型——**事**（Activity 属性：紧急度 / 敏感度 / 呈现档位
   silent-summary-full / 结构化裁决选项 actions / **来源 `source`**——2026-09-02
   外部会话发现 #4：demo 有「来源」kv 而 Activity 无字段；R4 补充 source 已存在于
   `activity.created` 事件，故**存储形态待裁决：Activity 冗余字段 vs 事件投影**，
   不预设补字段）×**端**（设备 profile：类型、工作·生活场合、移动·固定，**接入时声明、
   使用时消费**——owner 2026-09-01 指出接入与使用是两个不同触发时机，接入口见
   docs/15 §6）×**时**（运行时 context / presence）。**同批契约裁决还须收窄状态机**
   （外部发现 #1/#6，本会话代码复核属实）：`activity.status="acknowledged"` 与事件
   `activity.acknowledged` 是无 producer 的死状态/死事件（acknowledged 实际只存在于
   delivery 层），delivery 状态机也没有与 read 对应的终态——收窄还是补 producer，
   在同一次契约评审中裁决，不允许 schema 两次演进。铺平的场景：音箱/手表/车机呈现分级、docs/11「通知默认最小信息」
   落地、腕上裁决按钮、家庭成员过滤的将来维度；「隐私输入强制路由到强认证设备」
   为**可能场景之一，非必须**（owner 2026-09-01 校准，规则能力预留、不作硬承诺）。
   **状态（2026-09-02）**：方案 [docs/19](19-routing-presentation-dimensions-plan.md) 已有效 GREEN
   定稿，D1=S1 / D2=A 已裁；施工合同 [docs/20](20-contract-upgrade-IMPL-PROMPT.md) 已评审 GREEN、
   待 owner 派发；
   **状态（2026-09-05）**：docs/20 已实施（`d492d04b7e8206811ddbe08705dca6dba2f90098`、
   `7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`）；历史 sweep 见
   [triage §7](review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md)。
   CORE 正确性修复与 Watch Lite 均未实施。
3. **接入体验 E1**（[docs/15](15-device-enrollment-design.md) §8，2026-09-01 两轮评审后
   定形）：Web owner 批准**已实现**（E0）；E1 = 一次性 enrollment ticket 自动批
   （含 hello capability、拒绝已撤销身份、event-envelope schema 升版走契约评审，
   伪造网关 OQ 与 URI 规范为前置）；**共享 join password 自动批已移除**
   （无法保持 revoke 语义，docs/15 §2/§7-9）。

**缺陷修复包 W-fix（2026-09-02 外部会话 14 项发现 triage 后立项，IMPL-PROMPT：
[docs/17](17-w-fix-IMPL-PROMPT.md)）**——与手表 spike 一样不阻塞也不占用 docs/10。
**状态：已实施（2026-09-02，focused 证据 [review/w-fix-evidence.md](review/w-fix-evidence.md)）**；
同日零上下文 Codex 语义评审首轮 RED（F2 回退分支未显示完整原串等），范围内修复后的复审与唯一
一次完整门禁见 [2026-09-02-docs-vs-implementation-readback.fable.md](review/2026-09-02-docs-vs-implementation-readback.fable.md)。下列为立项时的缺陷描述与修复口径（现状已按此修复）：

- F1 · Web 离线操作反馈（#3）：`web/app.js` `send()` 仅在 WS OPEN 时发送、无 else，
  离线期间标已读/关闭/回发**静默丢弃**，且 reply 输入框被无条件清空、详情浮层被
  关闭（R4 修正后的真实丢失路径）——直接伤害「Activity 权威状态收敛」承诺（Tab5
  固件同协议下反而有失败提示）。修复 = 不静默（可见失败反馈 + 按钮态 + 失败时保留
  输入与详情层，覆盖列表/详情/独立 composer 三入口），**不做离线队列**（那是
  durable delivery 范围）；
- F2 · Tab5 行内时间本地化（#2）：`octo_ui.c` 直接渲染 UTC ISO 第 11 字符起的
  HH:MM（代码注释自认 UTC），中国用户所见时间恒偏 8 小时。修复 = menuconfig 静态
  时区偏移 + 渲染换算；构建门禁通过即收，**实机项照旧 ⚠️ 待 Tab5 到货**；
- F3 · 契约文档诚实化注记（#1/#6 的最小动作）：只在 `docs/contracts/README.md`
  加「实现现状注记」（死状态/死事件当前不产生），**不动任何 schema JSON**——
  正式收窄归上面第 2 项的契约立项。

**长期（主链与留口，不因短期项挤占）**：

- **Host Bridge T0 → T3**（docs/11）仍是「中枢编排既有 Agent」的最大未验证主链，
  优先级不被以上短期项降低；
- 语音输入面（M4+/SayDo 线）：工牌、音箱、车机、手表深度语音的共同依赖
  （手表 v1.5a 的快捷指令听写是它的轻量前哨，不替代该立项）；
- 家庭/团队（Q6 维持：单人优先、仅留缝隙）：当前模型差异为 Activity/Provider 级
  已有 `owner` 字段、Device 级无归属人字段；补齐与按人路由记 backlog，
  单人版跑满一个季度前不动；
- 音箱 surface 转正（owner 仓外 HomePod 私试待按 M4+ 立项）、车机（PWA 可覆盖
  显示+确认，长期）、低功耗工牌类设备（docs/15 C8/C9 留口，设备到货触发评估）。

**既有 Agent 终端路线（2026-08-31，非本轮施工授权；不取代上表历史 M\*）**：先完成 docs/10 收口，
再按 docs/11 的 T0 接入可行性 / 原会话连续性 → T1 协议与只读投影 → T2 iOS+Android 双端交互 →
T3 受控输入 / 审批 / 通知与日常验收。Pass/Fail、现有命令与拟新增命令的区分以 docs/11 §10 为准。
正式 `live-control` 可行性及许可未确认前，不得凭 mock 宣称可全量实施。关联 backlog：本节之下
「Session / Continuity」改为走外部会话投影（T1 立项），不自建 Session 引擎。

**核心能力 → 归宿追踪表（2026-08-28 评审 A11 建立；已裁决能力必须有唯一归宿）**

| 能力（03 的裁决） | 归宿 |
|---|---|
| 事件信封 schema | S3 出草案 → M0 定稿（过契约评审，§0②） |
| Activity 统一已读语义 | M1（语义先行锁定见 03 §4 分歧一） |
| Provider 清单 + 规则路由 | M2 |
| Decision Ledger | correlation_id + append-only 日志从 M0 起贯穿；完整化（路由可解释）在 M2 |
| Session / Continuity 最简实现 | **deferred** → backlog（§5） |
| Durable Task / durable delivery（确认/重放/去重） | **deferred** → backlog（§5）；M0 方案中显式记录取舍 |
| Tab5 语音输入面 | **deferred** → M4+（backlog 登记） |

## 4. 本轮结论回执

- 2026-08-28：owner 裁定——本机旧部署（OpenClaw 等多套 agent/bot 系统）已清理、不作基础；
  项目面向通用单人尺度；OpenClaw 定位为参考项目。已反映于 01/03/04。
- 2026-08-28：主项目会话零上下文复核 + owner 认可——项目内裁决（概念地图不当施工图 / 九砍三 /
  M0 点亮 Tab5 / "死于脚手架活于场景"铁律）获认可；增量落档：基调与流程分级（01 §6、本文 §0）、
  R5 具体化与 R7 新增（03 §6）、硬红线（03 §6）、三层版图（01 §5）、S0/S1.5/S3 新增与 S1 砍薄
  （本文 §2）、M1 验收修订（本文 §3）、Q1 维持待决、Q5 缓议；Q2/Q3/Q4/Q6 复核方认为推荐皆可从，
  owner 本轮未逐条确认，保持待决。（勘误 2026-08-28：Q6 在初稿即有 owner 裁定，
  本行"保持待决"仅适用于 Q2/Q3/Q4；现行状态一律以 §1 决策状态表为准。）
- 下一步建议顺序（2026-08-28 修订）：S3 即可开工（不依赖 Tab5）；Tab5 到货后 S0 → S1 → S1.5；
  S2 随时可做；S1/S2 数据齐后拍 Q1、定 M0。推进窗口由 owner 掌握（§0）。
- 2026-08-28：Codex 零上下文交叉评审（gpt-5.6-sol / effort max / read-only）完成，
  产出 A1-A11 必修、B1-B12 应修、C1-C2 可选，经逐条核实后全部落档
  （triage 记录与原始报告见 [review/2026-08-28-codex-cross-review.md](review/2026-08-28-codex-cross-review.md)）。
  主要落点：决策状态表与验收/证据规格（本文）、安全不变量 R5 与红线 trust-domain 化（03）、
  组件区分与证据四档（04）、清单改人读投影（02）、术语表（06）、私有层（.gitignore + docs/private/）。
- 2026-08-28：依 owner 要求生成分段式实施 prompt（Spike→M0，Grok 施工版；文件已被同日
  full-v1 版取代删除）。
- 2026-08-28 晚：owner 两项新裁定——① 执行主体改为 **Codex 直跑**（token 预算考量）；
  ② **不分 M0/M1，一次施工到完整织网 v1**。Q1/Q2/Q3 依此预裁定（§1 表）；
  重写交接 prompt 为 [07-IMPL-PROMPT-full-v1.md](07-IMPL-PROMPT-full-v1.md)
  （交付物 D1-D9、阶段 P1-P7、总验收 9 项、协作点仅物理必需；SayDo 仍不动，
  以通用 webhook adapter 承接）。
- 2026-08-28：P1 三份核心契约完成零上下文只读对抗评审；3 项 P1、4 项 P2 经核实后全部修复，
  回执与 validator profile 见 [review/2026-08-28-contract-review.md](review/2026-08-28-contract-review.md)
  与 [contracts/README.md](contracts/README.md)。
- 2026-08-28：完整织网 v1 的 P2-P7 实现与阶段门禁完成；ntfy 手机收推/回调已有真机证据，
  Tab5 的 P4 Stage 1、P4 Stage 2 与配套 C6 均真实构建通过。Tab5 实机和 Mac mini launchd
  注册仍是明确的 ⚠️ 协作项，统一状态与证据见 full-v1 readback。
- 2026-08-31：owner 裁定既有 Agent 优先、iOS 与 Android 同期首期；SayDo 仍可选且 Q5 缓议。
  产品规划落 [11-existing-agent-terminals-plan.md](11-existing-agent-terminals-plan.md)；
  参考输入存档 [00-inputs/personal-ai-terminal-v0.1.md](00-inputs/personal-ai-terminal-v0.1.md)
  （§50/§51 不是运行指令）。作者建议的原生框架、Host Bridge 形态与各 Agent 档位均待 T0，
  本回执不把它们写成已指定或已接通。下一步若开工，只应是单独合同下的 T0，而不是本文件授权施工。

- 2026-09-01：owner 与外部讨论触发的对照评估落档——聊天愿景与项目骨架同构；
  核验出的真实 gap：路由决策缺 Activity 属性维度、无呈现档位字段（`src/types.ts`
  Activity 无 priority）、当前模型差异为 Activity/Provider 级已有 `owner` 字段而
  Device 级无归属人字段（Q6 裁决=单人优先仅留缝隙，不构成 Device 字段承诺）；
  「中枢编排 CC/Codex」仍以 docs/11 T0 `NOT_VERIFIED` 为真实状态。接入方式全景定稿
  [docs/15](15-device-enrollment-design.md)；owner 裁定 Q8 手表提前（[docs/16](16-watch-surface-plan.md)）
  与 §3.1 优先序修订；同日 owner 补充：手表输入面（腕上语音速记 + 裁决回复）纳入
  docs/16；「隐私输入必须去手机」校准为可能场景而非必须场景。
- 2026-09-01：docs/15 + docs/16 + 本文修订完成零上下文 Codex 交叉评审
  （gpt-5.6-sol / effort max / read-only），总体 RED：3 项 P0（join password 自动批可
  绕过 revoke、`approved_via` 与冻结事件契约不兼容、S9 清单引用不存在的
  `activity.acknowledged` 事件与错误命令）、7 项 P1、3 项 P2，经逐条独立核实后全部
  采纳。**共三轮零上下文复审（R1/R2 2026-09-01、R3 2026-09-02，均 RED），每轮
  findings 经独立核实后全部采纳修复**：R2 裁定共享口令自动批彻底移除、裁决回调一律
  draft 对齐 R5、CLI 命令形态勘误；R3 指出 jp 协议面残留清理不彻底、event-envelope
  升版范围一处回退、ticket「绑定待批请求」与 C6 时序矛盾（改为 bearer + 消费即绑定）、
  approve 流水 store 与 journal 无共同事务（「审计天然完整」勘误）、draft 裁决缺持久化
  契约、证据脱敏纪律等，已于同日修复。**R3 后的修复未再经外部复审（owner 设定的两轮
  复审预算已用完），经会话内逐条自查核验**；三轮 triage 见
  [review/2026-09-01-enrollment-watch-codex-review.md](review/2026-09-01-enrollment-watch-codex-review.md)。
  勘误要点：Web owner 批准早已实现（web/app.js `approvePairingCode`）、回调落账是
  `activity.delivered`+`status:"acknowledged"`、docs/16 输入面章节自 R2 起已获外部
  评审覆盖（R2 B1 节正向核验其技术断言全部与实现相符）。

- 2026-09-02：外部会话（另一 AI）报来的 14 项发现完成 triage，并经一轮 Codex 零上
  下文交叉评审（R4，RED：无 P0/5 P1/4 P2）修正后定稿——**终版 verdict：7 项成立、
  5 项部分成立（#2/#3/#7/#9/#14，断言或依赖判断有过度处）、2 项不成立（#5 Web 已
  渲染 delivery 徽标；#11 配对页已有倒计时与过期提示）**；#8 确认为设计内行为。
  落点：#4（Activity 无 `source`，存储形态待裁决）与 #1/#6（acknowledged 死状态/
  死事件、delivery 无 read 终态）并入 §3.1-2 维度契约立项；#3/#2 + #1 最小注记立为
  **W-fix 修复包**（[docs/17](17-w-fix-IMPL-PROMPT.md)，经 R4 修订）；#7/#9/#10/#13
  与 ntfy tags/click 入 backlog，#12 并入 durable delivery，#11 收窄后并入 #13 条目。
  R4 后修复未再经外部复审（本轮授权一次已用），经会话内自查核验。triage 与 R4 全文见
  [review/2026-09-02-external-findings-triage.md](review/2026-09-02-external-findings-triage.md)。

- 2026-09-02：文档 ↔ 实施双向对账收口。W-fix 已实施；连同跨设备加固、docs/10 收口、T0 准备、
  docs/14 前端重设计 + Tab5 列表式 UI 共五个未提交工作包，经本会话完整门禁（`pnpm gate`、三引擎）
  与零上下文 Codex 交叉评审（首轮 RED：无 P0、9 P1——F2 原串回退、Web 深链接 / 历史过滤 /
  Widget 空集 / 批准 target 固定、runbook 环境变量与 launchd 退出码口径、docs/05 与 docs/14
  状态失真；全部独立核实后修复。第二轮全新零上下文复审确认 8/9 关闭，余 1 项为状态文档提前写成
  完成时态，已改写）。评审记录中的本机绝对路径改为仓库相对链接。逐轮 verdict、门禁原文与收口提交
  记录见 [2026-09-02-docs-vs-implementation-readback.fable.md](review/2026-09-02-docs-vs-implementation-readback.fable.md)。

- 2026-09-02：W-fix-2（[docs/18](18-w-fix-2-IMPL-PROMPT.md)）已交付，证据
  [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)。七项软件修复：`send` 默认 title、
  Mac callback GET 收窄为 POST-only、mac-surface 默认 device id、WS 稳定错误码与文案解耦、
  ntfy priority 配置开关、列表行内回发草稿保留、Tab5 read/dismiss 失败后恢复按钮。
  Tab5 实机与真实 ntfy 未验证。同日 [docs/19](19-routing-presentation-dimensions-plan.md)
  契约方案已落盘，c1 两份 review manifest 均无效，未消费任何语义 verdict；现由 owner
  当前消息授权新 cycle 继续。
- 2026-09-02：docs/19 c2 有效 RED（`stop_for_owner`）→ owner 授权恢复 → c3 两轮产品修复、
  ordinal 3 有效 GREEN 定稿；owner 裁 D1=S1（Activity 冗余 `source`，迁移 fail-closed）/ D2=A
  （收窄删除 `acknowledged`，ack 只留 delivery，补 delivery `read`/`dismissed` 终态）。S3 据此生成
  [docs/20](20-contract-upgrade-IMPL-PROMPT.md) 契约升版施工合同：c1 有效 RED 后 c2 有效 GREEN，
  `handoff-validation` / `contract-structure` / `review-manifest` 三项 required gates 均 exit 0，
  唯一 final P2 sweep 已用（`C2-P2-1` / `C3-P2-1` 以 `absorbed` 收口到 docs/20 验收）。施工待 owner
  派发。记录：[review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md](review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md) §6–§8。

- 2026-09-05：契约 1.1.0 升版已有提交 `d492d04b7e8206811ddbe08705dca6dba2f90098` 与
  `7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`；上条「施工待 owner 派发」是 2026-09-02 当日记录。
  历史 sweep 与仍 deferred 的 `S0-P2-1` / `S1-P2-1` / `S2-P2-1` 见 triage §7，不得开第二次 sweep。
  本地四条原分支中 `main` / `feat/tab5-firmware` / `claude/friendly-mccarthy-c5cb1f` 停在共同祖先
  `91abbe099988f81ae06805687503e47ff1b9cbc3`、无独有提交；`feat/contract-1.1.0` 承载升版与评估文档。
  [docs/21](21-daily-use-convergence-plan-Astra.md) / [docs/22](22-daily-use-convergence-IMPL-PROMPT-Astra.md)
  r3 已保存、尚未实施。本整合不实施 W0 / CORE，不执行清理或安装，不把真实 cutover 写成全部验收通过。
  边界：[review/2026-09-05-main-consolidation-Astra.md](review/2026-09-05-main-consolidation-Astra.md)。

## 5. Backlog（范围泄压阀）

超出完整织网 v1 范围的想法一律记到这里，不立即执行；由 owner 在后续立项时统一取舍（§0）。

- Session / Continuity 最简实现（03 裁决"简化采纳"，2026-08-28 依评审 A11 显式 deferred；
  2026-08-31：docs/11 用外部 AgentSession 投影覆盖产品需求，仍须 T1 单独立项，不把本条标成已交付）
- Web Push（VAPID + Service Worker 订阅）：本轮明确不做，前台 Web 不承诺后台 push（docs/14 §6）
- 真 Kindle 实验浏览器兼容（无 ES modules 需 ES5 降级）：列为 spike，不承诺（docs/14 §2）
- 仪表盘外部数据源 Widget（天气/日历/服务状态/电量）：无 adapter 来源，待具名立项；
  Agent 状态与用量 Widget 待 docs/11 T1 投影落地后接入（未知不填 0）
- Widget 拖拽排序与自定义布局：当前仅开关 + 自动网格（docs/14 §4）
- iOS Pocket / Android Desk 原生终端、Host Bridge、语音 I/O（docs/11 T0–T3；本轮仅规划）
- TV / 专用硬件 / 后台唤醒语音（docs/11 明确后续，不进首期）
- Durable delivery：网关侧确认/重放/排序/去重方案（S3 只证明 live delivery；M0 方案中
  记录取舍）；含 2026-09-02 外部发现 #12：Tab5 端 16 条容量丢弃旧行时服务端已记
  delivered，超容量场景 delivery 状态与真实呈现不一致、设备端无「还有更多」提示
- 来源（origin）在 UI 的展示与按源过滤/静音（外部发现 #4 的 UI 下游；R4 勘误：
  delivery 徽标已实现，缺的只是来源显示——依赖维度立项裁决 source 存储形态后落地）
- context 切换对已投递呈现无追溯力（外部发现 #8；设计内行为——投递目标冻结于
  routing.decided 快照，是否需要「切 dnd 撤回已弹横幅」由维度立项一并考虑）
- Mac callback GET 收窄：已完成（W-fix-2，`b003c45`，证据 [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）
- mac-surface 默认 device id：已完成（W-fix-2，`b003c45`，证据 [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）
- WS 稳定错误码与文案解耦：已完成（W-fix-2，`b003c45`，证据 [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）
- `send` 默认 title：已完成（W-fix-2，`b003c45`，证据 [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）
- ntfy priority 配置开关：已完成（W-fix-2，`b003c45`，证据 [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）；真实 ntfy 未验证
- ntfy `tags`/`click` 字段评估（外部发现 #14；随 T5/T7 实测结果一并评估是否启用）
- Tab5 语音输入面（从 M0 移出，归 M4+；须先过 03 R5 安全设计）
- 可解释路由报告 UI（Decision Ledger 的完整呈现层；M2 只做数据与最小可解释）
- 设备凭据生命周期：陈旧 device 清理与保留策略（revoke/rotate 及 `device.revoked` /
  `device.token_rotated` 审计事件已实现，2026-09-02 勘误缩窄本条）
- 路由与呈现的三维扩展（事：紧急度/敏感度/呈现档位/裁决选项 actions；端：设备
  profile 接入时声明；时：context/presence。「隐私输入强制路由到强认证设备」为
  可能场景之一非必须）——§3.1 短期候选，涉及 schema 须过契约评审
- Device 级归属人字段与按人路由（家庭口另一半；Activity/Provider 级 `owner` 已留，Q6 约束不变）
- 音箱 surface 转正：owner 仓外 HomePod 播报私试转正式 speaker adapter（M4+ 已有位，须证据）
- 车机 surface：Android 车机跑 PWA 覆盖「显示+确认」；「车为家庭 AI 中心」长期畅想不立项
- 低功耗语音设备（工牌类）：BLE 配网（docs/15 C8）/声波（C9）留口激活，owner 设备到货后触发评估
- 接入体验 E1/E2/E3（docs/15 §8 两轮评审定形：一次性 enrollment ticket 自动批、mDNS
  发现、双向扫码、固件 enrollment；共享 join password 已移除；Web owner 批准 E0 已实现）
- 安卓系手表（华为/vivo/OPPO/小米/三星）逐家镜像验证（docs/16 §2 矩阵升档）
- iPad 2 / iOS 9 旧设备作弱显示终端（`experiments/ipad2-monitor/`，2026-09-01 起的独立实验：ES5 页面 +
  15 s 全量快照轮询 + 前台常亮，假数据、不接网关、不进 `pnpm gate`，默认监听 `0.0.0.0:8788` 仅限可信
  LAN）：24h / 72h / 7d soak 结论待回填，再决定是否转为 e-ink/低功耗形态（docs/14 §3）的正式 Surface
- 列表行内回发草稿保留：已完成（W-fix-2，`b003c45`，证据 [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）
- Tab5 read/dismiss 失败后恢复按钮：已完成（W-fix-2，`b003c45`，证据 [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）；实机 ⚠️ 未验证
- 网关功能扩展类想法（未单独立项前一律先记这里）
