# codex-remote-feishu 借鉴评估与 Anyvia IM 入口方案 — Astra

> 日期：2026-09-22。状态：设计提案，未实施、未部署、未连接真实飞书应用。
>
> 目标项目：Anyvia，仓库目录仍为 Octoooo。
>
> 外部源码：`kxn/codex-remote-feishu`，固定提交 `ca36799e6390cb8379e7649b78c3750e7757f86b`。
>
> 本地基线：`251f7134dd29623b29090979e996958b108d069f` **加读取时的未提交工作区**；不能用该 HEAD 单独复现全部本地观察。
>
> 本文是专项补充，不替代 [09-22 多 Agent、多设备架构终稿](../review/2026-09-22-architecture-consolidated-final.md)。

## 1. 结论与建议

**建议把飞书作为 Anyvia 的首个 IM 交互入口，复用现有网关的事实、授权和命令队列；不把 codex-remote-feishu 整体引入，也不另建一个远程 Agent 调度系统。**

这个项目最有价值的部分，是把远程 AI 工作变成手机上可理解、可恢复、可继续的交互：选定工作区和会话、知道输入是否排队、看到精简进度、处理需要用户参与的问题、拿到产物，以及连接失败后知道下一步怎么办。这里的价值远大于“把模型回答转发到飞书”。

对 Anyvia 的具体价值分三层：

1. **立即可用的产品补充**：在已经打开的 IM 中查询任务和用量、接收重要提醒、查看授权摘要，降低打开专用客户端的频率。
2. **复用既有控制能力的新入口**：在已授权项目中发起新会话、向精确绑定的会话追加输入、看队列、取消未派发输入、主动选择 steer。核心执行语义继续由 Anyvia 决定。
3. **跨端共用的工程增强**：状态投影、错误合同、入站幂等、出站恢复、背压、能力协商和部署诊断同时惠及 Web、手机、桌面和专用屏。

首个交付切片应为：**飞书企业自建应用 + 私聊 + owner 显式绑定 + 授权任务/用量查询 + 一种重要状态提醒 + 撤权 + 持久化去重 + 发送结果查询。** 不以“机器人回复了一句”作为完成标准。随后再开放已有项目控制能力。

IM 入口也改变数据边界：一旦发送到平台，消息会进入第三方系统及其客户端。默认发送必要摘要，完整正文、文件和群聊共享独立授权；本地撤权不能承诺删除平台所有历史副本。

## 2. 证据、阅读范围与限制

### 2.1 固定范围

外部仓库通过本轮只读 clone 获取；提交时间为 `2026-09-11T08:53:18+08:00`。这只是获取到的默认分支快照，不是所有分支、历史版本、Issue 和 PR 的全集。

本轮对 **1,740 个 Git tracked 文件建立全量清单**，逐文件读取字节并提取类型、行数、声明/文档结构；其中 1,708 个 UTF-8 文本文件、32 个非 UTF-8 文件，文本合计 431,716 行。按文件命名和 `testkit/` 规则识别 629 个测试/测试辅助文件；该数不是测试用例数，更不是执行通过数。

阅读分层必须准确理解：

- **全量登记与结构检索**：覆盖上述全部 tracked 文件，包括文档、配置、工具脚本、生成前端和嵌入制品。
- **实现精读**：围绕输入、身份、目标绑定、队列、后端协议、恢复、限流、卡片、权限、安装升级等承重链路，读取具体控制流和相应测试。下文源码结论均附定位。
- **模块级评估**：所有一级产品/工程子系统都有取舍；历史文档、重复测试、生成代码以结构和相关条目核对。
- **没有完成 431,716 行逐行人工审计**，也没有对嵌入二进制反编译。全量清单不能替代这两件事。本报告是项目级完整借鉴方案，不将阅读登记包装为全仓安全审计。

全量路径与校验信息在 [文件覆盖附录](2026-09-22-codex-remote-feishu-file-inventory-Astra.md)。它用于复查覆盖与固定版本，不表示每个文件被逐行精读。

未运行外部 `go test`、未构建/安装其程序，未使用真实飞书、Codex、Claude 或 OpenCode 服务验收。测试源码和 CI 定义是设计证据，不能替代执行结果。本文也没有重新运行 Anyvia 产品门禁。

### 2.2 本项目基线及既有方案

检查了 `docs/README.md` 的 canonical 入口；本轮首次在 `docs/plan`、`docs/review`、`src`、`tests` 检索时，未找到既有同项目飞书专项评估。收尾时工作区出现另一份并行生成的 Fable 专项文档，本报告未读取或据此改写，保持本轮独立源码判断。私人历史执行日志不作为本次设计依据。

已有架构终稿明确：模块化单体、公共合同、来源/控制/交互能力分离、弱端投影、队列持久化、unknown 不重放。本文延续这些原则，新增的是 **Channel/IM 入口及其身份和投递问题**。不能为了接入飞书重启整仓重构。

读取时已有未提交改动，包括 `src/agent-input.ts`、相关控制测试、Linux display 和架构文档。本文引用的是读取时源码；不覆盖、不恢复、不提交这些工作。实施前重新核对候选。

### 2.3 许可和外部规范

`git ls-files '*LICENSE*' '*license*'` 在该外部快照没有结果。**未发现明确的项目许可证文件；不能推定为 MIT 或其他宽松许可。** 本文 A/B 都指设计/行为层面的借鉴，建议在 TypeScript 中独立实现；复制源码、资源或再分发其嵌入二进制之前另行确认许可。Go 依赖列表里的许可证不能替代项目自身授权。

已访问飞书官方事件配置、发送消息和更新卡片文档，但页面动态内容未被本轮工具完整提取，因此不把搜索摘要中的时限/配额作为已核验的官方合同。外部源码的 `30_000` 字节、75 ms 等值仅记作该项目的配置。实施时固定 SDK 版本，并通过官方正文和真实接口测试确认具体限制。

已读取 [飞书官方 Node SDK README](https://github.com/larksuite/node-sdk/blob/main/README.md)：提供 TypeScript 接口、消息 API、应用/域配置、token 管理等能力。Anyvia 可优先评估官方 SDK，保持其依赖可选；SDK 的具体 ACK 时序和异常传播必须做代码/故障测试，不能仅凭“官方 SDK”视为可靠性已解决。

## 3. 对方的理念、架构与产品范围

### 3.1 它真正解决的问题

它把“电脑上的工作现场”投影到飞书，而非仅开放一个模型聊天接口。工作区、原生会话、运行中的轮次、用户输入队列、当前交互卡片和宿主进程都有独立状态。这样的结构允许用户离开电脑后继续同一项工作。

实现骨架可概括为：

```text
飞书消息/卡片
  → Feishu Gateway：解析、身份、接收/回复上下文
  → Action：用户意图
  → Orchestrator：目标、排队、仲裁、交互与运行状态
  → agentproto.Command
  → Relay / Wrapper / backendRuntime
  → Codex JSON-RPC / Claude stream-json / OpenCode ACP

原生事件 → agentproto.Event → Orchestrator → EventContract
  → Projector → 飞书消息、进度卡片、终态、文件/预览
```

daemon、wrapper、install 等角色收敛到一个 Go 二进制的不同入口；WebSetup/Admin UI 则作为前端制品嵌入。它同时承担远程操作台、Agent 运行管理和安装运维产品的职责。

README 主要讲 Codex/Claude；当前代码额外存在 OpenCode ACP 的译码、profile、历史目录及测试。**代码范围比 README 广；三个后端不能据此视为能力完全相同。** `agentproto/backend.go` 中 OpenCode 默认能力没有 `TurnSteer`，`service_reply_auto_steer.go` 也明确拒绝其当前轮次追加。

### 3.2 值得吸收的设计思想

| 思想 | 对方实现依据 | 对 Anyvia 的意义 |
|---|---|---|
| 远程用户关心工作状态和下一步 | `orchestrator/service_surface*`、`service_snapshot*`、`service_command_menu.go` | IM 首页显示目标、状态和少数有效动作，避免照搬桌面所有控件 |
| 交互界面与执行目标分离 | `agentproto/prompt_dispatch.go` 的执行/来源 thread 与 surface binding policy | 切换查看对象不应把已排队输入改投新会话 |
| 原生协议差异在适配器处理 | `adapter/codex`、`adapter/claude`、`adapter/acp`、`wrapper/backend_runtime.go` | 扩展 Anyvia 的 AgentControl 时按能力实现，不把某后端语义塞进 IM |
| 用户输入、内部辅助流量、状态展示分开 | `agentproto/types.go` 的 Initiator/TrafficClass、`eventcontract/semantics.go` | 内部探测和摘要不能变成用户输入，也不能触发成功通知 |
| 展示更新策略是合同的一部分 | `eventcontract/message_delivery.go` | “新消息、更新当前卡片、线程回复”应显式表达，不能由渲染器猜 |
| 恢复是正常产品流程 | `app_recovery_pipeline.go`、`app_persisted_state.go` | 连接中断、状态加载失败和授权失效应有明确入口，不只写日志 |
| 安装到卸载也属于功能 | `app/install`、installer lifecycle workflows | Anyvia 应验证仓外安装、升级失败恢复和凭据保留，而不止开发目录能运行 |

### 3.3 它的取舍不一定适合本项目

对方愿意深入介入本机 Agent：包装编辑器二进制、管理 headless 进程、直接读取会话目录、支持 shell/审批/审阅/历史修补、安装升级、自动继续和 Bitable 调度。这解释了它的能力密度，也解释了大量状态机和兼容代码。

Anyvia 的优势是多来源、多设备、低打扰和权限受控的连续交互。应吸收交互和可靠性方法，保留 observe、受控续问和原生执行权限的差别。IM 的便利性不能成为接管所有本机 Agent 的理由。

另一个反例是“有 core 目录就完全平台无关”：对方 `core/control` 中有大量 `feishu_*` 类型，orchestrator 也存在飞书房间和菜单逻辑。其分层有价值，但不应逐目录复制为 Anyvia 的中立领域层。

## 4. 完整借鉴裁决表

分类：**A = 直接采纳设计原则/行为；B = 结合现有实现改造后采纳；C = 本方案不采用**。A 不代表直接拷贝代码，B 的远期条目不代表本期实施承诺。证据路径均相对于固定外部快照；本地现状证据见 §5。

| ID | 能力/工程点与源码入口 | Anyvia 当前定位 | 裁决与落点 |
|---|---|---|---|
| F01 | 原生环境复用；`wrapper/backend_runtime.go` | 已有专用 Codex 控制实例 | B：保留专用实例边界，IM 不另存模型密钥；后续由 Connector 扩展 |
| F02 | canonical 命令/事件；`core/agentproto` | 已有观察合同，控制仍含 Codex 类型 | B：衔接架构 P2；仅提取实际用到的中立端口 |
| F03 | 明示 backend 能力；`agentproto/backend.go` | 来源观察不等于可写 | B：按实例协商并与 policy 取交集，unknown=false |
| F04 | Gateway/Action/Projector 分工；`adapter/feishu/{gateway,projector}` | 尚无 IM adapter | B：新增可选 Channel 模块，执行继续复用核心 |
| F05 | 私聊/群聊 surface 分离；`feishuidentity/surface.go` | 设备身份已存在，IM 主体未有 | B：加入 tenant、app、actor、space 和 binding generation |
| F06 | 工作区/会话选择器；`service_target_picker*` | 已有受控项目/会话 catalog | B：只列授权对象；不从飞书自由输入 cwd 创建本机目录 |
| F07 | 冻结派发计划；`agentproto/prompt_dispatch.go`、`service_queue_binding.go` | 已有固定逻辑会话和输入哈希 | A：沿用并补 IM message/route revision，避免重复实现队列 |
| F08 | 排队、推进、steer 分离；`service_queue*` | 已有 FIFO/promote/steer/cancel | B：卡片逐一映射已有动作，能力不足时不显示 |
| F09 | 回复当前消息自动 steer；`service_reply_auto_steer.go` | 当前忙时默认 queue | C：默认不引入；引用回复只选目标，steer 仍需明确动作 |
| F10 | 原生响应 gate；`wrapper/command_response_tracker.go` | 已有 RPC 接受与 unknown | A：坚持 ACK、原生接受和完成分层 |
| F11 | owner 卡片检查；`core/owneridentity/owner_card.go` | 有授权代际与短期助手确认 | B：扩展到卡片 nonce、actor、受众、目标和版本绑定 |
| F12 | 审批/表单请求；`service_request*`、`projector/request*` | 当前控制 adapter 拒绝原生反向请求 | B：先做“需回原生端处理”的提示；可回答问题另立能力，审批不随之开放 |
| F13 | 结构化错误；`agentproto/error.go`、`api_error.go` | 已有 ClientError/来源健康 | A：错误给出层、阶段、稳定 code、trace 和可操作下一步 |
| F14 | Surface 串行入站；`gateway/inbound_lane.go` | 控制队列已持久化，IM 入站未有 | B：改为持久化 inbox，内存队列只作 worker 调度 |
| F15 | API CallBroker；`feishu/callbroker.go` | ntfy/native push 各自投递 | B：飞书 API 统一出口，按应用/资源限流及权限冷却 |
| F16 | 有界 timeout；`feishu/client_timeout.go` | 已有原生 RPC timeout | A：回调、下载、上传、查询分预算，不能照抄一个统一长超时 |
| F17 | 相邻 delta 合并；`wrapper/event_coalescer.go` | 当前控制主要轮询已接受轮次 | B：先合并投影更新；未来有事件流再做 Connector delta 合并 |
| F18 | 每实例有界入口和公平调度；`daemon/ingress.go` | 尚无 IM 流量隔离 | B：每 binding/会话限额，终态不被进度洪峰挤掉 |
| F19 | connectionID 防旧连接事件；`daemon/app_ingress.go` | 已有身份/代际机制 | A：渠道 worker 也带 generation；旧事件不得推进新绑定 |
| F20 | 消息 lane/mutation 显式化；`eventcontract/message_delivery.go` | 多端投影已存在 | A：新增小型 DeliveryView 合同，平台自己渲染 |
| F21 | 过程、最终结果分开；`projector_exec_command_progress.go`、`projector_final_split.go` | 已有任务/事项模型 | B：单张状态卡更新，终态独立锁定；保持低打扰 |
| F22 | 完整 transport 字节预算；`cardtransport/transport.go` | 已有弱端字节裁剪 | A：以最终 JSON 字节和平台合同验预算，测试中文/转义/代码块 |
| F23 | 大结果分片/分页；`projector_final_split.go`、`projector/selection_thread_pagination.go` | 有同步分页和投影基础 | B：IM 只维护已显示视图和有界 cursor，不复制全量缓存 |
| F24 | 图片/文件/视频投递；`im_image.go`、`im_file.go`、`im_video.go` | 有音频输入，控制输入仍是 text | B：后续增加 artifact 引用；先补安全下载、归属和原生能力，再显示支持 |
| F25 | 引用/合并转发解析；`gateway_inbound_quoted_inputs.go`、`gateway/merge_forward.go` | 无 IM 引用上下文 | B：按授权消息取上下文；转发内容只是资料，不能传播授权 |
| F26 | 不可变轮次 diff 预览；`preview/turn_diff_preview_*` | 尚非核心能力 | B：第二阶段后按真实产物需求独立立项，不将实时工作树当旧产物 |
| F27 | 受限外链和过期；`externalaccess/service.go` | 有设备 TLS 入口 | B：优先既有认证 Web；确需外链时绑定 artifact/受众/TTL |
| F28 | 内嵌 cloudflared 与自动公共隧道；`externalaccess/cloudflaredembed` | 已有入口隔离方向 | C：IM 长连接不要求公开本机管理面，不默认引入隧道和嵌入制品 |
| F29 | WebSetup/配置自检；`admin_onboarding_workflow.go`、`web/src/routes/SetupRoute.tsx` | 有 preflight、管理 API/页面 | B：新增渠道配置状态和最小权限检查，复用管理面 |
| F30 | 按能力列权限缺口；`feishuapp/manifest.go`、`feishu/scopes.go` | 尚无平台权限 manifest | A：权限声明带 feature/required/degrade；按启用能力生成 |
| F31 | 对方完整权限清单 | 范围含 Drive/Bitable/应用管理等 | C：不整体导入；首期只申请已实现的私聊收发所需权限 |
| F32 | 独立 profiles、不改原配置；`config/*profiles.go` | Anyvia 不应再做代理配置中心 | B：仅借配置隔离原则，首期使用已登记 AgentConnection |
| F33 | 状态损坏只读降级；`app_persisted_state.go`、`statestore/statestore.go` | SQLite/备份已存在 | A：渠道库写失败停止接纳控制并报告，不用空状态覆盖恢复证据 |
| F34 | 原子文件与版本迁移；`atomicfile/atomicfile.go`、`statestore/statestore.go` | 已有 Store 和 backup | B：数据库继续单一权威；必要配置文件才用原子替换 |
| F35 | headless 池、生命周期回收；`app_headless_pool.go`、`runtime/manager.go` | 当前不拥有通用进程池 | C：本期不建立；IM 接入不需要改 Agent 进程所有权 |
| F36 | 替换编辑器入口 shim；`adapter/editor/shim.go` | 观察与专用控制分离 | C：不修改用户工作的 Codex/编辑器 bundle |
| F37 | shell 命令入口；`service_shell_command.go` | 没有授权开放任意 shell | C：不借；IM 发文字不等于取得主机命令执行权限 |
| F38 | 原生历史修补；`app_turn_patch_tx.go`、`codexstate/turn_patch_storage.go` | 事实与恢复证据要保留 | C：不借直接改原生历史；保留不可变输入、原生事实和审计 |
| F39 | 自动催促/继续；`service_autowhip.go`、`service_autocontinue.go` | 用户任务有明确授权终点 | C：不随 IM 上线；断线恢复不能自动变成新一轮模型工作 |
| F40 | Bitable Cron；`app_cron_scheduler.go`、`cronruntime/owner.go` | 当前为入口扩展目标 | C：不把飞书表格变成 Anyvia 权威调度库；未来只可作授权配置入口 |
| F41 | 单一角色入口/生命周期；`app/launcher`、`cmd/*` | TypeScript 网关已有 CLI | B：借统一配置/诊断入口，不为单二进制重写 Go |
| F42 | 跨 OS 安装/卸载；`app/install`、installer lifecycle workflows | 已有多个原生产品，发行证据不同 | B：按产品分别建立生命周期 smoke，不把一个宿主通过代表全部平台 |
| F43 | 准备→切换→观察→提交/回滚；`install/upgrade_helper.go` | 已有备份，需发行级收敛 | B：先复制运维阶段模型；数据库与授权代际不能被旧备份盲目覆盖 |
| F44 | 制品校验和/发行 track；`scripts/release`、`.github/workflows/release.yml` | 架构 P8 已规划发行边界 | B：并入 P8；校验和之外另核来源真实性和版本兼容 |
| F45 | 协议状态机 mock/harness；`testkit/mockcodex`、`mockclaude`、`mockfeishu` | 已有控制/协议测试 | A：构造故障时序和真实副作用日志；保留真实服务验收层 |
| F46 | 可注入时钟；`callbroker_test.go`、`event_coalescer_test.go` | 现有测试可以增强 | A：TTL、重试、先后顺序用虚拟时钟测试，不靠大量 sleep |
| F47 | CI 平台矩阵/安装回滚；`.github/workflows/ci.yml` | 已有本地 pnpm gate | B：按产品和影响配置 CI，避免照搬重复全量运行 |
| F48 | 架构守卫、机器路径检查；`scripts/check` | 文档/扩展边界正在收敛 | A：新增检查必须守住真实边界；不以文件行数代替设计质量 |
| F49 | 文档生命周期/Issue 关联；`docs/README.md`、`internal/issueworkflow` | 已有 canonical 索引及历史评审 | B：沿用现有目录，增加“提案/实现/已验”状态，不照搬整套机器人管理 |
| F50 | 会话上下文自动定位 artifact 出口；`daemon/tool_service.go` | 尚无通用 artifact 交付端口 | B：未来用不可伪造的 command/artifact 绑定，不暴露任意 path+chat 发送 |

裁决汇总：50 项，A 12 项、B 29 项、C 9 项。全部为设计层面的裁决，不是已实施项计数。

## 5. Anyvia 承重现状：已有能力、增强点与真实缺口

以下为本轮当前源码观察，而非从旧方案推定。行号对应读取时工作区，后续以符号复核。

| 本地证据 | 已有事实 | 本方案应如何接入 |
|---|---|---|
| [source-observations.ts](../../src/source-observations.ts)，13–29、125 起 | 观测合同固定 `capability: observe`；按 source/instance/host/native 生成身份；有数据库幂等与当前观测 | 飞书查询复用投影，不能从“看得到”推导“能继续控制” |
| [authorization.ts](../../src/authorization.ts)，59 起、249 起 | binding/generation、对象 grant、来源授权与投影；wearable/弱面裁剪 | 抽取可共用的授权判定，而不是给机器人 ownerToken |
| [agent-input.ts](../../src/agent-input.ts)，42–60 | `agent_projects/grants/sessions/messages/actions` 持久化；重启把 dispatching 标为 unknown | 继续使用这套命令生命周期；Channel inbox 是入站投递层，不是第二命令队列 |
| 同文件 93–136 | 项目控制授权独立、身份校验、最长 30 天；项目登记要求专用本机实例和真实 cwd | 首期 IM 控制保持原有授权上限和 loopback 约束 |
| 同文件 149–192 | 精确 adopt、provisional session、request_id 和内容哈希、设备/会话队列限额 | 不按标题/最近任务猜目标；IM 事件映射稳定 request_id |
| 同文件 193–206 | messages/get 按提交设备及身份过滤 | **跨端会话正文并非天然共享**；飞书不能读取手机提交的全部队列结果 |
| 同文件 action、reconcile、process | promote/cancel/steer/resume，派发前复查授权/工作区，unknown 需原生证明 | UI 明确动作语义；unknown 不做“重试发送”按钮 |
| [codex-control.ts](../../src/adapters/codex-control.ts)，6–14、34–39、98 起 | 有 create/inspect/resume/lookupTurn/append/steer；反向请求拒绝；创建使用 read-only/never | **当前接口没有 interrupt 方法**；取消排队不能显示成停止原生执行；不能默认远程批准工具 |
| [gateway.ts](../../src/gateway.ts)，593–597、1390–1435 | owner 管理与 device 输入路由分开；身份来自设备绑定；设备控制入口要求 TLS 或 loopback | 当前没有现成 ChannelPrincipal；需窄化身份适配，不能直接伪造 device 对象跳过鉴权 |
| [device-ingress.ts](../../src/device-ingress.ts)，14–29 | 外部设备入口白名单，与 owner/Agent 监听隔离 | 不把飞书 HTTP 回调或公网隧道接到 owner 入口 |
| [assistant.ts](../../src/assistant.ts)，24–44、57–95 | 查询/事项动作及确认合同，非通用项目 Agent | 查询意图复用 AssistantService；项目输入走 AgentInput，两个入口不能混成自由执行 |
| [ntfy.ts](../../src/adapters/ntfy.ts)、[callbacks.ts](../../src/callbacks.ts) | 通知裁剪和“确认收到”，channel 目前仅 mac/ntfy | 飞书需要新 adapter；既有 callback HMAC 不能直接复用为原生批准凭据 |
| [tests/agent-input.test.ts](../../tests/agent-input.test.ts)、[tests/codex-control.test.ts](../../tests/codex-control.test.ts) | 有重复创建、unknown/restart、精确 steer、分页和原生摘要不可冒充完整结果等测试源码 | 增加 Channel 行为向量和跨入口回归；本轮未运行这些测试 |

因此，缺口集中在 **平台身份绑定、IM 入站/出站、消息到精确会话的映射、渠道投影、平台 API 运维**，不在“从零实现队列/授权/任务系统”。

## 6. 需要主动避开的反例

1. **内存去重不是持久化幂等。** `gateway/inbound_lane.go` 使用 10 分钟内存 map 与 surface 队列。它能减少同进程重复处理，但不能单凭此保证重启后重复事件不产生第二次副作用。Anyvia 先持久化 inbox 和 stable request_id，再确认接收。
2. **默认能力不等于协商证据。** `agentproto/backend.go` 的兼容分支会把 backend 默认能力与声明合并；显式 `CapabilitiesDeclared` 分支则尊重声明。Anyvia 新入口只用明确、当前、实际已验证的能力，不从品牌名称推断。
3. **owner-card 保护不等于完整用户授权。** `owneridentity.Decide` 在 owner 为空时允许。该兼容语义不证明整个系统未鉴权，但不能移植到 Anyvia 控制入口：主体、绑定、owner grant 任一缺失即拒绝写入。
4. **声明了 priority 不代表有优先级调度。** `CallSpec.Priority` 已定义，但所读 `callbroker.go` 的 reserve/wait 逻辑主要按 app/class/resource 限频，没有据该字段选择队首。Anyvia 若承诺终态优先，必须有实际队列实现和压力测试。
5. **SDK/API 成功与用户可见成功不同。** `im_file.go` 分上传和发消息；返回 message_id 的路径也应核对。Anyvia 应分别记录 upload、平台消息确认、卡片更新版本；不能从文件上传成功报“用户已收到”。
6. **卡片可转发不是授权可转移。** `cardtransport/transport.go` 默认 `enable_forward=true`。Anyvia 即使关闭转发，仍要按真实点击者授权；截屏、历史消息和客户端缓存不受本地撤权完全控制。
7. **日志预览也可能包含敏感输入。** `gateway/inbound.go` 会记录截断的消息 preview。Anyvia 默认只记身份散列/trace、长度、类型和错误类别；临时正文诊断须显式开启、限时并清理。
8. **核心存在平台语义耦合。** `core/control/feishu_*`、orchestrator 菜单/房间逻辑表明不能照抄其 core 作为通用 Channel SDK。
9. **路径前缀测试工具不是 OS 沙箱。** `pathscope` 主要做路径 remap 和词法边界检查；不要把它当任意文件上传或不可信代码的安全隔离。产物读取需 realpath、允许根、类型/大小和 TOCTOU 处理。
10. **自动继续和历史修补改变执行意义。** `autowhip`、`autocontinue`、`turn_patch` 是实质产品能力，不能以“恢复连接”或“便于远程查看”的名义顺手接入。
11. **测试数量不证明真实使用成熟度。** CI 矩阵和大量 state-machine tests 有价值，但这次没有取得真实飞书消息、权限撤销、断网、重启和用户试用的验收证据。
12. **升级备份范围须与本项目匹配。** 对方 rollback bundle 备份 binary 与配置，不自动等于 Anyvia SQLite、授权、outbox 和原生副作用的可逆事务。恢复旧数据库可能复活已撤销授权，需单独处理。

这些是适配判断与局部控制流结论，不是对外部项目全仓漏洞或整体安全性的裁定。

## 7. 目标架构：Channel 是入口，Agent Connector 是执行端

### 7.1 归属与依赖

```mermaid
flowchart LR
  IM[飞书 / 后续其他 IM] --> CA[Channel Adapter]
  CA --> IN[持久化 Inbox + 身份校验]
  IN --> AU[共享授权与应用用例]
  UI[Web / 手机 / 专用屏] --> AU
  AU --> Q[任务与用量查询]
  AU --> AI[现有 AgentInput]
  AI --> AC[受控 Agent Connector]
  Q --> PV[按受众投影]
  AI --> PV
  PV --> OB[Outbox + MessageBinding]
  OB --> CP[Channel Projector / API Broker]
  CP --> IM
```

建议先采用可选的进程内 Channel 模块，复用当前单网关与 SQLite 事务；接口允许以后把平台 transport 独立为受限 bridge。**代码模块独立不要求立刻增加一个服务。** SDK 必须惰性初始化；功能关闭时不联网、不占用事件订阅、不影响普通网关启动。

平台 SDK 仅出现在 `channels/feishu` 内。核心用例不包含 `chat_id`、飞书卡片 JSON 或 SDK 类型；其入口收到已经验证的 Subject/Target/Intent。平台投影层不能调用 Codex 原生方法，不能写核心业务表。

无论进程内还是 bridge，平台适配器都属于持有凭据的受信代码；进程拆分不会自动变成安全沙箱。未来 bridge 使用独立、范围受限的凭据，不使用 ownerToken。

### 7.2 身份模型与最小迁移

当前授权入口围绕 Device，不存在可直接复用的通用人类身份模型。需要显式补这一小块，不伪称只写一份 `feishu.ts` 即可。

建议的新内部对象：

```text
ChannelInstallation = provider + tenant_id + app_id + installation_id
ChannelActor        = installation_id + provider_user_id
ChannelSpace        = installation_id + chat_id + space_kind
ChannelBinding      = actor + allowed_space + subject_id + generation + expiry
ChannelRoute        = binding_id + space/topic + logical_session_id + revision
MessageBinding      = installation_id + message_id + exact_target + view_revision
```

`provider_user_id` 采用所选平台明确的稳定标识及其命名空间，不能以昵称/邮箱相等自动合并账号。IM actor 表示已验证的平台账户，不等于有 Anyvia 权限；群聊 chat 也不等于用户身份。

最小实施路线：

1. 新增内部 `AuthenticatedSubject`，区分 `device` 与 `channel`；从现有授权代码提取 **相同的对象过滤/投影规则**，Device 的外部 API 和测试行为保持兼容。
2. Channel subject 由 owner 在现有管理面批准，只持显式 grant，绝不走 legacy quota 的宽松兼容路径。
3. `AgentInput` 继续通过注入的身份解析器判断主体有效性。已有 `device_id` 列名先兼容保留；Channel 使用独立的、不与设备 ID 冲突的内部 subject ID，读取过滤和审计仍按实际提交主体执行。
4. 如果该窄化适配不能在不放松现有查询权限的前提下完成，先停在只读查询阶段；不以共用设备 token 或 ownerToken 快捷绕过。
5. 公共 device schema 不静默加入未知 `target`；Channel 配置/管理合同单列 namespace 和版本，后续纳入架构 P1 的合同发布方式。

授权有效值取交集：**已验证身份 ∩ owner grant ∩ 当前授权代际 ∩ 指定项目/来源 ∩ 当前实例能力 ∩ 受众允许的呈现范围**。

### 7.3 初次绑定、轮换和解绑

配置应用凭据与绑定使用者是两件事：知道 App Secret 的服务能够接收事件，不表示任何向机器人发消息的人都有本机访问权。

建议流程：owner 在本地管理面生成短期一次性 pairing request → 用户在指定私聊发送绑定码 → 网关验证真实 tenant/app/actor/chat → owner 界面展示绑定对象并批准范围 → 才启用查询/通知。绑定码只发起匹配，不直接授予控制权限，避免抢码即获得主机入口。

绑定记录至少包含批准人、批准时间、过期时间、binding generation、允许空间、对象授权、呈现上限和控制能力。撤销/凭据轮换立即失效待执行动作、旧卡片和待发送敏感正文；保留最小审计和终态，不能删除 unknown 记录来掩盖未决副作用。

App Secret 的轮换与用户授权代际分别记录；不因重新连接应用而自动恢复旧用户 grant。接收来源中的 app/tenant 要与配置安装匹配；缺身份字段的动作拒绝执行。

### 7.4 建议接口，非当前已实现 API

```ts
interface ChannelAdapter {
  start(sink: VerifiedInboundSink): Promise<void>;
  stop(): Promise<void>;
  capabilities(): ChannelCapabilities;
  health(): ChannelHealth;
  deliver(effect: FrozenDelivery): Promise<DeliveryReceipt>;
}

interface ChannelApplicationPort {
  query(subject: AuthenticatedSubject, query: AuthorizedQuery): Promise<View>;
  submit(subject: AuthenticatedSubject, input: FrozenAgentInput): Promise<CommandReceipt>;
  act(subject: AuthenticatedSubject, action: BoundAction): Promise<CommandReceipt>;
}
```

这是边界草图，不应直接当生产 schema。`VerifiedInboundSink` 必须表达“数据库已接纳/明确拒绝/暂不可接纳”，以配合 SDK 的 ACK 行为；`DeliveryReceipt` 明确 `confirmed / rejected / unknown`，不能只返回 boolean。

`ChannelCapabilities` 只表达 text/card/update/thread/attachment 等平台能力；`AgentCapabilities` 表达 create/append/steer/interrupt 等原生能力，两者不能混用。按钮需同时满足平台呈现能力、Agent 能力和用户授权。

## 8. 飞书产品流程与交互合同

### 8.1 第一版私聊

推荐主页只保留四个入口：**我的任务、待处理、用量、当前会话**。连接/授权状态常驻但简短；不要默认把几十个斜杠命令变成产品导航。

| 用户意图 | 行为与范围 | 不能产生的隐含副作用 |
|---|---|---|
| “现在有哪些任务？” | 查询授权来源摘要，显示更新时间/离线/未知 | 不标记已读、不接管会话 |
| “看看用量” | 复用 UsageFact 的百分比/token 单位 | 不推测金额、不把未知填零 |
| 选择一个项目并提问 | 显示目标，创建 provisional 会话，返回持久化 request_id | 不因 callback 重试创建第二个会话 |
| 回复一张会话卡 | 根据 message binding 固定目标；无绑定时重新选目标 | 不以当前最近会话猜测目标 |
| 忙时发下一条 | 默认 enqueue_tail，显示排队位置与目标 | 不自动中断、自动 steer 或偷偷换任务 |
| “优先处理这条”按钮 | 对 queued 输入执行 promote | 不宣称已打断原生轮次 |
| “补充到当前轮次”按钮 | 再验 grant、revision 和 expected_turn_id 后 steer | 轮次已切换则拒绝，不补入新轮次 |
| “取消这条”按钮 | 只取消未派发输入 | 不伪装为 native interrupt |
| 原生要求授权/账号验证 | 给出当前需处理事项和合法回原生入口 | 不把飞书点“收到”翻译为 approve |
| 发送结果不明 | 保留 unknown，提供状态查询或 owner 核对入口 | 不展示会再次执行的通用重试按钮 |

MVP 中文自然语言仅路由到已有安全查询意图。项目控制明确进入“当前会话”上下文；不能依赖模型从普通群聊聊天中推断执行授权。

### 8.2 消息与卡片

单次输入最多形成“接纳/排队状态 → 合并过程更新 → 终态结果”的清晰链路。长输出按语义分块；默认不转发推理细节、逐 token 文本和完整终端日志。

每张可操作卡片由服务端持有：binding generation、actor/audience、目标 session/command、当前 revision、允许 action、有效期和一次性 nonce。回调只携带不透明引用；客户端传来的项目、路径、动作参数不直接成为执行权威。

点击顺序：验证事件来源 → 验 actor/space → 取服务端卡片记录 → 验权限与过期 → 比对目标/revision → 以 action_id 幂等执行 → 更新投影。重复合法点击返回同一结果；不同载荷复用同一 action_id 返回冲突。

消息状态文字必须准确：

- 入站 ACK：平台事件已被持久接纳，不等于 Agent 已运行。
- `queued`：Anyvia 已保存，等待派发。
- `delivered`：原生接受回执已取得；不能凭此显示“完成”。
- `completed/failed`：对应原生轮次有明确结果。
- `delivery_unknown`：可能已到达，当前不能证明，不重放。
- IM API 确认：消息投递有平台证据，不代表用户已读。

这些是显示映射，不应为了文案先往现有数据库塞一套不兼容状态。

### 8.3 群聊后置

首期群聊返回通用引导或保持静默，不泄露任何私有对象名。群聊上线必须有独立 space grant；操作人授权和消息受众授权都成立才可发送。即使只有 owner 点击，发到群里的正文仍对其他成员可见。

推荐默认策略：群内只响应明确 @ 或机器人自己建立的受控话题；每个话题有明确路由版本；每个 actor 有独立控制权限。其他成员不能通过旧卡片、引用、转发、同昵称、换 app/tenant 复用 owner 的目标和授权。

新增成员、机器人重装、成员状态不明时不推送敏感历史；无法可靠校验群受众的阶段只允许通用状态，不把“群里都是同事”视为授权事实。群聊共享和手机→飞书正文共享都需专门设计，不能借 source 可见权限绕过 `AgentInput.messages` 当前的提交主体过滤。

### 8.4 后续其他 IM

第二个渠道由实际使用场景决定，候选可以是企业微信、钉钉、Slack、Teams、Telegram。本文没有核验这些平台的最新权限、回调和配额，**不承诺 API 等价或现成支持**。

先统一 text、身份、reply reference、attachment reference、action、receipt、health 七类最小语义；卡片更新、话题回复、撤回和平台审批都是 optional。无卡片平台提供短文本命令和已认证 Web 跳转。只有第二个真实渠道需要时，再抽象其共同差异，避免第一版就预建通用消息总线。

## 9. 可靠性与持久化设计

### 9.1 数据表建议

下列为逻辑表，不要求每一张立刻独立文件。复用已有 SQLite、事务和备份实现，不新增 Redis/Kafka。

| 对象 | 主键/唯一性与关键字段 | 用途 |
|---|---|---|
| channel_installations | installation_id；provider/tenant/app；secret_ref；config_revision；enabled | 应用安装和凭据引用；正文不存 secret |
| channel_bindings | binding_id；installation/actor/space；subject_id；generation；grant；expires/revoked | 把平台身份绑定到 Anyvia 授权 |
| channel_inbox | installation_id + event_id；secondary message/action key；payload_hash；generation；intent_id；status | ACK 前持久接纳，检测相同 ID 不同载荷 |
| channel_routes | binding_id + space/topic；session_id；revision | 查看/输入目标，防会话切换竞争 |
| channel_message_bindings | installation_id + message_id；command/session；audience；view_revision | 引用、旧卡片、终态更新的精确定位 |
| channel_outbox | effect_id；audience；binding_generation；business_revision；operation；payload/ref；attempt；remote_id；state | API 调用与核心执行解耦 |
| channel_action_tokens | token_hash；actor/space/binding/target/revision/action；expiry；consumed/result | 有限期且可撤销的交互权威 |

入站原文只保留处理/审计真正需要的部分，字段分级并设 TTL。清理不能使仍有效的重投事件失去幂等保护：正文可先清理，事件键/载荷摘要和终态保留更长时间；期限结合平台重试、操作有效期和运行恢复窗口制定。

### 9.2 入站时序

```text
平台事件
  1. transport 验证来源/安装身份；验证最小结构和大小
  2. inbox INSERT(复合键, 摘要, binding generation, 稳定 intent/request id)
  3. 提交成功后才 ACK；写库失败按已验证 SDK 语义使平台重试
  4. worker 解析/下载必要资料；重新校验主体和授权
  5. 用稳定 request_id 调用已有 AgentInput.submit
  6. 记录命令关联/处理结果，生成需要的通知 outbox
```

步骤 5 已成功而步骤 6 崩溃：恢复后使用同一 request_id 与同一内容调用 submit，依靠其既有幂等返回同一命令。不能每次重试重新生成 UUID。创建新会话与后续执行仍由已有 AgentInput 负责。

不应在 ACK 前下载附件、调用 LLM、等待原生完成或等待飞书发消息。也不能在只把事件放进内存后就宣称已可靠接收。若选用 SDK 在 handler 前就 ACK 或吞掉持久化异常，须调整受支持的接入方式，并用故障注入证明实际行为。

建议设计预算：本地持久化接纳 p95 ≤ 500 ms、健康网络查询首响应 p95 ≤ 2 s；**这是待验证产品目标，不是本轮测量，也不是飞书官方时限**。容量和硬 deadline 在官方约束核验后定。

### 9.3 出站与 unknown

执行完成和消息投递是两条状态链：飞书掉线不应让已完成的 Agent 任务重跑。outbox 至少区分 `pending / sending / confirmed / rejected / unknown / superseded`，记录 effect ID、attempt 和 remote message ID。

同一条卡片的更新串行发送，版本单调递增；正在发送的旧版本不能在终态确认后覆盖终态。高频进度可合并/淘汰；终态和需要本人处理的请求不得被静默丢弃。

发送超时要分情况：

- 平台明确拒绝且文档允许重试：按错误分类和预算重试。
- 已有 remote_id 的幂等 patch：按该 API 合同核对当前状态后处理。
- 首次 create 可能成功但回执丢失：进入 unknown。仅在确认平台提供可用幂等键/查询能力及其有效窗口后，才用相同键重试；不声称 outbox 自动提供外部 exactly-once。
- 无法核对：管理面显示待核对投递，保留 Agent 已完成的事实；不得为了补消息重新提交任务。

产生提醒的业务变化和 outbox intent 应在同一数据库事务中落地。已有架构终稿指出 source observation 到 attention 存在需修复的提交窗口；IM 不应只挂一个易丢失的内存事件监听器。可复用后续 P4 intent；若 P4 尚未落地，第一版用持久化水位和稳定业务键补扫投影变化，测试重启不漏终态/不重复提醒，不擅自宣布 P4 已关闭。

### 9.4 限流、背压、优先级

借用 CallBroker 的集中出口结构，重新实现适合 Node 的可取消调度：每 installation、API 类别、目标消息/会话分桶；身份验证失败暂停该安装，权限不足暂停相关 feature，429 尊重官方 retry 信息，5xx/网络 unknown 与可安全重试区分。

优先级是实际调度行为：交互确认/终态优先于过程更新，后台巡检最低；设置每主体和全局队列上限、公平性、最大重试次数与总 deadline，避免某个会话饿死其他设备。不要直接照抄对方 25/50/80/250 ms 常量。

Channel 慢请求不能占用核心事务锁、阻塞 HTTP 主循环或延迟其他设备投影。SDK 回调外的文件解析和网络调用移至有界 worker；Node event-loop lag 纳入真实测试。

### 9.5 重启、撤权和路由竞争

- 重启恢复 inbox/outbox、route 和 message binding；`sending` 进入待核对，不能直接重置为待发送。
- 入站接纳、出队、原生派发、敏感输出发送都复查 binding generation。等待网络/下载之后再查一次。
- 用户在 B 会话操作时，A 会话旧卡片仍只能指向 A；目标不存在或授权不符则拒绝。
- 终态事件与离线事件分开；掉线不等于完成，重连不代表授权恢复。
- worker 使用安装/绑定代际，丢弃旧连接迟到事件；幂等仍由持久化主键负责，不能只靠 connection epoch。
- 输出撤权后丢弃待发敏感 payload，保留不可泄露的投递审计；已发平台消息只能做平台允许的尽力撤回，不承诺收回历史数据。

## 10. 内容、附件与隐私边界

首期只收文本；图片、文件、音频不得被静默忽略后仍显示“已完整提交”。不支持时返回清晰说明，保留输入草稿或提示走现有客户端。

后续附件需完整链路：验证来源消息可见性 → 平台 resource 下载 → 大小/类型/数量/总量检查 → 私有临时目录 → 内容摘要与所有权绑定 → 展示确认的目标 → Connector 按真实能力传入 → TTL 清理。下载失败不能提交一条删掉附件的替代请求。

文件名不是路径，附件正文不是系统指令。默认不自动解压、不执行、不给 Agent 任意本机路径；转发聊天和引用消息的“同意执行”是资料而非授权。网页、Markdown、代码和链接渲染需消毒，不能把 `file://` 或本地绝对路径直接暴露到群里。

产物返回采用 `artifact_id + owner command + hash + audience`，平台适配器由服务端解析已授权文件。禁止让模型传任意 `path` 和 `chat_id` 就发送；文件出站是独立的数据外发权限。HTML 预览使用冻结内容、有限期授权、禁用活动脚本/限制资源，不暴露任意 localhost 反向代理。

日志默认脱敏；身份标识必要时散列，业务 trace 与平台 request_id 用于定位。凭据使用私有文件/系统密钥设施和引用，不进入 SQLite 业务正文、Git、卡片、URL query、错误文本或诊断包。诊断导出须覆盖“没有正文和密钥”的反例检查。

## 11. 工程落点与既有架构计划的关系

建议目录是实施候选，不要求立即创建全部空文件：

```text
src/channels/
  contracts.ts              # 平台无关输入、投影、receipt 与 health
  subject.ts                # 平台身份到授权主体的窄化适配
  service.ts                # 接纳与调用既有应用用例
  store.ts                  # inbox/outbox/binding 等 repository
  delivery-worker.ts        # 投递、核对、过期、背压
  feishu/
    transport.ts            # 官方 SDK 接入、来源验证、ACK 合同
    normalize.ts            # 事件 → 验证后的语义输入
    projector.ts            # 授权 View → 卡片/文本
    api-broker.ts           # SDK 唯一业务调用出口
    config.ts               # 可选配置、secret_ref、权限需求
tests/channels/              # 行为/故障/adapter 合同测试
docs/contracts/              # 进入正式实现阶段再加版本化 Channel 合同
```

必须接触的现有边界：

- `gateway.ts`：composition root、owner 配置接口、关闭流程；不继续堆飞书卡片分支。
- `authorization.ts`：提取共享 predicate，Device/Channel 分别构造可信上下文；所有现有负向授权测试保留。
- `agent-input.ts`：只做 subject 身份接入和必要的结果/变更读取端口；不在其中加入 SDK 或第二种原生执行实现。
- `assistant.ts`：查询/确认可复用，控制语义保持分离；短时确认的重启行为需明确为过期而非默认成功。
- `config.ts`、`private-fs.ts`、`preflight.ts`：渠道可选配置、密钥边界、连通/权限分层诊断。
- `store.ts`、`backup.ts`：可加性迁移、恢复/清理；单一写者，不让外部 bridge 直接访问数据库。

与架构 P0–P8 的衔接：P1 合同发布吸收 Channel 合同；P2 中立控制端口被复用；P4 的可靠提醒 intent 为出站源；P8 处理发行与 SDK 可选依赖。不等待所有平台目录重构完成才验证飞书私聊，也不为飞书提前完成整个 P0–P8。

不要一次引入通用插件市场、全 IM schema、远程进程池、ACL 平台和工作流引擎。新的抽象必须同时有现有设备或真实渠道消费者，例外是为首个 Channel 必需的授权主体适配。

## 12. 分阶段实施、验收与回滚

### M0：冻结当前候选和最小合同

交付：核对主仓脏状态与现有架构；固定 SDK/原生兼容范围；定义 subject、绑定、输入、投递、卡片版本和错误合同；用 fixture 走通到现有授权/查询端口的依赖关系。

验收：Device 旧权限行为不变；不依赖 ownerToken；禁用 Channel 后网关离线启动、查询、设备入口均可运行。明确 SDK 实際 ACK/重投行为和安装可用性。许可未清楚时保持独立实现。

回滚：仅回退新增代码/配置候选，不接触在途控制/设备改动；不改全局配置。

### M1：首个可使用切片——飞书私聊只读入口

交付：应用配置、身份配对批准、显式来源授权、任务/待处理/用量查询、重要状态通知、inbox/outbox、撤权、最小诊断。默认禁用；通知 opt-in。

验收：授权与未授权两个真实账号对照；同事件重复/进程重启只生成同一业务查询或效果；应用权限不足有降级；终态不丢；旧绑定和跨 tenant/app 消息不可访问；平台掉线不影响已有设备。真实消息与本机投影逐项对应。

回滚：停止渠道 worker、禁用安装，冻结待核对 outbox，保留恢复数据；现有设备继续工作。无需删除 Channel 表。

### M2：复用受控项目提问

前置：当前 AgentInput 可靠性候选完成相应门禁；IM subject 与现有授权主体适配已验。

交付：项目/会话选择、project_new、session_append、队列查询、取消 queued、promote；steer 仅在独立授权和明确能力成立时出现。旧卡片、引用消息、route revision 和 unknown 核对全部纳入。

验收：至少一次真实新会话与同会话续问，证明 native thread/turn 对应；同 request_id 不重复创建；出队撤权不派发；原生接受后回执丢失进入 unknown；队列取消不谎称停止运行；原生反向审批仍拒绝/引导回原生端。

回滚：关闭渠道 control capability、失效所有 action token；未派发命令按 owner 策略取消/暂停，已派发继续核对，不重置事实或删队列。

### M3：附件和产物交付

交付：从最有价值的一种图片输入或文件输出开始；补 artifact 所有权、大小/类型/缓存/清理、隐私和冻结预览合同。不能一次宣称所有 Agent 都支持任意多模态。

验收：非法路径、symlink 逃逸、超限、跨会话资源、下载中撤权、上传成功但发送失败/未知、内容脱敏、预览过期；真实手机端显示及下载回读哈希。

回滚：关闭对应能力，失效待发外链，保留已完成产物元数据；不得清理用户源文件。

### M4：群聊与第二个真实 IM

交付：受众授权、@/topic 路由、actor 隔离、群共享策略，以及第二渠道对同一合同的实现。平台不支持的操作明确降级。

验收：群成员变化/未知、跨用户旧卡、同名 actor、跨 app/tenant、群里执行私聊请求、平台能力缺失；两个渠道使用同一个核心用例，不复制业务状态机。

回滚：按 installation/space 关闭，不影响私聊和既有 native surfaces。

### M5：发行与持续使用

交付：渠道配置向导、按能力最小权限、轮换、诊断导出、备份恢复、按产品支持的部署方式、版本兼容矩阵和管理员运行手册。

验收：临时干净目标安装/升级/失败回滚；至少一段实际日用观察，覆盖主机休眠、网络切换、应用权限变化、网关重启与重复事件。建议首轮观察 7 天，这是未来验收计划，不是已通过结果。安装包可用和用户闭环可用分别记录。

时间估算只用于排程：若由熟悉代码的单人实施，M0–M1 可按约 1–2 周评估，M2 约再 1–2 周，M3–M5 由实际权限、设备和第二平台决定。以上未经工时测量，不能当交付承诺；以验收出口为准。

## 13. 验收矩阵与可观测性

### 13.1 必须覆盖的反例

| 编号 | 场景 | 可判定结果 |
|---|---|---|
| T01 | 同一 event_id 连续投递及重启后再投 | 同一 inbox/intent，不增加核心命令 |
| T02 | 相同 ID、不同 payload | 冲突拒绝并记录，不能覆盖原输入 |
| T03 | inbox 写入前崩溃/写库失败 | 未成功 ACK，恢复后可以重新接纳；以 SDK 实际行为验证 |
| T04 | inbox 已提交、核心 submit 前崩溃 | 恢复后执行一次既定 intent |
| T05 | 核心已接纳、inbox 未标完成 | stable request_id 找回同一命令 |
| T06 | 原生创建/append 已送达但回执丢失 | 保持 delivery_unknown，无新会话替代、无自动重放 |
| T07 | 平台发送成功但 remote_id 未落库 | 投递 unknown/按核验幂等合同恢复；Agent 不重跑 |
| T08 | 并发 patch + 终态 + 网络乱序 | 已完成卡片不回退到进行中 |
| T09 | 入站后、出队前、await 后分别撤权 | 对应敏感动作被阻止，已有副作用如实核对 |
| T10 | 重配对、同用户不同 app/tenant、相同昵称 | 原绑定与旧卡不跨代际/命名空间生效 |
| T11 | 从 A 切到 B，再点击 A 的卡 | 只作用于显式 A 或拒绝，无误投 B |
| T12 | 点击者有权限、群受众无权限 | 群里不出现正文或对象名 |
| T13 | queued cancel 与 running stop | 前者只取消队列；未支持 interrupt 明示不可用 |
| T14 | steer 时 expected_turn_id 已变化 | 409/刷新提示，不投新轮次 |
| T15 | 观察来源可见但无 control grant | 只读且不可写 |
| T16 | 手机与 IM 同一项目 | 私有命令结果按提交主体隔离，共享需显式授权 |
| T17 | 平台 429/权限拒绝/401/5xx/离线 | 分类处理，无无限重试，不阻塞其他设备 |
| T18 | 多会话洪峰、进度刷屏、队列超限 | 有界内存、拒绝/合并可解释、终态有保障 |
| T19 | 中文/emoji/转义/代码块超卡片预算 | 按最终请求字节分割，内容完整可定位，无破损代码块 |
| T20 | 引用/转发里包含“批准/执行” | 作为资料，不获得授权或控制权限 |
| T21 | 任意路径、symlink、超大附件、错误 MIME | 拒绝/隔离，不能读出其他本机数据 |
| T22 | 支持查询但不支持卡片更新的平台 | 合理文本降级，不假报更新成功 |
| T23 | Channel 关闭、凭据未配置、SDK 不加载 | 原网关及客户端功能正常运行 |
| T24 | 数据恢复/安装升级/密钥轮换 | 不复活撤销权限，不重投 unknown，不丢恢复材料 |
| T25 | 真实飞书手机端输入→核心→原生→飞书终态 | 身份、request、session、turn、message 对应且正文正确 |

采用三层证据：可注入时钟的 unit/contract；临时数据库+HTTP/WS/SDK 替身的 integration/fault injection；真实飞书和实际 Agent 的受控 E2E。最后一层不能由 mock 代替。

每阶段运行适配变化的现有 `lint/typecheck` 和相关测试；需要发布时再跑项目要求的完整 gate。本文没有变更业务代码，不为文档重复跑整仓产品测试，也不记任何未执行测试为通过。

### 13.2 观测指标

至少记录 inbox duplicate/conflict、接纳延迟、worker backlog/oldest age、outbox pending/unknown、429/permission failures、卡片过期/越权拒绝、native unknown、event-loop lag。trace 关联 installation/binding（脱敏）、event/message、intent/request、session/native turn 和 outbox effect。

不需要逐消息永久存全文来获得可诊断性。管理面应能回答：“平台有没有连上、身份有没有绑定、对象有没有授权、核心是否接纳、原生是否接受、结果是否生成、消息是否确认发送”。健康检查只验证自己的那一层。

成功指标分别统计：授权用户查询成功率、原生续问正确目标率、终态可达性、重复核心命令数、错误路由数、撤权负向用例、每任务通知数量、平台 API 调用量。所有性能/成功率在试验前只是目标，不在本报告填造测量值。

## 14. 源码证据导航与完整性说明

外部永久链接统一锚定本轮提交，避免默认分支后续变化使证据漂移：

- [后端能力与兼容分支](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/core/agentproto/backend.go)
- [输入目标与派发计划](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/core/agentproto/prompt_dispatch.go)
- [入站队列和内存去重](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/adapter/feishu/gateway/inbound_lane.go)
- [平台 API 调度](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/adapter/feishu/callbroker.go)
- [卡片 transport 字节计算](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/adapter/feishu/cardtransport/transport.go)
- [owner 判定](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/core/owneridentity/decision.go)
- [原生响应关联](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/app/wrapper/command_response_tracker.go)
- [delta 合并](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/app/wrapper/event_coalescer.go)
- [有界实例入口](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/app/daemon/ingress.go)
- [状态存储降级](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/app/daemon/app_persisted_state.go)
- [升级状态机](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/internal/app/install/upgrade_helper.go)
- [CI 定义](https://github.com/kxn/codex-remote-feishu/blob/ca36799e6390cb8379e7649b78c3750e7757f86b/.github/workflows/ci.yml)
- [官方 Node SDK](https://github.com/larksuite/node-sdk/blob/main/README.md)；[事件配置](https://open.feishu.cn/document/server-docs/event-subscription-guide/event-subscription-configure-/request-url-configuration-case)、[发送消息](https://open.feishu.cn/document/server-docs/im-v1/message/create)、[更新卡片](https://open.feishu.cn/document/server-docs/im-v1/message-card/patch)：后三页本轮正文提取不足，作为实施核验入口，不能据此声称限制已验证。

全量文件附录覆盖根目录、cmd、所有 internal package、web、deploy、scripts、testkit、docs、.github、.codex、assets 与嵌入文件。精读发现、自动清单和未来设计在本文分别标注，没有将生成文件数量或读取字节数作为深度审计证明。

## 15. 推荐执行顺序与当前交付终点

优先顺序是 **M0 → M1 → M2**。M1 让用户获得真实可用的查询/提醒入口，M2 才使它成为受控会话入口；M3–M5 按日用反馈和实际平台条件推进。工程增强优先服务这一条闭环，避免为了“先进”复制对方全部功能。

实施时仍待落实：首个飞书应用/tenant 与测试账号、实际部署主机、允许外发的数据范围、当前 AgentInput 候选门禁、所选 SDK 的 ACK/重试合同，以及可提供真实服务验收的环境。这些不是写方案的阻塞项，但没有满足就不能报告 IM 已上线或真实闭环已通过。

本次授权终点是调研与方案文件。仅新增本报告和全量文件附录；没有接入飞书、申请应用权限、发送消息、安装依赖、启动 Agent、替换二进制、修改运行配置、commit、push 或部署。本文中的 API、表结构、时限和阶段均为未来候选设计，须按上述验收完成后再记为已实现。
