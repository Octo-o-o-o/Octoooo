# Anyvia：Grok Bot、Meta Muse、ChatGPT dot、Claude Duet 接入研究

> 2026-10-25 收拢公开投影：个人路径、实机地址及已知运行身份使用占位名。原始字节与原有哈希记录保留在同机受限恢复包；本投影不改变历史验收结论。继续执行前读取本机 `artifacts/local-consolidation-20261025/runtime-map.private.json`，禁止把占位名当真实授权对象。

研究日期：2026-10-23（Asia/Shanghai）。状态：研究完成；产品实现与真实对端验收未完成。本文是有日期的技术建议，不替代 `docs/05-open-questions-and-next.md` 的裁定状态。

用户当前使用个人 Grok Bot，希望同时支持个人与 Team Bot；尚无 Claude Duet 邀请，Duet 只安排技术方案和可离线开发部分，不要求真实账号调试。本轮执行源码检查、软件测试、本机网关只读探测和网页 Pro 研究，未修改业务代码、登录配置或运行实例。

## 1. 结论

**现有实现具备 Anyvia 侧的 MCP/OAuth 授权与产品登记基础，不能认定三个真实消费产品已接通，更没有完成“从任意设备发问，指定已有 agent，回答回到 Anyvia”。**现有状态保留 `blocked_external` / `unverified` 是准确的；接入方向总体成立，但分类和主动触发方案需要更新。

| 产品 | 当前代码 | 推荐方案 | 仍未证明的能力 |
| --- | --- | --- | --- |
| 个人 Grok Bot | 没有独立 profile；现有 Grok 项实际只说明 Team Bot | 优先使用已有个人 Bot：官方 routine webhook 触发，完成个人 MCP 安装验证后用受限工具回流 | 个人 MCP 完整安装/OAuth 兼容；续问、远端取消、机器可读最终结果 |
| Grok Team Bot | Remote HTTPS MCP 方向有依据 | 独立保留；按实际使用者 OAuth 身份授权，单 owner 数据不能因团队共享而扩大范围 | Team Bot 真实安装、用户隔离及触发往返 |
| ChatGPT dot | plugin 方向有依据；没有 Events 实现 | custom MCP + MCP Events + 结果回报；私网优先评估官方 Secure MCP Tunnel 的账号资格 | 真实订阅、目标 dot 绑定、持续运行、续问和取消 |
| Meta Muse | 全部归为 `reviewed_connector` 过于狭窄 | 单 owner 优先私人 Custom Connector；目录审核独立保留为分发路线 | 私人 connector 的具体 MCP/OAuth 兼容；通用外部触发与任务控制 |
| Claude Duet | 没有 profile | 新增条件性研究 profile，复用受限 MCP 工具服务；保持未验证，不配置虚构任务 API | Duet 对自建 connector 的兼容、主动触发、任务状态与取消 |

Grok 官方明确提供 routine webhook；OpenAI 明确提供适用于 dots 的 MCP Events。这两条路线值得优先开发，但它们都只提供闭环的一部分。[Grok routines](https://cursor.com/help/grok-bot/routines)、[MCP Events](https://developers.openai.com/plugins/build/mcp-events)。

**登录默认留在官方产品；Anyvia 连接它们公开的接口。**“本地 app 已登录”不等于它提供了本地控制接口。真正的本地 CLI/SDK 应走另一类连接，由官方 runtime 自行管理登录；不能把 Codex 当 dot、Claude Code 当 Duet。

## 2. 本轮实证：做了什么，证明到哪里

### 2.1 源码

检查对象为 Windows 当前脏工作树，基准 HEAD `a65fa427a30db2ee1cbe73aeccf8351178062de1`，不是冻结发布候选。13 个相关源码/测试文件的检查后 SHA256 快照保存在研究过程目录。

| 位置 | 本轮观察 | 含义 |
| --- | --- | --- |
| [product-connection-types.ts](../../../apps/gateway/src/modules/shared/product-connection-types.ts) | 仅三个 profile；均 `blocked_external` | 没有个人 Grok 或 Duet 的独立分类 |
| [personal-product-connections.ts](../../../apps/gateway/src/adapters/sqlite/personal-product-connections.ts) | 绑定 owner 授权的 installation/token family；官方身份、远程任务控制保持未验证 | `linked` 仅是本地登记，不是厂商登录或任务控制成功 |
| [personal-onboarding-source.ts](../../../apps/gateway/src/adapters/sqlite/personal-onboarding-source.ts) | 明确拒绝把消费产品安装作为可发任务的 Agent 连接 | 当前产品不能沿这条登记链直接向已有 Bot/dot 发问 |
| [personal-mcp-http.ts](../../../apps/gateway/src/gateway/personal-mcp-http.ts) | 提供 `anyvia_take_authorized_context`、`anyvia_report_context_use`、`anyvia_propose_memory_candidate`；`maxSubscriptions: 0` | 提供授权上下文领取、自报使用与待审批候选；没有本报告所需的 Events 订阅和完整任务结果合同 |
| [personal-mcp-oauth-http.ts](../../../apps/gateway/src/gateway/personal-mcp-oauth-http.ts) 与 [personal-mcp-identity.ts](../../../apps/gateway/src/adapters/sqlite/personal-mcp-identity.ts) | 静态 owner 预注册 client、精确 redirect、PKCE；未发现公共 DCR 或 CIMD 客户端身份流程 | 要按真实客户端支持的注册方式做兼容；不能以 fixture 通过代替厂商 OAuth 联调 |
| [composition.ts](../../../apps/gateway/src/gateway/composition.ts) 与 [config.ts](../../../apps/gateway/src/config.ts) | MCP/OAuth 由成组配置决定是否启用 | 编译出服务代码不代表正在运行的安装启用了服务 |
| [claude-sdk-transport.ts](../../../apps/gateway/src/adapters/claude-sdk-transport.ts) | 启动自有官方 Agent SDK 进程，保留原生权限流程 | 这是独立 runtime，不能作为 Duet 登录、会话或记忆证据 |

`receiptObservation` 的证据是 `authenticated_principal_report`，`businessCompletion` 仍为 `not_attested`；`defaultAgent=false`、`memorySharing=none`、`historyImport=none` 均不应由本次文档研究翻转。

### 2.2 软件测试

2026-10-23 10:33（本地）运行以下五个测试文件，**5 文件、43 项全部通过，耗时 27.06 秒**：

- `tests/personal-product-connections.test.ts`
- `tests/personal-product-connections-http.test.ts`
- `tests/personal-mcp-identity.test.ts`
- `tests/personal-mcp-gateway-consumer.test.ts`
- `tests/personal-mcp-delivery.test.ts`

执行入口为隔离继承环境的 `scripts/r6-isolated.py` + Vitest `--project node`，按本机说明固定 Node 22 工具链。测试覆盖本地 SQLite、授权和软件 MCP consumer；不证明真实厂商客户端安装、订阅、账号资格或问答往返。本轮没有跑全仓 gate，也不对其他在途修改作结论。

### 2.3 当前安装实例

2026-10-23 10:41（本地）通过已安装应用自己的只读 probe 验证网关就绪；HTTP 请求先匹配该实例的 TLS pin，再使用正常 CA、hostname 与 pin 校验。没有放宽全局 TLS，没有读取或输出 owner token。

| 默认路径 | 结果 |
| --- | --- |
| `/health` | 200 |
| `/.well-known/oauth-authorization-server` | 404 |
| `/.well-known/oauth-protected-resource/v3/mcp` | 404 |
| `/v3/mcp` | 404 |

结论仅限被探测的本机安装与这些默认路径：网关在线，但默认产品 MCP 接口当前不可用。没有验证自定义 issuer/resource、其他远程节点，也没有证明已安装二进制与当前工作树一致。没有更改运行配置。

真实 Grok、Muse、dot 安装及端到端往返：**NOT_RUN**。Duet 真实账号调试：**按用户要求不安排**。因此当前回答“是否通”是：软件基础测试通过，默认运行入口尚未通，外部产品接通未证实。

## 3. 各产品的官方能力及适用边界

### 3.1 Grok：个人优先，Team 独立支持

官方 routine 可生成 URL 与 key，调用方发送带 Bearer key 的 POST/JSON。HTTP 200 表示接受并启动；并不返回最终回答。Anyvia 应将其建模为触发器，结果另通过受限工具回报。网络超时要保存“投递未知”，不可自动重发并声称恰好执行一次。[官方协议](https://cursor.com/help/grok-bot/routines)。

Team Bots 文档明确 Remote HTTPS / Command MCP，并区分逐用户 OAuth 与 Bot 共用凭据。Command 的执行位置是该会话所用电脑，不能默认解释为用户本机。[Team Bots](https://docs.x.ai/grok-bot/team-bots)。

个人 Bot 的完整 MCP 安装、OAuth 参数和账号资格仍需验证；Team 文档不能替个人 Bot 证明。用户已有个人 Bot，不应要求先迁移或复制为 Team Bot。两个 profile 可以共用运输适配器，但必须保存不同的目标与证据。

团队接入也不把 Anyvia 变为多人产品：只授权 owner 对应身份与明确资料；其他团队成员、共用 static credential、whole-team routine 都不能默认获得个人资料。Bot 云端电脑和一些登录资源存在账号级共享，安装名也不是特定 Bot 的密码学证明。[官方电脑与应用说明](https://docs.x.ai/grok-bot/computer-and-apps)。

### 3.2 ChatGPT dot：补事件桥，保留真实身份分层

MCP Events 已明确支持 dots，要求 MCP 2.0 / `2026-07-28`；服务器实现事件发现、订阅和退订，持久保存订阅，并向 ChatGPT 提供的 callback 推送签名事件。事件在已订阅聊天内按用户指令处理。当前源码的普通 MCP 工具不等于已经支持这套协议。[MCP Events](https://developers.openai.com/plugins/build/mcp-events)。

建议由 owner 在目标 dot 的聊天建立订阅；Anyvia 发出请求事件，dot 再领取授权请求并回报结果。指定 dot、同一会话续问、审批中状态、取消均单独记录支持程度。不能由事件投递成功推导出最终回答或业务成功。

本地/LAN 网关可评估官方 Secure MCP Tunnel：运行端建立出站连接，私有服务不必开放公网入站；需要 Platform 权限及正确的 ChatGPT workspace 关联，资格不由“有 Pro”自动推导。没有隧道资格时，另评估只暴露必要 MCP/OAuth 路径的 HTTPS 服务。[隧道文档](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)。本轮没有创建隧道或扩大网络暴露。

dot 连接用户电脑，是 dot 使用本地资源的方向；不等于 Anyvia 可以附着到任意本地 dot 会话。[电脑与应用](https://learn.chatgpt.com/docs/dots/computers-and-apps)。

另有 **Workspace Agents API**，提供已发布 workspace agent 的触发、conversation key、幂等 key 与 beta 运行状态；文档仍说明不能直接获取回答。它是不同的对象和资格，不能据此宣称个人 dot 已有相同接口；若未来用户选择该对象，应新增独立 adapter。[Workspace Agents](https://developers.openai.com/workspace-agents/trigger-runs)。

### 3.3 Meta Muse：私人连接和目录发布分开

Meta 官方帮助明确允许用户让 Muse 创建私人 Custom Connector，并说明 Meta 不审核这类连接。目录提交仍有单独审核路线。因此源码中的“完成 Connector 平台审核”不宜成为个人接入的统一前置条件。[私人连接](https://www.meta.com/help/superintelligence/1687253048996149/)、[目录平台](https://platform.muse.ai/docs)。

Meta 官方公告和帮助页均直接指向 `muse.ai`；当前项目 URL 跳转到 `platform.muse.ai/docs`，本次核对的是 Meta Muse，而非凭同名推测产品身份。[Meta 公告](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/)。

推荐先提供准确、最小的 Anyvia API/MCP 服务说明，让私人 connector 接入受限数据。具体 MCP 版本、PKCE、client 注册、scope、refresh/revoke 支持仍未核实，不能先给当前 OAuth 实现贴“兼容 Muse”的标签。

本轮未获得通用外部任务 API 或 custom connector webhook 的完整合同。原生定时读取请求队列可列为候选，但有延迟、额度和重复处理代价；官方提及的主动更新也不能自动泛化到所有私人 connector。暂不以邮件、浏览器自动化或 Muse Code 替代消费 Muse 接通。

### 3.4 Claude Duet：确认产品，离线开发保留条件

Anthropic 于 **2026-10-21** 发布 Claude Duet；初期为美国 Pro/Max 研究预览，需资格/邀请，提供移动端和网页入口。官方说明它使用 Claude 账号的记忆、skills 与 connectors，在云端电脑运行；帮助页也列出部分 connector 限制。[发布公告](https://claude.com/resources/articles/claude-duet)、[Duet 帮助](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet)。

通用 Claude 自定义远程 MCP 是合理候选，但通用 Claude 支持不等于 Duet 全兼容。通用 OAuth 配置有 published identity、自动注册和自有 client 选项，应按实际选择验证，不能认定缺少 DCR 就必然无法接入。[Claude connectors](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities)。

当前 Claude 官方隧道为 Enterprise 按申请的研究预览，不能作为 Duet Pro/Max 默认可用条件。[Claude MCP tunnels](https://claude.com/docs/connectors/mcp-tunnels/overview)。

用户没有 Duet 邀请，本阶段可以开发 profile、受限 MCP 兼容层、配置检查、能力状态和合成测试；不得编造 `duet.createTask`、本地 IPC 或事件入口。普通 Claude、Claude Code 或 mock 测试通过时，只记录对应对象，不升级 Duet 为已连接。真实 Duet 验收保留 `NOT_RUN / owner_not_enrolled`，不成为离线代码开发必须等候的条件。

## 4. 登录在哪里：推荐的职责划分

| 方式 | 用途与建议 | 会话/记忆与多设备影响 |
| --- | --- | --- |
| 官方产品登录 + Anyvia connector/触发器 | 四个消费产品的默认方案；Anyvia 保存自己的授权、route 和明确授予的 trigger secret | 目标仍是原有产品 agent；原生记忆不等于导入 Anyvia；设备只登录/配对 Anyvia |
| 官方本地 runtime 已登录 + Agent Host | Codex/Claude Code 等程序接口的默认方案；runtime 自己刷新登录，Anyvia 不解析认证缓存 | Host 与登录 runtime 在同一受控环境；Windows、WSL、Mac 分别配置；网关可位于常开设备 |
| Anyvia 自己作为官方 OAuth client | 仅对厂商公开且允许的 scope 使用；Sign in with ChatGPT 是可评估例子 | 创建的是 Anyvia 自己的执行路径，不能继承消费产品的历史、dot 或 Duet |
| 抽取浏览器 cookie/token 调内部接口 | 不作为产品默认方案；本次没有可依赖的公开合同 | 授权宽、易失效、撤销与会话恢复难证明；不是复用官方 runtime |
| 专用浏览器/专用账号 | 仅作明确标识的 UI 实验备选 | 新账号不是已有 agent；同账号专用浏览器也不会产生正式任务 API |

两个 OAuth 方向要分开：**产品访问 Anyvia 时，产品是 OAuth client，Anyvia 是授权/资源方；Anyvia 使用厂商身份/模型额度时，Anyvia 才是 OAuth client。**当前项目主要实现前者。

Sign in with ChatGPT 已支持符合条件的应用使用计划额度，因此不能再说订阅绝对不能用于第三方应用；但它明确不授予 ChatGPT 对话或账号上下文。Anyvia 的应用类别、授权 scope 和部署资格须另外确认，仓库 `private:true`、许可待定不能直接当成开源资格。若实施，应使用 Anyvia 自己的 client/host identity，呈现为独立 Anyvia agent。[SIWC 概览](https://developers.openai.com/siwc/token-sharing-open-source)、[快速开始](https://developers.openai.com/siwc/quickstart)。

Claude 的规则不同：官方允许终端用户在未修改的 Claude Code 二进制完成自己的登录；第三方应用不能收集/中转 Claude.ai 凭据，Agent SDK 产品接入应遵守相应 API/provider 认证要求。现有 SDK adapter 不能仅凭“启动官方进程”就宣布所有订阅使用场景均获支持；需要核对实际入口和认证模式。[官方认证边界](https://code.claude.com/docs/en/legal-and-compliance)。

无人值守的要求是 Host 在线、授权未过期、能恢复待处理请求，并能把必要的原生审批交给 owner；没有任何一种“已登录”能够消除这些条件。撤销 connector、撤销触发 key、退出 runtime 是不同操作；断开连接也不保证厂商删除已读取的记忆。[Muse 断开说明](https://www.meta.com/help/superintelligence/1687253048996149/)、[Duet 帮助](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet)。

## 5. 开发方案：先补合同，再逐条实现

以下是建议设计，不是已实现接口或已批准协议。正式变更共享合同须经过项目权威源与完整门禁，不能手改 mirror。

```mermaid
flowchart LR
    D[任一已配对设备] --> G[Anyvia 请求与权限]
    G --> T[已验证的产品触发适配器]
    T --> P[已有 Bot 或 dot]
    P --> M[领取指定授权请求 / 回报结果]
    M --> G
    G --> D
    G --> H[Agent Host]
    H --> R[独立官方 CLI runtime]
```

Muse / Duet 在触发合同未建立前只实现工具访问候选，不虚接到图中产品触发器；用户选择独立 runtime 时显示真实身份，不静默替换。

### 5.1 最小数据与状态合同

| 对象 | 必须记录 |
| --- | --- |
| Product route | profile、个人/团队模式、owner、installation、account/workspace 的脱敏绑定、目标 agent/chat/routine、revision/epoch、secret 引用 |
| Capability evidence | 文档支持、代码实现、本地测试、真实工具调用、真实任务往返分别记录；来源与检查日期；未验证/不支持分开 |
| Request | request ID、conversation key、父请求、目标 route revision、期限、上下文 grant、结果接收权限 |
| Delivery | pending / accepted / rejected / unknown；远端标识若真实存在则保存；超时保持 unknown |
| Execution/result | 运行状态来源、待审批/失败/额度不足、回答内容和附件引用；接收者自报与独立业务证明分开 |
| Cancellation | stop-waiting、pause-future、revoke-tool-access、remote-cancel 各有独立语义；没有远端合同不显示“已停止 agent” |

拟议 `claim_request` / `report_result` 是设计占位名，实施前必须先查现有 dispatch/result 合同并复用可复用部分，不新增平行任务权威。结果写入必须绑定 owner、installation、route epoch、request nonce 和有限期限，校验重放、尺寸、附件与重复终态。

回流内容作为数据，不作为 shell/工具指令。**弱认证 Surface 仍只能进入内置 `test-inbox`，`side_effect_allowed=false`**；不得借此桥接到真实 agent、shell、文件或网络工具。受限 MCP 也不能仅凭“自称某产品”就升级为执行权。

### 5.2 推荐实施顺序及代码落点

1. **分类与诊断。**在 `product-connection-types.ts`、协议 onboarding 类型、对应 SQLite/Web 设置中新增个人 Grok 与 Duet 分类；Muse 分私人/目录路径；保留旧 ID 兼容。诊断分开显示本地服务、网络、OAuth、目标绑定、触发、结果，不把一个 `linked` 当总开关。
2. **共用任务回报边界。**在 gateway 的 application/ports 和 SQLite 适配器中承接已有请求权威，MCP 层仅提供受限领取/回报；复用权限边界和撤销事务。
3. **个人 Grok webhook。**独立 outbound adapter、密钥引用、URL 校验、有限重定向/超时策略。先做 mock HTTP/合同测试；真实 key 与目标确认后才做账号验收。Team Bot 同时保留独立身份测试。
4. **dot Events。**在现有 MCP endpoint 增加官方方法、持久订阅、callback 验证/签名、outbox 与撤销清理。不能只把 `maxSubscriptions` 改大就算实现；协议版本和 SDK 支持需逐项核对。
5. **Muse 与 Duet。**复用工具能力与配置诊断；Muse 私人 connector 线协议待确定，Duet profile 保持条件性。没有官方触发合同不写伪 adapter。Duet 的本轮验收仅到可离线完成的范围。
6. **可选独立 runtime / SIWC。**与消费产品分开路由、计费、登录和会话；不作为上述连接失败时的自动降级。

### 5.3 验证与退出条件

- 软件层：错误 target/owner/scope、epoch 变化、重复结果、过期 nonce、未知投递、撤销并发、网关重启、事件签名与不可信 callback、团队成员隔离。用 fixture 验证合同，但保持真实产品状态未验证。
- 网络层：实际官方云端能发现受保护资源并走到正确授权服务器；本机 localhost/Tailscale 地址的可达性不能代替云端可达性。隧道运输成功也不替代 OAuth。
- 真实工具层：目标产品读取当次生成的 nonce 并回报；核对 scope、installation 和官方 UI。身份标签不能单独作为证据。
- 真实触发层：从 Anyvia 发起一次纯问答，关联返回；再验证续问、离线、过期、暂停与未知结果。无官方取消能力则明确记录 unsupported/unverified。
- 用户无资格、入口未开放、注册方式不兼容时保留具体原因，不放宽认证；Duet 本阶段不要求执行这一层。
- 改动 `protocol/`、`packages/*` 或导出面时跑项目规定完整检查；本轮 43 项通过不得替未来改动或整仓 gate 背书。

## 6. 研究过程、裁决与未决项

本轮使用用户指定的 **pro-research**。只有一个已配置账号 a，因此单账号、单会话，共 **1/5 轮**。Oracle 在提交前因 rich-text patch 签名变化拒绝 dry-run，已核实没有 Oracle submission；按技能允许回落 Chrome，没有修改工作流工具或绕过拒绝。只发送脱敏 brief，没有上传源码、凭据、私有配置或账号内容。

网页提交后首次等待超过 10 分钟，再按间隔读取；页面终态为“回答已完成”，有复制/重新生成按钮，无停止按钮；完成后选择器核实 GPT-6 / Pro 5/5，页面显示思考 15m31s。[原始 Pro 会话](https://chatgpt.com/c/6adac840-edd8-83ea-9ff5-d5b34cb7aab9)。

过程材料（brief、预览、原答复、截图、浏览器回执、测试/源码快照、安装探测）在仓库外：`C:\Users\LOCAL_USER\.octoworkflow\local\research\2026-10-23-anyvia-product-connectivity`。Oracle 账本未手工改为已提交，浏览器回执单独保存。

| Pro 意见 | 宿主裁决 |
| --- | --- |
| 三个 profile 方向有基础，但不能当远程任务连接 | 采纳；本机源码、43 项测试与运行探测分别支持不同层级 |
| Grok webhook、dot Events 值得优先 | 采纳；宿主重新打开官方合同核实，列为开发候选而非接通 |
| Muse 私人 connector 应区别目录审核 | 采纳；Meta 帮助正文直接支持，具体 wire protocol 仍未知 |
| Duet 可从继承 Claude connectors 研究 | 条件采纳；不把通用 Claude 支持升级为 Duet 兼容；按用户要求不调真实账号 |
| 官方 runtime 保管登录，SIWC 独立考虑 | 采纳方向；补充现有 Claude adapter 实为 SDK 模式，认证许可须按实际模式核对 |
| 扩展 Grok Build、Muse Code 作为备选 | 暂不纳入本轮核心实现承诺；它们不是用户既有消费 agent，且本轮没有本机验收 |

本报告综合首次研究与独立源码证据，没有修改一份已受审的产品实现，也不声称经过二轮或独立产品验收。Workspace Agents API 是宿主补充核对的相邻产品边界，不改变个人 dot 推荐方案。重要未决项是具体账号兼容与任务往返合同，不是研究材料遗漏。

官方页面均于 **2026-10-23** 获取；Duet 公告明确标 2026-10-21，Meta 公告列 2026-09-08/09-30；Meta connector 帮助仅显示相对更新“6 weeks ago”，其余持续更新文档不推算精确发布日期。上述链接是具体结论的依据，未来实施须重新核对资格、协议和版本。
