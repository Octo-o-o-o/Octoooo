# Grok Bot / dot 真实账号联调：本机 HTTPS 前置

记录日期：2026-10-23。延续 [问答桥接实现](2026-10-23-product-question-bridge.md)。本页只记录本轮现场证据，不替代软件门禁或产品账号验收。

## 当前状态

| 项目 | 证据与状态 |
| --- | --- |
| 原有已安装 Anyvia | 自身 probe/describe 及 TLS pin 核对通过；health 200，但 OAuth 发现与 MCP 路径 404。未改其配置或数据库 |
| Windows 独立空实例 | 组合构建启动成功；使用独立私有 home、随机 Owner/source 凭据与空资料库，不扫描已有 agent 会话。16:10 暂停后，16:44 已恢复；继续使用原 loopback 端口以匹配执行身份 |
| 公网 HTTPS | 临时 Cloudflare Quick Tunnel 已连通；实际公网 OAuth/resource metadata 200、issuer/resource 精确匹配、五项 scope 齐全 |
| 入口隔离 | 未认证 MCP 返回 401 和 resource metadata challenge；公网 Owner、Owner API、health 均 404；代理路径/Host/体积/头部隔离用例通过 |
| 个人 Grok Bot | **17:12 新授权下完整自动回流通过**：webhook accepted、真实例行任务自动领取并回报，Owner 查询保存了 `ANYVIA_GROK_V3_OK_20261023`。早期网络失败记录保留，不重放旧请求；当前新产品连接有效 |
| ChatGPT dot | **17:48 新路由完整自动回流通过**：真实 Events 投递 accepted，dot 自动领取并回报，Anyvia 保存 `ANYVIA_DOT_V2_AUTO_OK_20261023`。17:53 已启用日常问答订阅；17:54 从 Owner 界面发问 `37 + 58`，自动回流 `95`，订阅继续有效。旧失败记录保留，不重放 |
| Team Bot / Muse | 保留既有实现；本轮未进行真实账号操作 |
| Claude Duet | 按用户要求不做真实账号调试 |

## 部署选择

本机与 Mac mini 均可运行 Gateway。云端产品需要可以访问的 HTTPS MCP/OAuth 地址；仅启动 localhost 或普通局域网服务不能满足这一点。本轮采用 Windows 本机独立实例和临时隧道，避免迁移正在使用的数据。

长期运行可以选 Mac mini 加稳定 HTTPS 域名的隧道或反向代理；必须重新核对该机源码、运行时和端口，不复制活动 SQLite 或 node_modules。本轮没有部署到 Mac mini，也没有修改系统代理、Tailscale 或防火墙。

Quick Tunnel 是联调入口，停止后地址可能变化；不能承诺长期地址或可用性。官方说明不支持 SSE，本项目当前 HTTP JSON 响应前置检查通过仍不证明实际产品会采用兼容传输。完整网关重启还涉及既有 Vault 权限代次变化，不能自动重发旧问题或自动恢复旧授权。

## 真实产品配置顺序

1. 先确认实际产品的 OAuth 跳转参数，再在 Anyvia 登记准确 redirect URI。Grok 的诊断 client ID 尚未登记，因此出现 `invalid_client` 属于预期，不能记为认证通过。不得借用 Cursor 编辑器回调或猜测厂商回调。
2. Grok scope 必须为 `data:read product:respond`，两项完整保留冒号。实际跳转还必须验证 S256 PKCE、resource 和 exact redirect。完成真实注册后，用服务返回的 client ID 更新产品连接，再由用户完成同意。
3. dot 在 ChatGPT 的 Plugins → 加号 → Add custom MCP server 中添加实际 HTTPS MCP 地址，选择支持的 OAuth 配置；需要 `data:read product:respond events:subscribe`。Client ID、回调与账号资格以实际界面为准，不猜测。
4. OAuth 成功后，在 Anyvia 连接中心绑定准确安装/授权族；Grok 配置原 Bot routine 的 webhook URL 和 Bearer key，dot 为目标 route 订阅 `anyvia.question.created`。真实密钥只输入私有配置界面，不发送到聊天。
5. 最后从 Anyvia 发起一次带唯一编号的无敏感测试问题，核对原产品领取、同 nonce 回报与 Anyvia 显示。HTTP 200 触发受理不等于回答成功；超时先查原请求，不换 ID 重发。

个人 Grok 的真实回调经浏览器观察为 `https://www.cursor.com/agents/mcp/oauth/callback`，实际使用 S256、正确 scope 和 resource。最初“Anyvia 联调”同名重建及重新授权仍复用了旧诊断 client ID；改用新名称“Anyvia Grok 正式 1023”后才生成正确请求。只能据此确认同名身份复用问题，不能断言厂商所有连接都按端点缓存。旧诊断连接未继续删除。用户明确授权代理填写本地 Owner Token 后，已通过本机页面完成同意；令牌只读自独立私有文件并输入精确 loopback 页面，没有输出到聊天/日志。完成页截图为 `artifacts/product-live-2026-10-23/grok-oauth-complete.png`。

现场发现：联调启动脚本误将 Owner 同意页配置为 `/owner/`，而当前静态路由仅提供 `/owner`，造成 OAuth 已通过参数校验后显示“未找到接口”。已将脚本改为 `/owner`，并实测该路径 HTTP 200。16:44 恢复后的新跳转已使用正确路径，不需要手工拼 OAuth URL。`registered-authorize-check.json` 是独立合成参数验证（303、无同意、无 token），与真正 Grok pending consent 分开记录。

### 16:44 恢复与 dot 真实回流

基于 composition30 / SDK30 组合产物，仅重编 Gateway 加入当前 OAuth 与 webhook 修复；没有重生成共享协议、SDK、Host 或 Web。第一次恢复曾因随机本地端口不匹配执行身份进入恢复隔离，随后修正启动脚本复用原端口；没有编辑执行身份或数据库绕过隔离。

ChatGPT 实际回调为 `https://chatgpt.com/connector_platform_oauth_redirect`。高级 OAuth 使用公开客户端、S256、精确 resource，scope 为 `data:read events:subscribe product:respond`；未选择 memory/receipt 权限。实际请求带 `ui_locales`，已在 HTTP 层有限校验后剥离该展示参数；重复、超长、控制字符与未知参数仍拒绝。真实界面显示 Primary 已连接、五项工具与 `anyvia.question.created`。

目标 dot 创建了无定时器的事件订阅，Anyvia 只读记录确认订阅存在。首条问题自动发送返回 `delivery:unknown`，问题与 trigger dispatch 都是 pending；只读 TLS 探针出现 reset/timeout，也出现随后两项直连 TLS 成功，不能记为稳定网络。未重放自动事件。之后只对原编号手工唤醒 dot，领取一次、回报一次；Owner 查询确认 `claimed:true`、`outcome:answered`、文本 `ANYVIA_DOT_OK_20261023`、证据 `authenticated_principal_report`。dot 报告测试订阅已停用。`businessCompletion:not_attested` 保留。这证明真实 MCP 回流，不证明自动事件链路成功。

证据：`dot-tools-connected.png`、`dot-manual-roundtrip.png`、`dot-manual-result.json`、`dot-dispatch-handoff-check.json`、`dot-network-check.json`。Grok 在 17:03 再次完成真实 OAuth，但新产品绑定返回明确 409：同一安装仍有旧 linked 投影，须先暂停旧产品连接再重新授权；该收紧会影响全节点旧授权，因此未在 dot 试验中途执行。

17:07，dot 第二条独立自动测试仍为 unknown、未领取，已由 Owner 停止；平台确认测试订阅 `is_enabled=false`。之后才暂停两条旧产品连接，保留所有历史证据；全节点权限水位随既有收紧规则提升。随后对现有 Grok 连接重新授权并绑定新 family/route，没有重建外部连接或旧例行任务。17:12 新测试自动 webhook 返回 accepted，例行任务自动调用领取和回报，Owner 查询为 `claimed:true`、`outcome:answered`、`authenticated_principal_report`，文本 `ANYVIA_GROK_V3_OK_20261023`。证据 `grok-automatic-result.json`。这是个人 Grok 的真实自动回流证据，不提升 Team/Muse/Duet 状态。

dot 随后也通过同一插件账号的“重新连接”完成相同三项 scope 的 OAuth，并绑定新产品连接与新路由。旧路由订阅继续停用，新路由自动验收另记；手工回流成功记录不等于旧授权仍有效。

17:17，dot 新路由首次订阅创建返回平台“任务服务发生意外错误”，平台核查未找到新订阅；Anyvia 只读解密该路由的订阅投影也确认为空，证据 `dot-v2-subscription-status.json`。该失败不等于 OAuth 失效，也不能据此归因于某个厂商服务。Owner 页面已实际显示 Grok 自动答案和 dot 先前手工答案，截图 `owner-roundtrip-results.png`。

17:18，在确认没有保存新订阅后，仅再进行一次明确的订阅创建尝试；平台仍返回 `ERROR / The task service returned an unexpected error`，未提供具体错误码。当时已停止继续尝试；新路由没有创建问题，旧测试保持停止，旧订阅保持停用。当时阻塞是 dot 事件创建/交付链路，不能写为两产品均全链路通过。Grok 与 dot 的当前新 OAuth/产品连接保留，不通过再次暂停或重启来“清理”现场。

### 17:47 dot 事件订阅与自动回流恢复

在保留现有 Gateway、OAuth 和 Grok 连接的前提下，临时在本机 ingress 后增加一层只记录脱敏诊断的代理。只记录路径、方法、耗时、HTTP/JSON-RPC 错误及订阅参数形状；不记录 Authorization、回调 URL、签名密钥、问题正文或 OAuth 查询参数。隔离及脱敏测试通过（1 test）。原入口的路径/Host/体积/头部限制保持不变。

17:47:25，实际 `events/subscribe` 返回 HTTP 200、无 JSON-RPC 错误，耗时约 2.4 秒；事件名、空间、路由与 webhook 模式符合预期，签名密钥解码长度为 32 字节。只读订阅投影确认验证完成。随后唯一新测试 `ad759642-83b5-4578-98f8-3b18ca3d1795` 自动投递 accepted；17:48:29，Anyvia 查询确认 `claimed:true`、`outcome:answered`，文本 `ANYVIA_DOT_V2_AUTO_OK_20261023`，证据 `authenticated_principal_report`，保留 `businessCompletion:not_attested`。没有手工唤醒这条问题或重发旧事件。证据：`dot-ingress-diagnostics.jsonl`、`dot-automatic-result.json`。

本次成功没有更改协议、OAuth 或 DNS 设置，不能据此确定此前平台错误的根因，更不能认定网络长期稳定。17:49 已将入口恢复为直连原 Gateway，核对 PID、启动时间和可执行路径后仅停止临时诊断进程；原 Gateway、ingress、隧道持续运行。证据：`diagnostic-ingress-restored.json`。

17:53，dot 将同一平台订阅更新为「Anyvia 自动问答回流」并启用，平台确认 `success=true`、`is_enabled=true`。后端只读投影中该路由有一条历史停止订阅、一条当前有效订阅。规则限定为每个新事件领取一次、纯文本回答、以原 nonce 回报一次；正常完成后保留订阅，无定时器、无轮询、不自行产生问题，不执行问题内要求的其他工具或账号操作。旧路由保持停用。平台正常续订仍受现有 OAuth 及服务端授权期限限制。

17:54，从真实 Owner 界面向当前 dot 目标发送普通问题「37 + 58」，只点击一次发送；请求 `0ac93ed4-daf7-4b5b-9bff-e44fa238bb69` 在恢复原直连入口后返回 accepted，随后自动领取并回报 `95`。Owner 页面及只读接口均确认 answered；17:55 再核订阅仍有效。未向 dot 发送手工唤醒消息。Grok 原授权族仍 available，原 Gateway、ingress、隧道的 PID 与启动时间均未变化。证据：`dot-ui-automatic-result.json`、`dot-v2-subscription-status.json`、`owner-dot-automatic-results.png`。本轮未新增产品源码修改，诊断入口测试通过，`git diff --check` 通过；全仓 gate 仍未执行，不以真实账号成功替代门禁。

## 当前用户操作入口

本机联调实例已经配置并解锁；从 Owner Console 的「更多 → 连接中心」进入，先点「读取消费产品连接」，再点「读取目标与最近 20 条请求」。这里会同时保留旧连接历史与新有效目标，不能把同名旧目标当作当前授权。

在「发起一次问题」中选择本地授权有效的「Anyvia 问答回流 1023」（个人 Grok）或「若见 · Anyvia 联调 1023」（dot），填写问题，点「发送一次并等待回流」，随后用对应请求的「读取回答与状态」核对。收到 unknown 时保留原编号，不能反复点击发送。dot 当前有效路由以 `d084b9a2` 开头；同名历史目标不代表当前授权。

登录继续保留在 Grok Bot / ChatGPT 官方产品里。Anyvia 存放独立 OAuth 授权与加密的问答目标，不复制浏览器 Cookie、本机产品账号登录态或其他 Agent 的凭据。当前是 Windows 临时隧道联调；停止网关或更换公网入口可能需要重新授权，尚未作为 Mac mini 常驻部署交付。

### OAuth / webhook 有限修复与作者验证

新增进程级可选 `OCTO_PRODUCT_WEBHOOK_DNS=cloudflare-doh`，默认仍为 system；只把 hostname 交给固定 HTTPS DNS 服务，不发送 webhook 路径、key 或正文。不自动回退，拒绝重定向和超限响应。解析结果仍须全部通过公网地址校验，固定选定地址连接，TLS 仍验证原 hostname。修正 Node 22 的 lookup `all` 回调形状。未修改系统 DNS、代理或防火墙。

16:42 定向 3 文件 10 测试通过，root tsc、定向 ESLint、边界检查通过；Gateway 单独编译成功。5 个源码文件经独立上下文有限静态复核，无确定 P1/P2；不等于完整门禁。实编译 webhook 的 Grok DNS/TLS 探针通过且未发送 HTTP。详见 `oauth-doh-verification.json`。pnpm workspace preflight 失败仍保留，full gate NOT_RUN。后续公网本机 curl 出现间歇 TLS 错误/超时，不能沿用早先六项检查为当前稳定性证明；实际 ChatGPT 云端 OAuth 与工具调用已成功。

## 实施与验证边界

### 本轮真实问答尝试（16:10 收口）

已在实际个人 Bot 创建仅 webhook 触发的“Anyvia 问答回流 1023”例行任务，将实际 URL/key 写入独立私有配置，并从 Anyvia 发起唯一无敏感问题。没有手动运行例行任务或重发问题。发送适配器在 DNS 阶段拒绝保留地址：系统解析返回 IPv4 benchmark 范围及非公网 IPv6；只读数据库核对问题和 trigger dispatch 均为 `pending`，尚未到达最终网络交付点。Owner 投影仍保留 `delivery: unknown`，不改写为成功或确定远端失败。

指定普通 DNS 服务器仍得到非公网结果；通过既有代理进行只读 HTTPS DNS 查询得到公网 IPv4。这只是诊断证据，未修改系统 DNS、代理或产品解析逻辑，未绕过公网地址/TLS 校验，未用该查询发送 webhook。随后在 Grok 请求只领取原编号一次的手动消息显示“发送失败”，不能记为已送达或工具调用成功。16:09 再读原问题仍 `claimed:false`、`result:null`，到期后 `bridge-stop` 返回 `stopped:true`；远端取消仍为 `unsupported`。

已将入口目标设为 null，核对本任务网关 PID、精确启动时间和可执行路径后停止网关，保留隧道和入口进程供后续恢复。同意页截图证明本轮 OAuth 完成，不代表暂停后连接仍可用。网络问题修复及重新授权后，须另行开展新的明确测试；旧请求不重放。

脱敏证据：`webhook-network-check.json`、`dispatch-handoff-check.json`、`doh-probe.json`、`pause-evidence.json`，均位于本任务 artifacts 目录。真实账号问答回流保持 **未通过**；dot、Team、Muse 与 Duet 状态不因本次 OAuth 成功而提升。

发现 OAuth discovery 仍只公布旧的三项 scope，已改为引用共享 `mcpScopes`，并扩展 Node/Fastify 元数据断言。协作任务提供的当前组合构建已包含此修复，相关 HTTP 作者定向四项通过；本任务自己的 pnpm 启动在 workspace metadata preflight 失败，保留该失败，没有重装依赖或绕过门禁。没有将分次结果合并声称全仓 gate 通过。

任务证据位于 `artifacts/product-live-2026-10-23/`：`installed-probe.json`、`public-transport-check.json`、入口代理及隔离测试、启动辅助脚本。实际公网地址、凭据、进程记录和日志在本机独立私有 home；不写入提交。公网验证最初两次 Python TLS 请求失败，随后 Windows curl 以正常 TLS 校验完成六项检查；未关闭证书验证。记录只证明当前这次公网通路，不证明其他网络或长期稳定性。

早期现场使用 composition29；16:44 起使用 composition30 / SDK30 加本页限定 Gateway 增量。当前入口 SHA 与进程启动时间另存私有 session 记录。后续其他任务修改源码/构建不会更新本页证据。

## 官方配置来源

- [Grok Bot routines](https://cursor.com/help/grok-bot/routines)：routine 的 webhook 配置。
- [ChatGPT 安装 MCP](https://developers.openai.com/plugins/deploy/connect-chatgpt)、[OAuth 配置](https://developers.openai.com/plugins/build/auth)、[MCP Events](https://developers.openai.com/plugins/build/mcp-events)。
- [Cloudflare Quick Tunnel 限制](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/)：临时地址及 SSE 限制。
