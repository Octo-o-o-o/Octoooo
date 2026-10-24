# 现有 Anyvia 接入协议盘点与升级影响

日期：2026-10-22。本报告补充用户要求的“先核现有 Codex、Claude Code、Muse、Grok Bot 等接入，再设计可升级方案”。基于当前工作树、已安装依赖元数据、两条只读 CLI `--version` 命令及官方页面。未运行真实模型、登录、安装升级或外部连接写入；未读取私密凭据/profile正文。SDK已安装不代表用户账户/原生执行已经通过。

## 1. 必须先分清接入方向

1. **Anyvia → Agent执行器**：Codex app-server、Claude Agent SDK、ACP CLI、OpenCode原生HTTP、OpenClaw原生Gateway。Anyvia控制特定原生进程/会话；MCP不是它们的共同任务控制协议。
2. **外部产品 → Anyvia工具/资料**：ChatGPT dot plugin、Grok Team Bot Remote HTTPS MCP、Meta Muse reviewed connector。现在只是接入注册、OAuth family与受限资料工具，不代表 Anyvia能调度这些产品的原生对话/loop。
3. **Anyvia → 自有产品**：SayDo既有专用受控pipe协议、拟议OctoDesk本机桥。可抽取共同可靠命令/状态原则，但不能把SayDo业务协议或MCP工具接口当现成OctoDesk控制合同。

## 2. 当前版本、协议和实际边界

| 接入 | 当前版本/证据 | 当前实现与边界 | 升级/接入要求 |
|---|---|---|---|
| Codex | `codex-lifecycle-schemas.ts:1`生成自 **codex-cli0.162.1**；`codex-human-stable-schemas.ts:1-2`同版本experimental schema digest `c258e7b56ef3880951a7fd8acf178d05774a34d0c79807d4aabea0d7bafc50fe`；旧`codex-human-schemas.ts:1`仍为0.162.0-alpha.2 | `codex-connector.ts:44-51`create/inspect/resume/lookupTurn/append/steer；`codex-control.ts:95-97`initialize→initialized，`:177-220`thread/start/read/resume、thread/turns/list、turn/start/steer；stdio与WS受控profile。稳定human-input profile在`:102`明确拒绝模型执行，因为完整工具隔离未验证；不能把schema存在当全执行可用 | 每个runtime精确version+binary+schema矩阵；保留v0.162.1兼容，不静默混用旧alpha审批schema；新版本从实际binary导出schema、验证默认/实验API、完整通知/审批/恢复与工具边界 |
| Claude Code/Agent SDK | package与实际node_modules **@anthropic-ai/claude-agent-sdk0.3.295**；`claude-sdk-transport.ts:19`binary **2.1.295**；`personal-claude-runtime.ts:15`schemaDigest `b10ba7961ec621b555de794525a314c4a2e541f39bef2f327d4023cfa4e220f8`，Windows/macOS/Linux平台binary pins | 原生SDK `startup/WarmQuery/Query` + 自有进程流。`:18`persistSession:false、settingSources:[]、MCP/plugins空、工具限制；questionOnly只允许AskUserQuestion；managed runtime需独立OS scope证据，不能直接把SDK接上就任意写磁盘/恢复对话。`claude-hooks`是另一路观察source，不能与控制回执合并为重复任务 | 升SDK必须连同binary、平台pin、control message/permission payload parser、hooks顺序、exit/cancel语义、真实native scope一起升级。若要新resume/native session控制，需要新能力和实现，不改一个版本号 |
| ACP CLI：generic/Gemini/Cursor/Hermes/Grok Build | package与实际node_modules **@agentclientprotocol/sdk1.7.0**；其`dist/schema/index.js:49` `PROTOCOL_VERSION=1`；`acp-transport.ts:147-154`精确协商1 | `acp-control.ts:6-12`各provider命令profile；Grok Build为`agent --no-leader stdio`，Gemini `--acp`，Cursor/Hermes `acp`。`:41`ControlConnector仅create/inspect；实际prompt/cancel走invocations，remoteAcceptance保持unknown，不能凭SDK有session/load便宣称当前Anyvia支持resume。各CLI版本由private profile的version+多文件SHA pins给出，不能在本轮未读配置时臆测 | ACP v1是当前实际契约；v2 Draft不能默认切生产。按provider真实握手选择capabilities，不把所有ACP标签当同能力。schema/permission/session/update/stream termination/认证/stdio framing必须回归 |
| OpenCode | `opencode-owned-process.ts:11` **1.18.35**；`protocol/src/opencode-contract.json` `sourceSchemaSHA256=46db986090aae41846cd6dbe16225a1d883f0bbcb4c48814008d3f6ce140aa5c`；各平台binary pins | 原生HTTP及事件流，锁定OpenAPI摘录/JSON Schema；`opencode-control.ts`、`opencode-owned-http.ts`和managed runtime维护native身份、permission与输出；新媒体/continuation路径仍必须遵守原接收方与原始dispatch | 更新官方schema时生成请求/响应/事件校验并逐route验证；旧artifact continuation/权限失效与最终发送重验不能回退 |
| OpenClaw | package与实际node_modules client/protocol均 **2026.9.9**；`personal-openclaw-runtime.ts:6`schemaDigest `64fcdc5c3ffb71410ac367ef2185ba2fd60f08301d53246b1659730396321e97`；`openclaw-readonly-client.ts:40`protocol **4** | 原生WS Gateway。诊断profile仅operator.read且remote version自报不是binary attestation；受管Mac/Linux task profile另有执行scope，不能把read-only连接自动升级。任务/权限/会话事件通过`openclaw-task-transport.ts` | 保留角色/scopes/bootId/connId精确绑定；版本升级需区分读取与执行profile并更新各平台封闭依赖manifest |
| MCP入站HTTP/stdio | package与实际node_modules **@modelcontextprotocol/server2.3.1**；根dev依赖client **2.3.1**、legacy SDK **1.32.1** | **已经采用MCP2026-07-28**，见`mcp-stdio.ts:40-43`头与_meta；`personal-mcp-http.ts:124`现代handler+legacy stateless兼容，JSON response、订阅数0；stdio也`legacy:serve`。不能写成“尚待从旧MCP迁移” | 本次在现有2026实现上扩工具语义、权限/可靠receipt等；按需要增加subscription/Task扩展时单独协商，不能因支持最新baseline就推断支持所有扩展 |
| ChatGPT dot | `product-connection-types.ts:9` profile `chatgpt-dot-plugin`、verification **blocked_external** | 外部产品作为Anyvia OAuth/MCP工具调用者；`PersonalProductConnections`只登记与真实OAuth family绑定，officialIdentity/remoteTaskControl仍unverified；不是Codex app-server的同义词 | 完成实际plugin安装/用户OAuth/调用证据后才可升级验证状态；不能用通用MCP客户端测试替真实产品通过 |
| Grok Team Bot | `product-connection-types.ts:10` `grok-team-bot-mcp`、direction remote_https_mcp、**blocked_external** | 官方支持Remote HTTPS MCP。仓内没有可证明已配置真实Bot/每个成员账户调用的证据；身份层仍owner_registered_unverified。**Grok Bot与Grok Build ACP是不同产品/通道** | OAuth每个成员与共享Bot token必须区分；个人memory不因Bot共用凭据自动变成团队可读。需要真实Bot E2E/撤权/跨成员隔离证据 |
| Meta Muse | `product-connection-types.ts:11` `meta-muse-connector`、reviewed_connector、**blocked_external** | 官方Connector平台支持API或MCP提交、工具分类/逐工具审核。仓内本地profile及OAuth family绑定并非平台审核通过/真实账户接通；官方来源经本轮打开确认 | 包装现有MCP/API、描述read/write/sensitive、最小scope、逐工具批准/E2E；本轮不能凭代码把platform审核状态改成passed |
| SayDo | `adapters/saydo/transport-contracts.ts:5` **anyvia-saydo-personal-context/1**；frozen schema `sha256:bb3a98e4051698353e5edbf923549a31f99ceefce74e8d2f952f7651a7f02e89`；business注释要求pipe/v2协商 | Windows named pipe，peer进程身份+加密会话+受控业务scope、operation/status、事件；不是通用Agent控制protocol。应复用设计经验而非挪业务schema | 作为本次共享身份/Memory/事件改动回归对象；无任务需要则不重写SayDo协议 |

### 本机实际PATH与仓内pin分开

只读执行 `Get-Command` + 已解析完整路径的`--version`，本机PATH当前：

- Codex **0.163.0-alpha.11**；binary SHA256 `00C0F1E4099246FDDCD67EC620CA8ED50827C7D70E113B7224F7A2933CF2D67C`。
- `agent.exe` 实际为 **Grok1.0.62 (1474f9cbdd91)**；SHA256 `86C6C766B7961597C2A327F77E43A7B73CBC44F5CEE9DA6DD74BA73B45AE8B68`。
- 本轮PATH未发现claude/opencode/gemini/hermes；这**不等于未安装**，因为Anyvia使用明确私有profile路径、平台封闭包或单独可执行文件；本轮未扫描秘密配置或启动native服务。

当前PATH Codex与仓内0.162.1 schema明显不同。实施前必须选择受支持版本并生成相配schema/probe；不能把新PATH自动视为兼容，也不应为方便强制降级用户全局CLI。独立受管profile可绑定已验证版本，升级需产品可见、可回滚且保留会话/授权身份。

## 3. MCP2026已有覆盖：保留并增量升级

现有生产工具只有：

- `anyvia_take_authorized_context`：一次性领取Owner已排队的精确上下文；不查询vault、不控制Agent。
- `anyvia_report_context_use`：具认证主体对精确context的received/used声明；不证明任务完成、不退还未知预算。
- `anyvia_propose_memory_candidate`：独立memory:propose OAuth + Owner candidate permission；只能未批准候选，不能伪造Owner来源。

`personal-mcp-http.ts:87`起认证bearer并绑定resource；`mcp-stdio.ts`支持受保护credential reference/OAuth生命周期及旧ephemeral token，但不把刷新当恢复旧授权。现有身份/作用域/最终beforeWrite检查必须保留。

`tests/personal-mcp-consumer.test.ts:49-60`已有现代/legacy官方SDK HTTP和stdio真实本地传输测试：2026 method/name metadata、server/discover、2025-11-25 initialize兼容、只披露一次、并发领取、锁定撤权、伪造metadata不增权。这里legacy initialize可以200但不会凭initialize产生业务授权；不能误写为一律拒绝旧客户端。

这些是**已有测试源码**，本轮没有执行因此不报PASS。要把MCP扩成联邦memory查询/上下文准备，需新增明确scope及预算/版本/deletionEpoch，而不是放开原take工具让它隐式搜索。新增任务工具如确有外部产品需求，应复用唯一business command/effect账本；MCP Tasks生命周期不能取代OctoDesk run/Loop授权和幂等。

## 4. 本轮官方核实（网页证据）

- [OpenAI Codex App Server](https://learn.chatgpt.com/docs/app-server)：版本专属schema可从实际CLI导出；连接先initialize/initialized，再thread/turn调用；支持的原生生命周期不能被MCP工具列表替代。本文未因官网展示新接口就声称旧pin已实现它。
- [Grok Build Headless & Scripting](https://docs.x.ai/build/cli/headless-scripting)：ACP是stdio JSON-RPC，示例protocolVersion1，正文由session/update到达，session/prompt给完成元数据。支持这一方向不证明仓内每个CLI pin已验收。
- [Grok Team Bots](https://docs.x.ai/grok-bot/team-bots)：Remote HTTPS MCP可用Bot共用凭据或每人OAuth；两种权限语义不同。Command方式有运行电脑/secret限制。仓内blocked_external因此合理，除非补真实账户证据。
- [Meta Muse Connector guidelines](https://platform.muse.ai/docs)：提交需认证与API/MCP文档，审查逐工具能力和完整工作流，敏感写须每次批准。通用MCP互通或本地产品标签不能代替平台批准。
- Claude Agent SDK官方TypeScript页本轮抓取因页面超过工具上限失败；依赖/接口事实按本地已安装SDK与生产源码，不以搜索到的普通Anthropic Messages SDK文档替代Agent SDK证据。协议最新标准研究由主Agent独立汇总。

## 5. 升级范围与不应重做的部分

本次允许升级旧协议，建议优先解决真实阻断：Codex新旧schema与profile选择、能力枚举细化、长任务命令/事件模型、OAuth主体映射、状态/Memory撤权兼容。MCP已在2026基线上，ACP目前v1生产；不要为了“统一最新”把所有native适配器改写为MCP或ACP2 Draft。

共享业务语义位于Anyvia的任务/授权/Memory层；每种native transport维护独立version/capability adapter。模型/provider/二进制升级不能改变已有grant目标或让旧context成为可重新发送的新操作。producer/consumer双方schema和golden vectors同步，旧版本行为清楚地拒绝、兼容或只读，不能宽松解析吞未知字段。

对于Muse/Grok Bot/ChatGPT dot，scope应先界定为现有数据/MCP入口兼容与验证。若最终方案要求这些产品也主动调度OctoDesk，新增具授权的task工具是本次生产工作；仍须真实平台认证/安装/审核证据，不能只提供示例配置即宣布完整。如果缺平台账户/审核，是具体外部阻塞，不能通过给产品换名或标通用MCP通过来消除。

## 6. 既有Provider回归矩阵（实现时逐项取证）

| 组 | 必验内容 | 现有测试入口例 |
|---|---|---|
| Codex stable+受管profile | 精确schema/binary、initialize、create/read/resume、turn/start/steer/interrupt、审批/user-input、通知乱序、账号变化、工具限制、未知拒重发 | codex-protocol-lifecycle、codex-lifecycle-validation、codex-human-stable、codex-control、codex-tool-isolation |
| Claude SDK各声明平台 | 固定SDK/binary、native启动、question/permission精确payload、最终发送边界、取消/退出、scope撤销、无未授权MCP/插件/工具启用 | claude-sdk-native-startup、native-identity、managed-runtime、owner-human-http、owner-source-revocation、claude-macos-scope |
| 每个ACP profile | protocol1兼容、能力真实值、session/update vs prompt终态、permission原请求、认证、unicode/分块/退出、无伪nativeTurn、会话续问只在实际支持时启用 | acp-sdk-profile、wire-guard、transport、native-human-identity、final-sqlite、history |
| OpenCode | 固定OpenAPI/事件schema、native task、人审、媒体、artifact续跑、重复请求/删除、host最终写边界 | opencode-contract、task-native-admission、task-native-identity、task-owned-http-final-send、task-independent-erasure |
| OpenClaw read+task分开 | protocol4/精确scopes、boot/connection identity、账号变化、状态与任务、artifact continuation、平台runtime closure | tests/openclaw/*、openclaw-macos-scope/process/closure、multi-device对应host项 |
| MCP2026与legacy客户端 | HTTP+stdio、server/discover、headers/_meta不授业务权、OAuth resource/audience、刷新/撤销、一次性包/未知预算、候选提议、schema兼容 | personal-mcp-consumer、personal-mcp-delivery、personal-mcp-identity、mcp-client-lifecycle/*、personal-product-connections相关 |
| 实际dot/Grok Bot/Muse | 真实产品安装、OAuth/共享token主体区别、所批工具、实际调用与撤销、received/used证据等级 | 通用测试仅前置；必须另有真实账户E2E，缺失保留blocked_external |
| SayDo与所有devices | 现有pipe身份、唯一dispatch、Memory/事件撤权、节点/设备可见性，不因共享协议改动产生回退 | saydo/personal-saydo相关、personal-device-input/access/artifacts、multi-device相关 |

所有测试记录候选commit/工作树manifest、SDK与binary/schema摘要、平台和profile；本轮报告仅调查结果，不把已存在文件数量等同回归通过。
