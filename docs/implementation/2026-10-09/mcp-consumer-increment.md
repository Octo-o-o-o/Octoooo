# W05 受控 MCP 消费增量（实施中）

2026-10-10 03:34。身份注册/OAuth 包仍在独立实现与复核，尚未正式合并到 Gateway 组合根。本页记录已落正式代码的消费者/协议适配器及隔离整合证据，不宣布 MCP profile、任何真实消费产品或整个 W05 完成。

`PersonalMcpConsumer` 不提供任意 Vault 读取：只消费 Owner 已明确编译并排队、接收方精确绑定当前 OAuth family 的 context。`PersonalDataAccess.assertRecipientDelivery` 在权威事务内核对 AEAD 身份、当前主体登记和四字段边界。唯一 `PersonalDispatch.consumeQueuedAtomic` 独立提交时钟水位后，在一个 immediate 事务中复核主体、admit、消费一次 permit 并保留 unknown；失败回滚，不添加第二种 Grant 或出站账本。发送失败、断线、SDK重试不恢复披露权限。HTTP 在真实响应写出前同步重新验证当前身份。

正式 SDK 锁定 `@modelcontextprotocol/server` 2.3.1、`zod` 4.6.5；测试客户端 2.3.1 与旧 SDK 1.32.1。官方包实际兼容探针验证现代 2026-07-28 和旧 2025-11-25，不能将包名或版本号当验收。依据 [官方 Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/transports/streamable-http) 与 [官方 TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)，官方源码、注册表响应和 SHA 留在归档。

HTTP 适配器精确核验配置的 resource Host/Origin，不使用 forwarded 头推断信任；拒绝歧义头，限流、并发与请求/响应字节有界。旧 initialize/session metadata 不赋予身份。唯一工具 `anyvia_take_authorized_context` 明确表示一次性领取，不广告全库搜索、任务控制或成功执行。legacy HTTP 使用无会话逐请求服务；没有声称支持长订阅或远程 source receipts。

CLI `octo mcp-stdio` 是同一授权 HTTP 消费者的本地 stdio 桥。凭据仅由明确 `ANYVIA_MCP_ACCESS_TOKEN` 环境引用提供，资源由 `ANYVIA_MCP_RESOURCE` 提供；仅显式 `ANYVIA_MCP_LOOPBACK_DEVELOPMENT=1` 允许本机 HTTP。此命令不载 Owner 日用 .env、不自动刷新或重试，不在参数、stdout或错误中打印 token。本地桥就是已经获授权的接收宿主；网关交出字节后无法撤回本地副本，不能把 stdio 输出当源端使用证明。

隔离实际验证：

- `20261009T193101071628Z-mcp-frozen-raw-host-adversarial`：15/15，实际 SQLite/AEAD/OAuth PKCE 身份，现代及旧官方 HTTP 客户端，以及两代官方 stdio 客户端实际启动正式 CLI 子进程。实际并发只交付一次、审计失败原子回滚、未排队不能取、其他安装和伪 handle 拒绝、删除/锁定/慢请求取消、Host伪造及超大请求拒绝。身份依赖来自冻结快照，未冒称正式 Gateway 已集成。
- 首轮 `192228938788Z-mcp-consumer-first` 3 pass/4 fail 暴露原有 Dispatch 不允许外层事务。新增专用原子消费入口，保留普通入口禁令后转绿。没有通过关闭持久时钟保护解决。
- `193009051430Z-mcp-frozen-identity-adversarial` 14 pass/1 fail：Node fetch 没有实际发送试图覆盖的 Host。改成原生 HTTP request 真正发出攻击头后确认 403，保留首轮证据。
- `192516869560Z-mcp-dispatch-affected-regression` 实际执行 2 文件45/45；命令中另含误写且不存在的 personal-time-authority.test.ts，没有把它算作执行。随后 `193146880163Z-mcp-clock-cli-gateway-regression` 明确执行正确 clock、Gateway、CLI 三文件25/25。
- 类型、边界、lint 已通过；精确命令/指纹在证据索引中。更大统一回归将在身份、原生状态查询及密钥轮换正式集成后运行。

`evidence/mcp-consumer/initial-reviewed-snapshot.zip` 包含69项材料，SHA256 `4d22ae590729b5c747d4a136ef649c060c7910532595467613426f24ab187e84`，已验证 ZIP CRC、成员 SHA 及正式源与上述已执行检查指纹一致。隔离身份目录有独立逐文件摘要，不仅依赖 wrapper 对正式源码的指纹。

未完成项仍包括正式组合根/双引擎路由集成、Owner 实际安装/同意/清理页面复核、最小权限搜索与其他受控资料工具，以及两类真实产品 client 验收。ChatGPT dot、Grok Bot、Meta Muse 仍分别跟踪实际账户、官方接入和审批条件；上述软件客户端不是三个产品的替身。

## 独立审查 MCP-REV01 与修复

独立实际 HTTP 反例 20261009T194243219865Z-mcp-independent-final-expiry-red 证明，仅复核 OAuth 身份不足以阻止处理后、写出前已过期资料的交付。修复增加服务内 WeakMap 保存的一次性不透明交付票据；HTTP 最终写出前，同一观察时间及 immediate 事务重新验证 AEAD context、两类授权、资料版本、当前 Case、实际 Dispatch 密文/绑定/期限及已消费预留。没有第二次预算消费；失败继续保留 unknown 费用。

20261009T195028349320Z-mcp-handoff-full-composed-regression：独立 T04.780—784 五例及原消费16例全部通过，源码与制品指纹稳定；195108429035Z 正式类型检查及195124776013Z lint通过。成功交付、错 handle、一次性票据、删除、到期和撤销均覆盖。

保留测试配置缺陷的失败证据：首个修复probe把DataAccess指向旧身份快照，拒绝路径可因缺新方法而误绿；随后成功路径立即揭露错误，未采用该结果作为修复证明。完整复验使用当前正式DataAccess，仅叠加尚未正式合入身份包的窄 audience/principal 规则。原身份快照不可变，整合正式身份后仍需完整 Gateway Node/Fastify 复验。

最终交付修复独立审查快照 final-handoff-review.zip：13成员，SHA256 e696249ed3fca73ee21b920a1276eda699baaf80e61825aea75146adf58645ea；正文源码与修复报告列明hash逐一匹配，已验证成员摘要和ZIP CRC。

## 独立审查 MCP-REV02：交付状态诚实性

200127482005Z 原始 T04.785 红例：HTTP409且正文未释放，Owner仍显示handed_to_host。已统一改为 permit 消费仅证明内部 adapter 获得一次性正文，Owner 显示 unknown；audit 新名为 released_to_adapter，旧 audit 名称不能作为接收证据。没有按 provider 前缀例外，没有新授权、退款或自动重试；HTTP finish 同样不证明远端接收。

200316764128Z-mcp-handoff-owner-semantics-full-regression：资料服务/Owner/HTTP/擦除39项，独立780—786七项及原MCP16项，共62项通过，类型/lint通过，源码与制品稳定。630/645旧测试把消费视为宿主接收的错误oracle已纠正。受认证接收方对精确dispatch/binding/digest的回执工具仍未实现，保留W05未完成；成功HTTP返回后也不会伪造远端已接收状态。
