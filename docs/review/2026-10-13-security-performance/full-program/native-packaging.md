# 原生与发行完整实施包

2026-10-13。本文把桌面、移动、媒体生命周期与发行候选全部展开为可交接的工作包；级别影响顺序，不影响是否准备方案。本轮仅写方案，没有修改业务、构建、签名、安装或运行真机测试。

依据：[桌面方案](../plans/desktop.md)、[移动方案](../plans/mobile.md)、[桌面交叉复核](../raw/desktop-cross-review.md)、[移动交叉复核](../raw/mobile-cross-review.md)、[原生补充](../performance-followup/raw/native.md)、[原生复核](../performance-followup/raw/native-cross.md)、[发行补充](../performance-followup/raw/packaging.md)、[发行复核](../performance-followup/raw/frontend-packaging-cross.md)。低优先调查还纳入两份初审原稿的未升级观察。这里不重复原报告的攻击推演和旧文件字节表；以具体设计、门槛及验收补齐执行缺口。

## 0. 候选、共用合同与执行边界

旧审计针对 `578de7478fb8336ff016e688c6efff92e18f1372` 加当时工作区改动，不等于当前 HEAD 已包含或仍缺少每项修复。当前 `build-delivery.ts` 已可见 desktop private-channel/managed-host 入口；**实施前必须锁定当前候选与工作区差异，重新判定每项为已修待验、部分实施、未实施或已不适用**，不能按旧行号重复实现。下文路径均相对仓根，函数/符号比历史行号可靠。

每包先记录源 commit、相关未提交文件 hash、工具实际路径/版本、平台/架构、SDK、测试输入与命令，再分提交推进。共用基线、实验、长稳与调度按 [FP-01–04](foundation-and-execution.md)，审计深度按 [覆盖边界](coverage-boundaries.md)；本文仅增加原生/发行特有门禁。保护既有改动，不清理共享 checkout。换机用独立 clone 与明确 commit；本方案不授权远程操作、生产访问、私有 home/数据库读取或使用现有签名身份。未来实施只在隔离临时 home、合成配对/媒体/数据库与候选目录验收。未具备的原生 SDK/设备记为未验，不能以 Windows Node mock 代替。

所有工作包继承下列合同：

- **身份合同**：绑定、授权、会话、页面和请求代次区分；失效先使旧代次不能提交，再取消/释放。资源复用从不绕过有效授权核验；旧端点、旧版本和迟到响应不覆盖新身份。
- **数据合同**：草稿、未知结果 outbox、请求核对 ID、用户媒体和业务库不是 UI 缓存。优化与回滚不删除这些数据，不自动重新发送 Agent 命令，不降级明文/弱密钥。
- **平台合同**：保留 endpoint/TLS、响应合同验证、快照原子可见、版本/hash、许可和 native ABI 验证；不为速度删除 fallback、认证 Probe、常驻 display 行为或运行组合核验。
- **证据合同**：静态缺陷、合成复现、SDK/模拟器与真机分别记账。计数/字节可设确定门槛；CPU、RSS、能耗、压缩包收益必须同候选同设备测量，不用算术示例冒充实测。
- **完成合同**：提交代码/夹具/结果路径；给每个平台明确 PASS/FAIL/未验。调查包允许以“未达到实施门槛，保留证据与复查触发器”完成，不能以一句“优先级低”搁置。

独立 prompt 均要求执行本文相应小节并继承上述合同；复制到新任务后，先读取 `C:\WorkSpace\AGENTS.md`（在其他机器则读取当地等效规则）与本文件。prompt 是将来的实施入口，不是本轮已经执行的命令。

## 1. ID 与依赖

| ID | 范围/状态 | 主要依赖与可分拆边界 |
| --- | --- | --- |
| D-01 | Windows 实例信任，旧审计条件风险 | 通道身份设计先于 D-02 的代次提交；独立安全候选 |
| D-02 | Windows 偏好持久化合并 | 与 D-01 共用失效合同，独立性能提交 |
| D-03 | Windows 干净 staging | PK-01/02 与发行实验的制品可信基线 |
| M-01 | Android 草稿工厂构造 | 独立；不改加密格式来绕过问题 |
| M-02 | Harmony 录音启动取消 | 与 M-03 共用前后台代次，但独立提交 |
| M-03 | Harmony 远端投影/轮询 | NP-11 重连的前置生命周期合同 |
| M-04 | 三端快照 Set | 与 Web 共用向量，与 NP-10 共用失效语义 |
| M-05 | Apple 预览预算，先测 | NP-09 的 grant 生命周期；图片/PDF分开 |
| M-06 | Android 429，条件兼容 | NP-11 可共享状态码原则，不能强行改服务端 |
| N-01 | 三端形象版本复用 | NP-04 缓存所有权；服务端 no-store 保持 |
| N-02 | Android 全坏播放队列 | 与天气、Harmony FD 无强依赖 |
| PK-01 | map 独立诊断制品 | D-03；前端新构建、hash索引 |
| PK-02 | Windows native 文件 allowlist | D-03、固定ABI；不照搬到Mac/Linux |
| NP-01–06 | 菜单/天气/FD/缓存/bundle/legacy 调查 | 每项先测量，再进入独立实验与实现 |
| NP-07–13 | pipe/摘要/撤权/预算/重连/推送/Apple导入调查 | 不把未验防御方向升级为确认漏洞 |

建议集成顺序是 D-01、M-01/M-02、N-02；再并行准备其他平台候选；D-03 建立后合并 PK 类。所有调查包现在即可准备夹具和决策，不必等待高优先修复完毕。同一文件热点 `SurfaceClient`、Harmony `Index.ets`、`build-delivery.ts` 按明确提交顺序集成，禁止不同任务同时写同一 checkout。任何无收益实验都可停止实现分支，保留量化结论。

## 2. D-01：实例信任与实际请求通道

**入口**：`surfaces/desktop/windows/Anyvia/{GatewayHost,OwnerPanel,Program}.cs`，`apps/gateway/src/desktop/{desktop-bootstrap,desktop-channel,managed-desktop-host,private-channel}.mjs` 与 Owner bootstrap/client。复核 owned child exit、external实例、恢复/Stop、导航和资源发送各自使用什么通道；区分“面板关闭更及时”与“替代监听者收不到凭据”。

**设计与提交**：① 合成 child/external 网关和替代监听者夹具，记录每个请求所属实例代次，先重演现有候选；② 统一失效事件，关闭面板、撤销文档初始化脚本/bridge、阻断旧代次保存结果；③ 利用或补齐已存在私有通道：认证成功必须绑定之后真实承载敏感请求的连接/进程，通道断开即拒绝，不允许自动退回原 loopback bearer 路径。对 external 模式若不能建立同等身份连接，显示需要可信重新连接的状态，不能悄悄注入凭据；④ 资源/导航/WS全部穿过同一约束，再集成 WebView2。ADR 应说明私有IPC、代理或其他设计的端点ACL、通道身份、生命周期与重连语义；仅定时HMAC不够。

**验收/回滚**：真实 Windows WebView2 在请求前/导航中/WS重连时杀掉合成自有或外部实例并抢原端口；替代监听者收到 owner/device token 数为0；旧页、reload、子资源、popup、iframe、下载、证书拒绝及新打开面板分别测。另记录受限监听者不能读临时私有home的前提；这与同账户可读home的威胁区分。新增通道失败时回退到关闭/锁定面板，不能回退到不安全注入。仅完成失效层必须注明竞争窗口仍未关闭。D-02不得把旧实例持久化结果带回新bootstrap；macOS独立回归，不能自动宣称同漏洞。

**附属可用性实验：外部OAuth导航**。管理员初审观察到两平台OwnerPanel阻止远程导航；这是安全边界，不能为完成OAuth直接开放任意导航，也不是本轮确认漏洞。独立夹具用合成授权端验证“从桌面发起→系统浏览器→明确callback→原面板恢复”，核现有产品是否已经要求在系统浏览器办理。若已有完整路径，只补文案与原生验收；若确有必要且缺失，另提交受控handoff：宿主只接受经过精确验证的授权发起URL，系统浏览器不接收owner/device token，state/PKCE/redirect及当前实例代次沿用服务端合同，callback只恢复匹配未过期请求；取消/超时可恢复，未经请求的callback拒绝。Windows WebView2与macOS WKWebView分别验，假OAuth无需真实云账号。回滚可回到明确提示用户在既有浏览器入口办理，不能放宽导航白名单。若涉及新的回调注册，单独文档化平台安装行为，不自动配置系统协议。

**独立 prompt**：
> 在当前候选实施或补验 full-program/native-packaging.md 的 D-01，先核对 GatewayHost/OwnerPanel/Program 与已存在 desktop private-channel，避免覆盖在途修复。先提交合成替代监听者夹具，再实现失效状态和实际请求通道的实例绑定。只用临时home/合成token；验证owned、external、reload、子资源、WS，替代端凭据计数必须为0。保留所有导航与证书约束；不能用周期Probe宣布彻底修复，不能安全回退到原明文bearer端口。另用假OAuth测桌面到系统浏览器handoff，若已有路径则补验，若缺失按本节独立实现有state/PKCE与精确callback的受控交接，禁止放宽任意导航或传owner token。输出提交拆分、通道ADR、Windows/macOS原生结果与未验项，不远程、不碰生产或私人数据。

## 3. D-02：有界偏好保存与关闭 flush

**入口**：OwnerPanel WebMessageReceived、PersistAfter/NavigationStarting、GatewayHost.SaveState/ToolDiagnostic、`apps/gateway/src/installer.ts` 的 desktop-state。先区分 ordinary preference、identity/reset/revoke；记录有无 runtime-selection ledger 两组调用链。

**设计与提交**：① 事件/工具启动/队列深度/flush原因计数，不记录偏好内容；② 单个写者、按键最后值 map、同值去重、安静窗口合并，pending受键空间上限约束；在途一次写后最多再提交一个更新快照。导航/关闭显式 await flush，有界截止时间与可见失败状态；不能无限关不掉也不能默默丢最后值；③ 独立处理identity/reset，排序屏障并使旧代次完成回调失效；④ 仅在合并仍有测得启动成本时，设计窄持久化入口，仍经过当前运行组合/ACL/原子写校验，不直接让网页任意写配置。

**验收/回滚**：30次合成键入、IME组合、重复值、多个键、慢工具、失败重试、立即关闭/重开和文档reload；安静后最终快照一致，队列有界，reset后旧任务不能恢复旧值。每组列工具次数、峰值pending与flush延迟分布，不先承诺毫秒收益。Windows实测；Mac若共用入口才回归。失败可退回可靠逐条写者，但保留代次和关闭屏障；无数据迁移。

**独立 prompt**：
> 实施本文D-02：先核对当前OwnerPanel保存路径并采集30事件基线，再按键去重/最后快照合并、单写者与关闭导航flush；身份/reset/revoke不走可丢弃debounce。测试慢工具、立即关闭、reload和旧代次回写，分别记录有/无runtime ledger。保留运行组合验证，不自动采用窄入口；只有测量支持时另提交它。输出Windows测试、计数与回滚方案；只操作合成状态。

## 4. D-03：准确的最终 staging 与升级清单

**入口**：`scripts/build-windows.ts`、`scripts/build-windows.ps1`、Windows `installer.iss`、delivery manifest。构建图要以真正 PowerShell→TS→dotnet→WebView2→Inno 的最终入口为准。

**设计与提交**：① 任务专属空stage与一次候选build-id，所有步骤显式接收该路径，检查绝对路径边界；② 从同一delivery复制，验证实际Node/.NET/WebView2/native版本、ABI及hash，不能“目录存在即跳过”；③ 最后组装后生成精确文件清单，拒绝非允许额外文件，Inno只封装该stage；④ 单独定义安装升级时已知旧安装文件清理，依旧清单和受控安装根操作，未知文件/用户home保留；中断可恢复，不能把清stage当作安装目录已清理的证据。

**验收/回滚**：隔离连续构建A/B，A包含canary和将删除资源，B更换资源及runtime；B制品不含旧资源/canary，实际二进制版本匹配manifest。新装、A→B、修复、失败中断、卸载分别记录，验证临时用户数据未动。未运行Inno/安装就只报组装门禁。回滚仅切回已知完整候选；不递归删除现有共享输出或用户安装外内容。依赖PK清单必须在最终阶段再核。

**独立 prompt**：
> 按本文D-03改造Windows任务专属staging，审查实际PowerShell/TS/dotnet/Inno全链，并在最终组装后核验精确文件与runtime版本/hash。用两轮隔离构建的旧资源/canary/替换WebView2验收；升级目录清理只可基于已知安装清单，保留未知文件和用户home。分提交实现路径传递、最终manifest、升级策略和测试；未安装的平台明确未验，不做生产安装发布。

## 5. M-01：Android 加密草稿命名空间

**入口**：Android core `EncryptedInputDraftStore.kt`、`PersonalNativeInputController.kt` 的 mediaStores/open，以及index/outbox构造者。

**设计与提交**：① 实际工厂构造回归：已解锁纯文字旧稿与图文旧稿；② 类型化 namespace/用途映射，把明确需要的media-index/media-outbox纳入有限集合，并按目录核AAD、容量、CAS/锁/noBackup；保留旧命名兼容，若需迁移先copy/verify再切换，不删除原数据；③ 将配置错误、密钥锁定、损坏/容量错误分离，UI不把所有异常都当解锁失败。不得以先绕开媒体恢复来掩盖构造错误。

**验收/回滚**：真实Android Keystore/存储与controller跑纯文字恢复、图片导入、进程重启、unknown outbox核对、未知namespace拒绝、并发CAS冲突、锁定/解锁。失败不清空草稿。回滚兼容已产生的新namespace数据；如旧版不能读，应限制降级而非删目录。独立于性能目标，不声称全部文字功能原先失效。

**独立 prompt**：
> 实施M-01，读取Android EncryptedInputDraftStore和PersonalNativeInputController真实工厂，统一有限namespace及错误分类，保留AEAD/AAD、CAS、锁和noBackup。用实际Android store/controller测试已解锁纯文字旧稿、图文重启恢复、unknown outbox和非法目录，禁止删除旧稿/发送记录绕过失败。分提交夹具、工厂和UI错误；说明兼容与降级策略。

## 6. M-02：Harmony 录音启动事务

**入口**：`model/VoiceCapture.ets`、`pages/Index.ets` 的voiceStart/voiceStop/voiceCancel、前后台和aboutToDisappear。

**设计与提交**：① deferred权限/create/start/read/stop夹具；② 以idle→starting→recording→stopping状态机和attempt epoch约束整段启动，手势释放在starting也取消。每次await后核同一前台页面/代次，局部capturer归启动事务，迟到成功必须stop/release；③ cancel先失效，再幂等释放，单次start在途；捕获层独立字节/时长上限与readData实例核验；④ UI后台/离页/锁定走同一入口，识别/发送不因迟到start重启。stop抛错也尝试release，并记录无敏感内容的释放状态。

**验收/回滚**：权限弹窗离页、抬手先于授权、慢create/start、连续按压、停止失败、后台/前台、旧读回调；取消后活动capturer为0、追加字节为0、无自动转写/发送；达到预算确定停止。ETS mock只证明状态机；DevEco unsigned门禁与真机麦克风指示/实际释放单列。受签名配置阻止时保留候选，不能擅用已有身份。回滚应保留安全取消/上限，必要时禁用录音入口而不是恢复迟到启动。

**独立 prompt**：
> 完成本文M-02，给权限/create/start全过程和手势抬起增加统一attempt代次，局部capturer失败或迟到必须stop/release；single-flight、捕获层字节/时长上限和旧readData拒绝同时覆盖。先用deferred夹具，再按surfaces现有unsigned检查做平台验收；不使用现有签名身份。检查后台/离页/锁定无迟到录音或自动发送，列出真机未验而不冒充通过。

## 7. M-03：Harmony 投影清理和完成后轮询

**入口**：Harmony `pages/Index.ets` 的project/session/voiceLines/queueTimer与 `model/SurfaceClient.ets` stop/disconnect/request。

**设计与提交**：① 列字段所有权表：远端目录/会话/文字/queue投影与本地草稿/unknown请求账本分开；② bind/session/foreground代次，撤权/断连/换绑清远端投影，后台取消timer和在途请求，响应提交需核代次；③ queue轮询改完成后delay、最多一轮在途、总期限，主动刷新合并；④ 前台恢复重新授权读取，不重新发送Agent命令。已有stop销毁登记请求应复用，不能重复设计互相抵消的取消器。

**验收/回滚**：慢请求跨background/re-pair/revoke、完成瞬间断开、切session、重复前台回调；后台新请求为0，在途峰值≤1，旧文字/目录不复现，本地草稿与核对ID保留。真机确认OS调度与组件生命周期；未启用项目能力只作为启用前门禁，不顺带开放弱屏/GT3。回滚可以停用该远端投影能力，不能恢复陈旧跨绑定显示。NP-11重连必须复用这套代次。

**独立 prompt**：
> 实施M-03：先列Harmony Index远端投影和本地账本字段，再统一绑定/session/前后台代次、清理和完成后单飞轮询；复用SurfaceClient.stop已有请求销毁，补timer与迟到提交防护。合成撤权/换绑/慢响应/后台测试，保证后台0新请求、在途≤1、无旧投影回填，保留草稿与unknown核对ID，不自动重发Agent命令。输出Harmony平台验收缺口。

## 8. M-04：跨端快照线性去重

**入口**：Apple/Kotlin/Harmony各自 `SyncCache` 的staged/pending追加、finish、invalidate及错误分支。复用 `surfaces/mobile/shared/fixtures` 的协议向量，与Web共享语义而非强制共享TS实现。

**设计与提交**：① 三端相同的有效/重复/失败/失效向量及旧键访问计数；② 每端单独提交与staged同生共死的key Set，页内与跨页重复均拒绝；本页失败不可部分污染累计Set，提交/取消/新snapshot一并reset；③ 三端core与真实分页集成结果。不要改服务端分页上限来隐藏二次复杂度。

**验收/回滚**：1k/10k/20k，B=50及不整除页，Set插入/查询数量随N近线性；重复在末页、空页、版本/授权改变、错误后新快照、delta后重快照。完整快照前UI只见旧原子状态。原生记录峰值内存与UI线程耗时；mock计数不是Swift/Kotlin手机耗时。回滚可恢复旧算法但不丢重复拒绝和原子提交；新增Set无持久化迁移。NP-10预算中断必须调用同一失效函数。

**独立 prompt**：
> 实施M-04，先建立三端共用快照行为向量，再分别修改Swift/Kotlin/ETS SyncCache维护累计key Set。保留页内/跨页重复拒绝、错误全失效和原子可见；测1k/10k/20k操作计数，按平台跑core与分页集成，记录内存/UI耗时及未验平台。与Web仅共享合同，不引入TS SDK到原生、不改后端分页掩盖复杂度。

## 9. M-05：Apple 成果预览预算与缓存

**测量门/入口**：Apple `App/PersonalArtifactsPane.swift`、`Sources/OctoCore/PersonalArtifactClient.swift`；合成≤16MiB高像素图、方向/动画图、复杂/多页/损坏PDF，重复body求值与切页。记录ImageIO头读取、构造/显示阶段、主线程时长和峰值内存，不能把UIImage构造直接当完整解码或已发生OOM。产品需要成果预览发布时的资源预算，也可作为主动加固立项，明确不是漏洞已利用。

**设计与提交**：① 基线与像素/尺寸/预览缓存预算决策，区分原文件大小和解码后资源；② ImageIO头校验后按展示目标生成缩略图，昂贵处理离开主线程，UI只接收当前版本结果；③ PDF独立限制同时文档/页缓存、取消旧页、复杂度超时/失败提示，不能认为图片像素上限解决PDF；④ 缓存键含binding/grant revision/version/hash/page/目标尺寸，按条数和总字节淘汰，撤权/过期/离页/断连释放。原文件仍按原hash验证，缩略图不能冒充原始成果。

**验收/回滚/依赖**：iOS/iPadOS原生测量对照与授权/切页/内存警告；预算数值在首提交依据目标设备确定，随后作为回归门槛。NP-09统一独立grant撤权；撤权协议未知时不得承诺即时远程擦除。预览失败可显示“无法预览”与已有明确外部查看动作，不能自动导出。回滚保留预算拒绝，可停用有问题的渲染器。

**关联调查**：本地导入MainActor图片处理另列NP-13；其已有预算与输入信任路径不同于远端成果，分别测量，避免把本地限制误当远端保护。

**独立 prompt**：
> 执行M-05完整测量→设计→实现：用合成高像素图/PDF在Apple成果Pane测重复构造、显示主线程和峰值内存，制定可验预览预算。实现ImageIO缩略与独立PDF页缓存/取消，键含授权代次与版本，保留原文件hash/16MiB/明确导出合同；联合NP-09处理撤权，本地导入优化按NP-13独立处理。若无目标SDK则只交付夹具和候选，不能宣称OOM已复现或平台通过。

## 10. M-06：Android 限流兼容

**测量门/入口**：Android core `SurfaceClient.kt` request/refreshNow及snapshot/delta。默认Gateway同步产生429的场景尚未证实；只需合成代理夹具或目标发行需求即可验证客户端兼容，不新造服务端限流项目。

**设计与提交**：① 429→200、429与取消/换绑并发、401/403/409对照；② 将transport/临时限流、真实身份失效、重快照分开。429保留binding，解析合法Retry-After（秒/日期）、设上下界和抖动，无效值用有界退避；截止和取消受当前epoch控制，不能busy loop；③ 用户可见稍后重试状态、手动刷新仍共享单飞，后台停重试。具体间隔按现有策略与夹具确定，不硬编码无限重试。

**验收/回滚**：Android HTTP/Keystore夹具确认429不触发vault.clear、最终200恢复；401/403与409原语义保持。不存在需求时记录兼容实验和启用条件；若落地，独立于默认路径性能承诺。回滚限流调度时保留“不因临时429清身份”的状态分类，可停自动重试而允许手动恢复。

**独立 prompt**：
> 实施M-06条件兼容包，用合成snapshot/delta 429→200及401/403/409对照验证SurfaceClient，保留绑定、Retry-After有界抖动退避、epoch取消与前后台策略；禁止为证明需求新增Gateway限流。Android实际HTTP/Keystore验收，确认vault只因真正失效清理。输出适用入口、提交、重试预算和未验平台，不把默认Gateway已有429作为事实。

## 11. N-01：授权内的形象资源版本复用

**入口**：Apple `PresentationRuntime.swift`/SurfaceView，Android `PresentationSpeaker.kt`/MainActivity/DisplayApp，Harmony `Presentation.ets`/Index.reloadAvatar。

**设计与提交**：① 合成bootstrap/manifest/固定图片计数与60秒基线；② 三端分别提交single-flight与命中状态机：每轮仍核当前授权/effective_enabled，binding/授权代次/id/version及完整校验资产集合相同才复用；如果协议无授权revision，用每轮有效授权结果与本地失效epoch共同约束，不能凭空假设有字段；③ 加载新版本到暂存，全部验证后原子替换，失败不展示未授权旧图。需要哪些资产由明确render能力决定，不删运行仍会用的嘴型/状态图；④ Harmony版本目录与NP-04共享所有权/清理，旧load可取消或合并但迟到完成不可提交。

**验收/回滚**：启用形象后首轮完整，后续同版资源GET/解码/写盘次数均为0（授权检查另计）；换版仅取所需新版，禁用/撤权/换端点/断连及时清图，asset慢于10秒无重复同键在途、旧图不回填。分别测Apple对象/显示解码、AndroidBitmap、Harmony落盘，真实CPU/能耗另列；未启用形象不声称默认流量收益。回滚可恢复重复加载，但保留单飞和授权清除，不全局删除服务端no-store。

**独立 prompt**：
> 实施N-01三端形象复用，先在合成资源服务测60秒请求/字节/解码/写盘，再按有效授权、绑定epoch、id/version和资产校验复用；保持每轮轻量授权检查与服务端no-store。三个平台独立提交，Harmony与NP-04协同。验收同版资源零重取、换版/撤权失效、慢资源单飞与旧响应拒绝；不把UIImage构造当全解码，也不外推手表/所有桌面。

## 12. N-02：有界坏曲遍历与局部播放器释放

**入口**：Android app `DisplayMedia.kt` scanLibrary/startTrack/advance/stopPlayer与 `AudioCoordinator`、DisplayApp启动。

**设计与提交**：① 单坏、全坏、坏好混合、扫描后文件消失的合成库与player工厂故障注入；② 去掉异常路径同步递归，单次播放generation最多访问当前queue每个候选一次，失败集合仅属于当前操作，成功/用户重试/库更新开启新操作；全失败暂停并给可恢复错误；③ 局部player在所有setDataSource/prepare/start异常或代次失效时release，成功后才转交成员；异步onError与同步catch共同归一次结果，避免双advance/双释放；④ recording/interruption取消尝试、释放audio claim，正常完成事件仍允许既有循环播放。

**验收/回滚**：k首全坏时创建≤k、每个失败实例恰好一次有效释放、栈深不随循环增长，UI能返回；坏好混合可播好曲，正常循环/暂停/录音中断正确。真实Android MediaPlayer实测损坏与消失文件，mock只证明应用状态机，不预报ANR秒数。回滚停止自动跳坏曲、保留显式暂停与release，不能恢复无界递归。与FD候选分开，不声称GC永不回收。

**独立 prompt**：
> 实施N-02，针对Android DisplayMedia全坏队列取消同步递归，单次操作每首最多一次；保留正常循环播放，用局部player所有权确保所有异常释放，统一onError/catch避免双advance。合成单坏/全坏/坏好/文件消失/录音中断测试创建释放上限和UI可退出，再做Android原生MediaPlayer验收；输出可回滚提交，不能以加长超时掩盖失败链。

## 13. PK-01：运行制品与诊断 map 分离

**入口**：`apps/web/vite.config.ts`、`scripts/build-delivery.ts`、`scripts/build-windows.ts`、`scripts/build-installer.ts`。先固定实际Node、正确workspace解析、重新构建；旧dist约20.49MB map仅历史目录证据。

**设计与提交**：① 产物角色清单（运行/诊断），以同一次构建输出和hash索引关联；② 最终运行复制白名单排除map，独立diagnostics保存map/版本/JS hash与源码索引；可选生产hidden source map，但不能产生错误诊断指向不存在文件；③ Windows与Mac/Linux各自最终包扫描，不只检查dist。保持许可与SBOM；诊断制品不默认公开上传，保留访问边界。

**验收/回滚**：最终包无map、JS/CSS/HTML/SW完整，合成已知异常经独立map能还原源码位置；记录未压缩、压缩后、安装目录字节三种基线；不声称首屏或RSS收益。D-03提供最终stage准确性。回滚复制策略即可，但独立诊断索引随版本保留；不能为减包丢所有定位渠道。

**独立 prompt**：
> 实施PK-01，在固定工具链和正确workspace下重建，分离运行文件与同构建诊断map，建立JS hash/版本索引，并验Windows与Mac/Linux实际最终包。用已知异常验证独立map可定位，输出压缩前后和安装目录真实收益；不使用旧dist数字承诺下载节省，不声称浏览器性能提升，不发布诊断源码。

## 14. PK-02：Windows native 运行文件闭包

**入口**：`scripts/native-runtime.ts`、`scripts/build-delivery.ts`、better-sqlite3运行加载路径、Windows native产物与最终manifest。

**测量与设计**：固定平台/架构/Node ABI后，列每包runtime import、动态路径、元数据、`.node`及许可闭包；区分运行、安装/修复、开发源码。不手工删开发node_modules。提交① 完整/裁剪两种隔离stage计数；② 明确allowlist复制，未知版本或未覆盖动态路径fail构建而非默默缺文件；③ 若发行依赖在线重编译/ABI修复，保留所需工具或显式不支持该模式并提供完整修复包，不能删除源码后仍宣称支持；④ 文件清单、许可证/NOTICE、SBOM及依赖版本更新同交付。

**验收/回滚**：Windows最终包在无开发node_modules环境执行真实import、SQLite CRUD/事务/备份恢复、cold start、新装/升级/修复与ABI不匹配拒绝。数据全为合成；测真实压缩收益，源码10MB不等于压缩包少10MB，也不等于CPU收益。Mac/Linux npm files规则独立研究，不照搬裁剪清单。回滚回完整runtime复制，数据格式不变；D-03必先通过。

**独立 prompt**：
> 实施PK-02 Windows固定ABI运行闭包，先调查runtime动态路径和安装/修复需求，再在独立stage用allowlist复制，保留许可、元数据与native二进制，禁止手工清开发依赖。最终无开发环境执行import、SQL事务、备份恢复、新装升级修复和ABI拒绝；记录真实压缩收益与完整包回退，不推广Mac/Linux或承诺CPU加速。

## 15. NP-01：macOS 菜单每秒分配

**调查入口与门槛**：`surfaces/desktop/macos/AnyviaApp.swift` timer/rebuildMenu；用合成host状态在菜单闭合/打开、稳定/变动场景测10分钟分配次数、CPU和唤醒。旧菜单可释放，不是确认泄漏。若每秒重建仍存在，即有确定的分配去除空间；性能幅度另外记录，稳定对象更新可作为维护性立项。

**实现分支/提交**：① instrumentation与菜单行为向量；② 持久NSMenu/items，host可见状态变化时更新title/enabled，menuWillOpen补一次刷新；SwiftUI/Combine订阅须main actor且退出释放；③ 状态相同不更新。不要删GatewayHost身份Probe或Windows CheckChild。验收开关/退出/恢复/外部实例的菜单文本、可用性和快捷键立即正确，无效状态不能误启动；原生Instruments比较分配。回滚UI刷新机制即可，身份探测不参与实验。

**独立 prompt**：
> 执行NP-01，先测macOS AnyviaApp菜单稳定/变化时分配与唤醒，确认每秒重建后改持久菜单+状态变化/将打开更新。保持身份Probe、快捷键和所有启停可用性，不把旧菜单可释放描述为泄漏。分提交基线、实现、原生Instruments与菜单行为结果；收益小也留下量化决策。

## 16. NP-02：display 天气任务所有者

**调查入口与门槛**：Android `DisplayMedia.kt`天气singleton/SupervisorJob与DisplayApp；Apple `DisplayMedia.swift`初始化task/deinit。按companion/display、composition重建、页面退出、app前后台/进程终止列产品所有者表。先合成天气provider/虚拟时钟测活跃job与请求；原生系统限制另测。Apple已有deinit取消不能写成无释放。常驻display可能有意维持天气，不把“后台0请求”作为所有形态的统一要求。

**实现分支/提交**：① 证明哪些状态无人使用但仍运行，以及产品需持续显示的状态；② 若page-owned，幂等start/stop+取消IO；若application-owned，显式应用所有者/refcount、设置关闭入口，composition退出不停止；③ 失败有界退避、连接恢复单飞、上次天气新鲜度标记，位置/城市变更代次隔离。验收反复进入退出不增job、规定活跃状态能刷新、规定暂停状态不新请求，离线失败不风暴；真机记录长驻能耗，不能承诺固定节电。回滚调度策略而保留所有者清理；不删常驻功能。

**独立 prompt**：
> 完成NP-02天气生命周期调查并实施有依据分支：读取Android DisplayMedia/DisplayApp和Apple DisplayMedia，先确定page-owned或app-owned产品合同，测重复进入退出job/请求。再实现幂等所有者与取消/退避，保持常驻display需求；Apple已有deinit取消保留。交付虚拟时钟、真机前后台与长驻测量，不能默认停掉所有后台天气。

## 17. NP-03：Harmony 音乐 FD 所有权

**调查入口与门槛**：Harmony `model/DisplayLibrary.ets` open→fd://→player.url与Index离页。先查目标Harmony SDK该版本API的fd复制/借用/转移和AVPlayer reset/release语义，记录官方文档版本；再通过受控合成音轨测换曲、失败、停止、离页后的fd/播放器计数。不读取其他进程私有数据。若系统接口无法观察fd，使用应用内open/close计数配合平台诊断，明确观测局限。未查清不得标为已确认FD泄漏，也不能先补close制造播放中失效。

**实现分支/提交**：① API证据与100/1000次换曲/循环失败夹具；② 若借用，由曲目会话持有fd至player完成reset/release，再finally close；若复制，按API允许时机close源fd；若转移，记录交接并仅由接收者释放，禁止双close；③ 幂等dispose与所有退出路径，旧回调不能释放新曲目资源。原生验收计数达到平台稳定基线，无逐轮增长、好曲不中断、播放结束可重新打开，失败无悬挂。回滚所有权实验到证据支持的实现，不盲关fd；N-02逻辑不可直接复制到此API。

**独立 prompt**：
> 执行NP-03 Harmony FD调查：先查目标SDK fd://的复制/借用/转移语义，再用合成音轨反复换曲/失败/离页测fd与player计数。只有语义明确才实现对应所有者、release/close顺序和dispose；禁止把缺显式close直接标确认泄漏或贸然close正在播放fd。交付API出处、计数、实现分支与真机未验清单。

## 18. NP-04：Harmony 形象缓存垃圾与配额

**调查入口与门槛**：`model/Presentation.ets` cacheDir写文件与clear；N-01复用后需明确定义缓存所有权。用合成多ID/多版本、取消下载、中途退出、写失败，测文件数/总字节/临时残留。调查不能扫描或清理用户真实缓存；未知目录不属于本清理器。

**实现分支/提交**：① 缓存清单/所有者与预算草案；② 专属app缓存子目录，键含安全编码binding epoch/id/version/content hash，拒绝路径逃逸；暂存下载校验后原子发布，引用计数保护在用资源；③ 总字节/版本数配额、过期淘汰、启动只扫描本组件清单、断连/撤权立即使引用不可见并尽力删除。若删除失败记待清理并下次重试，不能承诺物理擦除；不删除用户音乐/草稿/其他缓存。

**验收/回滚**：100次换版与中断后磁盘≤批准预算加单次下载暂存上限，现用图不断、撤权图不可再显示，失败无旧epoch复活。Harmony真机测文件系统行为；回滚禁用持久缓存可保留内存/即时加载，但沿用授权清理，旧清单安全处理。N-01缓存键与这里共用，避免两套清理器抢资源。

**独立 prompt**：
> 完成NP-04，先用隔离Harmony缓存目录测换ID/版本/取消残留，再实现与N-01统一的专属目录、版本清单、原子发布、引用保护和字节配额。只删本组件清单内缓存，保留媒体/草稿；撤权立即停止展示，删除失败可追踪重试但不承诺物理擦除。输出100次换版/中断的文件与字节上限及原生结果。

## 19. NP-05：runtime 多入口重复与模块初始化

**调查入口与门槛**：`scripts/build-delivery.ts` gateway/config/service/installer/cli/source-connectors六入口、start.mjs及desktop bootstrap单例；D-02工具调用提供启动场景。先保存esbuild metafile，统计每入口重复模块字节，比较实际最终包压缩/解压尺寸、CLI冷启动、installer desktop-state、service启动和RSS。重复源码字节不等于同时加载或无用，不能先删入口。

**实现分支/提交**：① 完整构建基线和各入口最小启动夹具；② 独立实验A ESM splitting共享chunks，B 把轻工具依赖收窄为真正窄入口，C保持独立bundle。选型条件是可复现制品/启动改善且无模块副作用/部署兼容回退；③ 选中分支实现稳定chunk清单、相对路径、许可/SBOM、升级完整性，不混用不同版本chunk。特别核验managed-desktop-host跨bootstrap/installer只有所需同一模块实例；动态import/require/native externals和进程角色保持。

**验收/回滚**：Windows、macOS、Linux按发行支持矩阵分别测试全部入口、私有通道、离线新装/升级、CLI错误输出、SQL加载；工具入口不能意外启动服务。D-03/PK-02最终包闭包检查更新。候选无收益则保留独立bundle并交付比较报告；回滚整组runtime，禁止单独换一个chunk。不把Mac/Linux未验标跨平台通过。

**独立 prompt**：
> 执行NP-05多入口bundle实验，取build-delivery六入口metafile和最终包/冷启动/RSS基线，分别比较ESM共享chunk、轻工具收窄、保留现状。验证desktop managed-host单例、native externals、全部CLI/service入口和升级闭包；只有有实测收益且合同不退化才实现。不能删看似重复入口，不能用重复原始字节冒充下载收益，输出各平台未验和整组回滚。

## 20. NP-06：legacy 发行选装与可恢复回退

**调查入口与门槛**：`scripts/build-delivery.ts` legacy复制/client bundle、`scripts/serve-web.mjs`产品选择、build-installer以及文档中的使用入口。先列发行目标的legacy依赖与离线回退承诺，重建后测实际压缩差值和安装大小。现有显式产品选择是功能证据，不能以默认入口不用为由删除。

**实现分支/提交**：① full与不含legacy的实验manifest，不改变默认发行；② 若存在明确不需legacy的发行目标，增加命名清楚的build profile/capability manifest，缺失产品返回明确“不包含此组件”，不静默跳到别的权限界面；③ 保留完整发行与匹配版本的legacy选装/恢复包，离线用户需要的fallback随其发行保留；更新文档、签名/hash、SBOM及升级策略。没有足够体积收益/目标需求时维持full，但交付测量和以后触发条件。

**验收/回滚**：full所有产品可用；compact常规owner/device正常，显式legacy请求可理解地失败；安装匹配可选包后恢复，混版本拒绝。离线/升级/修复场景实际包验收，目标平台独立记录。回滚回full profile即可，无用户数据迁移；PK-01优先处理并不免除本调查。

**独立 prompt**：
> 完成NP-06 legacy发行调查：核所有显式product选择与离线fallback依赖，测full/可选compact最终压缩差值。默认保留full；有清楚目标才实现profile和capability清单、匹配版本选装恢复与明确缺组件错误。验证owner/device、legacy、离线升级修复，禁止直接删fallback；无收益也提交调查结论与触发器。

## 21. NP-07：macOS 工具双管道 drain

**调查入口与门槛**：`surfaces/desktop/macos/GatewayHost.swift` tool与maintenanceTool。旧观察仅指出顺序读取stdout/stderr；当前允许命令能否稳定产生大stderr未证实，先核当前实现和真实命令输出边界。用独立假子进程按小块交错写两个pipe、stderr超过pipe容量、提前退出/不退出；不使用真实installer制造破坏。

**实现分支/提交**：① 原实现夹具证明阻塞/超时条件，分别记录工具真实可达性；② 若成立或选择健壮性加固，两个流并发drain，限制捕获字节但继续排空超额数据以免再次堵塞，deadline/cancel统一终止并回收进程与reader；③ 输出解析保持stdout机器协议、stderr诊断分离，错误不泄露敏感参数。可参考maintenanceTool已并发路径但不重复引入两个超时所有者。

**验收/回滚**：原生Foundation.Process夹具大双流必在期限内完成/取消，无悬挂子进程；正常所有允许工具协议兼容、UTF-8边界完整或明确截断。只mock通过不代表真实命令曾死锁。回滚输出实现不得丢进程期限，必要时拒绝超额输出而非无限等待。与NP-05启动实验分开。

**独立 prompt**：
> 执行NP-07，先复核macOS GatewayHost.tool是否仍顺序drain，以合成子进程双pipe大输出测试，单列真实允许命令可达性。按证据实现并发排空、有界保留、统一超时/取消/回收，保持stdout协议与stderr诊断。跑原生Process大输出和正常工具回归，不声称真实生产已死锁，不碰私人home。

## 22. NP-08：Android lost 摘要短暂残留

**调查入口与门槛**：Android core `SurfaceClient.kt` lost/stop/clearPersonalSummaries与摘要UI。旧结论是自动重连下一次stop前短暂可见，不是无限保留；Apple connected清理已有反证，不复制问题到Apple。

**实现分支/提交**：① 冻结虚拟重连时钟，在lost后观察state和UI，确认产品是否要求断连立即清远端摘要；② 若要求，lost同一状态提交中清摘要/相关status并使摘要请求epoch失效，不必等待下一次stop；③ 区分有意离线显示的已授权快照（若产品存在应标过期/离线并有期限）和个人临时摘要，记录选择依据。保留本地草稿/unknown账本。

**验收/回滚**：lost后首帧、迟到fetch、0.8–12秒重连窗口及换绑/过期，不能旧摘要回填；Android实际UI验证，core计时只证状态。回滚可隐藏摘要入口而保留清理合同，不恢复已决定不允许的残留。与M-03字段所有权原则共用但实现独立。

**独立 prompt**：
> 完成NP-08 Android lost摘要调查，冻结重连时钟重演短暂可见窗口，明确个人摘要离线展示合同；若要求断连即清，在lost原子清投影并阻断迟到响应。保留本地草稿/unknown，验证首帧和换绑原生UI；不外推Apple，不把短暂残留写成无限撤权泄漏。

## 23. NP-09：已下载成果的单独 grant 撤权

**调查入口与门槛**：Apple PersonalArtifactsPane/PersonalArtifactClient/SurfaceStore；Android PersonalNativeArtifactController/PersonalArtifactClient/PersonalArtifactsPane/PreviewProvider；对照Gateway personal-device-artifacts和grant catalog。先写语义表：下载前、流式中、App内已下载预览、持有临时文件、明确外部导出分别能否撤回。服务端逐chunk guard只约束未来读取，不能抹除既有外部副本。

**实现分支/提交**：① 合成grant独立revoke但连接仍有效的测试，列现有通知/目录刷新/expiry检测窗口；② 若产品要求App内及时清除，定义可达且有界检测机制（现有同步事件优先，否则前台合并刷新/短租约），离线时按既定租约停止展示，不能口头承诺绝对即时；需要新协议字段时独立合同提交，旧服务兼容不降级授权；③ 撤权按grant revision失效内存/预览/临时文件/在途任务，旧结果不回填，缓存键接M-05；④ 外部查看继续显式提示副本可能保留，不加“远程擦除成功”误导。

**验收/回滚**：Apple/Android原生分别在预览中撤权、离线、过期、切版本/换绑、导出后撤权；App内在承诺窗口清除，未来读取拒绝，无法回收外部副本如实记录。只用合成成果和假授权，不碰私人导出。回滚新通知可退到短租约/拒绝预览的安全行为，不能延长已失效grant。此包是产品合同调查，不预设已确认安全漏洞。

**独立 prompt**：
> 执行NP-09，先定义Apple/Android成果下载中、App内预览、临时文件和明确外部导出的撤权语义，合成独立grant revoke且保持连接测试检测窗口。若需有界清除，基于现有事件/刷新或租约设计并分合同与实现提交，联合M-05缓存键，验证旧回调不回填。不能承诺立即擦除外部副本，不把产品未定义语义当确认漏洞。

## 24. NP-10：同步与响应全局预算

**调查入口与门槛**：Apple SurfaceStore/SyncCache，Android SurfaceClient/SyncCache，Harmony SurfaceClient/SyncCache与shared sync合同。正常Gateway分页有进度；弱/恶意已授权服务器连续delta、重复水位、巨大单响应或无限增量是防御纵深，不是普通跨绑定绕过已确认。

**实现分支/提交**：① 合成服务生成有进度大集合、无进度/循环cursor、每轮不断变化、过大Content-Length与chunked无长度、慢流；测累计字节/页数/条数/时间及解码峰值；② 区分单响应上限、整轮页/字节/时间预算和长期同步yield预算，具体值按协议允许规模与目标设备确定，不拍脑袋把合法20k快照永久拒绝；③ 流式读取时就限制字节，不能JSON全读后才限；snapshot中断丢staged不发布半快照，delta按既有原子批次保留已验证进度，预算耗尽休眠/可恢复重试，身份不因资源耗尽清除；④ 无进度/循环cursor协议错误、换epoch立即取消，重试受全局单飞限制。需要协议错误码/分页承诺时跨端合同与后端另提提交。

**验收/回滚**：三端真实网络/解码测试确认内存和请求有界、UI可取消、正常大集合分轮可达完成或给明确受限状态、无busy loop/跨绑定回填；M-04 Set与staged一并失效。回滚具体预算可调宽但不关闭无进度检测/硬响应上限；版本兼容与最小设备支持记录。未测平台不能用计数替代内存结论。

**独立 prompt**：
> 实施NP-10防御纵深调查与预算，用合成授权服务器产生大合法快照、无进度cursor、无限delta、超大chunked响应和慢流，量化三端预算。区分单响应硬上限、整轮预算和yield，保留原子快照/已验证delta进度、身份和取消；联合M-04，不能随意限制正常20k集合或制造重试风暴。分合同/平台实现/原生网络验收，明确不是已确认默认Gateway漏洞。

## 25. NP-11：Harmony 前台弱网恢复

**调查入口与门槛**：Harmony SurfaceClient.lost/connect/restore、SurfaceLifecycle及Index前后台。先保留首次协议fallback含义；目前手动/前台切换可恢复，不等于完全不能重连。合成断链后网络恢复而页面一直前台，验证能否自行恢复及当前状态提示。

**实现分支/提交**：① 连接/重试状态图与fake scheduler；② 只在已配对、前台、非明确stop/revoke状态允许一个重连job，指数退避+抖动+上限，稳定成功后重置，不在每个close/error重复排队；③ 后台/手动断连/换绑先取消epoch，网络恢复/手动重试可唤醒合并一次，协议fallback仍只按既有条件走；④ 每次重连重新授权/同步，M-03先清旧投影，未知命令不重发。若产品只要显式手动恢复，也可用可见重试入口完成设计，但记录取舍。

**验收/回滚**：连续掉线、网络抖动、401/撤权、前后台/换绑/手动恢复竞态；同一时刻连接尝试≤1、后台新重试0、拒绝身份后不循环、稳定网络最终恢复。DevEco/真机长稳与mock分开；回滚自动重连保留手动恢复和清理，不恢复旧内容。依赖M-03代次与NP-10预算防止循环叠加。

**独立 prompt**：
> 执行NP-11，先重演Harmony前台掉线后网络恢复的行为，按M-03代次实现单一前台重连job、有界指数抖动退避、后台/撤权/换绑取消与手动唤醒合并。保留既有协议fallback，重连只恢复授权读取，不重发unknown命令。合成时钟加真机网络抖动长稳验收，记录连接峰值与未验项。

## 26. NP-12：推送退订、重连和长稳平台矩阵

**调查入口与门槛**：Apple `PushDelegate.swift`/SurfaceStore push tail；Android `PushRegistration.kt`/SurfaceClient/FirebasePushService；Harmony SurfaceClient.pushTail；各App前后台。已有Android同步锁、Apple/Harmony顺序tail和无内容通知是实质保护，不能因没跑设备测试就报竞态漏洞。

**实验与实现分支/提交**：① 用合成provider记录register/delete最终状态，覆盖慢register→disable、token轮换、重复enable、进程终止/恢复、离线取消、换绑定旧callback，定义本地关闭立即生效与服务端退订确认区分；② 若重演发现缺口，单独修复持久关闭意图、按绑定代次串行、幂等注册/退订和错误状态，不偷偷重开通知；③ 做本地假推送长期运行，记录资源、请求、去重、重连，不使用真实推送账号。真实APNs/FCM/Harmony送达需要未来明确测试身份/设备与授权，单独计划，不能本轮发送消息。

**原生验收/回滚**：预定每平台至少2小时稳定/2小时抖动与100次生命周期循环作为初始测试预算（按设备能力调整并记录），检查任务/WS/FD/内存是否回到稳定区间、无重复提示/旧绑定提示、退订后本地不展示。锁屏、系统杀进程、网络切换的送达/不送达按OS与产品合同记录，不能承诺后台永远在线。普通手机、display、Wear/Watch/GT3分开：display原本不使用系统推送、受限手表能力不被顺带开放。回滚通知调度可保持本地关闭并显示服务端注销未确认；不丢退订意图。依赖NP-11/M-03的重连与身份清理，但平台通道验证可独立准备。

**独立 prompt**：
> 完成NP-12推送退订/重连长稳包，先用合成provider验证现有锁/tail的register-delete、token轮换、离线关闭、换绑和进程恢复，只有真实缺口才修复。准备各平台长稳矩阵与资源/请求计数；不用真实账号发送，不擅用签名身份。将mock、原生生命周期、真实APNs/FCM/Harmony送达分开，保留无内容提示、关闭意图、display/手表能力边界与明确未验结果。

## 27. NP-13：Apple 本地图片读取与 normalize 主线程

**调查入口与门槛**：`surfaces/mobile/apple/App/SurfaceStore.swift` 的 `Data(contentsOf:)`、`importPersonalImageData`，以及 `PersonalImagePreparation.normalize`。现有MainActor相关路径存在同步工作，但已有16MiB/40MP/1024像素缩略限制；先用限制内合成大图、方向元数据、慢文件provider和多次导入，记录读取/normalize各阶段主线程占用、峰值内存、取消响应及UI交互。对照超限拒绝，不能把静态同步调用写成实测卡顿。

**实现分支/提交**：① 固定合成样本与原生signpost/主线程trace基线；② 若有阻塞证据，独立worker执行文件读取/normalize，MainActor仅发起与发布结果；先核Foundation/UIKit/ImageIO具体调用的线程要求，不把所有UIKit操作无差别搬后台。security-scoped文件访问覆盖实际读取并在完成/失败/取消后结束；③ 每次导入绑定身份、草稿ID/revision与attempt，结果提交前重新检查，取消/锁定/切草稿后禁止写入；多图顺序与并发数有界，尽早释放输入/输出临时buffer；④ 保持字节/像素/缩略、加密持久化与草稿CAS限制，不能用异步任务绕过已有容量检查。若没有明显主线程成本，也可只补取消/明确所有者的低成本改进，给出依据而非强制追求百分比收益。

**验收/回滚/依赖**：原生iOS/iPadOS picker文件导入、慢provider期间取消、锁定、切草稿、多图重入、损坏/超限输入；最后只写当前授权草稿，旧结果不回填，不泄漏文件访问句柄。与M-01只共享草稿合同，不复用Android实现；与M-05可共享测量方法但远端/本地结果分开。回滚异步调度不得去掉资源上限和迟到结果拒绝；有问题的入口可暂时明确拒绝导入而不是写错草稿。模拟器与真机耗时分别标注。

**独立 prompt**：
> 完成NP-13 Apple本地导入调查→条件实施：以合法16MiB/40MP内合成图及慢文件provider，测SurfaceStore同步读取/normalize在MainActor的占用、内存与取消。若阻塞则分提交worker处理、文件访问生命周期、MainActor结果发布和身份/草稿revision/attempt核验；保留1024缩略及全部加密/容量/CAS限制。原生picker测试取消、锁定、切草稿、多图重入与超限拒绝，禁止迟到写错草稿，不用远端成果M-05的输入保护替代此路径。

## 28. 收口证据与可执行门槛

每个ID结果目录建议包含 `candidate.json`（commit/相关diff hash/环境）、`decision.md`（适用场景、设计分支与不选理由）、可重跑合成夹具、`results.json`（输入规模、计数、延迟/内存、通过/失败/未验）、平台日志与最终文件清单；避免凭据、真实标题/媒体、私人路径或业务数据进入证据。本轮不创建这些运行证据以假装已测。

D-01凭据0、M-02取消后capturer0、M-03后台新请求0、M-04近线性计数、N-01同版资源0重取、N-02最多遍历队列一遍、D-03最终无额外文件是确定行为门槛。其他性能预算由首个测量提交确定并随候选冻结；“比旧版快”不能替代身份/数据合同。任何跨端统一改动需同一候选commit在目标平台验收，缺一个平台就保留该平台未验，不给总体原生GREEN。

本文件覆盖13个原始ID与13个扩展工作包。未来交付可按包独立提交和回滚，不需要一次大改，也不因低优先级跳过调查方案；本文完成只表示方案齐备，不表示26项实现或原生验收已完成。
