# Grok / dot 的 Mac mini 常驻部署

日期：2026-10-23。范围：用户授权的私人 Mac mini 部署；保留 [Windows 真实联调](2026-10-23-product-live-connectivity.md)。当前为 **Mini 服务常驻、Grok / dot 新 OAuth 与真实自动问答回流均已通过**；整机重启、长期稳定性和完整候选门禁仍未通过，不宣称完整生产版本验收。

## 部署事实

- 在 Mini 新建独立 Git 副本 `~/WorkSpace/AnyviaHomeDeployment-20261023`，不修改该机原 `Octoooo` 仓库，也不修改现有 Recovery Authority 服务。
- 基础源码快照为 `da098001b5d5b4a97b06716282dd40df4d860d51`；补齐平台构建输入及同步既有 nullable workspace 类型后的部署候选为 `70120ff0ee3a3abbcd53bccae07f5933d04ac30b`。它包含当前在途集成工程，不等于原 Windows 已测产物。
- 固定 Node 22.23.4 darwin-arm64，官方归档 SHA-256 与仓库固定值一致；独立 pnpm 11.20.0，frozen-lockfile 安装通过。没有跨机器复制 node_modules、SQLite、旧凭据或原生构建输出。
- 独立私有运行目录 `~/.local/share/anyvia-home`，权限从严；新生成 Owner/source/vault 凭据。资料扫描关闭，未读取旧 Agent 会话。
- Gateway 只监听 `127.0.0.1:58440`，公网入口只监听本机 `58441`；现有 Tailscale Funnel 提供固定 HTTPS 主机名，实际地址保存在 Mini 私有配置。未使用临时 Quick Tunnel，也未修改自有域名 DNS。
- `org.anyvia.home.gateway` 和 `org.anyvia.home.ingress` 为用户 LaunchAgent，登录后启动、退出自动拉起。Gateway 包装于 `caffeinate -is`，仅随本服务存活保持接电时不闲置睡眠；未修改全局电源配置。
- Windows 管理通道是 SSH 本地转发 `127.0.0.1:18840 → Mini 127.0.0.1:58440`，只用于 Owner 页面；公网不开放 Owner。58440 本地绑定被 Windows 拒绝的失败记录保留，没有放宽防火墙或系统限制。

## 已验证 / 未验证

| 检查 | 结果 |
| --- | --- |
| Gateway、Web 平台编译 | PASS |
| MCP OAuth、产品连接、问答桥接、webhook 定向测试 | 8 文件、56 项 PASS，Mini 本机执行 |
| Gateway 本地 health | HTTP 200 |
| 正常终止 Gateway 后 LaunchAgent 自动拉起 | PASS，新 PID、health 200；在真实产品授权前执行 |
| HTTPS OAuth / protected resource metadata | HTTP 200，issuer/resource 匹配 |
| 未认证公网 MCP | HTTP 401 |
| 公网 Owner / Owner API / health | 均 HTTP 404 |
| Windows curl 访问 HTTPS metadata | PASS；PowerShell Invoke-WebRequest 同期出现 TLS EOF，失败单独保留 |
| Mini Grok / dot OAuth | PASS，20:45 / 20:46 完成各自真实产品授权，独立 family active / available |
| Mini 自动发问及结果回流 | PASS，两条新问题分别由 webhook / 事件触发，领取一次并回报 answered；见下文 |
| Mini dot 测试后事件订阅 | 20:54 只读核验：active，stopped=false，回调已验证；不代表长期自动续订已验收 |
| 整机重启后登录、断网恢复、长期稳定性 | NOT_RUN |
| 全仓 build / gate | FAIL，见下文；不将定向测试当完整门禁 |

全仓构建的 Gateway/Web 阶段通过，Agent Host 在 `octodesk-connector.ts` 的 nullable workspace 类型尚未对齐。完整 gate 在 `check:integration-generated` 发现 `command.schema.json` 与当前在途生成器不一致。没有跳过检查、改 schema/摘要或放宽认证；未修改 Windows 上正在开发的共享源文件。此候选的完整构建/门禁缺口仍待关闭。

初次导出缺少网站品牌、native fixture、CI 元数据和共享 schema 符号链接的问题已在独立副本补齐。冻结协议历史 1.11.1/1.12.1 的原始 CRLF 被 Git 自动转换导致摘要不一致，已恢复原始字节，并在独立副本用 `protocol/compatibility/integration/** -text` 保留；没有改记录的摘要。所有失败日志保留。

## 产品授权与使用

Mini 为 Grok 和 dot 各登记一个新的 public OAuth client，secret 留空；回调沿用实际产品已观察的准确 URI。Grok scope 为 `data:read product:respond`；dot 再加 `events:subscribe`。实际 client ID 放在 Mini 私有注册结果，并在本次用户操作说明中提供。

在产品端新增「Anyvia Home Mini」，不编辑或删除 Windows 联调连接。固定 HTTPS MCP 地址以 Mini 的 `ingress.json.publicOrigin` 加 `/v3/mcp` 为准；用户完成产品端授权后，再核对真实跳转、绑定对应 family/route、设置 Grok routine 和 dot 事件订阅，并分别发起新的唯一测试问题。旧 unknown 请求和已完成请求不重放。

2026-10-23 20:03 后，已在 Grok 既白及 ChatGPT Plugins 界面实际新增「Anyvia Home Mini」。Grok 返回新连接授权卡，已打开「连接到 Anyvia Home Mini」确认窗口；dot 已填入独立客户端，取消默认勾选的 `memory:propose` 与 `receipt:write`，仅保留上述三个 scope，创建后停在「连接 Anyvia Home Mini」确认页。此时尚未完成新权限同意、令牌交换和产品路由绑定，OAuth 与回流验收仍为 NOT_RUN。确认页截图保存在本轮本机 artifacts，未点击旧连接的授权或例行任务。

2026-10-23 20:16–20:19，用户点击 Grok 继续后遇到 Chrome `ERR_CONNECTION_CLOSED`。同机 curl 直连 HTTPS metadata 为 200，显式经过既有本机代理时 TLS 握手失败；Mini health 与 Funnel 均正常，Gateway/ingress PID 未变。经用户明确同意，仅把 Mini 固定主机名加入 Windows 代理例外，保留原例外、代理地址与启用状态并备份原值。单写注册表未使 Chrome 恢复；通过 WinINet 的 per-connection bypass 选项同步并通知系统后，原 Grok 授权 URL 成功跳转到 SSH 转发的 Owner 页。已解锁并核对 pending 请求的 S256、回调与 scope；尚未最终批准新权限。没有修改授权 URL、关闭 TLS 校验、修改代理服务或重启网关。

Windows Owner 管理页面为本机转发端口 `/owner`。SSH 转发未运行时，可在 Windows 执行 `ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18840:127.0.0.1:58440 mini-lan`；不得把 Owner 直接发布到 Funnel。Owner Token 不发到聊天或命令参数，不复制旧实例 Token。

## 20:45–20:54 真实自动回流验收

用户明确同意由本任务完成两者 OAuth 和回流测试。Grok 上一条登录申请已经过期，使用同一 Mini 安装发起新申请；没有批准过期请求或搬用 Windows 授权。两者产品页及 Mini 的真实 family 均验证完成。两者继续登录于官方产品，Anyvia 仅持有对应授权和本轮回流配置，不复制客户端账号登录状态。

| 产品 | 独立 Mini 配置 | 新请求 | 验证结果 |
| --- | --- | --- | --- |
| Grok 既白 | 「Anyvia Home Mini」连接；「Anyvia Mini 问答回流」webhook 例行任务 | `67943865-e2e4-4119-a35e-c7aca778d5af` | 触发 accepted、claimed=true、answered；`ANYVIA_MINI_GROK_OK_20261023` |
| dot 若见 | 「Anyvia Home Mini」插件；「Anyvia Mini 自动问答回流」事件订阅 | `74a1545d-d76f-49aa-b0a0-66eb5e50ad71` | 事件 accepted、claimed=true、answered；`ANYVIA_MINI_DOT_OK_20261023` |

答案证据均为 `authenticated_principal_report`，由真实产品 OAuth 调用回报；不证明产品官方身份签名或其他业务完成。没有手工唤醒领取、人工填答案、重发事件或重放旧请求。两条任务仅处理本人主动发起的新问题：精确领取一次、纯文本回报一次，禁止问题驱动其他外部工具/文件/记忆/账号动作；单条失败停止并报告。正常答案后保留事件处理，未设定时或轮询。Grok webhook 密钥仅在私有配置存储，界面已重新隐藏。

初次产品绑定 helper 多传一个顶层字段，被 HTTP 400「消息含未知字段」拒绝；只读确认没有创建产品连接后，修正 helper，以新的 intent 建立绑定成功。原失败 intent/result 保留；没有把未知结果当失败重放，没有改服务合同或放宽验证。

用户入口：通过上述 SSH 转发打开 Owner → 连接中心 →「读取消费产品连接」→「读取目标与最近 20 条请求」。在「问答目标」选择「Anyvia Mini 问答回流」或「若见 · Anyvia Home Mini」，输入问题，点击「发送一次并等待回流」；需要时点击「读取回答与状态」。已打开并核对这个界面的两条真实答案。

20:53 对 Windows 旧实例仅做只读核验：两条 OAuth family 与产品连接仍有效，原 Grok 成功答案及 dot 的 `95` 结果内容一致，Gateway PID / 启动时间保持不变；未向旧连接发送新问题。Mini Gateway / ingress 也未在真实授权后重启。

本次真实账号证据位于 `artifacts/mini-home-2026-10-23/`：`grok-auto-roundtrip-result.json`、`dot-auto-roundtrip-result.json`、`dot-subscription-status.json`、`mini-both-auto-results.png`。Mini 私有 evidence 目录保留副本。原 NOT_RUN 段落描述此前停在确认页的历史状态，由本节实测更新。

## 常驻限制与保留边界

当前 `PersonalVault` 在每次 Gateway 构造时提升 generation；MCP family 核验原权限边界，因此重启后旧授权会失效。服务自动拉起不等于账号授权自动恢复。必须明确重新同意并按当前绑定规则恢复，不可自动改 family 水位、复制运行数据库或重放未确认消息。现有 OAuth family 还有自身期限，Funnel 固定地址不会延长授权。

LaunchAgent 需要用户登录；本轮没有重启 Mini、配置自动登录、变更 FileVault 或调整断电后自动启动。Tailscale 本机账号及设备凭据有效性仍是可达前提。

Windows 的 Gateway / ingress / Cloudflare 进程、私有 home、Grok/dot 连接与所有历史结果均保留。四份脱敏成功证据另复制到 Mini 的 `evidence/windows-live/`，作为历史参照，不导入新数据库。Cloudflare 临时地址的原连接继续属于 Windows。

## 运维与证据

- 状态：`launchctl list org.anyvia.home.gateway`、`launchctl list org.anyvia.home.ingress`、Tailscale `funnel status`。
- 停止本轮 Gateway：`launchctl bootout gui/$(id -u)/org.anyvia.home.gateway`；恢复：`launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/org.anyvia.home.gateway.plist`。恢复前核对授权失效和待核问题，不能重发。
- 停止公网入口仅停本轮 ingress；不要用 Funnel 全局 reset 影响日后新增的其他服务。
- 本轮脚本、测试日志、端点和自动拉起证据、独立 Git bundle 位于 Windows `artifacts/mini-home-2026-10-23/`；Mini 运行日志在私有 home 的 `logs/`。真实配置、密钥和数据库只在私有层。

参考：[Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel)、[Funnel CLI](https://tailscale.com/docs/reference/tailscale-cli/funnel)。文档能力说明不替代本页实测结果。
