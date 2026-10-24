# Host 登记恢复与 Owner 结果披露（2026-10-24）

状态：IN_PROGRESS。基线 HEAD `a65fa427a30db2ee1cbe73aeccf8351178062de1`，dirty 候选保留，未提交；J01–J22/P01–P08 全部 NOT_RUN。本记录承接 [10-23 completion](2026-10-23-pairing-completion.md)，不覆盖旧失败。

## 实际普通路径

用户已在隔离 Mac Gateway 创建 Personal 库、登记和验证本人认证器，批准 Mini Recovery 连接及原身份链接、localhost Host 入口，并核对批准 Host 指纹和限定容量。Recovery 页面回读水位为 4。这些是局部操作证据，不是 J01 完整通过。

原 Host 登记在 Owner 批准提交前超过其原 10 分钟有效期，向导退出 1，页面没有已登记设备。原 intent、receipt、bootstrap 与私钥保留。新增恢复路径必须先以原密钥向原 Gateway 查询原操作；只有权威事务确认 expired_unapproved 才允许追加同密钥的新登记。pending、approved、consumed、unknown 或身份变化均不进入该恢复分支，不延长原 TTL。新登记必须重新由原 Owner 流程批准；这与 Native pairing saga 的同 operation 恢复是不同对象，不改变其未知操作禁止重放规则。

## 本次源码

- Host status/renew 两个 HTTP 接口、封闭状态合同、原库原子前驱链接、append-only 私有恢复链、前台 connect-home 恢复与 pairing-status CLI；首次提交前持久 intent，响应丢失只继续已持久的同一个登记。
- Owner operation.result 经原 intents、当前 connection 身份/epoch、原 Dispatch scope、当前权限和 receipt digest 再检查后才披露。Native opaque object ID 不再被塞入 Host session identifier；原 objectId 保留。
- 普通 Owner 只读查询面板沿原 command.submit/result，使用已批准 Native workspace 与返回的原对象 ID。支持的查询界面不等于全部 task/session/plan/loop 控制、Schedules 或 A2A/MCP 生产组合完成。
- Native health 公开包装文件可在 Owner 导入；空用途保持空集合。未知 profile 和已收回执不显示为执行成功。

## 作者检查与独立复评

API 索引正常生成通过，architecture package 232 schemas/697 files、mirrors/shared fixtures 匹配。根、示例及 Web typecheck 通过，lint 通过；随后源码 Owner schema runtime 的依赖修补须由下一完整门禁重新覆盖。

最终限定测试：6 文件、19 测试通过（2026-10-24 01:00 本机开始，35.19 秒）。包括 Host enrollment/recovery、Owner result disclosure、personal-execution、execution-http、personal-host-control。TLS 恢复用例运行真实本地 TLS/证书，但身份/Recovery 与时间是显式组件 fixture，不是物理 WebAuthn、真实服务联调或长稳。

有限独立静态复评发现并修复：续登记配置误验旧 bootstrap、旧命令结果未绑定当前连接与原 scope、源码 Owner validator 缺 receipt 递归依赖。另修正一个会被旧 scope 抢先拒绝的无效 epoch 负例，并新增同 epoch 更换 scope 的负例。复评未运行构建/测试，不能写成独立动态 PASS；范围与 SHA 见本轮 baseline 下 `host-recovery-review.json`。

## 保留失败与未验收

完整门禁 full5 退出 1：Node 518 文件通过/15 跳过、3272 测试通过/30 跳过，tooling 与 smoke 通过；native 三项因 cc ENOENT 失败，浏览器/e2e 未到达。任务目录官方 Clang 配置后限定 C 三文件四测试通过，不能追改 full5 为 PASS。full4 失败、gate41、gate44 混合源中断、管理员 wrapper 失败与全部历史 SLO FAIL 保留。

SDK32 frozen tar 不覆盖；本次增量尚未封新候选，Mac 新 Host/Gateway 独立构建、安装、普通 Host 恢复、Native signed probe 与激活仍待执行。Native 对端旧 r163 GUI 已停止，公开文件仅归档，不能用于新 invite；其后普通构建报告 39 个 chunk 超限，保持 FAIL。

真实 Native/模型调用仍 0，72 小时未开始。云端模型存在不证明 final provider 边界或联合 durable 预算闭合；原 128 attempts / 1,000,000 tokens 上限不变。A2A/MCP worker、全部领域控制、Memory engine/forget、14 类强认证、平台安装与完整联合负载仍须继续，不提升实现/验收状态。

## 01:43 追加实测与继续实施

full6 因 Web client 生成物陈旧退出 1；正常 build:web-client 后 full7 于 01:06–01:31 跑完 Node 段，519 文件通过、1 文件失败、15 跳过，3280 测试通过、1 失败、30 跳过。唯一失败为本轮新增 pairStatus API 台账 sideEffects 为空；已补明确只读副作用说明，原断言未改，限定五文件 25 测试通过。full7 sourceDrift=[]，原日志 SHA256 `8d30908a65315126707008ac47232ac69a9518518fe3e09956e972104f83bb66`，管理员审计 `65b9e99328074703b653bc7691151491`，真实退出 1。tooling/native/browser/e2e 在这轮未到达，不称 full gate 通过。

Mac 独立目录已完成正常 Host/Gateway/Web 构建、root/examples/Web 类型检查、六文件19测试、architecture package 外部安装消费者14检查、前台 Host 安装/升级/停止5检查。未安装守护，fixture密钥和模型/Native不参与真实验收。首次符号链接/缺导出输入/fixture密钥mode失败与唯一 owned 进程清理保留；60份白名单证据归档逐文件SHA验证通过，archive SHA256 `ec750b2b2fe3386b28a8cea7734be7f2fb6ce17aa9a7e8fd588cb31b4d851888`。

workspace package 外部消费者首次失败：connector-api声明链进入 Memory Node KeyObject 类型。冻结 SDK31 已存在该泄漏，不归因本轮 operation.result。纯DTO拆分后 Mac 实际 pack/install/声明消费者通过（最终 log SHA256 `9dc2fbc4e429f0cd1e679d3312d8e180ea9bba1a6ccad112c719385106317c7e`），限定lint通过，四Memory文件24测试通过。有限独立静态复评确认45类型保持、41原公开类型保留重导出、47函数/类不变；不作为独立动态验收。随后本机根类型检查发现compiler原公开Node入口未再被传递构建，已加显式构建入口，待复验。

本机开始新未封合同 1.20.0 / SDK local.33：先按SDK32原manifest严格归档1.19.0，原tar不覆盖。新增UV独立请求/响应、Native owner mapping、原WebAuthn消费证明、完整command digest、Native boot/nonce和原Recovery边界；原库生产与传输正在接线，尚未封候选或交付peer。协议五测试与Original生产四测试、既有Original八测试通过，仅软件认证器/Recovery组件fixture。真实Native敏感操作仍默认拒绝。

用户已授权休息期间自主推进；本人验证与Native原生选择/批准留待次日，不延长TTL或伪造同意。整体继续 IN_PROGRESS，30项联合项仍NOT_RUN，真实Native/模型调用0，72h未开始。

## 2026-10-24 02:00 限定进展：未封 SDK33

- 1.20.0 / local.33 作者源码增加独立 Original UV wire producer、Host encrypted durable poll/page/response/ACK queue、单独 worker、实际 IPC 方法及 mTLS HTTP 路由。Native 仍必须实现原 journal.accept 与 proof once-consume 同事务；14 敏感动作不据此自动放行。
- 5 文件 22 tests PASS（01:50:50）：14 动作原签名绑定、Original consumed challenge producer、Host SQLite reopen/unknown/ACK丢失与不可复活、API entry ledger。另真实 TLS listener/PKI 14 tests PASS（01:51:28），仍是组件 Native/UV authority stub。
- 最新根/示例/Web typecheck PASS、lint PASS。限定独立只读评审曾发现 Host shebang 被 import 前置 P2，已修并复核；其他未发现确定 P1/P2。记录 baseline/2026-10-23T14-08-21.948Z/strong-auth-review.json。独立评审未跑构建、安装或联合测试。
- 新 workspace compilation read fixture 初测 2 FAIL：作者 fixture 继承 cloud immutablePreparation，已改为实际 workspace read 的 null；另 compilation revision 变更应在 original closed reader/response binding 检查而非把任一 Native 新签请求判为非法，测试已定位该边界。修正后 2 PASS（01:54:52）。没有放宽协议校验。
- 公开向量新增 memoryWorkspaceRead：完整 Native workspace/principal/scope + 单独 native_user read receiver + 原 compilation 身份，拒绝 read 复用为 model_send。真实 Native M160 接收方登记仍由对端原确认实现。
- 新文档 protocol/docs/integration-strong-authentication.md 合并可消费增量；尚未完整 gate/独立安装/封 SDK33，不覆盖 SDK31/32。
- Native r188 作者通告 562/48组件、252/18UI、desktop types、lint PASS；正常 build 仍原39 bundle预算 FAIL。同原profile159→160迁移/备份/Settings显示作者检查 PASS，未运行本人picker/UV/模型。结果 SHA bd419343ebe2b38e9682d44df99446a8471ca4a890f749afc51fde45373e800e，仅对端通告待独立核验。
- 整体维持 IN_PROGRESS，30 项 J/P 均 NOT_RUN，真实模型调用0，72h未开始。用户休息期间继续独立工程，任何本人动作集中晨间处理。

### 02:03 full8 与原 read grant 检查

- full8 原 gate:full exit1 / sourceDrift=[]；构建阶段 contract-index.json 因新 golden fixture hashes 未正常生成而 FAIL，后续层 NOT_REACHED。保留原日志 SHA5504dc078e823df5e7cc80ba0c0ef8420a9b50ebbfe865f85b25aabe2c2c0091、before SHA f4a19c9c7c33841ea748803a04fbe5b73812a5c3d4b608167a102c888a8b3b85、管理员审计 bf88e3358cac466eaede186c2c943f7b。正常 build:api-index 已修，不改断言。
- 强认证实际隔离 IPC named pipe + 签名 probe/poll/response/ACK，异 key/nonce/epoch/async finalCheck 反例 PASS；连同14动作wire与workspace read 3文件8项 PASS（01:58:33）。
- 原 SQLite/Vault/DataAccess workspace read 1项 PASS（02:02:37）：先登记新 Native read receiver，未新增read grant/context/bindUse时拒绝；不能拿旧model context绑定；单独read grant/context和原strong bindUse后同sourceAccessRef解析成功，originalSource逐字段不变，read投影单独recipient/location；错recipient和read→model_send拒绝。身份/Native仍组件fixture，不算真实用户批准。
- 随后 typecheck 报 workspace-read fixture union 未显式缩窄，已补 kind=use 检查，待完整门禁复验。

## 02:43 SDK33 独立包与保留失败

full9 于02:03–02:32退出1，sourceDrift=[]；Node 528文件通过/1失败/15跳过，3320测试通过/1失败/30跳过，后续tooling/native/browser/e2e未到达。唯一失败为公开Host pairing fixture仍绑定旧1.19合同。已从原确定性fixture生成器重生1.20签名向量，并为该生成器增加只读`--check`，接入原生成物检查；未改任何原断言。日志SHA256 `1ed066f1aa5826cf90d4f5dab989c623582c84142244764e66f6208b6edaa15d`，管理员审计`8fd2d0d88cde4f7290189512f989ce33`，原退出码和失败保留。

SDK33 candidate.1正常生成/安装，但独立validator失败：N−1已是支持Namespace的SDK32，validator仍按旧SDK30的unsupported断言。该候选冻结保留FAIL。candidate.2按N−1原33正例、67负例验证，同时当前decoder仍拒绝旧命令；独立正常npmci及100操作向量验证PASS。candidate.2原manifest SHA256 `5e1177219ea7cc4c8f1d59a843f68e8acd524db96e3ddbf92e0b1c9fcffffb54`；SDK tar `fb70d5369bae2af634d45e84ba0d920a4c6be3b4088388b64736de711e63fad7`。没有覆盖SDK31/32或candidate.1。

Windows正常外部架构消费者14检查PASS：独立安装、Node、浏览器、C与错误资源根反例；证据`artifacts/architecture-package-zWDHpa`，汇总日志SHA256 `df426a9b88c202ca0a6347c32eaf51aa17f4270b8fab348857c272a4c2b300fa`。Mac独立消费者15检查PASS（包括其平台ASan/UBSan），普通build第二次PASS、root/examples/Web types PASS、强认证9文件40测试PASS、前台安装/升级/停止5检查PASS。测试签名不等于平台签名、原安装或真实Native联调。两平台tar内容762成员仅manifest内源路径分隔符不同，未重写任何manifest来伪造一致。

Mac browser1因缓存位置及固定OpenCode测试运行时缺失失败；按现有缓存位置和原固定版本完整安装脚本修复环境后，browser2原全集44文件PASS/3FAIL/1skip，182tests PASS/5FAIL/4skip。5FAIL为受限图片解码环境相关三项、PWA离线超时、macOS Control+Home滚动。未安装守护、禁用沙箱或改超时/阈值。browser2日志SHA256 `2b8a97d560090946de4e462089d3c84c0b6fcb94d5c15b8495e60cc3616d8ec8`。公开日志/回执经白名单取回且逐一SHA吻合，原FAIL保留。

有限独立静态复评确认并修复Memory registry/uses两处Native opaque ID误用Host identifier；真实Original DataAccess回归又发现installationId/sessionId的同类阻断。放行仅限固定sameDB集成注册表返回的专属Native主体，旧provider标签不能获得该分支。新增slash/256非BMP正例、257/空白/控制负例、持久lookup/原quota幂等/身份冲突检查；4文件50测试PASS（02:40，另前轮含workspace read5文件50PASS），根/示例/Web types、lint、生成物检查PASS。复评未独立运行测试，未发现新增确定P1/P2。历史129非BMPFAIL与此次初测2FAIL保留。

已给Native新会话119文件公开候选白名单作独立peer兼容验收，未复制node_modules/私有DB/key。归档`baseline/2026-10-23T14-08-21.948Z/sdk33-peer-candidate-2.tar.gz` SHA256 `11ef3a1e888ad8442c24275538ed143f5421179d570a7fc3f599bac11630e8c1`；白名单manifest SHA256 `c38e993dfd4499b6b7507deaaeda4f96bdc7f7c16a1c8f5eceb729a2db2cdc6e`。peer兼容仍PENDING，不据此升级工程/联合状态。

### 继续工程与早晨本人动作

Native确认原公开manifest的workspaces内已有其原用户选择的agentId/modelId。Owner原UI却固定receivers=[]；现已补从所选真实workspace的modelId显式选择，切换workspace清空旧选择，能力表不扩大。该UI增量待构建/浏览器验证。

整Case的currentStatement/expectations/hardConstraints及revision/controlGeneration还不能由record-only MemoryPacket无损表达。双方已明确下一增量须独立Case context envelope与Original grant/Source freshness、真实engine read/provider final writer证据；现有fail-closed guard保留。Original普通Memory BFF/UI/多context编译、A2A生产鉴权与HTTP组合、Schedules worker及完整控制仍未全部完成。

本人动作候选清单（待工程准备后集中呈现）：原隔离Gateway重新解锁/验证本人；同Host密钥权威查询expired_unapproved后继续原批准恢复；Native正式页面选原workspace/agent/model与原批准；另Original“敏感操作验证”认证器尚未登记，Execution登录Passkey不替代它，需要本人恢复口令和系统UV。不得延长5分钟会话、假造Native批准或在没有final provider预算证据时调用模型。整体IN_PROGRESS，30联合项NOT_RUN，真实模型调用0，72h未开始。

## 03:32 SDK34 peer 兼容与 SDK35 Owner Memory 增量

SDK34 `1.20.0-candidate.3` 已冻结，tar SHA256 `d3eb017f6691002a6d00367929a4c31ba9cd9a42f19226d0a930745a6e2919e8`，manifest `2ef0f181bcd52a76ac7f5aa1db0fefa00e306261a3ccfb44619a989c1f02194e`。Native 新会话报告119文件核验、正常npmci、100向量、N−1及87消费者检查通过；r209原产品独立clone正常锁文件/完整安装含Electron postinstall、desktop types与组件通过。对端日志尚非本会话逐一取回复核，出处和本机已核tar见 baseline `sdk34-peer-compatibility-observation.json`。不把 peer 兼容提升为联合/安装验收。冻结候选不覆盖。

当前作者源码 local.35 / wire1.20.0 增加普通 Owner Memory 控制面：原接收方列表/批准/撤销、公开Source签名密钥列表/创建/撤销、Source准备/查询/列表/bindUse。复用Original身份、strong session、CSRF、原权限与SQLite/Vault服务；新增闭合Owner DTO和HTTP结构校验，不新增权限或私有key/packet body披露。列表有界分页，保留撤销/过期记录。普通UI只能从真实command receipt选择Native接收方、从原空间/上下文准备Source，并显式显示 prepared 与 engine未观察。

unknown恢复只查询原记录。Source准备丢响应后按原operation查询，不重发。接收方批准可能原服务幂等no-op；当登记全文和原revision已相等时，UI允许继续其他动作，但仍显示该次响应未确认并禁止同operation重放，绝不把旧登记改写成新批准。该UI未知操作列表目前仅组件会话内持有，reload后跨会话恢复仍有工程缺口；不能宣称完整durable UI恢复。

有限独立只读复评修复纯DTO误引Node签名类型、上述no-op unknown死锁两项P2；最终限定范围未发现新增确定P1/P2，未独立执行测试。作者限定4文件20tests通过，log SHA256 `4a411db6b4067297fca3243f2953036ad3aaeefb604b838535900b15f8f67f76`；覆盖原SQLite/Vault、当前身份/CSRF/撤销、256非BMP context返回、分页和封闭请求。根/examples/Web types、lint通过。浏览器5tests通过，log `1729bfa539e70edde06d90c739fde400e61e27e88ba1c8105c7e635737ab9f87`，软件Passkey及Native/Recovery显式fixture，不是真实Native或本人系统认证。首次重复文案键、type import、无用变量及label定位失败保留。

SDK35正常生成、构建与独立外部安装消费者14检查通过，证据 `artifacts/architecture-package-zkYOLL`，总log SHA256 `a72a4acb3de3cd5ee651dbdbaabe3219ca31c97a9f44c9b162e45435d785bd77`，sourceDrift=[]。尚未封私有候选、未做peer兼容；下一完整gate10以冻结源码执行。所有旧full gate失败仍保留。

Mac旧SDK33浏览器失败中的decoder环境已定位：SSH默认PATH没有docker，默认tag不存在，但已有项目固定Node22 decoder image `sha256:01d47840a2bc09fc50468ff1404975b9c8548c503f08b3f80ca3cbb85ab26021`。原限制参数下只读启动确认Node22.23.4；下一检查可仅给子进程显式image/PATH，无需安装、构建或放宽隔离。PWA与键盘滚动两项继续定位。整体仍IN_PROGRESS、30联合项NOT_RUN、模型0、72h未开始。

## 04:29 Source12 / SDK36 持久 Owner 恢复

Source12 将普通 Owner 的 Memory 修改接到原 SQLite/Vault 持久意图：先 staged，调用原服务前提交 unknown，仅关联正确的原操作结果才能 confirmed；确认只表示 Original 本地登记。HTTP/runtime 禁止直接 mutation。重启、重新登录、新 intent/operation ID、调换 Source 选择顺序均不能绕过同目标 unknown；staged 可显式取消，unknown 保留查询。UI 重载先读取持久列表，不自动执行。当前身份与 Vault 边界在最后异步检查后同步复核；旧业务 scope 过期仍允许精确收紧撤权。索引、加密对象、恢复 anchor 联合校验，最多保留10000项后拒绝新增，不删除旧 unknown 腾位。

非空 Source11 升级检查保留所有旧表行（含密文）、既有 schema、原 unknown use 与额度。异常迁移回滚比较完整逻辑数据库状态并检查 integrity，不要求 SQLite 空闲页字节不变。首次原始字节断言失败仅3字节 freelist 差异，原 FAIL 保留，未修改数据或放宽原业务断言。旧 Source11 捕获 fixture 拒绝未来 Source12。真实安装/原进程崩溃恢复未验收。

限定作者结果：4文件86 tests PASS（log `50f1f5ef5ea90cc255dfbb584c8f9e005b92480d806e5bc7bba950ea930e94c8`），另 status journal 5 tests PASS（`81ad4b236e0001521333670c969f7a95134937d4787c43603df2bc23e42cc63c`）。根/examples/Web types、正常 build、lint PASS。独立外部安装消费者14检查 PASS，`artifacts/architecture-package-qSrnsk`，总log `e6a4b45dd12aef975e1145d570448eaf8cdf3de33555e42b955167b0015e2621`。当前包 local.36 / wire1.20.0 尚未冻结或完成 peer 兼容，SDK31–34不覆盖。

Memory 浏览器最终单项 PASS（`9b57529693c92b9f020e5d13f6115bbd8814a557d9899465b68de0c1cd13d94b`）：真实页面重新解锁、软件 Passkey 重新登录后，staged 丢响应不执行且可取消，unknown 重载及新ID不重放。前两次时序/未重新登录的用例 FAIL 保留；合成 Native/身份目录不称联合成功。独立只读静态复评未发现新增确定 P1/P2，未独立运行测试。普通 PWA 离线用例 PASS；原根因是 legacy 静态映射缺少 `/ui-palette.css`，已补 Node/Fastify 路由及真实HTTP回归。Mac 导航按系统 Home/End 语义修正，未改滚动断言或阈值。

full11 于03:33–04:05 exit1 / sourceDrift=[]，管理员审计 `09d177aece0046fd9b0edec1f5a6e4d2`，log `53877cf31ad7e8a07e95a440a5a066228821e2c31bdb56f61237e91ee33c8018`。Node531文件3337 tests、tooling333、smoke7、native10 PASS；Chromium48文件133 tests FAIL/60 skip，管理员环境找不到原1248缓存，E2E未到达。完整复制原固定版本公开浏览器运行时到任务目录并逐文件校验，605文件752838875字节，manifest `94aac8e5682f5df8db6d929dd4bf418492a85f8445c868dece70e6eb2dfab9d5`。管理员真实launch/page/close PASS，审计 `679813756f754e23be13941cdc2e285c`；未重装桥、改变权限或升级浏览器。full10、full11及全部此前gate/SLO FAIL原样保留。

Mac 独立目录已按85项公开源码增量逐文件核验并备份原候选文件，archive `3a64f53e0d23ffbce4e824f17ccc118c7e3b037ead0c926efc6b503ad14f17bc`；正常构建 PASS，log `bdc2382efe10c1c775b560538bdfc5d016ce72f371945e32a6a004b7d2d58f92`。未替换正在运行的 SDK32 Gateway，未共享依赖、liveDB、密钥或Native输出。后续独立安装/浏览器/完整门禁仍分列。

Schedules 的普通 runtime/worker 与 Original replay UV 尚未组合；assertReplay port 或 scope/ID 匹配不算本人证明。Native 通告 r238 已拒绝 Anyvia authority 的 fireOccurrence replay，不静默扩大 SDK34 强认证集合。A2A、全控制/Memory compiler/engine、平台安装及真实负载继续是工程缺口。状态维持 IN_PROGRESS，30联合项NOT_RUN，真实Native/模型调用0，72h未开始；本人动作仍按上文清单等待早晨。
