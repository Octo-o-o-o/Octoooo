# MCP 安装身份与正式 Gateway 集成

状态：in_progress；W05 增量，未形成真实 provider 接通或完整候选。

正式身份链路包括 Owner 预注册 public/confidential client、精确 redirect/resource、S256、逐请求同意、短期 access、轮换 refresh、family 撤销、过期材料清理及恢复隔离。五个新表中四个授权表实际 quarantine，GC 游标为非权威 retain 元数据。遗漏非retain恢复处理会明确拒绝恢复，不以注册表声明代替处理。

生产组合根共享 PersonalMcpIdentity、LocalDataPrincipals、PersonalDataAccess、唯一 Dispatch、MCP consumer/官方 SDK HTTP 和 OAuth handler；Node/Fastify 在 Owner JSON/CORS 解析前处理精确配置的 public 路径。Owner 安装/同意/会话管理、DataOwner 的真实可用 family 选择均已接正式 API。默认关闭，未修改日用.env或数据库；安装标签明确是用户登记，非官方产品身份认证。

原始60文件包 SHA256 def13611a3a8b3c593c4cb237dd66310fbc8be8a33e4c2b15a3b9e495219ff7d，277成员CRC检查通过；逐个校验raw base/draft及正式前提hash一致后应用，前像保存在 artifacts/mcp-identity-root-stage。不可变完整归档保存在 evidence/mcp-identity/identity-reviewed-snapshot.zip。

## 正式验证

- 20261009T200935988665Z-mcp-identity-formal-api：API生成通过；生成索引导致源码指纹变化。
- 20261009T200949639196Z-mcp-identity-formal-packages：134 schema、217协议产物，镜像一致；packages通过。
- 20261009T201031369516Z-mcp-identity-formal-web：正式Web构建通过。
- 20261009T201053474911Z-mcp-identity-formal-services：5文件49/49，源码/制品双稳定。含身份22、原消费者16、独立交付7、正式Gateway四组合4。四组合为Node/Fastify × 官方现代/旧客户端：Owner真实OAuth同意与PKCE、独立两类grant、精确编译、未排队拒绝、唯一领取、不重复释放、Owner API不接受consumer token。资料fixture直接经真实领域服务准备，其余流经实际HTTP；不是真实外部账户验收。
- 20261009T201053474464Z-mcp-identity-formal-three-engines：正式完整Owner页面三引擎3/3。执行期间仅两测试文件做SDK类型收窄，制品稳定；不作冻结全源码候选声明。
- 初次正式typecheck发现旧SDK1.32.1 Transport.sessionId声明在exactOptionalPropertyTypes下不一致；本机官方d.ts显示接口sessionId?:string，但实现getter返回string|undefined。只在测试旧SDK实例连接处做精确Transport类型适配，未改变生产安全检查。201221720914Z严格typecheck通过；前两失败保留。
- 201334057660Z完整gate构建通过，随后因新提升测试的prefer-const/unused-import三项lint失败停止；已修复，完整gate重跑中。
- 20261009T201453379975Z-mcp-identity-integrated-full-gate-fixtures-fixed：构建、lint、类型、Web client、架构边界和追踪检查通过；Node 172文件中170通过/2失败，1831pass/3fail/2平台skip，源码与制品稳定。三项失败分别是关闭MCP时公开路径应拒绝的路由断言，以及两引擎下无效原生编译引用的旧错误断言。保留失败结果，不将该轮标为通过。
- 实际Node/Fastify逐条探测13个关闭状态MCP路径，均为OPTIONS 403或其他方法404；路由覆盖测试据此要求拒绝，未跳过路径。原生编译已经接通，无效引用应409“查询编译引用无效”，同时验证Mandate仍为draft；未放宽激活权限。
- 20261009T202236375673Z-mcp-native-regression-contracts-fixed：三个受影响测试文件9/9通过，源码与制品稳定。20261009T202545005688Z完整gate仍在运行，结束后独立记录结果。
- 20261009T202545005688Z-mcp-identity-integrated-full-gate-contracts-fixed 已结束：完整gate通过，172文件、1834pass/2平台skip；源码与制品指纹均稳定。前述失败结果仍保留。该结果不是包含全部原生、tooling、三引擎和真实产品验收的gate:full。
- 42个唯一MCP测试编号绑定到W05/R03/R06/R15及按实际断言对应的T01身份、T05 Outbox、T06连接器。沿用历史UPGRADE.T04.7xx编号，不据其数字前缀宣称HumanRequest验收。每项保留当时测试文件SHA，后续文件字节变化明确标记不一致；DATA-MCP-M/L仍in_progress/unverified。

公开授权目前是官方允许的预注册路径，未实现DCR、远程metadata抓取或物理host attestation。scope data:read本身不授予Vault任意读取；仍需Owner明确两类资料授权和唯一Dispatch。ChatGPT dot、Grok Bot、Meta Muse真实账户与审批仍分别阻塞/未验证。接收回执、候选写入与授权Case要求工具仍在后续W05实施；不会用当前成功替代剩余范围。
