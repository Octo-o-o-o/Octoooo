# Provider 接入事实与实施交接

核验时间：2026-10-09 18:30—18:55 +08:00。代码基点：`706e01b3c61cfb5fc6c380b6ff7c6ce88b9e7827`。本文件为 W00/W07—W10 的文档研究与代码盘点证据，不是生产实现或真实账户验收。研究者仅修改本文件；未登录账户、读取凭据、发送消息、调用付费模型或提交平台审核。

已完整阅读 START-HERE、接入研究核对、baseline/02、09。OpenAI 部分按 OpenAI Docs 技能检索并打开官方正文。网页抓取失败或未发现接口不等于源端不存在接口。以下 `documented` 只表示官方文档支持；实际实现状态和测试状态独立记录。三家消费产品均保留必交项。

## 三家消费 Agent 的独立结论

| profile | 真实产品与账户 | Agent → Anyvia 资料/工具 | Anyvia → 产品会话控制 | 当前验收状态 |
|---|---|---|---|---|
| chatgpt-dot | ChatGPT dot；账户逐步开放，需实际确认地区/套餐/工作区权限 | dot 可用账户已安装且启用的 plugins；Anyvia 可建设受控 MCP plugin，仍需真实 dot 调用验证 | 原生 ChatGPT 与 Slack/Teams 联系渠道有文档；未确认可供第三方 enumerate/create/resume/approve/cancel dot 的公开 API | 控制 `unverified`；真实账户旅程 `blocked_external`；资料端尚须实现 |
| grok-bot | Grok Bot；使用 Cursor 身份，付费 Cursor/关联 SuperGrok 等条件与模型 API 不同 | Marketplace plugins；Team Bot 官方明确支持 Remote HTTPS / Command custom MCP。个人 Bot 自定义服务器配置和政策需账户实证 | 原 App 与部分 Slack/公开 X @bot 交接有文档；未确认第三方完整 Bot 控制 API | 控制 `unverified`；账户/套餐/实例 `blocked_external`；可实现 MCP 服务但不得假称个人 Bot 已连接 |
| meta-muse | Meta Muse 个人 Agent；不能映射 Muse Spark/Muse Code | 正式 Connector Platform 接入服务 API 或 MCP；有工具审核、组织资料及测试账户要求 | Connector 文档描述 Muse 调用服务，不是外部控制 Muse 会话；反向 create/resume/approval/cancel 未获文档证明 | 控制 `unverified`；平台审核、账户可用性及真实调用 `blocked_external` |

当前没有足够证据将三个产品整体标为 `unsupported`。`unsupported` 必须针对官方明确否定的具体能力。模型 API 密钥、浏览器已登录、跳转官网、通过 MCP Inspector、已有名称相近的 CLI adapter 均不能把上述状态提升为 `passed`。

### ChatGPT dot 官方证据

- [Meet dots](https://learn.chatgpt.com/docs/dots)：独立、持续工作的云端 Agent，逐步开放；本轮读取未得到账户实际资格结论。
- [Get started](https://learn.chatgpt.com/docs/dots/getting-started)：先在桌面 App/桌面浏览器创建；支持版本的手机 App 随后接续，mobile web 不支持。Anyvia 的纯手机 onboarding 不得暗示可绕过源端创建条件。
- [Computers and apps](https://learn.chatgpt.com/docs/dots/computers-and-apps)：dot 使用账户允许的 plugins；本地计算机授权、消息渠道、插件授权相互独立。本地任务需要连接计算机在线及 ChatGPT App 运行。
- [Message your dot](https://learn.chatgpt.com/docs/dots/channels)：Slack、Teams 可联系同一 dot，各渠道不镜像全部历史；短信尚未开放。此页面不是第三方会话管理 API。
- [Build an MCP server](https://developers.openai.com/plugins/build/mcp-server)：正式 MCP 工具/可选 UI 平台；工具的授权与校验由服务实现。该路线可用于 Anyvia 受控上下文，不能据此获得 dot 线程操作权限。
- [Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server)：网页中可添加自定义服务；工作区权限与安全限制仍适用。

可实施路线：Anyvia 提供具备主体/用途/资料范围/撤销校验的 HTTPS MCP plugin，优先 read-only context；真实 dot 账户安装后由本人明确发起一次无副作用查询，保存本地披露回执和原端引用。原端工作控制保持独立阻塞；仅提供清楚标记的“到原服务继续”。没有将 Agents API、Responses API、Workspace Agents 或 Codex App Server 视为 dot 的别名。

### Grok Bot 官方证据

- [Create and manage Bots](https://docs.x.ai/grok-bot/bots)：Bot 独立身份、会话与持续上下文；创建/删除流程属于原 App。
- [Computer and apps](https://docs.x.ai/grok-bot/computer-and-apps)：同账户各 Bot 共享云计算机、文件与登录；Marketplace 连接器也为账户级。不能把两个 Bot 当隔离授权边界。
- [Team Bots](https://docs.x.ai/grok-bot/team-bots)：明确列出自定义 MCP 的 Remote HTTPS 与 Command 模式；OAuth 可绑定每个谈话者，key/token 模式可能是全队共用 Bot 凭据。Command 运行位置随会话计算机变化。Anyvia 个人资料接入优先每人 OAuth，不能向团队凭据暴露 owner 全库。
- [FAQ](https://docs.x.ai/grok-bot/faq)：Cursor 身份与数据设置；有套餐及组织资格限制。周额度、按需费用与 Grok 模型 API 账单不可混同。删除 Bot 不保证删除共享计算机文件/登录。
- [Tag @bot on X](https://docs.x.ai/grok-bot/tag-on-x)：本人发帖/回复可将任务转交主 Bot；X 回答仅确认转交，工作结果在原 Bot。地区限制按 X 账户记录判定。此路线涉及公开发消息，不在本研究执行；不能作为 Anyvia 默认私密派发。

另检索到 Grok 普通聊天 custom MCP 文档，但产品是 `/grok/`，未把它自动套用为 `/grok-bot/` 的全部能力。未使用社区所谓 internal gateway SDK、私有 gateway token 或磁盘内部数据库做控制路径。

可实施路线：为真实允许的 Grok Bot profile 提供受控 MCP 服务与逐账户试运行步骤；Team Bot 与 personal Bot 分开标记能力。账号未探测、MCP 未被真实调用时显示“尚未接通”。CLI `grok` 的用量或本地日志不充当 Bot 原生事件。

### Meta Muse 官方证据

- [Muse Connector guidelines](https://muse.ai/platform/docs)：支持服务的 API/MCP 文档提交；需提供身份、权限、endpoint、工具行为与测试凭据的安全交付方式；审核包含风险、工具和完整旅程。只读服务可入选，但仅链接包装不够。
- 同一文档的工具分类为 read、write、sensitive write；敏感写每次需要原生批准。批准内容发生变化必须重新批准，不能用 Anyvia 长期委托跳过。
- 同页要求撤销后停止访问，准确表述结果，对不确定操作先查询后重试。平台批准不等于所有未来工具获批。

可实施路线：完成 Anyvia 受控上下文与记忆候选工具、OAuth 最小权限、撤销/错误说明及可复现测试账户准备；形成审核包，待具备主体资料及平台条件后走正式审核。未经审核/账户实测不宣传可用。平台文档本轮未公开足以实现 Muse 主会话控制的 API schema，保持该目标为未验证外部依赖。未用 Muse Spark 或 Muse Code 替代。

### 三产品逐能力状态

以下每一格评估的是第三方 Anyvia 接入，不是产品自己的 UI 是否能做到。`U` = unverified；`D/B` = 文档有路线，真实资格/调用 blocked_external。当前没有任何 `passed`。

| 能力 | dot | Grok Bot | Muse |
|---|---|---|---|
| 产品身份/可打开官方入口 | D/B | D/B | D/B |
| 自定义受控资料读取 | D/B plugin | D/B Team MCP；个人资格 U | D/B Connector 审核 |
| 由产品调用 Anyvia 候选/回执工具 | D/B；待实现与授权 | D/B；待实现与授权 | D/B；待实现与审核 |
| 第三方创建任务/主会话 | U | U；@bot 只是人工公开渠道 | U |
| 第三方列举/读取原生线程 | U | U | U |
| 精确续接原生线程 | U | U | U |
| 原生流式事件/断线 cursor | U | U | U |
| 从 Anyvia 消费原生问题/批准 | U | U | U |
| 原生取消及确定终态 | U | U | U |
| 自动采集原生成果/多模态返回 | U | U | U |
| 第三方订阅额度/窗口查询 | U | U | U |
| 从 Anyvia 删除源端会话/记忆 | U | U | U |
| Anyvia 自己停止资料授权 | 可实现本地权威撤销；不是源端遗忘 | 同左 | 同左 |

验收至少分别包括：官方账户/实例可辨识；只授一个 fixture 资料范围；真实一次读取得到来源；读其他范围被拒；撤销后新请求与旧长连接均被拒；原产品保留数据边界可见；原生控制未验证时禁止生成“已送达/原生批准/完成”事件。三个 profile 必须各自运行，不能共享一张 PASS。

## 其余必交 provider 的当日官方路线

下列 URL 均在本轮打开正文。实际 binary、schema hash、账户与运行证据仍需实施者逐 profile 锁定，不把文档版本作为安装版本。

| Provider / baseline profile | 官方材料 | 确认路线与需要的实施 |
|---|---|---|
| Codex / AG-CX-W,M,L | [App Server](https://learn.chatgpt.com/docs/app-server) | stdio JSONL；initialize/initialized；线程与 turn、双向原生请求；可由二进制生成 schema。官方仍明示 app-server 命令和 WS 实验且不支持生产负载。Anyvia 必须保留实验标签、锁版自验与回退，不宣称上游生产保证 |
| Claude Agent SDK / AG-CL-L | [SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) | 正式 TS/Python SDK 运行 Claude Code harness，权限/hooks/session。第三方复用 claude.ai 登录/订阅额度需事先获批准；默认走允许的 API/provider 认证。V2 已移除，不能新接 V2 |
| Gemini CLI / AG-GM-L | [ACP mode](https://geminicli.com/docs/cli/acp-mode/) | `gemini --acp`；鉴权、新建/加载、prompt、cancel，FS proxy 限制客户端授权范围；能力仍需安装版握手与 conformance |
| Cursor CLI / AG-CU-L | [ACP](https://prod.cursor.com/docs/cli/acp) | `agent acp`，stdio JSON-RPC；cursor_login、session new/load/prompt/update/permission/cancel。cursor/ask_question 与 create_plan 是阻塞请求，不能只解析通用 ACP；team-level MCP 在此模式不支持 |
| OpenCode / AG-OC-L | [Server](https://opencode.ai/docs/server/) | HTTP + SSE；运行 `/doc` 是 OpenAPI 3.1；会话、消息、abort 与健康版本。新旧实例所有权、认证、未知派发及补偿需独立实现 |
| OpenClaw / AG-OW-L | [External apps](https://docs.openclaw.ai/gateway/external-apps) | 外部应用走 WS Gateway RPC；文档有 stable client packages 的安装入口与版本策略；不要从外部导入 in-process plugin SDK。会话/事件/取消/审批需要最小 role/scope |
| Hermes / AG-HE-A,AG-HE-T | [Integration](https://hermes-agent.nousresearch.com/docs/developer-guide/programmatic-integration)、[ACP](https://hermes-agent.nousresearch.com/docs/user-guide/features/acp) | ACP 与 TUI Gateway 两条均正式公开；后者 session/prompt/usage/status 等方法与原生请求独立接线；HTTP 模型兼容协议不能替代它们 |
| Generic ACP | [Session setup](https://agentclientprotocol.com/protocol/v1/session-setup) | 能力协商后 new/load；不把某个厂商握手结果推广到所有厂商 |
| Controlled MCP / DATA-MCP-M,L | [2026-07-28 transports](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports) | modern 逐请求 body `_meta` 与 transport 头一致性；server 不主动发 JSON-RPC request。与 legacy 2025-11-25 分 wire profile；资料授权独立于控制授权 |
| Saydo / AG-SD-W | baseline/02§9；本地仓 HEAD 实测仍为 `e0bd7bfc50146650d4192d156fe1c527d53099f8` | personal-context 是待实现的本地集成合同，非现成公开 API。不能绕开 Focus/remoteSurface 或把代表固定为 owner；需源端适配补丁与测试 |
| OctoDesk / 新增必交 profile | START-HERE；本机存在 `C:/WorkSpace/OctoDesk` 及多个 active development copies | 本轮只做文件清单发现，未证明其公共控制合同。版本化窄适配，读取当前运行副本与业务 owner 后锁合同；禁止复制整个工程或把 MCP client 代码视为 Anyvia 控制 API |

## 本仓真实现状与缺口

- `packages/connector-api/src/index.ts` 的控制族只有 create/inspect/resume/lookupTurn/append/steer；没有 interrupt、原生 humanRequest/approval respond、事件订阅/补偿、账户与 quota、成果或协议/schema 描述。因此 API 通用包装并不能满足完整 connector 合同。
- 生产装配路径是 `apps/gateway/src/config.ts` → ExternalConnectors.fromFile → `apps/gateway/src/agent-input.ts` 的 registry → codexConnector 或 HTTP connector。可复用身份绑定、allowlist 与 unknown 保留，需扩充真实事件和人类请求端到端接线。
- `apps/gateway/src/adapters/codex-stdio.ts` 启动专用 stdio 子进程并有独占锁；强制 read-only/never 及禁用工具。`codex-control.ts` 对 server request 明确返回错误，引导原生批准界面。旧弱权限 profile 应保留；新增深度 profile 不能只全局打开权限。
- `examples/connector-host/opencode.mjs` 已有真实 HTTP 控制调用，仍是受限示例：最多100条消息、deny tools、无 SSE/approval/interrupt；README 记载历史真实试验仅得到 provider 403，不能作为这次完成回复 PASS。
- Claude 当前是 hooks/导出 observation；Gemini/Cursor/Hermes/OpenClaw 完整控制适配未在该代码树找到。无 dot、Grok Bot、Muse 的独立生产 profile。
- `apps/gateway/src/adapters/session-scan.ts` 的 `grok` 扫描与 `usage/official-quota.ts` 的 grok CLI 采样为不同产品路线；本研究只读源代码，没有运行这些采样或读取它们引用的凭据。
- `tests/codex-connector.test.ts`、`tests/external-connectors.test.ts`、`tests/connector-http.test.ts`、`tests/opencode-control.test.ts` 是可扩展入口。研究阶段未运行，结果 `not_run`，不沿用历史结果。

## 可执行后续与阻塞登记

1. W01 冻结 descriptor（provider/product/account/instance/host/protocol/schema/runtime/ownership）与逐操作 capability evidence；区分 document evidence、contract test、live account evidence。接口声明不能自行获得能力。
2. W04/W06 先完成 scoped context、processing/disclosure grants 与删除/锁态/撤销水位，再提供 modern/legacy MCP。给每个真实 client 独立凭据引用，避免一个 provider 的 token 被另一个消费。
3. W07—W10 接官方 runtime。各自的 create/stream/question/reject/approve/cancel/restart/gap/unknown/artifact/usage 全套分别跑；远端没有 replay 保证时明确 coverage gap，禁用依赖完整性的自动行动。
4. dot、Grok Bot、Muse 各自保留 connection attempt、required account/setup、官方入口、真实能力、失败下一步。连接 UI 完成不代表接口完成。未实证 task round trip 不能设为通用默认问答 Agent。
5. 外部待提供/验证：三消费产品账户资格；dot 自定义 plugin 可用性；Grok personal/Team Bot 自定义 MCP 资格与具体身份作用域；Muse 开发者主体、审核与专用测试账户；各 CLI/SDK 可用模型路线及测试费用；真实 Linux/macOS/Windows provider profile；Saydo 与 OctoDesk 当前业务实例边界。均只记录安全引用，不收集明文凭据。
6. 官方路线调查仍可继续；本轮未发现控制 API 不构成不可逆范围裁决。发布前重新核对这些 URL 和实际锁版 schema，未关闭能力继续显示阻塞。无真实 conformance、审核与账户证据时不得宣布完整实施完成。

研究交付状态：`implemented_unverified` 仅适用于本研究文档；各连接器没有因本文件获评完成。候选 SHA/schema/制品 hash 待集成与 W15 锁定。
