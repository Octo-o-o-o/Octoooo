# 外部 Agent 连接与协议研究

核查日期：2026-10-09。本文件区分官方已说明的接口、Anyvia 的实现选择与仍需真实验证的行为。文档新不等于本机版本支持；所有连接在 W00/W07—W10 生成准确版本、schema 和能力证据。

## 1. 连接原则与必交矩阵

使用官方维护的控制协议/SDK；MCP 用于上下文与工具互通；hooks 用于官方允许的宿主内事件或策略；日志扫描只作只读辅助。不得把爬 UI、模拟按键、改内部数据库或解析终端文本当主控制路径。

接入模式有两类：用户明确登记的既有服务，或 Anyvia 管理的独立官方 runtime。能启动同一个 agent 的 runtime，不代表能接管任意已经打开的 Desktop/TUI 会话；会话 resume 不自动证明并发控制安全。

| 宿主 | 本次必交路线 | 必交能力/限定 |
|---|---|---|
| Codex | App Server 本地 stdio，远程经 Anyvia connector-host | 会话、流式、上下文、原生待答/审批、取消、历史核对；只控制已登记实例 |
| Claude | 官方 Claude Agent SDK TypeScript 适配进程 | 已管理 SDK 会话、流式、资料、canUseTool/原生问题、恢复；既有 CLI 会话仅经正式导入/连接能力验证后开放 |
| Gemini CLI | 官方 ACP stdio | 握手、会话、prompt、事件、permission、cancel；load 能力协商，不假设支持 |
| Cursor CLI | 官方 ACP stdio | 认证、会话/恢复、permission、流式和取消；不等于操控 IDE 任意会话 |
| OpenCode | 官方 Server HTTP + SSE + SDK/OpenAPI | 已登记服务会话、消息、permission、取消、事件重连对账 |
| OpenClaw | 官方 Gateway client/protocol，WS | 身份/role/scope、会话、消息、原生审批与查询；不走私有数据库 |
| Hermes | 官方 ACP 为通用路径；官方 TUI Gateway 为深入接续 profile | ACP 基本闭环与TUI Gateway深度状态/恢复均为本次必交并独立验证；不复刻内部 AIAgent |
| Saydo | 新增版本化 personal-context provider 与精确事件/回应适配 | 受控资料、候选回写、源状态、授权的原请求回应；不绕过其现有远程限制 |
| 通用 MCP client | MCP context server | 授权读取、候选、披露回执，不自动等价审批或 session control |

以上八宿主及通用 MCP 的上述 profile 都属于整体验收范围。每个 profile 分别给出平台矩阵；第三方未实现的能力以 unsupported 明示。无法取得所需真实环境/凭据时标 BLOCKED_EXTERNAL，继续其他包，但不宣布全矩阵通过。

其他现有来源如各厂商用量采样、只读会话观察按 R21 继续保留和验证，不顺手扩称其有控制权限。新增厂商先登记官方协议证据和 capability，不因营销上“兼容 API”就提供远程审批。

## 2. 中立连接合同（本项目新增）

ConnectorDescriptor：id、provider、binary/serverVersion、protocolVersion、schemaDigest、transport、hostIdentity、authMode、capabilities、platformProfile、verifiedAt、sessionOwnership。Capabilities 逐项标 supported/unsupported/unverified，而不是单个 connected 布尔值。

会话与轮次统一引用带 provider/host/instance/session/turn；原生请求保留 nativeRequestId、连接 epoch、参数 digest、原生可选决定和有效性信息。不同协议的许可选项不能强行映射成同一个“总是同意”。

操作族：handshake/health、session.create/read/resume、turn.start/interrupt、event.subscribe/reconcile、context.provide、humanRequest.respond、approval.respond、receipt.lookup。未来宿主未知事件保留受控原始记录并显示未知，不自动批准或静默丢弃重要请求。

Anyvia 为自己的请求分配幂等键，但不假设远端都会识别。发出之前保存意图；发送后未获确认进入 unknown。事件有序性与重放 cursor 是否存在按宿主实测，不把 Anyvia 的序号当远端保证。重连按宿主采用cursor/barrier或先订阅缓冲→快照→合并追平；无可证明完整性时保留coverage gap并停止相关自动批准，详见09§F。禁止先快照后裸订阅留下漏事件窗口。

## 3. Codex：以 App Server 完成深度接入

官方资料：[App Server](https://learn.chatgpt.com/docs/app-server)、[平台集成定位](https://developers.openai.com/blog/codex-as-a-platform)。官方接口提供双向 RPC、会话/轮次、事件及 server requests；可从特定版本二进制生成 schema。页面明确app-server命令本身及WebSocket传输的实验性/不支持生产说明，不仅是WS。采用本地stdio主路可以减少暴露面，但不改变官方成熟度。Anyvia以自身维护和验收的锁版实验profile、显式启用、故障降级和回退交付；不宣称官方production-supported。远程经Anyvia受保护连接，不把原生WS直接暴露公网。

Anyvia 设计：初始化完成后才接受业务操作；绑定实例与会话所有权；保存 thread/turn/item 引用；将 server request 转为 HumanRequest，再把精确结果返回原请求。审批消费和 item/turn 的实际结果分别落盘。限制项、拒绝和未知请求保持原生语义，不能统一 auto-approve。

需实现和生成类型校验的方法族：initialize/initialized，thread/start、thread/read、thread/resume，turn/start、turn/interrupt，以及版本支持的 turn/steer；接收 turn/item 事件与 serverRequest/resolved。命令、文件、额外权限、用户问题、MCP elicitation 分别建 renderer/validator。方法与字段只使用锁定 schema 中存在的内容；不把本段列举视为永恒 API。

重点反例：源端取消后点击旧卡；同一原生 request ID 在新连接被复用；开始新 turn 清除旧问题；不完整历史；native accepted 后断线；回执已落远端但本地失败；外部改成更严 sandbox；返回拒绝时不得换接口绕过。现有readOnly/never受限profile不产生新批准能力：新增深度profile需明确登记原生策略和支持请求类型，保留旧弱端限制，不全局切换到bypass。

历史接续优先正式 read/resume；分页或控制 socket 等实验能力必须独立 opt-in 和测试。未启用experimentalApi字段能力时只用锁版schema中非experimentalApi的方法面或明确降级（仍保留app-server命令自身实验性标记），不默认打开所有实验。不要使用 thread/shellCommand 等越过原线程 sandbox 的管理接口作为代表执行捷径。

本机命令返回 `codex-cli 0.162.0-alpha.2`；已成功生成 research/codex-local-schema。它是本机能力快照，不是稳定发行认证。registry 观察到稳定 latest 0.162.0；实施应同时记录用户安装版与受支持稳定版，并分别做 conformance，禁止覆盖桌面应用自带二进制。身份认证优先宿主支持的用户登录或独立 API 配置，不复制另一产品的内部 token；新的登录集成需单独验证授权条件。

## 4. Claude：官方 Agent SDK，区分等待与持久暂停

官方：[SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)、[权限](https://code.claude.com/docs/en/agent-sdk/permissions)、[用户输入](https://code.claude.com/docs/en/agent-sdk/user-input)。选官方 TypeScript SDK，运行其 agent runtime，不自写工具循环。使用文档现行主 API，不选已经移除的 V2 preview。第三方产品登录方式按官方允许的 API/provider 路径，不能默认承诺复用个人订阅额度。

Anyvia 设计：用受控 SDK 进程管理会话、流和取消；canUseTool 转为待人请求，AskUserQuestion 单独保留问题形态；自动允许的工具可能不经过该回调，因此需要覆盖所有工具的约束时，应在正式 PreToolUse 等边界实施，不能宣称 callback 是总安全闸。

官方当前说明支持在PreToolUse路径使用defer/持久会话处理长时等待；不要把defer误写成canUseTool返回值。实施锁版后验证 defer 的入参、持久状态和继续方式，不能把保留一个 Promise 当作跨重启恢复；若该版本没有可验证的持久暂停，则重启后旧请求失效，由宿主重新发出。用户决定必须重新绑定新请求，不能自动批准内容变化的重试。

对用户已开的 Claude Code CLI，只做文档支持并经测试的扩展；不把 SDK 新会话包装成原 CLI 会话无缝接管。MCP/hook 资料接入可独立使用；工作目录、设置加载范围、权限及 session 存储隔离需明确。

## 5. Gemini、Cursor 与 ACP

官方：[Gemini ACP](https://geminicli.com/docs/cli/acp-mode/)、[Cursor ACP](https://prod.cursor.com/docs/cli/acp)、[ACP session](https://agentclientprotocol.com/protocol/v1/session-setup)、[ACP tool calls](https://agentclientprotocol.com/protocol/v1/tool-calls)。本次看到 Gemini 使用 `gemini --acp`，Cursor 使用 `agent acp`。不沿用历史实验 flag，也不自行拼一套类 ACP 协议。

Anyvia 建一个通用 ACP transport/codec，再为各宿主保留 capabilities、认证与差异 profile。握手协商版本和能力后再创建会话；只有声明并实测 loadSession 才允许恢复。权限应返回该请求提供的 optionId，保持一次允许与长期允许的差别；关闭 UI/取消 turn 不等于同意。

客户端文件/terminal 能力默认关闭或仅限明确 workspace，避免“连接协议客户端”无意获得任意本机文件执行能力。Anyvia 已有 HTTPS 设备连接不转换成任意远程 ACP shell。每个 provider 独立执行权限拒绝、取消、断线、非英文输入和重连用例；同协议不意味着同成熟度。

## 6. OpenCode

官方：[Server](https://opencode.ai/docs/server/)、[SDK](https://opencode.ai/docs/sdk/)。以已有 Server 架构、OpenAPI 和事件流为主；注册已运行服务和启动独立 serve 是两种不同连接。运行时 `/doc` 与锁定 SDK 共同校验，接口变更不靠硬编码历史路径猜测。

Anyvia 设计：loopback 服务也配置认证，远程加 TLS 和网络访问控制；本地存 target/workspace/session 映射。SSE中断后采用09§F的缓冲/快照合并或服务端水位；缺replay保证时周期对账并显示coverage gap，不能仅重连就“假定无遗漏”。已有源码 adapter 继续演进，补齐完成、批准与恢复闭环；仓库历史 provider 403 阻塞不能冒充本次真实成功。

## 7. OpenClaw

官方：[外部应用](https://docs.openclaw.ai/gateway/external-apps)、[协议](https://docs.openclaw.ai/gateway/protocol)、[传输](https://docs.openclaw.ai/gateway/protocol/transport)、[审批方法](https://docs.openclaw.ai/gateway/protocol/rpc-devices-nodes-and-approvals)。选择官方 gateway-client/protocol（校验实际包来源与版本），按角色和 scopes 握手；不把它的全部后台管理权限交给 Anyvia。

Anyvia 设计：只申请会话观察、必要聊天和原生审批所需的最小权利；原生持久 approval ID 和终局结果作为对账依据。不得将 exec.approvals 的策略修改接口用于偷偷降低后续审批。跨连接事件和保留历史按实际支持时间处理。协议旧版的 pairing 方法和新会话订阅语义已有变化，使用固定 schema 与官方示例测试，不直接复制旧研究中的 RPC 名。

## 8. Hermes

官方：[程序化集成](https://hermes-agent.nousresearch.com/docs/developer-guide/programmatic-integration)、[ACP](https://hermes-agent.nousresearch.com/docs/user-guide/features/acp)。目前有 ACP、TUI Gateway、HTTP 三类接口。对常规 session/prompt/permission/cancel 采用 ACP；需要细粒度原生接续的 profile 使用公开 TUI Gateway 合同。HTTP 兼容推理 API 不自动覆盖全部审批和恢复。

Anyvia 设计：TUI Gateway profile 单独记录 server request 能力协商、原生 request ID、取消通知、open_requests 与 inflight 恢复资料。连接 epoch 重置后重新校验仍有效的请求。不启动另一进程共同写同一会话；不假设宿主 restart 前已承诺持久 prompt admission。sudo/secret/vault unlock 等请求不是普通代答，默认留在安全的本人/源设备界面。

## 9. Saydo

本地固定 HEAD e0bd7bfc50146650d4192d156fe1c527d53099f8 是本次依据。现有 Focus stage、remoteSurface 和 memory 文档的限制必须保留。新增集成使用可关闭 provider，单独确认三种权限：读取个人资料、提交候选、回应原请求。

方案新增 `personal-context` 契约为 Anyvia 自己定义，并非 Saydo 已有公共 API：compile/request、candidate/propose、event/ingest、request/respond；实际命名在 W01 锁定。Saydo 侧由其受保护本地适配器和源端业务验证接入，不通过开放现有 remoteSurface 禁止的业务 API 达成。必要的 Saydo 改动单独维护补丁和测试，不整仓搬运。

审批 principal 不能仍固定 owner 后把自动代表混进去。代表 actor、mandate revision 和源端允许的 actor 合同明确落地；若源端只接受本人批准，则该请求只能由本人处理。硬遗忘与恢复不能因 Saydo 有辅助函数就宣称已完整接线。

## 10. MCP 与资料独立性

官方：[当前传输](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)、[授权](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)、[版本兼容](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning)。提供本地stdio和受保护的Streamable HTTP；2026-07-28采用逐请求_meta版本/能力、无initialize会话，不能复用ACP/App Server握手。实现modern与2025-11-25 legacy双wire profile，按官方transport检测与兼容路径切换；HTTP头与body元数据一致性、发现/取消和错误响应分别测试。SDK版本不等于wire版本，不把旧SDK初始化包装成现代协议；不将旧HTTP+SSE作为新方案默认。

设计工具集合：读取相关个人上下文、查询当前已授权事项要求、提出记忆候选、记录受控使用回执。实际 scope/purpose 从可信连接身份与已建立委托取得，不能让 agent 在参数里自称 owner。提交候选不直接改批准资料；不返回被拒记录的正文或可反推敏感内容的排除理由。

远程遵循正式身份与token issuer/audience/resource/scope规则；没有通用OAuth服务时，本地能力token必须限定为私有部署合同，不宣称符合完整远程第三方授权规范。MCP elicitation按各版本正式消息模式/扩展实现；现代协议不沿用服务器主动JSON-RPC request的旧机制，也不复用ACP server request。它与Anyvia手机通知不是一回事，客户端不支持时在Anyvia自己的待决入口处理。

## 11. 新鲜度与维护

每个 adapter 发布包附 manifest：官方 URL、核查日、二进制/SDK 版本、schema digest、支持平台、capabilities、真实测试证据、已知限制。CI 检查协议快照变化；升级先跑 conformance，失败关闭该新增能力并提示，不偷偷切回脆弱的终端解析。

“最新”采用当前官方维护且通过本产品测试的方式，不承诺永远跟随最新预览。实施开始与上线前各复核一次，超过 30 天或主版本变化再核查；实际出现 breaking change 时立即处理。所有连接器的 OS 权限、账户权限和模型访问以真实环境为准。
