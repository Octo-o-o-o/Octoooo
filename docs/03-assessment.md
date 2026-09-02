# 03 · Claude 评估：这件事该不该做、GPT 方案怎么用

> 对 [00-inputs/gpt-pcf-v1.1.md](00-inputs/gpt-pcf-v1.1.md) 的独立评估，含明确分歧。
> 作者：Claude（Fable 5），2026-08-28。地位：评审意见，最终取舍由 owner 裁决；
> 其中已被 owner 采纳的裁决，以 [05](05-open-questions-and-next.md) §1 决策状态表与 §4 回执为规范记录。
> 2026-08-28 经 Codex 零上下文交叉评审修订（记录见 [review/2026-08-28-codex-cross-review.md](review/2026-08-28-codex-cross-review.md)）。
>
> **范围更新（2026-08-31，不改写下文原评估正文）**：下列旧产品假设由
> [11-existing-agent-terminals-plan.md](11-existing-agent-terminals-plan.md) supersede——
> Android-first / iOS 后置；以 SayDo 为安装前提或唯一大脑；把「Octoooo 不做对话」读成禁止把原 Agent
> 会话作为 View。R4「现阶段主动选择不做 iPad/Watch/TV native」对 **iPhone Pocket 与 Android Desk
> 首期原生 App** 不再作为现行产品假设（Watch / TV / 唤醒词仍后续）。
> 本文其余历史判断、R5 与硬红线、历史证据不被覆盖；[10-no-tab5-readiness-IMPL-PROMPT.md](10-no-tab5-readiness-IMPL-PROMPT.md)
> 工程合同仍独立有效，不能因产品规划报绿。

## 1. 结论

**值得做、时机对，但必须把 GPT 的方案从"操作系统规格书"降维成"概念地图"使用。**
它回答"这类系统的完整形态长什么样"是优秀的；照它开工，个人项目会死在脚手架上。

三问三答：

| 问题 | 答案 | 依据 |
|---|---|---|
| 值得做吗 | **是** | 痛点真实且是 owner 每天在付的税：N 台设备 × M 家 AI，输入输出全割裂。owner 不是假想用户，是 n=1 的真实重度用户；SayDo 已证明 owner 能把大项目做到 release |
| 能做成吗 | **看范围**。按其 §0-§47 全量规格做：做不成（那是平台公司数年路线图）。按"薄内核 + 复用生态 + 一次点亮一块屏"做：能成 | 详见 §2、§4 |
| 现在做合适吗 | **是，时机罕见地好** | 三个拐点齐了：MCP 已成 AI 工具/上下文接入层的广泛采用协议；OpenClaw 验证了"个人 gateway + 多渠道 + 设备配对"模式且生态爆发（Espressif 官方已出 esp-openclaw-node 设备端组件，见 [04-landscape.md](04-landscape.md)）；agent 级 LLM 让"胶水代码"成本骤降 |

## 2. 历史的坟场，与这次为什么不同

"所有设备成为一台计算机"不是新愿景。学术界叫 ubiquitous computing（Weiser，1991），
产业界的尸体包括：微软 Longhorn/WinFS、三星 Tizen 全家桶、Google 的多次 ambient computing 尝试。
它们共同的死因有三：

1. **意图理解不存在**——没有 LLM 之前，"用户想干什么"只能靠预设菜单枚举；
2. **适配成本平方增长**——N 种设备 × M 种服务，每对组合都要人写适配；
3. **平台厂商的利益是围墙而不是织网**——Apple/Google/华为各自只肯做自家生态的 continuity。

这次不同的地方恰好对着这三条：

1. LLM 就是通用 Intent 解析器，还顺带是通用摘要器（同一结果适配到大屏/小屏/纯音频，
   过去要写三套模板，现在是一次 prompt）；
2. MCP + agent 把"写适配"从人月降到人时，长尾设备第一次接得起；
3. **个人开源项目没有平台利益冲突**——这正是大厂做不了、个人反而能做的结构性原因。

但历史还留了一条对本项目依然成立的教训：**这类系统死于脚手架，活于场景**。
凡是先建"注册表/策略引擎/图谱"再找场景的，全死了；活下来的（Home Assistant）
都是从"先让一盏灯亮起来"长出来的。这是本评估一切裁决的总依据。
（本节的历史归因属评估判断与选择性叙事，非可复核论证；引用时作为立场而非事实。）

## 3. 对 GPT 方案的分块裁决

| GPT 方案内容 | 裁决 | 理由 |
|---|---|---|
| §0-2 愿景与十四原则 | **采纳为世界观** | 原则本身几乎全对，尤其 2.6（控制/数据面分离）、2.11（优雅降级）、2.13（schema 可演进）、§19（路由先规则后学习）、§42（明确不做清单） |
| §3-4 Provider 抽象与六维模型 | **采纳概念，砍薄实现** | v0 用 7 字段清单（见 02）起步；六维/Availability/Context 等真实需要时再加 |
| §5-8 Capability Schema / Registry / 副作用声明 | **降级为约定** | v0 阶段"Schema Registry"就是仓库里几个带版本号的 JSON Schema 文件 + CI 校验，不是一个服务。§8 的 risk/idempotency 声明思想很好，接线到真实动作时逐个补 |
| §9 三张 Graph | **拒绝（v0/v1）** | Capability Graph = 一份 YAML 就够；Context Graph v0 退化为 3 个信号（在家?/在屏前?/勿扰?）；Knowledge Graph 整体后置——SayDo 已在做项目记忆，别重复建设 |
| §10-13 Durable Task/Step/Attempt/Watchdog | **采纳语义，拒绝自研引擎** | 任务持久化语义必须有，但实现用现成件（SQLite 队列/现成 durable queue），绝不自写调度器 |
| §14-15 Data Plane / Artifact | **后置** | owner 清单中甚至没有确认存在 NAS。v0 传递 URI 引用即可，遇到第一个大文件场景再建 |
| §16 Event Fabric | **采纳最小版** | 一条统一事件语义（十来种事件类型）+ 单一 bus 实现起步；"MQTT/WS/内部总线并存"是规模后的事 |
| §17 Decision Ledger | **采纳廉价版** | 全链路 correlation_id + append-only JSONL 日志，v0 成本近零、价值极高；"可解释路由报告"UI 后置 |
| §18 Metering | **后置**（只留 token/费用记账钩子） | |
| §19 Routing（规则式） | **采纳** | GPT 此节自己就是克制的，照做 |
| §20 Policy Engine | **采纳分级思想，继承 SayDo** | L0-L5 风险分级直接用；实现上继承 SayDo 已深思过的 S0-S3 分级、Gate 0 无 bypass、弱认证通道防护，不再发明一套 |
| §21-24 Activity / Session / Adaptive Surface | **Activity 采纳为 v0 核心**；Session 简化；Adaptive Surface Engine 拒绝（v0/v1） | Activity（一条事项一个已读态，跨设备收敛）是全方案里对 owner 痛点杠杆最高、且没有现成开源实现的一块——这是真正值得自建的第一件东西。Session v0 = "同一会话可从另一设备继续"的最简实现。Surface 适配 v0 就是每种 surface 手写一个小渲染器，等第三块屏再抽象 |
| §25 Integration Openness | **采纳** | 已进入 02 清单字段 |
| §26-28 一致性/离线/可恢复 | **采纳其克制结论** | 单写者（常驻核心）+ 快照备份 = Recoverable，正确 |
| §29 物理世界 = Home Assistant | **采纳原则，v0 不接** | owner 现状中智能家居存量 TBD，非首要痛点 |
| §30-31 AI/Compute Plane | **采纳** | "任何一家模型不成为系统本身"必须写进宪法；owner 已有按职能分工+配额回落的多 CLI 实践，就是 AI 路由规则的现实雏形 |
| §32-33 生命周期/Provisioning | **概念采纳，v0 手工配对** | 单人 5-10 台设备，手工登记完全够；自动发现是产品化的事 |
| §34 协议分工表 | **采纳为默认答案** | 这张表本身就是"不造轮子"的好清单 |
| §35 开源组合 | **采纳并加强** | 见 04；这是整份方案里最应该被执行的一节 |
| §36 九大自研核心 | **拒绝，砍到 3 个** | 见 §4 分歧一 |
| §37-38 伸缩等级/全谱 Provider | **采纳为叙事，不进工程** | |
| §39-40 完整场景/参考部署 | 参考 | 场景里的 NAS/转码链路不是 owner 的真实高频场景，warning：勿按示例场景建系统 |
| §41 构建路线 M0-M6 | **重排** | 见 §4 分歧二：GPT 的 M0（"在 repo 跑测试"）已被 SayDo/Claude Code 覆盖，真空在 Surface 端 |
| §42-44 不做清单/单用户优先/品牌分离 | **采纳 §42、§44；§43 部分采纳** | §43 只采纳 Single User First，拒绝其"Day 1 保留 tenant/household/user 字段"——本项目仅留 `owner` 字段（01 §4、05 Q6） |

## 4. 三个关键分歧（我 vs GPT 方案）

### 分歧一：九大自研核心 → 砍到三个

GPT 方案内部有一处未解决的张力：§35 说"组合开源生态、不造轮子"，§36 又列了九大自研核心
（Registry、Context Graph、Policy、Task Plane、Router、Data Plane、Ledger、Session、Surface Engine）。
对平台公司这九项成立；对个人项目，v1 真正值得**自建**的只有三件：

1. **Activity（统一事项与已读语义）**——痛点最高杠杆、无现成开源实现、数据模型小。
   语义先行锁定（2026-08-28 评审）：Activity 有**唯一权威生命周期状态**；每个 Surface 另有
   各自的 delivery/presentation 状态；`read` 是否导致某 Surface 上隐藏属 presentation policy，
   不属于 read 的定义；点击/回调类信号记为 `acknowledged`，不得等同 `read`（详见 06 术语表）；
2. **Provider 清单 + 规则路由**——一份声明式清单 + 一个"约束过滤→策略过滤→偏好排序"的纯函数；
3. **Decision Ledger 廉价版**——correlation_id 贯穿 + append-only 日志。

其余六项：要么用现成件（Task 持久化、事件总线），要么继承 SayDo（Policy 思想、记忆/Knowledge），
要么后置到真实需要出现（Data Plane、Surface Engine、Context Graph）。

### 分歧二：M0 应该是"点亮第一块非传统屏"，不是"在 repo 跑测试"

GPT 的 M0 golden path（Intent→Task→执行→结果）在 owner 的世界里**已经存在**——
Claude Code / Codex / SayDo 每天都在干这个。按 GPT 的 M0 做，前三个月是在重做已有的东西。
owner 真实缺的、也是项目缘起的，是**输出侧**：结果只会出现在"发起它的那块屏"上。

所以 M0 应回到 Tab5 初心：**桌上的 Tab5 能显示来自接入源（任何实现 source-adapter 契约的
来源，而非承诺自动接管所有现有会话）的一条消息，并能用触摸把一条输入送回去**
（语音后置到 M4+；M0 的精确定义与安全约束以 05 §3 为准）。这条链路强迫打通的恰好是本项目独有的三层
（Provider 接入、消息路由、非传统 Surface 渲染），且第一周就有东西在桌上亮起来——
对单人项目，可见的反馈循环就是生命线。

### 分歧三：概念完备性 → 演进式正规化

六维模型、Schema Registry、三张图、Session 状态机……每个概念都对，但"对"不等于"现在就建"。
本项目采用**演进式正规化**：每个抽象只在第二个真实用例出现时才从代码里提炼出来
（第一个用例硬编码是允许的、甚至是提倡的）。GPT 方案 §2.13（schema evolvable）
恰好为这种做法提供了理论依据：既然 schema 注定演进，就没必要 Day 1 求完备。

## 5. 通用性从哪里来（回应 owner"要相对通用"的要求）

通用 ≠ 大而全。对单人开源项目，通用性只来自三处，也只需要这三处：

1. **小而稳的核心契约**：Provider 清单格式、Activity 语义、事件信封（envelope）三份 schema
   写清楚、带版本号——别人拿这三份文件就能接入自己的设备，这就是通用；
2. **一切连接皆 adapter**：核心不 import 任何品牌 SDK；每种设备/AI/渠道都是独立 adapter 进程或插件，
   参考 OpenClaw 的 channel/plugin 结构（它正是这么活成 13+ 渠道的）；
3. **伸缩靠裁剪而不是配置矩阵**：GPT §37 的 Level 0-4 叙事保留——但实现方式是
   "最小安装只有核心 + 一个 adapter 也能跑"，而不是给每个 Level 写功能开关。

## 6. 风险清单（按杀伤力排序）

| # | 风险 | 判断 | 对策 |
|---|---|---|---|
| R1 | **脚手架黑洞**：三个月造 Registry/Policy/Graph，桌上没有一块屏亮过 | 本项目最可能的死法 | 铁律（2026-08-28 评审修订）：每个里程碑必须**至少包含一个**真实设备上肉眼可见的端到端行为，**同时必须通过预先列明的自动化/契约/安全门禁**——可见行为是必要条件，不是充分条件（门禁规格见 05 §2-§3）；与两者都无关的工作项一律后置 |
| R2 | **与 SayDo 抢心智**：两个大项目并行，都想当大脑，互相拖死 | 高危 | 临时范围护栏（01 §5，Octoooo 单方自律即日生效；跨仓 ADR 依 05 Q5 缓议至 M1 后）：Octoooo 不做对话、不做就绪判定、不做项目记忆；只做"进得来、送得到、记得已读" |
| R3 | **上游快速演化税**：OpenClaw 类项目迭代猛、破坏性变更多（owner 亲历过配置多轮迁移并最终清理） | 中高 | 核心资产（清单/Activity/Ledger 数据）永远在自有存储与自有 schema 里；一切第三方只通过 adapter 触达，保持可替换 |
| R4 | **封闭生态成本天花板**：Apple Watch/Apple TV/iPad/MatePad 上 native app 技术上可行，但开发成本、分发门槛与后台执行约束高 | 确定存在，非风险而是约束 | 现阶段**主动选择**不做其 native app：封闭设备只做 receiver-only/automation（推送 / AirPlay 候选路径 / 快捷指令），把 native 力气花在 Tab5/Android/Mac 上；集成分级见 02 §1 |
| R5 | **安全面扩大**：把"能在任何设备输入"接到能执行动作的 agent 上，等于四处都是弱认证入口；设备配对只证明"这台设备"，不证明"当前操作者"——Tab5 摆在桌面即物理弱认证入口（任何在场者都能对它说话/触摸） | 必须 Day 1 设防 | 本仓自足的安全不变量（2026-08-28 评审定稿；SayDo 的分级思想仅作参考来源）：`source_trust` 与 `action_risk` 正交——Tab5 等弱认证 Surface 的语音/触摸/键盘输入一律视为**不可信输入**，只能访问显式 allowlist 的低敏查询（GPT 方案分级 L0）与显示（L1），或生成**待强认证设备确认的 draft**；弱输入永远不能授权工具调用、审批或其他副作用；回程消息不得直接注入带工具的真实 agent 会话（M0 回程端 = 无工具测试端或 draft，见 05 §3）；设备配对不等于用户认证 |
| R6 | 精力与额度分散（Claude 额度宝贵、SayDo 未完） | 现实约束 | 基调与阶段锁定（2026-08-28，见 01 §6 与 05 §0）：不设排期、"慢而正"优先、范围锁定 S0-S3+M0、超范围想法一律入 backlog（05 §5）；AI 路由优先用低成本模型做摘要/适配，旗舰模型留给真正的推理 |
| R7 | **统一已读的通道现实**：receiver-only 推送通道（ntfy/Bark/系统通知）不能向本系统提供**被动且权威**的已读回执；它们能提供的是显式交互信号（点击、action 回调——如 ntfy 的 action buttons、原生通知的 response 回调），性质是 `acknowledged` 而非 `read` | 确定存在，是约束 | 点击/回调类信号记为 `acknowledged`，不得等同 `read`；无回调时该通道侧状态为 unknown（语义见 06 术语表）。M1 验收 = 两个自建 surface 互认已读；receiver-only 通道只做 best-effort 下发，不承诺已读收敛（05 §3 已同步） |

**硬红线（owner 2026-08-28；表述依同日交叉评审 A6 修订）**：owner 存在若干属于
**永久排除的独立 trust domain** 的系统——Octoooo 不得读取其数据、凭据或代码，
不得与其共享计算、存储、数据库、网络信任、日志/备份或部署权限；
所有 source/target adapter **默认拒绝**，只有显式 allowlist 的个人来源可接入
（将来 M3 接入的也只有 owner 个人 AI 会话与 SayDo 回叫，排除域永久除外）。
具名域名、资产映射与共享边界的逐项裁定见私有边界 runbook（gitignored，永不入公开快照）。

## 7. 一句话重述本项目（供后续文档引用）

> **Octoooo 是单人尺度的设备×AI 织网：让任何设备成为输入口、让输出出现在当下最合适的那块屏上、
> 让一条事项在所有设备间只有一个已读状态——用薄核心契约 + adapter 组合既有生态实现，
> 第一块要点亮的屏是 M5Stack Tab5。**
