## 执行摘要

**值得验证一个范围明确的 Anyvia 企业版：面向已经使用多种 Agent 的研发团队，提供“人工介入、责任交接与异常恢复”能力。现在不值得把它全面扩成企业 AI 工作台、全域 Agent 治理平台，或托管算力平台。**

建议的定位是：

> **Anyvia（手边）企业版，让团队已有的 Agent 在需要人决定、需要人接手、执行结果不确定时，找到有权处理的人，并保留可核查的处置记录。**

企业购买的理由应当是减少找人、催办、重复核对和错误恢复，使已有 Agent 能进入团队协作。手机、手表、小屏、语音只是触达方式，不应成为企业首购理由。

研究基准及竞品查询日期统一为 **2026-10-26，Asia/Taipei**。项目判断仅依据你提供的脱敏摘要；本轮没有访问产品仓库、修改产品、重跑测试或联系客户。竞品能力来自当日官方资料，属于官方声明，未进行真实企业账号验收。

### 最重要的五个结论

1. **不能再使用“竞争白区”论证。** GitHub 已支持第三方编码 Agent；Microsoft Agent 365 已正式商用；Port 已覆盖外部 Agent、人工关口和审计；扣子中国版已能连接本机 Agent，让项目成员共同操作。它们已经实质进入相关领域。[GitHub Docs](https://docs.github.com/copilot/concepts/agents/about-third-party-agents?utm_source=chatgpt.com)

2. **Anyvia 已有的技术基础值得保留，但还不能证明企业产品成立。** tenant/actor/space/node、对象授权、持久身份、journal、原生审批绑定、预算预留等不是“从零新增”；下一阶段的重点应是限定支持范围、产品化和真实验收。

3. **目前不应销售生产托管执行或 HA/SLA。** 你提供的事实明确保留了完整容量/SLO FAIL，以及真实 provider、组织 IdP、IaaS、企业网络、长稳、平台发行和客户验收的证据缺口。3348 PASS 不能抵消这些缺口。

4. **“跨人处理原生审批”是最需要提前验证的技术前提。** 在 Anyvia 中有项目权限，不代表有权替另一个人批准其来源 Agent 的请求。必须得到来源正式接口和身份委托机制的支持；否则只能转回原负责人，或记录独立业务复核。

5. **90 天的成功标准是付费与可复制交付，不是功能完成度。** 至少找到两家在比较原生产品、Port、Omnara 或 IM＋脚本后，仍愿为同一种处置结果付费的客户；同时证明部署、连接器维护与支持成本可控。

完整研究稿附有 **53 个官方原始链接、主张清单和未核实项**：

[2026-10-26-enterprise-edition-strategy.md](https://chatgpt.com/library?file_id=libfile_27a6db1b28dc819180a2ffd3a5904dc1&account_id=personal)

---

## 一、四条路线：推荐一条切入，避免同时展开

以下是战略判断，不是市场规模或客户需求已经得到验证的结论。

| 路线 | 谁购买、购买什么 | 与当前项目的关系 | 主要阻力 | 建议 |
|---|---|---|---|---|
| **企业 Agent 接入/治理控制面** | IT、安全、AI 平台负责人；资产发现、权限、生命周期、审计、策略 | 身份、授权、节点、journal、预算已有基础 | 需要覆盖真实执行路径；Agent 365、Port、原生厂商控制面已占据大量能力与预算 | 作为能力方向，首期只治理明确经过 Anyvia 的连接与任务 |
| **企业统一 AI 工作台** | CIO、业务部门；全员聊天、检索、知识库、Agent 应用入口 | Web 和接入能力可复用，但办公与知识体系并非已证实优势 | Gemini Enterprise、扣子、ADP、Dify 等竞争；容易扩成门户和连接器大全 | 不作为首期商业定位 |
| **Agent 人工介入与多端协作层** | 研发效能、平台团队；找到负责人、处理卡点、交接、核清结果 | 最贴近 Activity、来源接入、授权、审批绑定与持久状态 | Port、n8n、Happy、Omnara、原生功能和 IM 脚本也能覆盖部分需求 | **唯一推荐切入，先两个来源、一条 IM 渠道** |
| **Agent 托管执行/算力平台** | AI/云平台团队；隔离、运行、扩缩容和资源成本 | 调度、节点池、产物、托管生命周期已有基础 | 隔离、容量、IaaS、账单、镜像和持续运维责任重 | 首期连接客户已有执行环境，不经营算力 |

### 推荐切口应该进一步收窄

不要把首期产品描述成“管理企业所有 Agent”。建议限定为三类待办：

- **需要决定**：来源确实等待某个有权人的输入或批准。
- **需要接手**：负责人离开、换班、跨项目协作，需要明确责任转移。
- **需要核查**：断连、超时、重启后，执行结果不确定。

这三类问题可以共用一个团队处置界面。但 Anyvia 只能对自己掌握的事实负责：不能因为收到了回调，就声称已控制源端全部行为；不能因为记录了决定，就声称原生执行已经发生。

### 从个人版演进，不需要否定个人版

9 月的个人定位不是本轮研究的禁区。10 月的扩展也不意味着必须转向企业。

更合理的演进方式是：

- 个人版继续提供单 Owner 的设备连续性。
- 企业版增加组织身份、职责分配、处置队列和运营能力，共享经过验证的协议与核心。
- 企业任务明确组织归属，**个人历史、个人订阅和个人工作机权限不能自动变成团队资产**。
- 首期企业表面优先 Web＋一种 IM；现有原生客户端只在重新验证过的范围内支持。
- Anyvia Assistant 保持独立身份、任务和审批，不借企业版定位混成一个已验收产品。

---

## 二、个人概念如何映射到企业对象与采购理由

### 1. 对象映射

| 个人概念 | 企业对象 | 必须明确的边界 | 岗位与采购理由 |
|---|---|---|---|
| Owner | 自然人 actor、组织管理员、服务身份 | 组织不是一个员工账号的放大版；人和服务身份分别管理 | IT 管入转离，平台组管服务身份 |
| 个人分组 | 部门、IdP group、space、项目、环境、成本中心 | 部门是管理归属，space 是协作授权范围，两者不必一一对应 | 部门负责人控制分工、可见性和费用 |
| Device | 交互设备、设备信任、登录会话 | 已配对不等于有业务审批资格 | 用户及时查看；安全团队限制披露 |
| Host | 执行 node、节点池、宿主身份、执行 profile | mTLS 身份认证不自动证明 OS 隔离 | 平台组管理执行环境与健康 |
| Agent | 定义、安装实例、来源账号、会话、能力合同 | 同一模型、同一产品名、同一账号不是同一对象 | 应用 Owner 负责接入和版本 |
| 已登录账号 | 员工委托凭据或专用服务账号 | provider 规则、授权范围、费用和撤销分别核实 | 安全控制凭据，财务知道费用归属 |
| Activity | 来源事件投影、任务关联、处置项 | 一条消息不等于一次执行 | 工程师找到上下文和待办 |
| 已读状态 | 每人阅读记录、通知游标 | 看过不等于认领、批准、执行或完成 | 减少重复提醒，不改变责任 |
| Task | task、attempt、effect、来源任务映射 | 目标、尝试、外部副作用分别标识 | 避免错误重试和重复执行 |
| Approval | 原生批准请求或独立业务复核 | 两者分开；绑定动作、参数版本、身份、有效期 | 审批人能证明批准了什么 |
| Artifact/patch | 产物版本、来源、权限、验收状态 | 产出不等于写回、合并、发布 | Reviewer 或业务 Owner 验收 |
| 日志/用量 | 审计事件、预留、已知费用、未知敞口 | append-only 不等于防篡改；估算不等于账单 | 安全调查、财务对账、支持排障 |

### 2. 多用户权威状态不能扩展成一个布尔值

至少需要独立表达以下状态：

| 状态轴 | 例子 | 权威来源 |
|---|---|---|
| 传输 | 已发送、ACK、超时 | 传输协议 |
| 阅读 | 张三已读、李四未读 | 每个 actor 的阅读记录 |
| 责任 | 未分派、已认领、转交待接受、升级 | Anyvia 协作记录 |
| 决定 | 待复核、决定已记录、过期、撤回 | 对应业务规则 |
| 原生批准 | 待提交、来源已接受、拒绝、未知 | 来源系统 |
| 执行 | 排队、运行、结果未知、成功、失败、取消确认 | 执行器 |
| 业务验收 | 产物待审、退回、已接受 | 指定 Reviewer 或业务系统 |

两人同时认领需要原子版本检查或租约；冲突决定不能静默覆盖。人员撤权、参数变化、产物更新或请求过期后，旧按钮必须重新校验并失效。

**Anyvia 对协作事实负责，来源对执行事实负责，业务系统对业务完成负责。**

这里还有一个容易漏掉的前提：

> **组织授权不自动产生来源授权。**  
> 只有来源允许指定 actor 或认可的委托身份处理该原生请求，并保留授权与归因证据，才能跨人批准。否则应回到原 Owner 或来源界面，不能靠共享个人凭据模拟团队审批。

### 3. 连接器必须分别声明能力

不要只有一个“已支持”标记：

| 能力 | 可承诺的结果 | 需要证明 |
|---|---|---|
| 观察 | 查看状态、用量、日志或事件 | 来源、更新时间、缺失与权限范围 |
| 发起/续聊 | 新建任务，或续接指定原生会话 | 真实会话身份、上下文连续性、账号资格 |
| 原生审批 | 回复来源正在等待的请求 | 动作与参数绑定、授权者、过期/重复处理、来源确认 |
| 执行/恢复 | 在明确环境运行、查询、取消、恢复 | 隔离 profile、持久身份、查询与重启证据 |

这些是不同维度。能用 ACP、SDK 或 API 接入，不等于四项全部成立。

---

## 三、目标客户与真实工作流

### 1. 最先服务的客户

建议优先访谈：

> **50–500 人的软件或数字产品企业，其中一个 15–80 人的研发、研发效能或平台部门。**

这是招募假设，不是已验证的 ICP。人数不如以下条件重要：

- 至少两个独立 Agent 运行系统持续使用；
- 最近两周有重复发生的补充信息、认领、授权或交接事件；
- 至少三个人参与处置，能展示真实找人、催办或恢复记录；
- 有预算负责人和安全负责人；
- 接受限定来源与非生产写入边界。

可先用“每周约 50 个合格处置事件”筛选访谈对象，但这不一定达到付费经济性。完成通知、消息浏览量不能混入这个数字。

| 角色 | 获得什么 | 为什么可能反对 |
|---|---|---|
| 工程师、技术负责人、Reviewer | 少查终端、少找人、少补上下文 | 又多一个收件箱 |
| 平台/研发效能负责人、CTO | 可运营的交接与恢复，减少自建维护 | 原生平台、Port、n8n 已够用 |
| IT、IAM、安全 | 可控接入、撤权、凭据和审计 | 新增 Host 权限、数据副本和供应链风险 |
| 财务、采购 | 可验证收益、明确费用与支持范围 | 额外平台税，收益只是“更方便” |

**安全部门通常是准入者，不应默认它会为效率功能提供预算。**

### 2. 中国与国际市场分别考虑

| 市场 | 值得优先验证的客户 | 首期关注点 |
|---|---|---|
| 中国大陆 | 有自建 AI 工具、私网代码资产、已有多个获正式授权来源的产品研发团队 | 飞书或企业微信选一条；国内数据路径；客户正式 IdP；与扣子、ADP、Dify 的采购对照 |
| 国际 | 混用多个编码 Agent、有平台负责人和软件预算的团队 | Slack；正式组织账号；一个真实 IdP；与 GitHub、Cursor、Claude、Codex、Port、Omnara 对照 |

不能把个人登录成功视为企业可采购，也不能把海外注册主体直接视为所有来源都符合服务资格。应逐 provider 核实地区、组织、账号与集成授权。

**建议两边可以同时访谈，但前 90 天只选择一个交付市场。** 在缺少你现有客户渠道证据的情况下，不应武断声称中国或国际一定更容易卖；应选择能最快提供三家合格试点、且与现有受控链路最贴近的一边。

### 3. 四个具体工作流

#### A. 编码 Agent 卡在一个需要人的决定上——首要场景

**现有方式假设：** 开发者盯终端，截图发群，原负责人离开后其他人不知道该批准什么。

**建议流程：**

来源暂停 → 保存原生请求、动作和参数版本 → 同时核对组织权限与来源批准资格 → 找到有权负责人 → 认领并在可信界面审阅 → 回复同一原生请求 → 分别显示决定、来源接受和执行确认 → patch/PR 回到既有评审。

来源仅允许原 Owner 批准时，就路由回原 Owner。首期不自动 merge、不部署。

**集成成本：** 两种来源原生审批/恢复合同、IdP、仓库权限。首次适配可预留 5–10 人日量级的研究预算；如果没有稳定授权接口，应退出该流程，不能用模拟点击冒充可靠连接。

**衡量：** 实际找上下文和催办分钟数、等待 P50/P90、过期批准、错误认领、重复决定、误报完成。

#### B. 长时间测试或研究任务跨人交接，断网后结果不确定——首要场景

**现有方式假设：** 旧群消息停在“处理中”，接班人不知道能否重发，最后重复启动。

**建议流程：**

指定下一负责人 → 展示最近来源确认时间与产物 → 断连后保留原 task/attempt/effect → 先查询或恢复 → 无法确定就明确挂起 → 有证据后才安排新尝试 → 产物另行验收。

**集成成本：** 来源查询、幂等、取消、恢复和产物权限；首次额外适配预算可按 3–7 人日量级验证。

**衡量：** 重复任务、无主任务、恢复耗时、交接上下文查找时间。首批选择测试、离线分析和研究，不做生产基础设施自动修复。

#### C. 知识文章或客服答复草稿跨部门审核——第二阶段候选

**现有方式假设：** Dify/n8n、邮件和群聊各有表单，责任与版本分散。

**建议流程：**

原工作流暂停 → 按内容归属分派 → 显示草稿版本与来源证据 → 认领、退回或复核 → 原工作流继续 → 正式发布留在原业务系统。

**集成成本：** 暂停/恢复 API、部门映射和产物权限，标准条件下首次预算 2–5 人日量级。

**衡量：** 逾期审核率、找人次数、实际处理分钟数、退回轮数。**如果原平台表单已足够，就不增加 Anyvia。**

通用人工输入不自动等于强身份审批。例如 Dify 当前 Human Input 文档允许持有邮件链接的人回应；这说明需要核实身份语义，而不是证明 Dify 存在安全漏洞。[Dify Docs](https://docs.dify.ai/en/self-host/use-dify/nodes/human-input?utm_source=chatgpt.com)

#### D. 成员离职或项目调整，处置其未完成 Agent 工作——采购支撑场景

**建议流程：**

身份变更 → 撤销 Anyvia 会话、对象授权和设备信任 → 转交允许转交的任务 → 按来源能力取消、继续或标记未知 → 导出处置证据。

**集成成本：** IdP 生命周期、来源凭据、node 与任务映射，首次完整链路可按 2–5 人日量级验证。

**衡量：** 入口撤权时间、孤儿任务数、来源凭据处理覆盖、未知状态未决时长。

关掉登录、停止在途任务、停止计费是不同事实，不能共用一个“已撤销”状态。

以上工时均为**试点预算假设，不是实施估价或交付承诺**。

---

## 四、竞品研究：12 个重点对象

### 分类原则

- **直接竞争**：能替代团队 Agent 操作、交接或跨源流程。
- **原生采购替代**：升级已有 Agent 企业套餐即可解决问题。
- **治理/工作台替代**：买方选择一个更完整的企业平台。
- **基础设施/构建替代**：用于自己搭建，也可能成为 Anyvia 上游。

以下“赢面/输面”均为推断。公开价格保留原币种与账期，不等同客户最终报价。

### A. 最接近 Anyvia 的四个直接竞争者

#### 1. Port：应当提高到最高威胁等级

Port 已超出传统工程门户。官方外部 Agent 文档列有 Claude managed agents、Cursor cloud agents 的原生接入，支持启动会话、发送消息；Workflows 覆盖现有系统周围的人工关口、权限和审计。其他云平台的 registry 建档不能等同相同程度的原生控制。[Port](https://docs.port.io/agent-management/external-agents/overview/?utm_source=chatgpt.com)

官方明确：Port 是 SaaS，不能完整自托管；集成器和执行 Agent 可在客户侧，特定企业可洽谈单租户。Basic 公开价为 **$30/席/月起、50 席包、年付**，Standard **$40/席/月起**，Enterprise 报价。[Port](https://docs.port.io/troubleshooting/general/?utm_source=chatgpt.com)

- **Anyvia 输面：** 统一列表、审批流、Slack 提醒不足以吸引已用 Port 的客户。
- **可能赢面：** 完整客户控制面、更少前置目录建设、保留本机原生会话和恢复语义。但“更轻”必须用部署与维护工时证明。

原始链接：[外部 Agent](https://docs.port.io/agent-management/external-agents/overview/) · [Workflows](https://docs.port.io/workflows/overview/) · [部署边界](https://docs.port.io/troubleshooting/general/) · [价格](https://www.port.io/pricing)

#### 2. 扣子中国版：已经是直接竞争

官方本地 Agent 文档明确：通过 coze-bridge 连接 Claude Code、Codex CLI、OpenClaw、Hermes；Agent 留在本机执行，手机可操作，加入项目后成员可调用。文档同时说明：**本地终端与扣子中的对话是不同会话，内容不同步。**[docs.coze.cn](https://docs.coze.cn/cozespace_local_agent?utm_source=chatgpt.com)

企业版按套餐、席位和积分组合收费；当前刊例最低月费为标准版 **¥980**、旗舰版 **¥8,980**。旗舰列有 SSO、VPC 私网连接、KMS；VPC 连接不能被理解为完整控制面私有部署。[docs.coze.cn](https://docs.coze.cn/coze_pro_enterprise_plan?utm_source=chatgpt.com)

- **Anyvia 输面：** “连接已有 Agent＋多人＋手机”已被覆盖。
- **可能赢面：** 客户要求保留原生会话、控制面自有部署、精确的跨人授权与未知结果恢复。
- **未核实：** 扣子全部框架的原生审批、撤权传播和恢复语义。不能把未核实写成没有。

原始链接：[本地 Agent](https://docs.coze.cn/cozespace_local_agent) · [企业计费](https://docs.coze.cn/coze_pro_enterprise_plan)

#### 3. Happy：开源、多端和自托管不足以构成收费理由

Happy 当前官方定位已经包含 Claude/Codex/Grok、多端和多人服务器，并声明免费、MIT。团队页也清楚披露当前边界：共享项目和会话，多数成员权限相同，成员可以切换 Full access，尚未提供 remove-member 动作。[happy.engineering](https://happy.engineering/?utm_source=chatgpt.com)

- **Anyvia 输面：** 个人便利性、多模型界面、移动同步。
- **可能赢面：** 对象隔离、离职撤权、批准分责、服务身份和可检查审计。
- **限制：** Anyvia 也尚未完成这些方面的企业验收，不能直接宣称优于 Happy。

原始链接：[产品](https://happy.engineering/) · [团队服务器与限制](https://happy.engineering/multiplayer/)

#### 4. Omnara：不能再只当远程手机客户端

Omnara 已提供组织/项目角色、机器和工具权限，以及暂停等待人工决定的机制。当前平台费为 **$0、无 seat 费**；自带模型和机器免费，托管资源按用量收费，企业部署、SSO、访问控制、审计设置和支持另行报价。[Omnara](https://docs.omnara.com/tools/permissions?utm_source=chatgpt.com)

- **Anyvia 输面：** 泛化的托管 Agent 平台会与免费底座正面竞争。
- **可能赢面：** 协调客户已有的不同原生运行时，保留各自身份和事实。
- **边界：** 从编码工具调用 Omnara，不等于它无损接管了所有原生会话与审批。

原始链接：[权限](https://docs.omnara.com/tools/permissions) · [组织角色](https://docs.omnara.com/organization/members) · [价格](https://www.omnara.com/pricing)

### B. 四个最强的原生采购替代

| 产品 | 当前官方能力与边界 | 当前公开计价 | Anyvia 的影响 |
|---|---|---|---|
| **GitHub Copilot / Agents / AI Controls** | 企业策略、会话与审计；Claude/Codex 第三方 Agent 当前为 public preview；支持 Web/Mobile/IDE 入口。本地 VS Code Agent 不由同一管理面统一管理 | Business **$19/人/月**含1,900 AI credits；Enterprise **$39**含3,900，需 Enterprise Cloud；超额 **$0.01/credit**，Agent 还涉及 Actions 用量 | GitHub 内 issue→PR 流程优先原生；跨模型已经不足以形成差异 |
| **Cursor Teams / Enterprise** | Teams 有 SAML/OIDC SSO、集中计费和用量；Enterprise 有 SCIM、组策略、支出/仓库/模型/MCP 控制、审计和服务账号。Self-Hosted Machines 将工具执行放客户机器，Agent loop、规划和推理仍由 Cursor 运行 | Teams **$30+/人/月**；Enterprise 报价；具体席位和第三方模型用量另核 | IDE、代码上下文和原生控制强；“自有机器执行”已不是空白 |
| **Claude Code / Team / Enterprise** | Remote Control 已覆盖 Pro/Max/Team/Enterprise，团队需 Owner 开启；本机执行，会话经 Anthropic。Trusted Devices 为 beta；self-hosted environments 为 Team/Enterprise public beta | Team Standard **$20/人/月年付折算，$25月付**；Enterprise **$20/席/月年付，至少20席，使用量按 API rates 另计** | 手机续接、本机执行被原生覆盖；机会是跨产品责任与数据边界 |
| **OpenAI Codex 企业** | 已有 Admin rollout、Agent Security/Managed configuration、RBAC、Analytics 和 Compliance API。工作区、本地运行、cloud、API组织和外部系统权限分层 | Business **$20/人/月年付折算，$25月付，至少2人**；Enterprise 报价；API认证另按API消耗 | 原生审批、策略、用量和审计面板不能再当新增企业价值 |

上述事实分别依据本次打开的官方文档与价目页。[GitHub Enterprise Cloud Docs](https://docs.github.com/en/enterprise-cloud%40latest/copilot/concepts/enterprise/agent-management?utm_source=chatgpt.com)

原始链接：

- GitHub：[Agent management](https://docs.github.com/en/enterprise-cloud@latest/copilot/concepts/enterprise/agent-management) · [第三方 Agent](https://docs.github.com/copilot/concepts/agents/about-third-party-agents) · [计费](https://docs.github.com/en/copilot/concepts/billing-and-usage/organizations-and-enterprises/seats-and-billing-cycles)
- Cursor：[价格](https://cursor.com/pricing) · [Self-Hosted Machines](https://cursor.com/docs/cloud-agent/self-hosted)
- Claude：[Remote Control](https://code.claude.com/docs/en/remote-control) · [自托管执行环境](https://code.claude.com/docs/en/self-hosted-environments) · [Team](https://support.claude.com/en/articles/9266767-what-is-the-team-plan) · [Enterprise](https://claude.com/solutions/enterprise)
- Codex：[企业 rollout](https://developers.openai.com/codex/enterprise/admin-setup) · [Managed configuration](https://developers.openai.com/codex/enterprise/managed-configuration) · [Governance](https://developers.openai.com/codex/enterprise/governance) · [价格](https://developers.openai.com/codex/pricing)

GitHub 的 Mission Control 确实出现过于官方发布，但不应把这个历史界面说法另当成一个当前独立企业 SKU。[GitHub Changelog](https://github.blog/changelog/2025-10-28-a-mission-control-to-assign-steer-and-track-copilot-coding-agent-tasks/?utm_source=chatgpt.com)

### C. 四个企业治理、工作台和执行替代

#### 9. Microsoft Agent 365＋Copilot Studio

Agent 365 已于 **2026-05-01 在 Commercial segment GA**。其 SDK 可连接客户已有、运行在不同云或本地的 Agent；但 SDK 本身不构建、托管、编排或执行 Agent。目录同步、原生集成、SDK 集成的能力不能混为一谈。[Microsoft Learn](https://learn.microsoft.com/en-us/microsoft-agent-365/overview?utm_source=chatgpt.com)

Agent 365 当前公开价 **$15/用户/月，年付**。Copilot Studio 是另一采购项：**$200/25,000 Copilot Credits/月容量包**，亦有按量与预购方式；这里的计量单位是 Credits，不能按旧“消息数”理解。[microsoft.com](https://www.microsoft.com/en-us/microsoft-agent-365?utm_source=chatgpt.com)

**判断：** 全企业治理路线最强的阻力之一。已有微软身份、安全和采购体系的客户，很难只为另一套总控制面买单。Anyvia 更适合补充具体流程，或向其提供有限范围的事件与资产信息。

原始链接：[概览](https://learn.microsoft.com/en-us/microsoft-agent-365/overview) · [SDK边界](https://learn.microsoft.com/en-us/microsoft-agent-365/developer/agent-365-sdk) · [Agent365价格](https://www.microsoft.com/en-us/microsoft-agent-365) · [Studio价格](https://www.microsoft.com/en-us/copilot/pricing/copilot-studio)

#### 10. Google Gemini Enterprise

官方区分给业务用户使用的 **Gemini Enterprise app** 与开发者使用的 **Agent Platform**，二者分别采购。app 提供企业聊天、检索和 Agent 入口；版本表中仍有 preview 功能。Business 当前为 **$21/seat/月起**；Standard/Plus 的精确当前价格本轮未核实。[Google Cloud](https://cloud.google.com/gemini-enterprise/faq?utm_source=chatgpt.com)

**判断：** 全员 AI 工作台路线的强替代。VPC Service Controls 不能被理解为客户 VPC 部署；Anyvia 只有在客户明确要求保留不同原生执行器和独立数据边界时，才可能有增量价值。

原始链接：[FAQ](https://cloud.google.com/gemini-enterprise/faq) · [版本表](https://docs.cloud.google.com/gemini/enterprise/docs/editions) · [Business](https://cloud.google.com/gemini-enterprise/business)

#### 11. n8n

n8n 已支持在工具调用前暂停，通过 Slack 等渠道等待人工批准。它管理的是自己的工作流及工具调用，不能据此推导它自动理解所有外部 Agent 的原生审批状态。[docs.n8n.io](https://docs.n8n.io/build/integrate-ai/ai-examples/human-in-the-loop-for-tools?utm_source=chatgpt.com)

当前按工作流执行量计费，年付折月：Starter **€20/2,500次**，Pro **€50/10,000次**，Business **€667/40,000次且自托管**；Enterprise 报价，可云或自托管，增加外部密钥、日志流送等。[n8n.io](https://n8n.io/pricing/?utm_source=chatgpt.com)

**判断：** 对单一流程、明确分支与简单人工关口，n8n 往往已经够用。Anyvia 必须证明跨来源长期任务的状态、责任和恢复减少了维护成本，不能重做一套画布。

原始链接：[人工审核](https://docs.n8n.io/build/integrate-ai/ai-examples/human-in-the-loop-for-tools) · [价格](https://n8n.io/pricing/)

#### 12. AWS Bedrock AgentCore

AgentCore 是模块化 Agent 运行基础设施，包含运行、身份、工具网关、记忆、观察和策略等能力。Policy 约束经过 AgentCore Gateway 的请求，不能自动约束绕开网关的所有执行器。[Amazon Bedrock AgentCore](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/what-is-bedrock-agentcore.html?utm_source=chatgpt.com)

按组件计费；当前 Runtime v1 价目表列 **$0.0895/vCPU-hour＋$0.00945/GB-hour**，模型、日志等另计。页面中的预告或不同版本项目不能全部当成已 GA。[AWS](https://aws.amazon.com/bedrock/agentcore/pricing/?utm_source=chatgpt.com)

**判断：** 对托管算力路线是强竞争者；对推荐的人工处置路线，可以成为被连接的上游执行服务。

原始链接：[概览](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/what-is-bedrock-agentcore.html) · [Policy](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/policy.html) · [价格](https://aws.amazon.com/bedrock/agentcore/pricing/)

### D. 其他必须纳入决策的替代

| 对象 | 核实结果 | 对 Anyvia 的意义 |
|---|---|---|
| **Dify** | Enterprise 官方列 SAML/OIDC、SCIM、工作流 RBAC、SIEM、VPC/on-prem；Human Input 已有暂停、复核、继续；企业报价 | 是应用/工作流构建平台；流程都在 Dify 内的客户通常不需要再加一层 |
| **LangGraph / LangSmith** | 持久状态、interrupt、人工介入；企业部署、SSO/SCIM/RBAC/ABAC；Plus $39/seat/月加用量，企业报价 | 是自建替代与基础组件，不是现成的跨厂商桌面控制台 |
| **腾讯 ADP** | 已有构建、分发、治理与 Agent Portal；公有云/云部署/本地部署；套餐＋PU＋席位/空间扩容 | 国内统一工作台与应用平台的强采购替代；完整套餐月价本轮未核实 |
| **阿里百炼** | 模型/API与可视化应用平台；业务空间、角色、模型/限流/API Key管理 | 既可能是上游，也能替代部分治理；模型访问控制不等于所有 Agent 运行时治理 |
| **Slack/飞书＋脚本＋已有 IAM** | Slack 已有成熟交互回调；飞书官方卡片页面本轮抓取不足，具体合同需再核 | 最重要的不新增采购方案。不能先验断言自建不可靠 |

相关官方证据：[dify.ai](https://dify.ai/dify-enterprise?utm_source=chatgpt.com)

原始链接：

- Dify：[企业](https://dify.ai/dify-enterprise) · [Human Input](https://docs.dify.ai/en/self-host/use-dify/nodes/human-input) · [价格](https://dify.ai/pricing/dify-enterprise)
- LangGraph/LangSmith：[Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts) · [企业](https://docs.langchain.com/langsmith/enterprise) · [价格](https://www.langchain.com/pricing)
- 腾讯：[ADP](https://cloud.tencent.com/product/adp) · [部署与计价](https://adp.tencent.com/pricing/home)
- 阿里：[百炼定义](https://help.aliyun.com/zh/model-studio/what-is-model-studio) · [权限](https://help.aliyun.com/zh/model-studio/application-permission-management-overview)
- IM：[Slack交互](https://docs.slack.dev/interactivity/handling-user-interaction/) · [飞书官方入口](https://open.feishu.cn/document/feishu-cards/configuring-card-interactions?lang=zh-CN)

Coze 国际企业能力和价格本轮**未核实**，不能套用中国版。其开源开发项目也不能自动等同云端企业产品全部权益。

---

## 五、企业版必须补齐什么

### 1. 先区分“有源码”“缺验收”“未知实现”

**已有源码，需要产品化和验收：**

tenant/actor/space/node、OIDC/PKCE、WebAuthn、mTLS、对象 grants、撤权、RLS/FK、task/attempt/effect、journal、原生审批绑定、预算预留/未知费用、节点池、产物/patch、托管生命周期。

**明确缺少的，是以下完整证据：**

- 容量/SLO 通过；
- 真实 provider、IdP、IaaS、企业网络矩阵；
- 72 小时真实混合长稳；
- 平台签名发行；
- 企业业务验收；
- 可核实的付费需求。

默认 owned-runtime 不承诺强隔离、不提供可信 not_executed 证明，是已知边界。

**摘要未确认、需要宿主核查实现：**

SCIM、完整入转离生命周期、企业审计留存与导出、凭据轮换与外部 secret store、组织管理员体验、升级与支持工具。不能因为摘要没有提到，就写成“代码不存在”。

### 2. 企业可售能力的验收重点

| 能力 | 必须证明什么 |
|---|---|
| **身份生命周期** | 真实 IdP 下新增、组变更、离职；分别处理会话、设备、服务身份和队列责任。SSO 登录不等于生命周期完整 |
| **RBAC/ABAC、撤权** | 接口、队列、产物、恢复路径都检查对象权限；写前重验；管理员不自动拥有业务批准权 |
| **审计留存/导出** | 决定、策略版本、来源回执、授权上下文可串联；明确保留、删除、导出范围。JSONL 不自动防篡改 |
| **凭据** | 短期/委托凭据优先；不进推送、日志和弱设备；在真实来源验证轮换与撤销，优先连接客户已有 Vault |
| **驻留与外发** | 列出代码、正文、日志、产物、推送、模型请求的实际去向；客户控制面自托管不等于推理数据不出网 |
| **提示注入** | 不可信内容不能修改审批身份或范围；工具与网络层执行限制；展示真实动作和参数，不让 Agent 自称“已经批准” |
| **连接器维护** | 按来源版本、账号类型、OS、网络与能力维度声明支持；有变化监测、回归样本、禁用与迁移方案 |
| **隔离** | 共享执行必须使用已验证 profile 或客户已有可信环境；不能把默认 owned-runtime 宣传为强隔离 |
| **恢复** | 覆盖重启、重复/乱序、网断、超时、取消竞态；未知保留原身份，先查询，不盲重发 |
| **预算** | 区分估算、预留、provider报告、账单和未知敞口；未知未清不能轻易释放预留 |
| **管理体验** | 管理员能独立接来源、诊断断连、撤成员、定位卡点和导出证据，不依赖开发者现场操作 |
| **SLO与支持** | 分别测自身队列与端到端延迟；记录容量轮廓、RPO/RTO、升级回滚和支持工时；保留失败与限制 |

预算尤其容易被夸大。Anyvia 无法通过本地看板立即停止它不掌控的个人直连、离线调用、已提交来源的异步任务或迟到计费。**硬限制必须明确其实际强制范围。**

持久状态也不等于所有外部副作用 exactly-once。LangGraph 官方就明确提醒：interrupt 恢复可能重跑节点，之前发生的副作用需要幂等处理。[Docs by LangChain](https://docs.langchain.com/oss/python/langgraph/interrupts?utm_source=chatgpt.com)

### 3. 客户决定的能力与首期不做项

SAML、SCIM 深度、多 IdP、WORM、特定驻留、BYOK/KMS、air-gap、认证、跨区域灾备、7×24 支持，应由目标客户与采购条件决定。客户把某项设为硬前置时，要么完成并验收，要么不接。

首期建议明确不做：

- 通用知识库、模型广场、全能工作流画布；
- 自营算力；
- 全平台正式支持、新硬件和语音形象；
- 自动合并发布、高风险业务执行；
- 全企业影子 Agent 自动发现；
- 跨云全面 DLP；
- 无实测依据的 HA/SLA；
- “支持所有 Agent 全部操作”的销售承诺。

---

## 六、商业模式：先标准交付，再谈规模化 SaaS

### 1. 部署选择

**推荐首期验证客户 VPC/自有环境中的单租户控制面，使用客户现有执行节点，由 Anyvia 协助标准安装和升级。**

理由是贴近现有私网与凭据边界，同时避免在当前容量/SLO 未通过时先建设公共多租户 SaaS。它也有明显代价：每户的证书、代理、IdP、数据库和升级都可能增加支持成本。

因此必须限制为一个受支持部署轮廓，拒绝长期客户专属 fork。**VPC 首售只是商业假设，不能被当成天然正确。** 如果客户不愿为边界控制付费，且维护成本太高，就应调整或停止。

| 层级 | 建议价值 |
|---|---|
| 社区/个人 | 协议、基础连接器、单 Owner 连续性、基本撤权与导出；基础安全不人为阉割 |
| 团队 | space、角色、认领/交接、绑定来源的决定、基础审计、标准部署和连接器支持 |
| 企业 | 生命周期/SCIM、策略分配、企业留存/SIEM、客户密钥系统、升级与支持协议 |

前提是完成 Anyvia 逐文件、依赖和版权归属审查。不能假定全仓 MIT、可以统一重许可。作为对照，n8n 的 SUL/fair-code 和 Dify 的附加许可条件，也说明“源码可见”不等于可任意嵌入商业 SaaS。[docs.n8n.io](https://docs.n8n.io/n8n-community-license?utm_source=chatgpt.com)

### 2. 定价假设

以下仅用于验证，不是建议立即对外报价：

| 项目 | 国内测试区间 | 国际测试区间 | 范围 |
|---|---:|---:|---|
| 4–6 周限定试点 | ¥5,000–15,000 | US$1,000–3,000 | 标准集成、基线、结果报告；模型/IaaS由客户承担 |
| 团队续用 | ¥1,500–3,000/月 | US$250–500/月 | 一个部署、少数标准来源/空间、合理处理量 |
| 企业年费探索 | ¥60,000–120,000/年 | US$12,000–24,000/年 | 真实目录治理、审计、升级支持；价值与成本须成立 |

这些区间不是市场行情，也不是汇率换算结果。

**主计价单位建议：部署/组织基础费＋受管业务任务档位＋约定服务。**

不要只按 seat，也不建议按批准次数收费：

- 审批人和只读参与人尽量免费；
- 一个业务任务按稳定来源 task ID 去重；
- 重试、回调、通知和多次审批不重复收费；
- 纯只读同步不算收费处置量；
- 提供预购档位或月度封顶，避免上游重试风暴放大账单。

还要防止一种假阳性：客户付了定制咨询费，并不证明他愿意持续购买标准产品。

### 3. ROI：分清人工、等待与现金

建议公式：

\[
B=N\times\frac{\Delta m}{60}\times C\times\alpha
+\text{已验证返工节约}
+\text{实际取消的旧费用}
+\text{有证据的业务收益}
\]

\[
TCO=\text{订阅费}+\text{增量资源费}+\text{运维工时成本}
+\frac{\text{实施成本}}{\text{摊销月数}}
\]

其中：

- \(N\)：合格处置事件数；
- \(\Delta m\)：每次减少的**实际人工分钟**；
- \(C\)：全成本小时费率；
- \(\alpha\)：可真正转为产出或成本变化的比例，需要客户验证。

风险避免收益没有历史概率和损失证据时记零，不能靠主观估值填补亏损。

**一个明确虚构、偏保守的算例：**

| 项目 | 假设 |
|---|---:|
| 每月合格事件 | 400 次 |
| 每次减少人工时间 | 6 分钟 |
| 全成本小时费率 | ¥200 |
| 可兑现比例 | 40% |
| 月度价值 | **¥3,200** |
| 软件＋基础设施 | ¥3,300 |
| 新增运维 | 4小时×¥200＝¥800 |
| 实施摊销 | ¥12,000÷12＝¥1,000 |
| 总月成本 | **¥5,100** |
| 净价值 | **−¥1,900/月** |
| 预算论证 ROI | **约−37.3%** |

即使每次墙钟等待减少 45 分钟，合计减少 300 个任务小时，也不能把 300 小时再乘时薪加进去。人可能在等待时做其他工作。

在这个算例里，单靠人工时间价值，大约需要 **638 次合格事件/月**才能平衡。并且如果没有实际减少现金支出，所谓价值仍主要是可用产能估值。

**不是每个混用 Agent 的团队都值得服务。**

供应方也应计入创始人支持、安全问卷、升级和连接器排障工时。建议验证：标准新客户介入不超过 2 人日，稳定后每客户每月支持不超过 4 小时，拟售年价至少覆盖预计直接交付与支持成本的 3 倍。

---

## 七、防御性：真正可能积累的东西

| 要素 | 判断 |
|---|---|
| 多模型列表、移动通知、语音和小屏 | 易被覆盖，可以改善体验，不能承担企业差异的主论证 |
| 协议与 SDK | 有利于接入，但公开协议容易复制；MCP/ACP 不自动统一批准语义 |
| 连接器数量 | 数量越多，维护面越大；应积累真实恢复、撤权、批准的兼容证据 |
| 通用策略引擎 | RBAC/ABAC 本身可复制；没有实际强制点的规则只是提示 |
| journal 和持久任务 | 是基础设施，不是独有壁垒；价值在真实故障下正确处理未知和冲突 |
| 客户流程与交付 | 可能积累职责映射、运行手册、低升级成本和续费关系；也可能退化成咨询 |
| 客户数据 | 不能默认跨客户汇聚敏感记录；可积累获准使用的脱敏故障模式与兼容经验 |

最值得积累的是：

> **来源语义、组织流程、真实故障恢复之间长期维护的合同与证据。**

但目前它仍是潜在差异，尚不是护城河。

必须持续验证两个风险：厂商开始支持第三方 Agent；客户的多 Agent 并行可能只是选型过渡期。一旦客户统一到一个原生平台，Anyvia 的跨源价值可能消失。

---

## 八、未来 90 天如何验证

**以下是建议，不构成实施、客户联系、部署或报价授权。**  
以 2026-10-26 为基准，90 天截止 **2027-01-24**。

### 1. 分阶段门槛

| 阶段 | 工作 | 建议通过条件 | 停止/收缩条件 |
|---|---|---|---|
| **D1–15：验证问题** | 访谈15家，至少8家展示两周真实事件；同时访问用户、预算与安全负责人 | 至少5家存在重复跨源处置负担；至少3家愿讨论有价试点 | 找不到3家真实跨人问题；主要是模型效果或个人手机看消息 |
| **D16–30：验证来源与购买前提** | 两来源、一IM、一真实IdP，先只读；建立能力矩阵与对照基线 | 稳定授权接口；目标跨人批准获来源认可；每来源至少50个审批/恢复样本，真实与受控故障分开记录；目标流程约90%可闭环 | 服务资格、接口或跨人批准不成立；只能抓屏/模拟点击；高频事件大量需回原界面重做 |
| **D31–60：真实窄试点** | 3家，每家10–25用户、至少100个合格事件；基线与使用期对照 | 至少2家实际协调工时下降≥25%，返工/失败不增加；≥60%范围内事件进入系统 | 只减少点击或无人工作的等待；额外维护状态；完善后的bot同样有效 |
| **D61–90：付费与复制** | 明确范围价格，做共同升级，让客户管理员独立运营 | 至少2家实际付费，至少1家确认续用或扩项目；标准部署≤2人日，稳定支持≤4小时/客户/月，无长期fork | 只有免费兴趣；付款仅是独有定制；多数客户需大量专属适配；价格覆盖不了支持 |

25%、60%、90%都是建议的实验门槛，**不是 Anyvia 已实现的效果**。试点样本较小，应逐客户展示分布、失败和工作类型，不能外推成市场降本结论。

### 2. 技术硬门槛

- 两人争抢、重复提交、旧按钮、撤权、参数变化、网断、重启、取消竞态都必须有可复核结果。
- Anyvia 入口撤权与来源在途取消分开测量；离线 Host 恢复前重新验证权限。
- 原生请求、参数版本、批准身份、来源确认之间可关联。
- **错误授权、越权披露、重复外部写入、未知伪装成功，任何一项出现就暂停受影响写入路径。**
- 自身队列延迟与端到端延迟同时报告，不能把 provider 失联从指标中删掉。
- 完成 72 小时真实混合长稳及故障恢复，但不能因此宣称生产 HA/SLA。
- 原完整容量/SLO FAIL 持续保留，只在已限定轮廓中新增验收证据。
- 至少演练一次标准升级、回滚、备份恢复与证据导出。

### 3. 对照必须公平

让客户选自己最愿意继续使用的替代：原生企业功能、Port、Omnara、n8n，或 IM＋脚本＋IAM。

对于脚本基线，可以允许平台工程师花最多 2 人日完善。不要拿精心打磨的 Anyvia 和一个故意简陋的 webhook 演示比较。

应比较：

- 实际人工处理分钟；
- 周转时间与积压；
- 返工、误处置与重复执行；
- 管理员和供应商维护工时；
- 上游模型/执行费用；
- 客户是否愿意继续付费。

### 4. 五个足以推翻路线的结果

1. 两种 Agent 只是采购分散，几乎没有跨人协作。
2. 现有平台或脚本以更低增量成本达到相同结果。
3. 来源不提供稳定、获授权的批准与执行查询语义。
4. VPC 交付变成每户定制，无法重复销售。
5. 用户喜欢，但始终无人承担预算和采购责任。

这些情况出现时，应停止扩连接器和平台功能，保留已验证的个人能力与基础资产。

---

## 九、现在需要你决定的四件事

1. **首个市场和渠道**：前 90 天选哪一个交付市场、哪一条 IM 通路；访谈可以跨市场，交付不要同时铺开。
2. **是否接受这个窄定位**：只做研发团队的人工介入与交接，首批排除统一工作台、自营算力和生产高风险执行。
3. **是否接受标准 VPC 交付假设**：如果客户不为私有边界付费、支持成本又过高，允许停止或更换部署模式。
4. **投入上限与否决规则**：确定 90 天可投入的人力和预算，并接受“两家真实付费＋可复制交付”未通过，就不扩大企业产品线。

**值得争取的不是“Anyvia 已经具备企业功能”的证明，而是两家客户愿意持续购买同一种、可重复交付的跨 Agent 处置结果。**