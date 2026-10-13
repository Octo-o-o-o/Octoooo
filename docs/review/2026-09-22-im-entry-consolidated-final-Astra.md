# Anyvia：远程 Agent 可靠性与飞书 IM 入口融合终稿（Astra）

> 2026-09-23 最新：[受控原生与真实飞书新会话结果](2026-09-23-im-entry-owned-runtime-result-Astra.md)。真实本人私聊 `/new` 已完成，原消息下收到 `ANYVIA_FEISHU_TRIAL_OK`；一次性额度、续问/steer 拒绝、重启查询、撤权均通过。07:39 最新 gate 1359 默认 / 48 Chromium exit 0。模型累计 5/8，余下 3 次；手机完成显示已由本人确认，合成查询/中文分页/分项撤权已补验；完整平台矩阵和全 C3 仍未验收。临时渠道/实例已停止、授权撤销；正式 Anyvia 应用保留，未部署常驻服务。以下旧阶段结论保留历史口径，不能覆盖此状态。

> 日期：2026-09-22。状态更新：C0 已实施并完成[本轮复核](2026-09-22-im-entry-C0-review-Astra.md)；C1/C2 与 C3 新会话子集已有受限候选，并完成[复核与修复](2026-09-22-im-entry-C1-C3-review-Astra.md)；完整 C3 续问/steer 与真实首版仍未验收，未提交或部署。本轮[连续收尾结果](2026-09-22-im-entry-C1-C3-closure-Astra.md)记录后续修复、原生协议缺口及真实验收阻塞；下文原调研事实保留当时口径。
> 本文是本次 codex-remote-feishu 借鉴与 IM 入口工作的唯一方案入口。它补充[架构终稿](2026-09-22-architecture-consolidated-final.md)，不替代全项目架构、现有授权合同或已完成实现。
> 最新状态：本地收尾已[复核](2026-09-22-im-entry-C1-C3-closure-review-Astra.md)，未发现新增确定代码缺陷；下一步使用[真实验收 Prompt 与最少信息表](2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md)，先验 C1/C2，再条件性验证新会话。完整 C3 仍未完成。

> 此前收尾交接：[连续收尾 prompt](2026-09-22-im-entry-C1-C3-CLOSURE-PROMPT-Astra.md)，用于吸收复核修复、补齐可证明的 C3 条件及真实验收。以下此前交接描述保留历史语义。

> 此前实施交接：[首版连续实施 prompt](2026-09-22-im-entry-C1-C3-IMPL-PROMPT-Astra.md)。原 [C0 prompt](2026-09-22-im-entry-IMPL-PROMPT-Astra.md) 仅作历史；后续 prompt 由用户在实施会话采纳，不在 review 中自动启动。

## 1. 最终决定

**把飞书作为 Anyvia 的可选 Surface 入口，复用已有网关、查询授权、AgentInput 与原生控制适配器。先验证控制基础，再交付私聊只读入口，随后增加受控文字续问。**

本次不以“功能全搬过来”定义完整。完整指每项被采纳的功能都有身份、权限、状态、持久化、失败恢复和验收边界；暂不做的能力也有明确理由与进入条件。

最有实际价值的增量是：

1. 协议兼容和 Gateway 自主推进的证据，避免依据报告疑点直接改代码。
2. IM 操作者、安装、受众和会话选择分离；复用 Device 调用契约，保持现有对象授权。
3. 持久 inbox、原请求回复锚点、卡片动作版本和投递 outbox，让断线、重启、旧按钮不会变成重复 Agent 工作。
4. 逐步把原生控制事件接入同一状态更新路径，保留精确查询补偿；只将需要关注的变化投影成 Activity。
5. 工程上增加有状态协议负例、安装恢复和按影响运行的检查，不搬入对方整个协作工具链。

**不把第二个 Agent、附件、群聊、审批或进程托管作为飞书只读入口的前置条件。** Pro 第二份“最后才做飞书”的顺序过重；反过来，Fable 将只读、续问和多种快捷控制都放在“首期”的表述也过宽。本文分开交付。

## 2. 输入、证据与权威关系

### 2.1 已全文读取的三份新材料

| 标识 | 文件 | 行数 | SHA-256 |
|---|---|---:|---|
| P-A | [Pro 原文件](</Users/wangyixiao/Downloads/Anyvia_Codex_Remote_Feishu_Review_2026-09-22.md>) | 1254 | `35e3f5617c28f5b5f6795afb7cf8f18c09e8d3802c8fd12bb60169d522f8159c` |
| P-B | [Pro 带 (1) 文件](</Users/wangyixiao/Downloads/Anyvia_Codex_Remote_Feishu_Review_2026-09-22 (1).md>) | 1320 | `71d3b1bf8446cccfac1cd998f2f37039fcdf160304ef05415c22a5c1c54cf787` |
| F | [Fable 方案](../plan/2026-09-22-codex-remote-feishu-borrowing-assessment.fable.md) | 221 | `a1a2521477af65194a1bda8969ca76fdee47587b794dbc83f7f0fd5ae5216fdb` |

同时对照原 [Astra 方案](../plan/2026-09-22-codex-remote-feishu-borrowing-assessment-Astra.md)（A，582 行，SHA-256 `77bccb00f68ed67cc83eb6d9b57d1fcf466520544e63b3af254f1bd271099423`）与其[外部文件清单](../plan/2026-09-22-codex-remote-feishu-file-inventory-Astra.md)。以上四份方案在本主题的实施决策上由本文 supersede；源文件保留作历史材料，不叠加执行其中的 prompt。

三份新材料共 2795 行，已分段完整读取，包括验收、交接与引用索引；不是仅阅读摘要。原评估的外部仓库文件清单仍是覆盖说明，不是逐行安全审计证明。没有为本次融合再次逐行审计外部仓库全部代码，也没有声称这样做过。

### 2.2 本次重新确认的基线

- Anyvia 当前 HEAD：`251f7134dd29623b29090979e996958b108d069f`。本地含未提交的 `agent-input.ts`、相关测试、Linux 显示端及文档改动；当前工作树事实优先于 Pro 的纯 GitHub 提交观察。
- 参考仓库：`ca36799e6390cb8379e7649b78c3750e7757f86b`。本地阅读副本 `/tmp/codex-remote-feishu-astra-20260922`；临时副本不是持久交付依赖。
- 本机实际 CLI：`/Users/wangyixiao/.local/bin/codex`，`codex-cli 0.153.3`。
- 查得 `tests/*.test.ts` 68 个文件。未运行测试发现器或完整测试，**不把 Fable 的 830 个 it() 当作本轮执行数、通过数或覆盖证明**。
- 本次运行了版本查询、stable/experimental schema 导出及两次隔离 stdio 握手探针；没有调用模型、读取真实会话、运行真实任务、连接飞书或启动生产网关。

判定口径：源码确认实现及调用链；协议探针只证明该版本、该传输、该请求的观察；真实渠道可用性仍需飞书实测。下文“建议”不是已实现事实。

## 3. 关键事实裁决与硬矛盾

下表为 18 项承重事实裁决：**确认 8、证伪 2、部分成立 5、未验证 3**。设计取舍另见 §4，不将设计喜好计作已证实事实。

| ID | 主张、来源 | 终审 | 依据及影响 |
|---|---|---|---|
| V01 | 持久队列、幂等、未知冻结、人工核对已存在；四稿 | 确认 | `src/agent-input.ts` 的构造、submit/action/process/reconcile；沿用现有权威，不再建 QueueService |
| V02 | Gateway 未接 `AgentInput.start()`；P-B §7.4 的疑点 | 证伪 | 当前 `Gateway.start()` → `startAudioSweep()` → `agentInputInternal.start()`；stop 首先停止 AgentInput。否定“缺接线”的推断，仍保留无人查询时自动出队的行为测试 |
| V03 | 无 experimentalApi 必然导致本机轮次分页被拒；P-A §1.3/F01 的风险推演 | 证伪 | 对“必然”不成立。0.153.3 stable schema 含方法；启用/不启用能力均返回 `thread not loaded`，不是能力门禁错误。P-A 自身已注明未复现，本稿不将其风险描述改写成作者声称的线上 bug |
| V04 | 当前控制层没有向上通知事件接口；两份 Pro | 确认 | `codex-control.ts` 处理 RPC 与反向 request，非数字 id 的普通 notification 返回；事件化属于实际增量 |
| V05 | 新建 read-only 可证明 adopt/resume 也只读；隐含假设 | 部分成立 | create 指定 sandbox/approvalPolicy；resume 仅 threadId，NativeThread 无完整策略证据。前半确认，后半无证据，须单列策略核验 |
| V06 | 新入口可复用既有设备授权；F/A | 部分成立 | 可复用 Device 调用语义、grant、投影；IM actor/chat 不等于 DeviceInstallation。需显式映射和撤销代际，不能字符串拼接即授权 |
| V07 | 六位配对码可原样用于 IM；F §6 | 部分成立 | 当前发起与 token 回传绑定 WS session；可复用 owner 审批和 Store 原语，需桥接入口与批准回调，不自调 WS、不向聊天发送设备 token |
| V08 | NativePush 加 im provider 即可发富卡片；F §6.2 | 部分成立 | `PushProvider` 只有 apns/fcm/harmony；`PushNotice` 固定为通用唤醒文案且注册限手机/平板。复用授权/路由原则，IM 另设内容投递端口 |
| V09 | 原生反向请求被拒，未完成真实审批 handoff；四稿 | 确认 | adapter 回 -32601；“Use native approval interface”只是错误文案，没有另一 UI 的接管证明 |
| V10 | 每 surface FIFO 就能保证平台事件因果顺序；F #1 | 部分成立 | 仅能保存本地接纳顺序；平台先送 reaction 时 FIFO 无法恢复先前消息。未知关联应拒绝或有限暂存，不猜目标 |
| V11 | 对方入站去重可耐受进程重启；两份 Pro 的反例 | 确认 | `inbound_lane.go` 是内存 map/TTL；不能把快速 ACK 和内存 lane 提升为耐久受理 |
| V12 | 当前结果按提交设备及绑定身份隔离；四稿 | 确认 | AgentInput.messages/get 的 device_id、identity 校验；不可直接移除过滤实现“跨端共享” |
| V13 | 精确分页与 full hydration 已有；两份 Pro | 确认 | lookupTurn 游标循环/数量/时间限制，非 full 拒绝；事件化不能删除此恢复路径 |
| V14 | 对方代码有可直接复制的项目许可证 | 未验证 | 本次 tracked LICENSE/license 文件查询无结果；尚无可核验复制授权。本方案只借机制并独立实现，不扩大成完整法律判断 |
| V15 | 30KB、5 table、3 秒、CardKit 14 天等可直接作为 Anyvia 平台保证；F | 未验证 | 外部代码/调研记录不是本项目真实应用的当前合同；数字作为候选参数，锁定平台 API/SDK 后核对和实测 |
| V16 | Claude headless 是 P7 最短且可完整替代 Codex 的方案；F #22 | 未验证 | 可作为首选调查候选；未对 Anyvia 运行协议、许可、恢复或性能做对比验证，不承诺“最短” |
| V17 | 实例独占声明、loopback、进程内 busy 不等于外部 writer fencing；两份 Pro | 确认 | 当前注册与锁的范围可查；先单 worker/专属实例约束，不上分布式锁来假装解决 |
| V18 | 官方 Node SDK 许可可以独立于参考项目核查；F 待查 | 确认 | 本次官方仓库 package.json 为 1.74.0、MIT，并有 LICENSE；这不是 npm 最新版或所有传递依赖已审计的声明 |

### 3.1 协议探针的准确结论

本次用独立临时 `CODEX_HOME` 启动并回收两个 stdio App Server，只发 `initialize`、`initialized`、`thread/turns/list`，目标为不存在的 UUID。两组初始化成功；省略和设置 `experimentalApi:true` 的查询都返回 `-32600 / thread not loaded`。未创建 thread、未发 turn/start、未访问私人会话。

[当前官方 App Server 文档](https://learn.chatgpt.com/docs/app-server)仍将该方法列为 experimental，并说明实验能力 opt-in。**两者存在版本/接口行为差异**。探针不能证明真实已有线程的全文查询成功，也没有验证当前项目的 WebSocket 路径；它足以阻止“仅凭网站文档必改初始化”的结论。实施时记录本机版本、schema 和实际 WS fixture；必要时在受支持版本声明能力，方法白名单继续限制调用。不添加默认全历史读取作为省事回退。

### 3.2 生命周期的准确结论

启动已接线但放在音频清扫方法里，职责命名不理想。`AgentInput.start()` 本身没有幂等防护，stop 标记不会由 start 复位；当前 Gateway 外层有 started/audioSweepTimer 防重复，不能凭服务局部形状断言重复定时器已经发生。先验证真实生命周期与错误清理。只有测试表明缺陷，或明确拆出统一启动/停止职责时再做最小修改，不顺带重写控制层。

## 4. 全部建议的取舍与归并

编号对应 F §4 的 42 项和 A §4 的 50 项；P-A/P-B 按章节标识。重复建议合并，来源中的所有能力类别、工程和验收建议均有落点，不逐字复制重复论证。

| 主题与来源 | 最终决定 | 实施位置 / 条件 |
|---|---|---|
| 原生环境复用、三层语言、唯一状态拥有者；A01–04，P-A §3/6.1，P-B §2/3 | 采纳 | 单网关；Channel 处理平台，AgentInput 处理命令，AgentControl 处理原生协议 |
| 能力协商、未知拒绝、显式 false、版本与实例证据；F23，A03，Pro §4/6 | 改造采纳 | 对齐架构终稿五项交集与六类拒绝原因；技术 support 三态是内部事实，不另造竞争的客户端状态集 |
| 目标、输入、策略冻结；F24–25，A07，Pro §5/6/9 | 采纳 | 当前文字沿用原队列；模型/素材实际加入时才增相应字段，不提前实现通用 InputBundle 平台 |
| 持久 inbox + 顺序域；F1–2，A14/18，Pro §6.8/7.3 | 改造采纳 | ACK 前落盘；真实 SDK 的 ACK/异常传播为上线门禁；FIFO 只保证本地顺序 |
| reply、点赞、steerall；F3–4/14，A08–09 | 收紧 | 普通文字和引用回复默认 queue；steer 显式按钮+确认。首期 reaction 无控制副作用，不做 /steerall、不做只 @ 切主入口 |
| 图片暂存/引用展开/转发；F5/13，A24–25，Pro 附件章 | 延后 | 后续绑定草稿和精确目标；只为引用机器人锚点无需抓取被引正文。确需上下文才依权限回查 parent/root；不把转发当授权 |
| 回复锚点、分片、少打扰、notice 合并；F6/9–10/18，A20–23 | 采纳 | 原命令固定受众；首期文本/简卡，终态不被进度覆盖，quiet/normal 足够 |
| 卡片代际、message 映射、回调 fail-closed；F7–8，A11/19 | 采纳 | 持久 binding generation + 动作/对象 revision；不必因网关每次重启就让全部仍有效卡失效 |
| 菜单 key 简化；F11 | 不照抄归一化 | 使用闭集命令名+不透明服务端 token；“去掉非字母数字”会碰撞，不适合保存身份/参数 |
| 群聊、多 bot、primary；F12，A05，Pro IM章 | 延后且收紧 | 首期拒绝群控制和敏感群推送；以后显式 actor 与 audience 授权，不照抄共享 room workspace/自动 primary |
| 卡片预算、CardKit/流式限制；F15/20，A22 | 方法采纳、数值待验 | 最终 envelope UTF-8 字节、组件限制、真实 create/reply/patch；首期不做 token 流式卡 |
| timeout、call broker、权限冷却；F16–17，A15–16 | 采纳 | SDK 边界集中处理；按平台/资源限流；设置重试上限和可见诊断。不宣称参考 Priority 字段已实现调度 |
| delta 合并、终态保留、背压；F28，A17–18，Pro 事件章 | 采纳原则、分期 | 首期合并卡片进度；原生事件在 C2 做，不复制 75ms/16KiB 等默认值当产品 SLO |
| 审批与问题回程；F21/I5，A12，Pro 请求章 | 拆成独立能力 | answerQuestion 与 approvePermission 分开；两者首期均关闭，不能照搬四值 decision 为全后端通用合同 |
| Claude 驱动八类协议坑；F22/§7，A01/03，P-B C | 留给架构 P7 | 只作协议测试线索；默认权限、不改私人配置、精确 resume/cwd、锁定版本。无需先做才能上 IM |
| 本地优先、handoff、claims；F26，A07/19，Pro ownership章 | 延后 | 当前专属实例；多设备可向同一网关提交，但原生单 writer。没有可信本地事件就不自动抢/交还 |
| 损坏只读降级；F29，A33–34，Pro 存储章 | 采纳增量故障验收 | 已有 SQLite/backup 不证明新增 inbox 满盘也安全；不换 JSON store，不做备用内存受理 |
| MCP 文件出口、不可变预览、临时链接；F19/30/33，A26–27/50 | 延后 | artifact_id+任务+受众绑定；先认证 Web/手机，再 IM；不让模型任填 path/chat，不把当前文件当历史 diff |
| 分层 ACK 与错误、配置入口/最小 scope、隔离 profile；A10/13/29–32 | 采纳 | 接纳/原生接受/执行完成/平台送达分别展示；复用 owner 配置与诊断，仅申请启用功能的权限，不新建模型配置中心 |
| 安装保留凭据、升级回滚、发行校验；F36–38，A41–44 | 并入 P8 | 不照搬自升级二进制 shim；数据库回滚与权限撤销须单独兼容，不盲恢复旧授权 |
| 状态机审计、文档生命周期；F39–41，A45–49，Pro 工程章 | 小范围采纳 | 状态 owner/阻塞出口/失败恢复/契约例子检查；沿用目录索引，不新增任务分级系统或全仓文档迁移 |
| 1000 行/max-lines；F42，A48，P-B §15.4 | 不设硬门禁 | 按事务/状态拥有者拆分；依赖方向和行为测试比行数更能发现风险 |
| strict mock、虚拟时钟、性质测试；A45–46，Pro 测试章 | 采纳 | 扩充现有 fixture；随机不变量仅限高价值模型；不能把 mock 变成独立业务实现 |
| CI、平台、安装 smoke；F36，A42/47，Pro 工程章 | 按影响采纳 | 当前 gate 保留，真实服务/真机/制品分层；不搬三平台重复全量测试 |
| 观测指标、同步 git 热点；A13/18，P-A F06/§13.6，P-B §12.7 | 先测后优化 | queued 年龄、native 查询数、事件循环延迟、unknown、outbox 年龄；不先设计高吞吐调度平台 |
| helper 流量与用量事实；两份 Pro | 采纳 | adapter 提供来源，展示可省略、诊断不失真；不从 JSON 外形猜 helper，不用 token delta 覆盖 quota |
| 控制结果与 Activity 桥接；P-A F08，P-B §9.5 | 采纳 | 控制终态权威仍在 AgentInput；Activity 只是授权注意力投影，复用架构 P4 的可靠派生方式 |
| 共享结果、全局读态；F红线5，A16，P-A F07，P-B §9.6 | 保留隔离、显式延后共享 | 会话可见≠其他入口正文可见；输入回执与 Activity 读态分开，不将卡片投递视为已读 |
| 中立接口只搬文件；Pro 接口示例 | 不足，按 P2 改造 | 需将 NativeThread.status/turn items 的 provider 解释移入 adapter；保留兼容导出只是迁移技巧 |
| 新建大协议、所有端立即改造；Pro 示例/多端矩阵 | 不照单实施 | 示例不是闭集 wire schema；先一个实际消费者与一个真实后端，不给旧端悄加未知字段 |
| 外部整体嵌入、Go 重写、内部 API 当 SDK；四稿 | 不采纳 | 双队列/双授权/许可不明；自行实现所需适配机制 |
| headless pool、通用 supervisor；F31，A35，Pro 托管章 | 延后 | 只有明确托管自有 child 才实现，不杀外部 Agent、不因断线自动 spawn |
| autowhip/autocontinue、UserShell、历史修补；F27，A37–39 | 不采纳 | 超过入口扩展范围；不把重试变成新模型工作、不改原生历史 |
| cloudflared、Bitable cron；F34–35，A28/40 | 不采纳 | 长连接无需公开 owner 端口；IM 不成为权威调度库，不新增隧道产品 |
| Claude 目录扫描；F32 | 不重复实现 | 现有 session-scan；超长路径规则仅在发现对应兼容问题时核对 |
| Issue tracker、issuectl/verifier/doc-sync、tree-hash safe-push、扫码建应用、singleturn、OpenCode/ACP；F未登记项 | 本期不采纳 | 沿用项目工作流；第二后端选型留 P7；首期手工应用配置，不复制或执行对方 AGENTS |

## 5. 目标架构与最小身份方案

### 5.1 单进程、两侧适配

```mermaid
flowchart LR
  IM[飞书私聊] --> T[Feishu transport]
  T --> B[Surface bridge / durable inbox]
  O[本地 Owner 管理面] --> I[绑定与显式授权]
  I --> B
  B --> Q[已有查询与 Assistant 用例]
  B --> A[已有 AgentInput]
  A --> C[中立 AgentControl / Codex adapter]
  C --> N[专属原生 Agent]
  A --> P[授权投影与可靠通知意图]
  Q --> X[IM outbox / projector]
  P --> X
  X --> T
```

transport 知道平台协议；bridge 知道 IM 身份、来源消息、路由与动作 token；用例只接受可信调用上下文；AgentControl 解释原生协议。平台 SDK 不进入 AgentInput，IM 不直接写 agent_messages、Activity 或授权表。Gateway 负责组装和生命周期，不新增第二个任务状态机。

建议模块 `src/channels/feishu/` 和少量 `src/channels/` 公共文件，按实际职责拆分，不预先创建通用插件体系。配置默认关闭；禁用时不加载 SDK、不建立连接，既有网关正常启动。

### 5.2 对旧 Astra 与 Fable 身份方案的修订

原 Astra 提议全局 `AuthenticatedSubject=device|channel` 并借用 device_id 字段；Fable 提议 `(bot,chat)` 就是设备。**首版都不原样采用。**

首版使用“由网关托管的 IM Surface 安装记录”，在既有 Device 调用契约下持独立、显式的查询/控制授权；它不是物理手机，不代表人的统一账号。新增渠道绑定保存下列独立维度：

| 维度 | 权威来源与生命周期 |
|---|---|
| application installation | provider、区域、app_id、所属 tenant；owner 配置与 SDK 已验证通道绑定 |
| actor | 受验证事件中的稳定平台用户标识及标识种类；昵称/邮箱不作键 |
| audience | 精确私聊 chat_id、space kind；消息只能发回批准的受众 |
| surface installation | 网关生成独立 installation/device_id；不是公开 app/chat 字符串的权限推导 |
| binding generation | owner 批准/撤销/重配对产生；撤销后旧事件、动作和待发正文失效 |
| route | 当前显式选择的逻辑 session + route revision；只影响未来输入 |

唯一绑定范围至少包含 `(provider, region, tenant, app, actor-id-kind, actor, private-chat)`。平台事件缺 tenant 等字段时，只能由**已验证连接的安装上下文**补齐，不能信正文自报，也不能把缺字段当通配符。群聊暂不创建绑定。

这不是给每个外部用户发 owner token。内部独立凭据/身份材料只存网关受控位置，随机值的 hash 可沿用 Device 的现有绑定机制，不能把 App Secret 当设备 token。渠道调用必须同时验证渠道绑定有效与 Device grant 有效；不可绕过前者只传 device_id。公开 Device API 不接受伪造 channel actor。

现有 `form_factor`、target、scope 均为闭集；`companion` 是架构产品 profile 意图，**不是当前可直接写入的 DeviceScope 或认证等级**。不要伪装成 mobile 以通过原生推送限制。C1 在内部安装 metadata 保存 channel 信息；若当前设备合同不能正确表达桥接身份，则做一个有版本的最小 Surface 扩展并补旧端负例，不能提交未知值或靠类型断言绕过。

### 5.3 配对、撤销与权限

1. owner 启用指定飞书应用；连接验证后，未绑定私聊只返回绑定说明，不透露项目、任务或用量。
2. bridge 创建短期 pairing challenge，冻结已验证 actor/audience/installation；复用六位码显示可行，但需有效期、尝试限额、一次消费。码只定位请求，不能单独授权。
3. owner 管理面展示租户/应用、用户标识、私聊受众、呈现上限及所申请范围，批准后原子建立安装、绑定与**显式 query grant**。不得先创建可访问的 legacy 模式设备再异步补 grant。
4. 必要的配对应用用例从当前 WS handler 中小范围提取；原 WS 路径仍调用同一用例，token 回传保持兼容。IM 的批准结果只发状态，不发任何设备/owner/app token。
5. 默认 summary、无控制 grant、无自动同步其它设备历史；允许项目/用量对象由 owner 选择。`auth_class` 由服务端及现有规则决定，IM 登录或配对不自动标 strong。
6. C3 独立授予项目控制与 steer；query grant、control grant、受众呈现分别裁决。IM 解绑、设备撤销和 owner 撤权均停止新敏感操作；已有原生副作用保持证据，绝不清 unknown。
7. App Secret 常规轮换不等于换 actor；使旧连接失效并重验。app/tenant 身份变化则隔离旧安装与绑定，不能按配置槽位名继承用户授权。

复用 `QueryAuthorization.replace/active/fingerprint` 的显式授权路径；新 IM 安装不得命中 legacy quota 的宽松兼容分支。已发到飞书的内容无法保证从通知、截图或平台缓存收回；撤权保证以后不发送/执行，旧卡片可尽力撤回或改为失效，不能承诺远端历史彻底删除。

## 6. 产品行为：每阶段只有一个可验证闭环

### 6.1 C1：私聊只读入口

提供绑定/解绑说明、`/help`、`/tasks`、`/attention`、`/usage`、`/unread` 与分页/刷新。复用确定性查询入口，不把任意私聊文本送给一个新增 LLM。未支持图片、语音、文件和群聊返回清楚限制，不下载后悄悄丢弃。

“只读”指不产生 Agent 输入、不修改任务/已读状态。首批不同时实现 read/dismiss 和主动推送，降低 durable action 与通知事务的组合复杂度。用户每次查询有原请求回复关联；可见对象仍由服务端裁剪。只读查询成功不称为“远程续问已完成”。

### 6.2 C2：订阅通知及有限 Activity 动作

用户/owner 明确订阅后推送需要处理、失败、完成等有意义变化；不默认广播全部 token 或重复进度。quiet/normal 两档即可。路由服务决定是否提示，授权服务决定能展示什么；使用稳定 `(event/intent, binding generation, view revision)` 投递标识。

read/dismiss 只在现有用例允许时开放；新卡片动作先持久受理，再调用既有变更用例。不因卡片送达、点击“展开”或飞书已读就把 Activity 标已读。相同 Activity 复用现有全局读态，控制请求的私有回执仍独立。

原生控制事件增强可在 C2 独立小批实施，但只读查询不依赖它。先做连接就绪/断开、可证实的轮次状态与终态；delta、计划、工具过程不是最低交付条件。RPC 回执与事件统一归并，终态缺正文时保留可诊断状态，由精确查询补齐，不靠 idle 推断完成。

### 6.3 C3：文字项目提问与续问

| 操作 | 语义 |
|---|---|
| `/projects`、`/use` | 仅授权目录；picker 带版本；选择不创建原生会话 |
| `/new <project>` | 明确新会话意图；正文确认后 submit(project_new)，接受后绑定 provisional logical session |
| 普通文字 | 有明确已绑定目标才 submit(session_append)，忙时 queued；无目标提示选择，不猜最近任务 |
| 引用机器人请求/结果 | 从 message binding 找精确目标；显示目标，默认下一轮 queue。来源不明不猜 |
| `/queue` | 只显示当前提交主体有权访问的请求；未开放共享正文时不显示别端私有内容 |
| 优先下一条 | promote；不调用 steer/interrupt |
| 撤回队列项 | 显式 cancel；平台撤回消息不自动取消，避免撤回事件丢失形成假承诺 |
| 补充当前轮 | 独立 steer grant，展示待补充原文、确认 token、message revision、expectedTurnId；不匹配拒绝并保留可解释状态 |
| `/stop` | 当前明确不支持原生 interrupt；不能显示成功，也不默认清队列 |
| unknown/paused | 展示“待核对/已暂停”与可用管理入口；IM 不自动 apply/bind/abandon，不重建线程 |

提交时冻结 route、正文和回复锚点；切换当前目标不影响已有排队内容和结果去向。steer 接受后消费原输入，不再普通出队；明确未接收才保留 queued，结果不明必须冻结。

发起于手机的会话可以被明确授权的 IM 选择，但**不自动共享手机的历史输入/输出**。共享会话正文属于架构 P7 的独立 visibility 设计；可以先继续同一原生上下文并仅返回本入口新输入对应的获准结果，界面必须说明历史可见性有限。

### 6.4 卡片与可操作状态

持久映射 `(installation,message_id) → binding/target/view_revision`。卡片只携带短期不透明 action token，不包含可相信的 cwd、endpoint、权限或自由收件人。

消费 token 时重验安装、actor、chat、binding generation、对象授权、对象 revision、expiry，以及必要的 turn/request ID；消费标记与业务动作幂等必须能恢复。一次 token 已执行而回复丢失，重放只返回原结果。签名正确不代表当前仍有权限。

旧选择器一律拒绝；明确锚定旧目标的结果卡可在权限仍有效时继续查询该目标，但绝不能自动作用于新选目标。终态 patch 与进度 patch 按同一 message 串行并做 revision 检查；卡片消失时保留命令和投递事实，不重新执行任务。

没有被验证可打开的原生深链，就给可执行的回主机说明；不得把一句“请回官方入口”写成完成 handoff。

## 7. 耐久受理、投递和失败恢复

### 7.1 最小存储记录

下表是逻辑责任，不要求每行新建一张表；复用现有安装/授权和日志，新增 SQLite migration 与必要索引即可。

| 记录 | 最少信息 / 唯一约束 |
|---|---|
| channel binding | 安装、actor、audience、device_id、generation、状态、批准范围/时间；批准的完整身份元组唯一 |
| inbox | 安装+平台事件 ID 唯一，payload hash、必要内容、received order、处理状态、稳定业务 UUID、有效期 |
| route/message binding | binding+space 选择版本；原消息 ID → 请求/会话/卡片 revision；不从当前 route 反推历史 |
| outbox | 稳定 delivery key、origin anchor、subject/generation、资源及投影版本、remote message ID、attempt/next-at/状态 |
| action token | 随机 nonce 的 hash、actor/audience、目标/版本、有效期、消费结果；不能只存在内存 |

C1 只建实际需要的绑定、inbox、回复 outbox/锚点；C2/C3 增动作和路由。未决 inbox/outbox/unknown 不按普通 TTL 删除。终态保留期、正文保留、去重 tombstone 分开；上线前配置具体有界值并在 runbook 说明，保留期必须覆盖平台已核验重投窗口。过期旧事件拒绝产生新控制副作用，不因 dedupe 记录清扫再次接受。

### 7.2 入站流程

验证传输/安装 → 白名单事件和体积限制 → 确定 actor/audience → 事务保存 inbox 与不可变业务 UUID → 达到可恢复点后 ACK → worker 按绑定顺序域执行。

SDK 可能自行处理 ACK：必须用锁定版本测试“handler resolve/reject、超时、连接关闭与重投”的真实关系。若 SDK 在持久化前不可控地成功 ACK，不能声称 durable acceptance；先解决受支持的确认边界，或明确降为不支持控制输入，不能通过假抛异常掩盖。缺失稳定事件标识的控制回调同样不盲执行。

慢引用抓取、附件、查询、模型执行均不进入 ACK 前事务。入站有大小/积压限制，满盘或队列满不能回复“已受理”；失败诊断不回显用户完整正文。未知关联的 reaction/reply 不绕过已有 message binding。

核心 submit 是第二个持久事务：inbox 在调用前已保存合法 UUID；核心已接纳而 inbox 未标完成的崩溃窗口，通过同 UUID+同正文取回原记录。不要仅以平台 message ID 冒充现有要求的 UUID，也不要每次 worker 重试随机生成新请求。一次事件多个业务动作时使用稳定独立 action ID，并保持动作表的内容冲突校验。

### 7.3 出站流程

同步查询：先以当前权限生成可恢复回复意图，再发平台消息。敏感正文发送前再次验证绑定/投影；尽量保存资源引用和 revision，避免无限保留过时正文。

主动通知：状态变化与待通知意图需在同一 SQLite 事务提交，或来自现有可证明可重放的持久日志。并入架构 P4 的意图机制，**不只在内存事件回调中 insert outbox 后就宣称消除了崩溃窗口**。

投递独立状态：pending → sending → confirmed；明确未受理可重试，结果不确定为 unknown，权限失效则 suppressed/revoked。平台成功但 message ID 落库前崩溃，只能用平台经过验证的幂等键/查询合同恢复；否则保留 unknown，不无限重发。任何通知失败都不能回滚 Agent delivered 或再 submit 用户任务。

对可定位原 message 的 patch 使用确定目标与版本；创建消息的重试不能按 patch 的安全性推断。429/权限拒绝/凭据失效/5xx/断线分别处理；退避有上限和下一次时间，权限修复可触发重新核验。超时不能统一视为“未发送”。

### 7.4 生命周期与隔离

单网关派发 worker；同状态目录重复启动应拒绝或有可验证的互斥。优先复用现有端口/启动约束，确有绕过路径才加本机实例锁；SQLite 事务不等于原生 side-effect 的跨进程 fencing。

Channel stop 先停止接纳，取消可取消的网络等待，等待有界在途清理后关闭 store；发送中的记录恢复为投递 unknown。AgentInput 原有 dispatching → delivery_unknown 不变。连接 generation 拒绝旧回调，持久 binding generation 管权限；两者不能合并。

当前 CodexControl 关闭对象后不自动恢复；C0 记录真实行为，C2 如增加重连则必须失效旧 pending、能力和状态证据。provider 不提供进程 ID 时标未知，不能用随机 epoch 宣称已认证原生实例。不得为重连自动新建替代 thread。

## 8. 权限、内容与后续能力

### 8.1 基础保护

- query/control/admin 分离；IM 内容永不转为 owner 配置命令。只读 observer 方法白名单不因控制层演进放宽。
- 各次敏感 await 后再核权；判定“发送前有效”不能保证已到平台的数据可被撤回。权限失效后不继续新发送。
- 对无权知道的对象不泄露名称、路径、存在性或原生 endpoint。卡片转发不转移授权；日志默认 ID/阶段/耗时/错误类别，不记录完整 prompt、secret 或文件正文。
- 保持当前新建只读策略，不将 IM 提问扩大为任意主机 shell。adopt/resume 的有效策略未知时不宣称只读，先核验适配合同；发现无法证明兼容的写路径则拒绝或保留观察。
- 技术能力的 supported/unsupported/unknown 与主体授权、设备交互能力、原生状态分别判断；缺能力不替代调用另一方法偷偷完成动作。

### 8.2 C4 附件与产物：有需求再做

先为 Web/手机建立任务产物访问，再接 IM；输入附件和输出产物分批可交付。artifact_id 绑定 command/session/turn、不可变内容 hash、存储位置、类型、大小、受众、TTL。服务端检查 realpath/符号链接、文件身份和读取时变化，不能仅检查扩展名。外部 URL 禁止任意内网抓取。

截图/语音/引用都是用户资料；转写是可编辑草稿，目标改变或迟到 ASR 不自动提交。绑定请求后内容不可原地替换。原生不支持附件就明确拒绝，不暗自通过 shell 下载。

产物出口由可信调用上下文唯一确定任务与收件人，不依“最近活跃实例”猜测。默认使用既有认证 Web，不新增公开隧道。确需临时链接时再设计授权交换、受众、TTL、撤销与预取；不采用首个 GET 烧 token。任意 HTML 预览需安全隔离，不能同源运行用户输出。冻结 diff 只能引用当时内容。

### 8.3 C5 群聊、第二 IM、问题与审批

这些是不同功能，不绑成一期。第二 IM 以真实平台能力验证最小 channel port；不宣称只换域名支持 Lark。群聊需 actor 控制权和 audience 阅读权分别成立，新增成员/退出/撤权的行为明确后再开放；@ 只表示唤起，不是授权。

问题回答须原生 question ID、选项/文本、轮次、过期和一次消费；工具审批还须操作风险、权限范围、原生 request 版本与最终处置证据。不能把 answerQuestion 与 approvePermission 合为 `requestRespond=true` 即全部开放，不能因 Claude 已能续问就自动允许审批。

Claude 的 stream-json、握手超时、settings 隔离、resume cwd、两阶段 tool request、error/result 差异是 P7 的测试线索。CLI 标志和协议以实际锁定版本核验；禁止借 bypass permissions 或复制私有配置。托管自有 child 才承担回收，外部实例只连接和诊断。

## 9. 工程落点、次序与回滚

### 9.1 与架构总计划的依赖

| 本专题阶段 | 完整交付边界 | 前置与不依赖 |
|---|---|---|
| C0 控制基础核查 | WS 严格 fixture、Gateway 无客户端自动推进/停机/恢复测试；按实证最小修复；协议版本记录 | 当前候选先确认；不依赖 IM、P7，也不展开所有事件/接口重构 |
| C1 私聊只读入口 | 可配置/禁用、owner 绑定、显式 grant、查询、持久回复、撤权、健康诊断；真实飞书查询闭环 | 最小身份/查询合同；遵循 P1 发布边界，不必等全项目 P1/P3 全完；不依赖第二 Agent/产物 |
| C2 可靠通知与有限动作 | opt-in 通知、read/dismiss 幂等、可靠意图、旧卡失效；原生事件增强可另切小批 | 可靠提醒复用 P4 或等价已验证持久意图；事件增强衔接 P2，不大规模改所有客户端 |
| C3 受控文字交互 | catalog/use/new、submit/queue、promote/cancel、显式 steer 与原锚点终态 | C0、C1；复用 P2 中立端口及策略核验；P2 未就绪先完成所需最小边界，不能绕过写权门禁 |
| C4 附件/产物 | 一个真实任务产物安全获取，再逐步做输入素材/IM 投递 | 独立资源合同与真实需求；不阻塞 C1/C3 |
| C5 条件性扩展 | 第二 IM、群聊、问题回程或审批各自独立立项验收 | 真实平台/原生能力和授权合同分别具备 |
| 发行与运维 | disable/upgrade/rollback/配置保留、单 worker、支持矩阵、持续使用证据 | 并入 P8；每个阶段都做本阶段的安装恢复检查，不拖到最后 |

更新：C0 已完成并复核；C1/C2 与 C3 新会话子集已有本地受限候选，本轮复核修复四项问题，完整 gate 通过。完整 C3 的续问/steer 及真实首版尚未验收。下一轮按连续收尾 prompt 完成可证明的实现与真实验证，C4/C5 仍是条件性扩展。

### 9.2 具体文件责任

| 位置 | 改动责任 |
|---|---|
| `src/gateway.ts` | 生命周期和组装、owner 配对管理入口；不继续累积 IM 状态机 |
| `src/agent-input.ts`、现有测试 | 保留命令唯一权威、事务与 unknown；生命周期行为验证，随后按 P2 归一化 |
| `src/adapters/codex-control.ts`、`tests/codex-control.test.ts` | 严格握手/错误事实、实际协议版本、后续事件/epoch；不添加通用 shell |
| `src/authorization.ts`、`src/presentation.ts` | 复用显式授权/裁剪；仅抽真正复用的窄用例，不全局重写身份系统 |
| `src/channels/`（新增） | 绑定上下文、inbox/outbox、动作映射和内容投递端口 |
| `src/channels/feishu/`（新增） | SDK、已验证事件、API 限流/超时、卡片 envelope；不决定业务权限 |
| Activity/路由/持久 journal 相关现有模块 | 可靠通知意图与统一读态；按 P4 不变量实现 |
| `docs/contracts/`、`docs/README.md` | 每次契约/能力演进维护唯一现行说明；不改变旧 HTTP/WS/schema 的独立版本语义 |

### 9.3 SDK 与资源约束

候选为[官方 Node SDK](https://github.com/larksuite/node-sdk/blob/main/package.json)，本次主分支 package 1.74.0、[MIT LICENSE](https://github.com/larksuite/node-sdk/blob/main/LICENSE)。实施时核对实际 npm 制品、锁定精确版本及 lockfile，检查传递依赖；不把 main 的版本说成 npm 最新。

先用官方长连接和最小私聊收发权限；不用应用 self-manage、Drive、Bitable、群全量读取等无关 scope。不同区域使用受支持端点配置，不能仅替换域名当完成适配。owner 健康页显示 configured/connected/permission-missing/backlog/unknown 等事实，不输出 secret。

所有入口、outbox、每 message patch、结果字节与重试都有可配置上限。预算值由 fixture 边界测试及真实应用测量确定；终态保留、限流和超限恢复必须先定义。按 UTF-8 的最终 create/reply/patch 请求计量，含中文、emoji、转义、代码围栏与 JSON envelope；超过预算分片或提供获准详情入口，不能静默丢掉结果却标完整。

### 9.4 迁移与停用

新增表/字段使用版本迁移，不删除旧数据库、不要求重新配对。升级前备份并标最低可回滚版本；旧版本不能识别新表可保留，但不能忽略 unknown 或复活已撤授权。恢复备份须先核对撤销代际，不照搬二进制+config 回滚假设。

Channel 禁用立即停止新接收/推送并保留未决与审计，不影响原设备和原生队列。凭据无效只降级该渠道，不导致网关整体退出。卸载/清理策略由 owner 明确决定，默认不删除用户任务和恢复证据。

## 10. 验收矩阵与可观察证据

以下是目标测试，不是本轮已通过结果。保留已有有价值覆盖；同一不变量不在每个端重复全套实现。

| ID | 场景 | 必须观察到 | 阶段 |
|---|---|---|---|
| T01 | Gateway 启动后提交两条，关闭全部客户端，原生第一轮结束 | 第二条自主派发，不依赖 get/queue 手动 tick | C0 |
| T02 | 重启时 queued 与 dispatching 共存 | 合法 queued 按服务端推进；unknown 会话不重放 | C0 |
| T03 | 重复 start/stop、启动失败、待决 RPC 关闭 | 无多 timer/悬挂 socket/已关库回调；保留外部进程 | C0 |
| T04 | 实际版本的初始化、错误门禁、分页/full/循环 cursor | 与真实 schema 一致；拒绝 fixture 错客户端，不把网页风险当已复现 bug | C0 |
| T05 | create/adopt/resume 的策略、exclusive runtime | 记录真实边界；未知策略不包装成已证实安全 | C0 核查，C3 写入口门禁 |
| T06 | 未配对、错误 tenant/app/actor/chat、群聊 | 无项目/用量泄露、无副作用 | C1 |
| T07 | pairing 抢码、过期、重复批准、重绑/撤销 | 只由 owner 批准精确绑定；旧权限不继承，无 token 入聊天 | C1 |
| T08 | 新绑定第一次查询 | 显式 grant 已生效，不经过 legacy 广泛查询窗口 | C1 |
| T09 | inbox 前满盘/进程崩溃、提交后解析前崩溃 | 未持久化不声称受理；已落盘可恢复；核对真实 SDK ACK | C1/C3 |
| T10 | 重复 event ID、同 ID 不同 payload、保留期后重投 | 一次效果/明确冲突；过期事件不产生新任务 | C1/C3 |
| T11 | 核心 submit 成功，inbox 未标完成时崩溃 | 相同 UUID/正文找回原命令，不新增 turn | C3 |
| T12 | 发送成功但 message ID 未保存、创建消息超时 | 投递 unknown 或经验证幂等恢复；Agent 不重跑 | C1–C3 |
| T13 | await 期间撤权、旧连接/旧卡/转发卡回调 | 不发新敏感内容、不执行旧动作；已发事实不伪装撤销 | C1–C3 |
| T14 | 从 A 切到 B，A 的旧 picker/结果/输入回执迟到 | 旧选择无效，精确 A 锚点不作用于 B | C3 |
| T15 | promote、cancel、错误 expectedTurnId、steer ACK 丢失 | promote 不打断；cancel 仅 queued；错误 turn 拒绝；unknown 不普通重排 | C3 |
| T16 | 同请求/不同正文、创建期间撤权、未知人工核对无 native 证据 | 保留原有幂等/冲突/撤权/核对负例 | C0/C3 |
| T17 | 手机与 IM 同会话、弱端/子设备、summary | 不取消 device_id+identity 隔离；只投授权事实 | C1/C3 |
| T18 | 原生完成事件先于 ACK、重复/迟到旧 epoch、正文不完整 | 单一状态归并；终态不倒退，查询补齐不重执行 | C2 事件批次 |
| T19 | 状态提交与 Activity/通知之间崩溃 | 可靠意图恢复一份提醒；不多次执行原生 | C2 |
| T20 | 429/401/权限拒绝/5xx、洪峰、慢客户端 | 有界积压/退避/诊断；非 IM 查询和终态不被拖死 | C1–C3 |
| T21 | 并发进度/终态 patch、删除原消息、超长中文代码块 | 不倒退、锚点明确、分片完整；不误报成功 | C1–C3 |
| T22 | Channel 禁用、SDK 未配、凭据轮换、升级中断 | 原产品可用，授权不复活、unknown 不重发 | 各阶段 |
| T23 | 真实飞书手机端绑定→查询→撤权 | 平台操作者、安装、授权范围和实际显示对应 | C1 实际可用门禁 |
| T24 | 真实飞书输入→AgentInput→精确原生轮次→原消息结果 | request/session/turn/message 链路可追踪；不等于任务质量已验收 | C3 实际可用门禁 |
| T25 | symlink/越界/错 MIME/过期素材/迟到转写 | 无越权取文件、无目标误投、无自动提交 | C4 |
| T26 | 群受众未授权、问题过期/重复、审批不支持 | 拒绝且不泄露；没有静默批准或假 handoff | C5 |

C0 使用现有 Vitest fixture 与临时 SQLite；必要时用可注入时钟。C1 使用真实 SDK 类型的模拟平台与生产解析路径，不维护测试专用解析器。C3 必须保留真实原生单独验收，缺账户/设备时交付可审阅代码及“未验”项，不把模拟结果写成完整上线。

实现批次运行受影响的定向测试、lint/typecheck；合并/发布按当前 required gate。`pnpm gate` 包含 lint、typecheck、Vitest、Chromium、e2e、build，但不代表飞书、原生 Agent 和全部硬件验收。本文是文档交付，没有运行产品测试，不把新计划需要的验证变成本轮已完成事项。

指标最小集：inbox 最老年龄/积压、拒绝原因、native ACK 时间、unknown 数及阶段、outbox 最老年龄/unknown、卡片 stale 拒绝、旧 epoch 丢弃、tick/native 查询量、event-loop lag。高基数 ID 放受控 trace，不作无限标签；不承诺未经测量的并发和延迟。

## 11. 来源与未完成项

本地事实按符号复查，行号会随并行修改变化：

- [Gateway](../../src/gateway.ts)：initializePersistence、start/stop、startAudioSweep、配对 handler、设备控制路由。
- [AgentInput](../../src/agent-input.ts)：start/stop、register/adopt/submit/action/reconcile、messages/get、process、turnResult。
- [CodexControl](../../src/adapters/codex-control.ts)与[wire tests](../../tests/codex-control.test.ts)：初始化、反向 request、分页、full 正文、错误分类。
- [授权](../../src/authorization.ts)、[类型](../../src/types.ts)、[NativePush](../../src/native-push.ts)：显式 grant、fingerprint、闭集 profile/scope、唤醒通知边界。
- [架构终稿](2026-09-22-architecture-consolidated-final.md)：三类调用方、P1/P2/P4/P7/P8 与共享权限。
- 外部固定提交：[agentproto/backend](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/core/agentproto/backend.go)、[inbound lane](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/adapter/feishu/gateway/inbound_lane.go)、[response tracker](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/app/wrapper/command_response_tracker.go)、[persisted state](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/app/daemon/app_persisted_state.go)。其他机制定位保留于旧 Astra 的全量能力登记及文件清单。

未完成、不得对外报通过：真实 Gateway 自主推进实测；真实 WS/native 完整轮次验证；飞书 ACK/重投/权限/限流/卡片边界；SDK 制品锁定和依赖核查；IM 身份扩展 conformance；真实飞书闭环；Claude 写入；附件、群聊、审批；制品升级和持续使用。已确认代码有能力与最终可用必须分别报告。

## 12. 实施会话建议

更新：建议继续刚才实施 C1–C3 的会话，保持 **GPT-6 Astra / High / 普通速度**，使用[连续收尾 prompt](2026-09-22-im-entry-C1-C3-CLOSURE-PROMPT-Astra.md)。先吸收本轮四项代码修复，再处理完整 C3 条件和真实平台验收；无需重新开工。

C0 复核重跑 8 files / 133 tests 通过，历史完整 gate 与 schema hash 已核验，未发现新增 C0 阻断问题。原文 §2/§3 的协议探针、§10/§11 的未验说明属于调研当时；后续已取得的软件证据以 [C0 结果](2026-09-22-im-entry-C0-result-Astra.md)和[复核记录](2026-09-22-im-entry-C0-review-Astra.md)为准。真实模型、飞书、策略和设备门禁仍未因此通过。

当前宿主提供该模型/档位；[官方模型目录](https://developers.openai.com/api/docs/models)将 Astra 用于复杂推理与编码。High 是本任务工程选择，不是性能基准结论。只有原会话不可恢复或候选不一致时才新开会话，并使用同一 prompt。不因任务变大自动启用多 Agent、独立 review 通道或监督交付。
