# 协议调研、选型与现有接入升级裁决

调研日期：2026-10-22。以实际打开的官方规范/厂商文档及当前工作区源码为依据。用户已授权把必要旧协议升级纳入本次完整实施；本轮仍交付方案和 prompt，不启动生产升级。补充证据见 `research-existing-protocols.md`、`research-standard-fit.md`。

## 1. 结论：标准分层，共用一个执行权威

采用 **A2A 1.0 任务互操作 + MCP 2026-07-28 工具/上下文 + ACP v1/厂商原生运行时 + Anyvia Host v2 可靠控制**。行业标准已有的对象和操作直接采用；loop、schedule、原生审批绑定、持久幂等、事件补投及 Memory 生命周期用有版本的最小扩展。不要把全部能力塞进私有 OctoDesk RPC，也不要把 A2A/MCP 包装成其并不提供的完整执行内核。

此选择是结合本项目需求的设计判断，不是某个标准组织要求采用四层，也不是“所有 Agent 已支持同一个协议”。

## 2. 最新正式规范及边界

| 层 | 本轮核实的正式基线 | 适合本项目的内容 | 不能替代 |
|---|---|---|---|
| A2A | 官方 current 为 1.0；具体规范 patch/SDK在实施时锁定 | Agent Card、Task/Message/Artifact、异步状态、订阅、取消、输入交互、扩展声明 | 工具运行内核、cron、loop checkpoint、Memory ACL、强幂等与历史重放 |
| MCP | 2026-07-28 正式规范 | 工具、资源、结构化输入/输出；现代 HTTP、逐请求能力；独立 Tasks 扩展 | 任意 Agent 会话接管、目标 loop、外部平台的发任务 API |
| ACP | v1 标注 Latest；v2 明确 Draft | IDE/客户端驱动 coding agent 的 session、prompt、工具权限和进度 | 业务调度、跨节点持久 effect、统一 Memory 库；v2不能当稳定默认 |
| Codex app-server | 厂商专有正式文档，具体 schema 随 CLI 版本 | thread/turn、事件、审批、历史/继续 | ACP/MCP 的直接替代接口；不能仅按全局 PATH 升级 |
| Claude Agent SDK | 官方 Agent SDK，持续输入模式 | 受管进程、session/stream、permission/user input、工具运行 | Claude消费产品控制 API；SDK/CLI版本仍须共同验证 |
| AG-UI | 官方开放事件交互协议，本轮未锁独立稳定版本 | 将来第三方 UI 的事件适配参考 | 可靠投递、原生执行权、授权；本轮不把重写所有 Surface 设为前置 |

来源：[A2A 官网](https://a2a-protocol.org/latest/)、[A2A 1.0 变化](https://a2a-protocol.org/latest/whats-new-v1/)、[MCP 正式规范](https://modelcontextprotocol.io/specification/2026-07-28)、[ACP v1](https://agentclientprotocol.com/protocol/v1/overview)、[ACP v2 Draft](https://agentclientprotocol.com/protocol/v2/overview)、[Codex App Server](https://learn.chatgpt.com/docs/app-server)、[Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview)、[AG-UI](https://docs.ag-ui.com/introduction)。

关键规范细节必须进入测试：

- A2A 的 SendMessage 幂等只是 MAY，不能从 `messageId` 推“绝不重复”；本项目扩展必须明确 operationId/digest 与 durable receipt。见[A2A 操作规范](https://a2a-protocol.org/latest/specification/#331-idempotency)。
- A2A 的扩展需显式声明/选择并有兼容行为；有本项目必需扩展的操作在对端不支持时必须拒绝，不能丢扩展后执行。见[扩展规范](https://a2a-protocol.org/latest/topics/extensions/)。
- A2A 订阅不能代替本项目历史事件账本；终态通过 GetTask 查询，不能重开终态 Task。JSON-RPC request ID 是单次传输关联，重连可以改变；业务 operationId 必须保持不变。MCP Task 的结果保留期也不能决定业务幂等收据何时删除。见[A2A 固定版本规范](https://a2a-protocol.org/v1.0.0/specification/)、[MCP Tasks](https://modelcontextprotocol.io/extensions/tasks/overview)。
- 现代 MCP 使用逐请求版本/身份/能力，`server/discover`；不能把旧 `initialize` 会话模型照搬到现代端。见[版本与兼容](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)。
- 现代 Streamable HTTP 的 SSE 不支持 `Last-Event-ID` 重放；请求 SSE 关闭属于该请求取消信号。因此本项目可靠后台工作必须先 durable accept 为 Task，断开的观察请求与原生任务取消分开；恢复从业务 task/operation 查询和业务 cursor 完成。见[HTTP 传输规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http)。
- MCP Tasks 用显式 `io.modelcontextprotocol/tasks` 能力、durable handle、`tasks/get/update/cancel`；取消空 ACK 不保证停止，必须继续核对业务终态。它是长工具调用的协议外观，不是 scheduler 或目标 loop。见[Tasks 官方文档](https://modelcontextprotocol.io/extensions/tasks/overview)。
- OAuth 按现代 MCP 的 resource/audience、issuer、PKCE 与逐请求鉴权实现；传输 OAuth scope 不代替具体文件/Memory/审批许可。CIMD 优先和 legacy DCR 的兼容要按实际客户端区分；OAuth 2.1 在该规范引用中仍是 IETF draft，不能写成已发布 RFC。见[授权规范](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)。

## 3. 当前 Anyvia 的真实接入矩阵

以下是源码/安装依赖事实，不代表本轮全部真实模型/账户已验。精确文件行号在 `research-existing-protocols.md`，实施时重新生成 manifest。

| 来源 | 当前通道 | 应保持/补齐 |
|---|---|---|
| Codex | 自有 app-server JSON-RPC adapter、原生审批、schema pin 0.162.1；另有旧 human schemas | 保留原生协议优势。当前PATH已是0.163.0-alpha.11，需 schema差异与受管可执行文件 pin，不能自动吃全局alpha |
| Claude Code | Agent SDK 0.3.295、binary pin 2.1.295、流输入/权限通道与观察hook | SDK/binary/stream消息一起锁定；旧hook仅观测，不能提升控制权；复核新原生生命周期与审批映射 |
| ACP 家族 | SDK 1.7.0；generic/Gemini/Cursor/Hermes/Grok Build adapter | 保留稳定v1和实际 capability协商，load/append/steer/持久查询分别认证；不给所有ACP虚报一样能力 |
| Grok Build | ACP `grok agent stdio` | 与Grok Bot分别登记，固定实际可执行文件和版本，不把裸 `agent` 当Cursor |
| OpenCode/OpenClaw | 厂商 server/gateway 协议；OpenCode pin1.18.35，OpenClaw协议包2026.9.9 | 继续原生 adapter，经统一内部能力模型；升级只做有依据的接口/保证差异 |
| Muse（Meta消费产品） | `meta-muse-connector` 入站资料工具安装profile | 本仓标 `blocked_external`，没有可靠的 Anyvia→Muse 原生任务控制实证；不能因能装MCP就显示全双向 |
| Grok Bot/Team Bot | `grok-team-bot-mcp` 入站MCP profile | 同上；每人OAuth与Bot共享token主体必须分开，不能共享个人Memory授权 |
| ChatGPT消费产品 | `chatgpt-dot-plugin` 入站profile | 同样不等于Anyvia拥有外部聊天发起/控制权 |
| Anyvia MCP | 已是2026-07-28，server/client2.3.1，保留legacy SDK1.32.1兼容路径 | 不做“从2025重写到2026”的假任务；补本次Memory检索/Tasks与权限，保持原三工具兼容 |
| OctoDesk MCP | versionPolicy已支持2026-07-28；client/core/server2.2.0，node2.1.0 | 复用已存在现代/legacy策略，按实际缺口补Tasks；旧MCP control placeholder不冒充生产接入 |

### Muse 与 Grok 必须区分产品

Grok Build 官方明确提供 ACP 编程入口；[官方脚本/ACP说明](https://docs.x.ai/build/cli/headless-scripting)。Grok Bot 官方说明插件可用 Remote HTTPS/Command，OAuth使用各人身份而密钥可能是Bot共用身份；这证实的是 Bot 使用工具的方向，不能反推外部 API 可控制 Bot 会话。[Team Bots](https://docs.x.ai/grok-bot/team-bots)。

Meta 的消费产品 Muse 与 **Muse Code** 是不同接入对象。新查到 Muse Code 官方提供 `muse serve`、`muse schema` 和 `@muse-code/sdk`，适合未来新增原生adapter；并非消费 Muse 已获得同样接口。[Muse Code](https://dev.meta.ai/docs/muse-code)。本次打开的 changelog 顶部已为1.4.11，搜索摘要仍有1.4.9，因此必须以实际正式版本/schema pin为准，不按搜索摘要自动升级。[官方变更记录](https://dev.meta.ai/docs/muse-code/changelog)。

Muse 消费产品的官方 connector guidelines 支持提交 API/MCP 集成，并区分读取、写入与敏感操作；连接账户本身不等于批准所有后续操作，动作内容变化需要重新授权。该资料仍未证明消费 Muse 有可供 Anyvia 任意发起和控制聊天的反向接口。因此保留入站工具能力，按真实审查/安装/账号验证状态展示，不推导双向控制。[Muse Connector Guidelines](https://platform.muse.ai/docs)。

本次必须完成已有 Muse/Grok Bot 入站profile的兼容、权限与状态纠正；不允许用消费产品不存在/未验证的反向控制拖住 OctoDesk 闭环。Muse Code 作为独立 provider 接入槽和明确后续路线记录，不能悄悄代换用户的 Muse 产品，也不把新增一个完整第三方provider变成当前两仓接入的隐性前置。

## 4. 最终标准外观与内部路由

### A2A 任务面

Anyvia 既有 Gateway 增加**真实标准 A2A 1.0 HTTP/JSON-RPC binding**，用于发现/调用已授权的 OctoDesk Agent；Agent Card 仅暴露获准元数据，按具体安装与能力生成。新入口落同一 Personal intent→Execution saga→Host→OctoDesk durable command。产品 UI 不必回环调用自己的HTTP，但必须使用同一应用命令服务。

Host WSS与OctoDesk本机socket只是内部实现传输，不能称官方A2A transport。标准请求在Gateway完成认证、规范验证后转换为固定、类型化的Host v2 operation；禁止任意方法/URL透明隧道。OctoDesk提供对应领域service与A2A对象映射，可通过同一Gateway façade接受标准客户端，不需另开公网端口。证据必须包括独立官方兼容客户端访问真正标准binding，不能只验证自家RPC字节。

Task、contextId、runId、operationId、loopId 分别映射，A2A Task终态不可反转；继续已结束的任务创建新Task并保留context/continuationOf。暂停没有合适标准终态时保留非终态并用扩展字段说明真实paused，不能伪造cancelled/completed。选择标准核心基础任务也必须明确业务接受/运行/终态差别。

扩展规范放在用户控制的稳定命名空间，实施时确定正式URI和版本，写入Agent Card及机器schema。最少分为：

1. `durable-control/v1`：operation identity/digest、expectedRevision、fencing、unknown和对账；
2. `execution-control/v1`：loop、safe pause/continuation、原生审批绑定、预算保证；
3. `schedules/v1`：authority、occurrence、时区/misfire/事件触发；
4. `memory-provenance/v1`：namespace、来源/接收方/版本、packet/receipt、proposal与撤回；
5. `event-recovery/v1`：业务游标、snapshot watermark、tombstone、事件epoch。

这些是本项目扩展，不声称标准已采纳。支持基础A2A的其它客户端可以执行其获准基础操作；需要扩展的敏感或高级操作必须完成扩展协商，未支持就明确不可用，绝不去掉限制后降级执行。

### MCP Memory/工具面

继续复用Anyvia受控MCP与OctoDesk现代MCP底座，提供作用域内Memory查询/授权packet/候选/状态工具。连接认证不直接授工具执行权。MCP工具、A2A消息、Anyvia设备按钮若指向同一业务mutation，均在服务端映射同一operationId/digest账本，不能形成三个重试入口。

需要等待审批/长查询时实现现代Tasks扩展及durable handle映射；不支持该扩展的legacy客户端返回明确结构化 actionRequired/operation handle并走已有安全状态查询，不能回退为长连接中重复启动原工作。现代与legacy handler分支、Tasks版本、per-request元数据、issuer/audience绑定及取消语义单独测。禁用Tasks的客户端不能收到未协商的task result。

Memory正文默认以获准MCP工具结果或packet传递；A2A仅带引用与最少已授权内容。没有一个被本轮验证的通用标准覆盖两个产品的Memory遗忘、组织ACL和模型发送审计，因此这些仍是明确领域合同，不引入未经核实的“统一记忆协议”。

### 原生运行时面

Codex继续app-server，Claude继续官方Agent SDK，Grok Build及其它可用coding agent继续ACP v1，OctoDesk继续自身运行内核。从每个安装产物提取真实schema/capabilities，做适配和 conformance；不强迫所有厂商改A2A，不把native approval丢为普通文本。

## 5. 本次旧协议升级范围

**必须做**：统一 provider capability/guarantee matrix；host/2与host/1并存；Anyvia Connector下一版能力合同；A2A1.0标准facade和扩展；MCP2026缺失的Tasks/Memory接线；Codex真实schema漂移处理；Claude/ACP/原生审批与取消映射复核；全部旧provider和旧Surface回归；协议/SDK/二进制的兼容清单与pin。

**按证据升级**：有已核规范差异/缺陷且影响本次目标的SDK或原生CLI才升级，先获取对应正式发布的schema/变更，固定版本，在独立候选测兼容，再切换。已支持2026的MCP保留并修差额。不能简单运行全仓update或同时升级所有工具到最新alpha。

**不强制迁移**：ACP v2 Draft；AG-UI全端改造；所有第三方Agent改成A2A；OctoDesk既有未实接的泛化federation A2A出站stub；云端托管harness替换个人本机运行；消费产品未公开的反向控制。上述范围不影响本次OctoDesk完整接入，但必须在能力UI诚实表达。

## 6. 协议专项验收 P01–P08

P01 标准独立A2A客户端→实际Gateway binding→真实OctoDesk任务/事件/产物/取消；不支持必需扩展、错误版本/主体必须拒绝。

P02 同一effect经A2A、MCP、UI或重启重发仅一个实际提交；schema/header/digest/revision差异拒绝。

P03 现代MCP逐请求、discover、MRTR/Tasks get/update/cancel；取消ACK与原生未停分开；无Last-Event-ID依赖；legacy路径无权限漂移。

P04 Codex pin与新版本schema双矩阵，stable/experimental严格分开；CLI升级后不可静默调用新增高权限接口。

P05 Claude SDK/binary、ACP v1、Grok Build、OpenCode/OpenClaw现有会话/审批/取消/Memory工具回归；不支持能力明确拒绝。

P06 Muse/Grok Bot/ChatGPT入站profile经过现代/legacy实际兼容与身份隔离验证；`installed`不显示`outbound-control-ready`，缺真实账号保持未验且不代用别的产品。

P07 host/1旧节点、host/2新节点并存，drain/未知回执/证书轮换/回滚恢复，保证不丢原任务或扩大权限。

P08 schema/SDK/spec/executable独立版本manifest，N/N-1兼容及固定黄金向量；URI扩展有书面规范，任何新provider无需修改每个UI/账本核心即可接入其真实能力。

P01–P08 与联合合同 J01–J22 一起验收；协议升级不能被另列“未来优化”后省掉。外部消费产品真实账号验证不足不准冒称通过，应与OctoDesk主链最终验收分别报告，不能把历史未通过的第三方账户隐性变成本项目完成前提。
