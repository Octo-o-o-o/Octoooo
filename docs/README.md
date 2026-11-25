# Anyvia 文档入口

[移动端装机接续与真机修复（11-17）](implementation/2026-11-17-mobile-deployment-continuation.md)：四台移动设备已安装并连接 Windows 网关；修复 vivo 前台服务启动崩溃及 iPhone 品牌页头裁切。新旧 APK 对照回归、vivo 真机切换和 Apple 配对恢复已验；vivo 沿用 USB 转发，推送送达、长稳和 GT3 真机仍未验。

[全设备标准待机屏设计规范（11-16）](brand/standby-spec.md)：统一定义九类支持设备（GM800 智慧屏、Tab5、微雪 1.75C 圆屏、智能手表、AI Passport、墨伴 E-Ink、手机底座/折叠悬停、iPad Pro 画廊副屏与桌面托盘）的黄金留白律（`>= 62%`）、视距光学时计字号、OLED 黑曜石防烧屏/床头红珀护眼/墨水屏静物封套材质节律及场所隐私边界。

[多设备自适应与圆形屏组件设计规范（11-16）](brand/multi-device-spec.md)：建立基于物理尺寸与摆放视距的光学视角单位（`u`）、无外框圆形屏/智能手表独立组件体系（`RimArcGauge` / `RadialTriad` / `BarrelList` / `ArcVoiceStage`）、全局主动语音 `Anyvia` 主按钮规范（去「问」字、折行时自动纯图标）及六维硬件接入分类矩阵。

[按需客户端通用策略](profiles/on-demand-clients.md) · [按需主动发起型客户端与小智墨伴（11-12，软件候选／真机未验）](implementation/2026-11-12-on-demand-clients/README.md)：HTTP 按需查询/新建/续问、有限缓存与明确回执；墨伴仅 USB 枚举和官方源码核对，未打开串口或刷机。Web 参考客户端、软件测试与真机/真实服务分别记录，跨屏原请求回执的权限缺口不冒充已打通。

[Android 与 Windows 配对反馈验证记录（11-06）](implementation/2026-11-06-android-windows-pairing-feedback.md)：记录手机扫码、取消、成功确认及 Windows 托盘退出的真实测试，并区分其他设备模拟验证和未完成项。

[圆屏无线配网与设备配对设计候选（11-06，未完成）](implementation/2026-11-06-round-wireless-pairing.md)：记录电池独立使用、无线首次配置和设备专用局域网入口的交互与安全边界；尚未实现或真机验收。

[Android 折叠屏安装与真机验证（10-30 至 10-31）](implementation/2026-10-30-android-foldable-device-validation.md)：本机当前源码 companion Debug 已安装到 vivo Android 17；52 项核心单测、内外屏各 16 项真机用例及受控物理合上/展开通过，选择与读态保留，临时资源和测试包已清理。主应用保留、日用网关未配对；真实模型/语音、FCM 到达及长稳未验。

[Code Simplifier 分阶段梳理（10-25）](plan/2026-10-25-code-simplifier.md) · [后续批次与验证（10-25）](implementation/2026-10-25-code-simplifier-continuation.md)：用量、统计、Host 版本及原生托盘的行为等价整理；本轮本机整合记录见清理报告，历史验证与未验范围保持原状态。


[企业版重构思考：团队任务与可复用能力（10-26）](plan/2026-10-26-enterprise-team-first-strategy.md)：当前方向建议，以多成员共同交付为中心，将已有 AI 工作能力变成团队可委托、交接和验收的服务；电脑与手机作为入口，多家 Agent 不再是必要条件。含价值、候选差异、其他卖点、保留/暂缓范围与首个场景，补查 Asana、Rovo、Glean。仅研究，未实施或验收企业版。[首轮研究](plan/2026-10-26-enterprise-edition-strategy.md)保留源码、竞争资料及两轮 Pro 研究依据，其中产品定位与筛选条件已由本次方案修订。

[Owner 首屏契约拆包（10-23）](implementation/2026-10-23-contract-split.md)：量测与两位 subagent 交叉复核后实施六组按需加载，初始压缩正文减少 39.6%、弱网登录首屏缩短 35.2%；附首次事项加载和全量体积代价、兼容性与失败记录。

[网关性能实施与验证（10-23）](implementation/2026-10-23-gateway-performance.md)：九项最小方案已实施，交叉评审修正已核验；后续本机完整 gate:full 通过（3,348 通过 / 65 跳过，E2E 通过），附性能对比、各轮失败与未部署边界。


[网关资源与性能复查及解决方案（10-23）](plan/2026-10-23-gateway-performance.md)：源码与隔离实验确认9项有价值的问题，3轮Pro复核后定稿；附实测、优先级、最小方案、验收与回滚。本轮仅研究，未改产品或部署；短时运行观察不替代长稳，历史多设备SLO失败保持未关闭。

[追加许可、184恢复与正常凭据：离线实施中（10-29）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-29-追加许可与184恢复离线实施)：本人已授权本阶段代码与隔离验证，未开启新的45分钟窗口。上一阶段回执/纯文本离线修复已收口；旧 Task/Goal/unknown 与费用预留保留。Q11实际新 Task/新尝试、追加预算、正常系统凭据操作和最终模型正文确认仍待具体准备后分别授权。下列 READY 记录均为相应日期与候选的历史准备，不代表当前可启动真实模型测试。

[C10 / OPS3原任务核实准备完成（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-c10与ops3原任务核实准备完成)：限定READY_FOR_OWNER_RECONCILIATION。双端实现、独立P1/P2复评、Mac加载及同一false模板准备通过；新窗口只查询原任务，0新Task/0模型，旧unknown/费用pending及已消耗Goal保留。完整门禁Windows前置失败和Native237项体积FAIL未改绿；需本人新的明确开始，真实原实例/业务/费用仍未验。

[Native source8产品复评通过，零执行操作仍在准备（10-27，NOT_READY）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-native-source8产品复评与零执行操作准备)：严格空Source准备、恢复专用Main及窗口IPC修复完成独立窄复评；Mac运行清单45212文件实际比对无漂移，隔离冷启动正常。完整build仍237项体积FAIL；共同操作包尚未就绪，原Task unknown/费用pending及永久Goal保留，禁止第二Task或模型尝试。

[原任务回执恢复 C10：软件验证通过，整体仍 NOT_READY（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-c10原任务单次回执核实的软件验证)：Host只查询原effect并提交其回执，主动中断慢响应；Mac 133项、Windows40项相关用例及构建/types/lint/边界/共同检查通过，独立复评闭环实际发现的P1。Native空Source准备路径与恢复资格仍在实施；原Task1/provider0/费用pending及永久Goal不变，不自动开窗或创建第二任务。

[第六窗：续期激活完成，原任务待核实（10-27，当前 NOT_READY）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-第六窗续期激活与已接纳任务保留)：同连接续期及 Root 激活实际成功，唯一任务已创建；知识库外发确认先于最终模型全文卡片出现，未批准，provider 尝试为 0。任务超时后保留 unknown/reconciling、费用待核实，双方正常停止、窗口永久关闭。正在离线修复准备路径并补齐仅查询原任务的正式结案流程；永久 Goal 已消耗，不准创建第二个任务。下方 READY v6 为开窗前的历史准备结论。

[原连接自动流程：集中测试准备 READY v6（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-c9与native-v9集中测试准备)：C9补齐正式批准意图未应用的承接与失败阶段，Native v9精确处理第五窗故障lease；124项相关测试、新独立源码23项和操作16项、两端冻结/合同/冷检通过。旧窗口永久关闭，当前无服务/新Task/模型；新模板false，需本人新的45分钟开始，普通解锁和最终全文本人确认保留。

[第五窗停止与承接修复期间记录（历史，10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-第五窗停止与持久化批准意图承接)：本窗 Root AUTH_REVOKED、双方正常退出，Native 原 C 租约承接与 89 表准入实际通过，退出后 14 表查询仍 C 且无新 context/D/Task/provider。该阶段为 NOT_READY；后续完成情况见上方 READY v6，不复用本窗或重放 C。

[原连接自动流程：集中测试准备 READY v5（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-c8与native-v8最终集中测试准备)：C8恢复并发与已批准C承接已完成，Native v8精确故障lease操作冻结；软件验证、两端独立复核与最终只读冷检通过。新模板仍false，服务停止、真实模型0；需本人新的45分钟开始，普通解锁及最终全文本人确认保留，历史全仓门禁红项与真实未验状态不升级。

[恢复并发与已批准续期承接：离线验证通过，操作冻结中（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-并发恢复与已批准未完成续期的离线验证)：C8 Mac构建、types、边界、lint及102项相关测试通过，后继语义和唯一Task提交另有独立复核；当前仍NOT_READY，等待两端精确故障lease操作及最终冻结复核，未开新真实窗口或调用模型。

[自动前置实测：批准与探测已完成，激活前保护性停止（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-自动续期实测与激活前停止)：第四窗无Task/provider；Recovery并发P1已独立复现，保留已提交审批、schema183及故障lease，正在修复并准备正式后继。旧READY v4为历史，当前NOT_READY，不复活旧scope或自动开窗。

[前置确认自动化：测试准备 READY v4（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-有界自动前置流程的测试准备)：默认关闭的同连接测试授权已补齐；Owner/Native前置续期、文件往返与探测自动，普通解锁和最后模型全文本人确认保留。永久Goal、共同停止、实际操作依赖及独立窄复核通过；旧窗口关闭，新模板false，实际模型0，完整门禁红项和联合未验状态分列。

[Anyvia 企业版：能力对应、价值假设与竞品格局（10-26）](research/anyvia-2192/report.md)：八类企业需求四态映射、4 条价值假设、13 个竞品逐页核对、差异化裁决与 6 条反向证据。结论为不做企业版平台，只保留「受监管/气隙环境的自托管 Agent 端点与注意力层」窄场景；企业线须为独立发行版、不改个人版数据模型。Pro 第 1 轮因网页通道终态检测失败未取回，现场与取回方式见文内 §10。

[原拒绝已结案：续期测试准备 READY v3（10-26）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-26-已结案原拒绝后的续期测试准备)：从精确已结案negative继续的9模块操作候选已完成102项定向验证、独立复评及实际只读冷检，84表基线/17类零执行足迹匹配；最终包一致性复核通过。原进程仍停止，新模板false/null，无新真实窗口。下次从同连接续期开始，不再negative M140；真实续期与唯一模型任务仍未完成，42项Native构建预算FAIL保留。

[原操作已正式拒绝并完成四处入账（10-26第二窗口）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-26-1642至1726原操作拒绝与入账)：本人完成negative M140，Native rejected、Host回收及ACK、Execution终态会计、Personal原命令settled均已有实际证据。正式续期预检通过，原范围10ops/namespace0/purpose0，剩余16次/$0.02；未创建新grant或Task，模型尝试仍0。窗口硬截止前正常收口；正在补齐从已结案拒绝继续的窄准入准备，不重复M140、不自动开窗。

[原连接续期：第二次本人测试准备（10-26）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-26-首窗修复后的第二次本人测试准备)：首窗阻断后，正式桌面网络修复及启动观测、preview归属、脱敏与旧控制器对账准备已完成，独立复核通过，工程状态为 READY_FOR_OWNER_TEST v2。原窗口已永久关闭，新模板仍未启用；再次明确开始后才建新45分钟窗口。原 unknown、真实M140、续期及模型任务仍未完成，构建预算FAIL保留。

[三个阻断的最小生产恢复增量（10-25，实施中）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md)：原 Host 到期证书的 Owner 确认与只读结果恢复已补源码；Native 原目录及云端最终请求仍在原会话协作。软件验证、部署和真实任务分别记录，尚无模型调用，不扩 SDK45/Source17。

[Source15确认框修复及新三端续期整链：独立复核通过（10-29）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-29-source15-renewal-ui-offline-result.md)：新case12同GUI两次准备、实际续期与旧准备失效、Host探针/Root激活及正常退出通过；四图和几何数据证明1100宽及800×600下凭据确认框完整可核对。Windows原87项专项已通过，未重跑完整gate。当前原实例目录设备号变化后的受限恢复管理入口仍需补齐/核实，不能直接叫本人重复选目录；原实例迁移/证书/系统凭据及真实单次许可未完成，`READY_FOR_OWNER_TEST=false`。0真实新Task/provider，不开45分钟窗口，旧任务与预留保持。

[三端续期整链与Windows权限：离线验证通过（10-29）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-29-joint-renewal-offline-result.md)：同一冻结候选和同一轮公共实例实际完成Root→Host→Native续期、同GUI两次凭据准备、旧准备失效、新探针/Root激活及正常停止；旧七类Native记录和Root/Host预留保持，0真实新Task/provider。Windows原87项全部专项复测通过。仍需处理确认弹窗长摘要裁切及原实例证书/迁移/系统凭据，真实单次许可和模型正文未批准，`READY_FOR_OWNER_TEST=false`；不开真实45分钟窗口。下方构建报告是前一阶段证据，其整链NOT_RUN和87项FAIL由本条补充当前结果，历史日志不改写。

[Windows 87项权限失败：当前专项验证通过（10-29）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-29-windows-permission-validation.md)：同一固定Node下，普通进程三个符号链接探针均EPERM，管理员桥均成功；四套290 PASS、2项既有macOS SKIP，87个旧失败全名逐项映射到当前PASS并独立复核。未修改系统权限或门禁，旧完整gate退出1仍保留，本次不是完整门禁重跑。三端续期结果另行记录。

[Native构建、GUI与未激活操作包：离线交付（10-29）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-29-native-build-gui-offline-result.md)：新增18项构建失败已通过依赖拆分和实测预算分配处理，固定总量/首屏上限不提高；Native普通构建、实际公共恢复与追加GUI、两次正常准备、管理与停止路径已有证据。最终Root C5-D4与Native Source14-4/Runtime14-3及未激活操作包通过四份完整安装树核验。完整三端产品续期、原实例证书/迁移/系统凭据和最终单次模型尚未验收，Windows完整gate的87项既有EPERM失败保留，`READY_FOR_OWNER_TEST=false`。不开真实45分钟窗口，旧任务未决、不重放、不自动调度；下方252项FAIL为之前候选的历史记录。

[追加许可、184恢复与正常凭据：离线功能验证完成（10-29）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-29-追加许可与184恢复离线实施)：追加许可、184恢复/停止、旧任务隔离及正常凭据准备已实施，实际Electron公共完整Task路径独立复跑通过，最终消费3.36秒低于原5秒限制。Native正常build仍有252项体积预算失败（相对Source11新增18项），真实操作包、证书/迁移/系统凭据与最终模型正文尚未验收，`READY_FOR_OWNER_TEST=false`。未开启新的45分钟窗口；旧 Task/Goal/unknown 与费用预留保留。Q11实际新 Task/新尝试及预算仍待具体准备后集中确认。下列 READY 记录均为相应日期与候选的历史准备，不代表当前可启动真实模型测试。

[C10 / OPS3原任务核实准备完成（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-c10与ops3原任务核实准备完成)：限定READY_FOR_OWNER_RECONCILIATION。双端实现、独立P1/P2复评、Mac加载及同一false模板准备通过；新窗口只查询原任务，0新Task/0模型，旧unknown/费用pending及已消耗Goal保留。完整门禁Windows前置失败和Native237项体积FAIL未改绿；需本人新的明确开始，真实原实例/业务/费用仍未验。

[Native source8产品复评通过，零执行操作仍在准备（10-27，NOT_READY）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-native-source8产品复评与零执行操作准备)：严格空Source准备、恢复专用Main及窗口IPC修复完成独立窄复评；Mac运行清单45212文件实际比对无漂移，隔离冷启动正常。完整build仍237项体积FAIL；共同操作包尚未就绪，原Task unknown/费用pending及永久Goal保留，禁止第二Task或模型尝试。

[原任务回执恢复 C10：软件验证通过，整体仍 NOT_READY（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-c10原任务单次回执核实的软件验证)：Host只查询原effect并提交其回执，主动中断慢响应；Mac 133项、Windows40项相关用例及构建/types/lint/边界/共同检查通过，独立复评闭环实际发现的P1。Native空Source准备路径与恢复资格仍在实施；原Task1/provider0/费用pending及永久Goal不变，不自动开窗或创建第二任务。

[第六窗：续期激活完成，原任务待核实（10-27，当前 NOT_READY）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-第六窗续期激活与已接纳任务保留)：同连接续期及 Root 激活实际成功，唯一任务已创建；知识库外发确认先于最终模型全文卡片出现，未批准，provider 尝试为 0。任务超时后保留 unknown/reconciling、费用待核实，双方正常停止、窗口永久关闭。正在离线修复准备路径并补齐仅查询原任务的正式结案流程；永久 Goal 已消耗，不准创建第二个任务。下方 READY v6 为开窗前的历史准备结论。

[原连接自动流程：集中测试准备 READY v6（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-c9与native-v9集中测试准备)：C9补齐正式批准意图未应用的承接与失败阶段，Native v9精确处理第五窗故障lease；124项相关测试、新独立源码23项和操作16项、两端冻结/合同/冷检通过。旧窗口永久关闭，当前无服务/新Task/模型；新模板false，需本人新的45分钟开始，普通解锁和最终全文本人确认保留。

[第五窗停止与承接修复期间记录（历史，10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-第五窗停止与持久化批准意图承接)：本窗 Root AUTH_REVOKED、双方正常退出，Native 原 C 租约承接与 89 表准入实际通过，退出后 14 表查询仍 C 且无新 context/D/Task/provider。该阶段为 NOT_READY；后续完成情况见上方 READY v6，不复用本窗或重放 C。

[原连接自动流程：集中测试准备 READY v5（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-c8与native-v8最终集中测试准备)：C8恢复并发与已批准C承接已完成，Native v8精确故障lease操作冻结；软件验证、两端独立复核与最终只读冷检通过。新模板仍false，服务停止、真实模型0；需本人新的45分钟开始，普通解锁及最终全文本人确认保留，历史全仓门禁红项与真实未验状态不升级。

[恢复并发与已批准续期承接：离线验证通过，操作冻结中（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-并发恢复与已批准未完成续期的离线验证)：C8 Mac构建、types、边界、lint及102项相关测试通过，后继语义和唯一Task提交另有独立复核；当前仍NOT_READY，等待两端精确故障lease操作及最终冻结复核，未开新真实窗口或调用模型。

[自动前置实测：批准与探测已完成，激活前保护性停止（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-自动续期实测与激活前停止)：第四窗无Task/provider；Recovery并发P1已独立复现，保留已提交审批、schema183及故障lease，正在修复并准备正式后继。旧READY v4为历史，当前NOT_READY，不复活旧scope或自动开窗。

[前置确认自动化：测试准备 READY v4（10-27）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-27-有界自动前置流程的测试准备)：默认关闭的同连接测试授权已补齐；Owner/Native前置续期、文件往返与探测自动，普通解锁和最后模型全文本人确认保留。永久Goal、共同停止、实际操作依赖及独立窄复核通过；旧窗口关闭，新模板false，实际模型0，完整门禁红项和联合未验状态分列。

[Anyvia 企业版：能力对应、价值假设与竞品格局（10-26）](research/anyvia-2192/report.md)：八类企业需求四态映射、4 条价值假设、13 个竞品逐页核对、差异化裁决与 6 条反向证据。结论为不做企业版平台，只保留「受监管/气隙环境的自托管 Agent 端点与注意力层」窄场景；企业线须为独立发行版、不改个人版数据模型。Pro 第 1 轮因网页通道终态检测失败未取回，现场与取回方式见文内 §10。

[原拒绝已结案：续期测试准备 READY v3（10-26）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-26-已结案原拒绝后的续期测试准备)：从精确已结案negative继续的9模块操作候选已完成102项定向验证、独立复评及实际只读冷检，84表基线/17类零执行足迹匹配；最终包一致性复核通过。原进程仍停止，新模板false/null，无新真实窗口。下次从同连接续期开始，不再negative M140；真实续期与唯一模型任务仍未完成，42项Native构建预算FAIL保留。

[原操作已正式拒绝并完成四处入账（10-26第二窗口）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-26-1642至1726原操作拒绝与入账)：本人完成negative M140，Native rejected、Host回收及ACK、Execution终态会计、Personal原命令settled均已有实际证据。正式续期预检通过，原范围10ops/namespace0/purpose0，剩余16次/$0.02；未创建新grant或Task，模型尝试仍0。窗口硬截止前正常收口；正在补齐从已结案拒绝继续的窄准入准备，不重复M140、不自动开窗。

[原连接续期：第二次本人测试准备（10-26）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md#2026-10-26-首窗修复后的第二次本人测试准备)：首窗阻断后，正式桌面网络修复及启动观测、preview归属、脱敏与旧控制器对账准备已完成，独立复核通过，工程状态为 READY_FOR_OWNER_TEST v2。原窗口已永久关闭，新模板仍未启用；再次明确开始后才建新45分钟窗口。原 unknown、真实M140、续期及模型任务仍未完成，构建预算FAIL保留。

[三个阻断的最小生产恢复增量（10-25，实施中）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-minimal-production-recovery.md)：原 Host 到期证书的 Owner 确认与只读结果恢复已补源码；Native 原目录及云端最终请求仍在原会话协作。软件验证、部署和真实任务分别记录，尚无模型调用，不扩 SDK45/Source17。

> 2026-10-25 收拢公开投影：个人路径、实机地址及已知运行身份使用占位名。原始字节与原有哈希记录保留在同机受限恢复包；本投影不改变历史验收结论。继续执行前读取本机 `artifacts/local-consolidation-20261025/runtime-map.private.json`，禁止把占位名当真实授权对象。

[原连接恢复与一次有界任务准备（10-25，真实任务未执行）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-bounded-task-recovery.md)：原 Gateway 已恢复；Host 历史证据恢复与 Owner 严格费用控件通过软件验证。原 Host 证书到期、Native 原 workspace 绑定变化及云模型最终预算/Source 接线仍阻断；模型调用 0，30 项联合验收仍 NOT_RUN。下方“服务已停止”为此前保全时状态，当前边界以本条记录为准。

[两仓保全、整合与恢复（10-25）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-consolidation-and-recovery.md) · [gate25 与只读链收口](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-gate25-readonly-closeout.md) · [唯一续做 Prompt：一次有界真实任务](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-ONE-BOUNDED-TASK-CONTINUE.md)：在途源码已推保全分支，私有状态同机保全并验证恢复后清理冗余；本轮改为不发包的开发源码主线整合，发布类延期及实际main回执见[最新收口](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-25-development-merge-closeout.md)。Gateway/Host及Native窗口已正常停止。原只读链仍阻断于INVITE_EXPIRED，signed probe/激活未运行，整体仍实施中。

[原控制意图、Source13 与 Plan lease（10-24，实施中）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-24-owner-controls-and-plan-lease.md)：SDK37 完整门禁结果、SDK38 durable 控制与恢复、SDK39 严格历史兼容；失败记录、软件夹具和真实联合未验状态分别保留。

[Host 到期恢复与 Owner 结果披露（10-24，实施中）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-24-host-recovery-and-results.md)：普通路径局部操作、同密钥恢复、当前授权下结果披露与有限复评；完整门禁、安装及联合验收分列。

[Source10 completion 与恢复续做（10-23，实施中）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-pairing-completion.md)：Owner 完成文件导入、durable 查询/继续、原目录激活与独立复评发现；当前仍非安装或真实联合验收。

[最新交接缺口核查与续做 Prompt（10-23）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-handoff-gap-audit.md)：当前仍需继续实施，30项联合门禁未运行；含确定缺口、失败证据、已有授权和下一会话入口。

[Source10 与普通 Native 配对工程（10-23，进行中）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-source10-pairing.md)：原授权/技术 saga 原子提交、Host 本机文件向导、公开合同、未闭独立发现及真实联合未验状态。

[Namespace 合同与认证恢复增量（10-23）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-namespace-and-auth-recovery.md)：SDK31/1.19 的实际制品、原 Namespace 目标绑定及原 operationId 再认证/旧 key 显式用途升级；组件、独立静态和真实联合验收分别记录，全部 J/P 仍未验收。

[Source9 原命令验证与迁移（10-23）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-source9-command-authentication.md)：原 WebAuthn、同库一次消费、最终执行身份检查和普通 Gateway 接线；作者组件 48 项、有限静态复核与真实联合验收分开记录，整体仍在实施。

[Grok / dot Mac mini 常驻部署（10-23）](implementation/2026-10-23-product-mini-home-deployment.md)：独立服务、固定 Tailscale HTTPS、自动拉起及 56 项定向测试通过；20:45–20:54 两者 Mini OAuth 与真实自动问答回流通过，Windows 旧连接复查通过；重启后需重新授权、长稳未验、完整候选门禁仍有缺口。

[Grok / dot Windows 真实联调（10-23）](implementation/2026-10-23-product-live-connectivity.md)：个人 Grok 与 dot 的自动发问和结果回流均已实测通过，dot 日常事件订阅已启用；早期失败、当前成功与长期未验分开记录。Duet 不做真实账号调试。

[消费产品发问与回答回流（10-23）](implementation/2026-10-23-product-question-bridge.md)：个人/团队 Grok routine、dot MCP Events、受限领取/回报、Owner 配置页与 Muse/Duet 离线准备；后续个人 Grok/dot 真实结果见上方 Windows 联调记录，其他产品不随之提升验收状态。

[Grok Bot / Meta Muse / ChatGPT dot / Claude Duet 接入研究（10-23）](plan/2026-10-23-agent-product-connectivity-research/README.md)：源码与 43 项软件测试、本机网关探测、网页 Pro 研究和登录架构建议；区分个人/团队 Grok、dot Events、Muse 私人 connector 与 Duet 条件接入。真实外部产品往返未验，Duet 按 owner 要求不做真实账号调试。

[Memory 生命周期与原 Personal 接收方登记（10-23）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-memory-lifecycle-and-registry.md)：各冻结 SDK 制品、用途隔离、接收方登记和 Recovery Source v2 的工程证据；原生注入、遗忘与联合验收仍在继续。另见[个人 Gateway 与 Host 注册（10-23）](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-host-setup.md)，源码组件检查与真实安装/配对分开记录。

[Brand01 正式配色与本机 Windows 更新（10-22）](implementation/2026-10-22-brand01-applied.md)：owner 已确认浅深色 demo，正式颜色角色、跨平台投影、页面/原生设置回归及本机安装结果见记录。[UI 规范](brand/ui-layout.md)与[颜色权威](brand/ui-palette.json)已同步。[此前标志与导航更新](implementation/2026-10-22-brand01-ui.md)保留当时证据；[对照 demo](../design-demos/2026-10-22-brand01/README.md)保留升级前/已批准方案。

[开发规范与门禁改进（10-22）](plan/2026-10-22-development-standards.md)：两份审计与双 subagent 交叉复核后的最终方案；首批边界、CI 和贡献规范改进已实施，整仓红项与远端未验分别保留。[Windows 开发入口](development-windows.md)集中说明工具链与前置条件。

[Anyvia × OctoDesk 当前接入合同（10-22）](plan/2026-10-22-octodesk-full-integration/00-INTEGRATION-CONTRACT.md)、[A01–A14 实施记录](implementation/2026-10-22-anyvia-octodesk-integration/work-packages.md)、[验收台账](implementation/2026-10-22-anyvia-octodesk-integration/acceptance-ledger.json)及[合同复核记录](implementation/2026-10-22-anyvia-octodesk-integration/review-closure.md)：均为当前候选入口；合同复核、单仓测试与真实两仓联调/长稳结果分别以对应证据为准。；[历史回执与 saga 迁移](implementation/2026-10-22-anyvia-octodesk-integration/2026-10-23-history-and-saga-migration.md)

10-22 桌面与 Web 候选记录：[托盘状态](implementation/2026-10-22-desktop-tray-status.md)、[设备配对注意](implementation/2026-10-22-device-pairing-attention.md)、[内容与字号](implementation/2026-10-22-panel-content-and-type.md)、[面板切换](implementation/2026-10-22-panel-mode-motion.md)、[搜索](implementation/2026-10-22-search-palette.md)、[统一页头](implementation/2026-10-22-unified-header.md)、[设置](implementation/2026-10-22-unified-settings-ui.md)。条目存在不代表已合入或平台验收完成。

[电池设备状态标识规范](brand/design-translation.md#电池设备状态标识统一规范2026-10-20)：所有有电池的设备默认在各页面右上角展示电量与网络信号融合标识；真实采样，明确区分低电、充电、断网和未知。

[最近两周主线整合与双向核对（10-20）](review/2026-10-20-main-reconciliation.md)：本机分支/副本盘点、252 条历史提交与 2398 个文档路径索引、代码与文档裁决、Windows HTTPS 实例绑定、跨端回归与独立审查。历史设备安装、完整产品验收、记忆需求门槛及多设备 SLO 分开记录。

[全局前端录音规范](brand/design-translation.md#跨端录音统一规范2026-10-19)：所有录音入口默认最长 180 秒，必须展示随真实麦克风音量变化且清晰可见的动效，并明确显示计时、停录、核对、发送与失败状态。已适配终端与真机验收分别记录。

[记忆检索与演进方案（10-17）](plan/2026-10-17-memory-retrieval-and-evolution.md)及[交叉评审](review/2026-10-17-memory-retrieval-cross-review.md)：研究已定稿；[10-18 离线探针与续作](implementation/2026-10-18-memory-retrieval-continuation.md)已进入主线，需求/收益门槛仍未成立、P1 未启动；向量与 Reflection 暂缓，不覆盖现有 SLO FAIL。

[记忆检索本地筛查（10-18）](implementation/2026-10-18-memory-retrieval.md)、[历史样本](implementation/2026-10-18-memory-retrieval-history.md)、[来源对应](implementation/2026-10-18-memory-retrieval-correspondence.md)、[双预算/资源](implementation/2026-10-18-memory-retrieval-local-labels.md)及[oMLX实测](implementation/2026-10-18-memory-retrieval-omlx.md)：已核8个原始任务及版本，完成本地Qwen3.5-9B两遍标注与共享身份2000 token／16KiB公平编译。前轮[36组诊断](implementation/2026-10-18-memory-retrieval-label-repair.md)及最新[19组历史补证](implementation/2026-10-18-memory-retrieval-history-completion.md)：原8查询不变，扩展104池37可判/67unknown；原19仍未判，实际完整预算历史直接支持缺口0，真实语料资源也有FAIL，P1未启动；最终gate为2593通过/59跳过。SLO既有FAIL保留，私人材料本地加密。[最新独立审查](review/2026-10-18-memory-retrieval-history-completion-review.md)仅覆盖离线方法，不代表产品验收。

[19组再现性与资源修复（10-18续）](implementation/2026-10-18-memory-retrieval-stability-performance.md)：固定payload20/20原样复现，失败分类校准未应用；原19仍unknown。8份真实语料warm资源守门通过，冷构建及旧峰值单列；专项31通过，全仓2601通过/59跳过/1失败仍未关闭。真实完整预算直接支持缺口仍0，P1未启动。[独立复评](review/2026-10-18-memory-retrieval-stability-performance-review.md)只覆盖当前离线修复，旧FAIL保留。

[记忆检索门禁续作（10-18）](implementation/2026-10-18-memory-retrieval-continuation.md)：已用真实TLS反例定位旧Host测试ACK竞态，在原30秒内等待完成与回执确认；不改生产协议。冻结来源结论不变时，仅修审计仍只覆盖1个直接支持任务/家族，不能满足P1需求收益门槛。本轮gate为2603通过/59跳过，旧失败保留；[独立复评](review/2026-10-18-memory-retrieval-continuation-review.md)无阻塞，P1仍未启动。

当前未提交候选（2026-10-19续作，main a486527a）：排队心跳与撤销的竞态已修复，新本地DMG完成32项隔离安装验证；14项本地required通过。最新同候选四拓扑仍全部FAIL：两非浏览器各11000任务/220000 ACK、控制错误0但SLO失败；两浏览器分别在7000/4000任务后缺终局覆盖，后续窗口NOT_RUN。两项仅局部改善的性能试验均撤回，PG kernel恢复原字节；SLO主导根因未闭合，未完成本次本地目标。见[当前执行记录](review/2026-10-12-multi-device-cloud-execution.md#local-continuation-20261019)、[使用指南](multi-device-cloud-usage.md)、[运维与恢复](multi-device-cloud-operations.md)。无提交、推送、部署、日用实例修改或真实付费资源。

本地整合与磁盘清理后的[一个续作 Prompt](plan/2026-10-13-multi-device-cloud-CONTINUE.md)及[最新清理/整合事实](review/2026-10-13-local-consolidation/README.md)。

当前关联项目：[Anyvia 与 Anyvia Assistant](project-relationship.md)；[Windows 双仓测试 prompt](windows-two-repositories-test-prompt.md)。

> 2026-09-16 显示名由 Octoooo 改为 Anyvia。CLI、环境变量、协议头、bundle id 与目录名未改；历史文档中的 Octoooo 指同一项目。

现行实现与运维从本页进入。带日期的评审、交接和原始输入保留其历史语义，不把旧状态当成当前状态，也不把方案当成已实现功能。

本周双向核对与最新修复见 [10-02 核对记录](review/2026-10-02-week-reconciliation.md)及[逐路径清单](review/2026-10-02-week-reconciliation-ledger.md)。当前主线状态见 [09-29 模块化底座执行记录](review/2026-09-29-modular-foundation-execution.md)；[09-27 整合与双向审计](review/2026-09-27-main-reconciliation.md)及[逐项清单](review/2026-09-27-main-reconciliation-ledger.md)为历史记录。开发与贡献从 [合同二开与本地检查](architecture-development.md)、[CONTRIBUTING](../CONTRIBUTING.md)、[合同包](../protocol/README.md)进入；菜单栏 App 首次引导、离线 npm 安装、仓外运行与回滚见[发行说明](architecture-delivery.md)。Mac 公证制品和验收边界见同页；Windows 源码已合入 main（`pnpm build:windows` / CI `windows-desktop.yml`），宿主验证结果见 [2026-09-27 Windows 验证记录](2026-09-27-windows-validation.md)，Windows 设备执行入口见[Windows 打包 Prompt](2026-09-27-windows-desktop-build-prompt.md)。

09-22 架构的[首轮实施](review/2026-09-22-architecture-p0-p1-execution.md)、[P2](review/2026-09-22-architecture-p2-execution.md)、[连续实施复核](review/2026-09-22-architecture-continuation-review.md)和[验收复核](review/2026-09-22-architecture-acceptance-review.md)是历史过程记录；其中“当前候选/下一步整合”不再代表主线尚未合并。后续物理设备、签名和真实服务验收仍遵循[环境清单](review/2026-09-22-architecture-environment-handoff.md)。本次源码整合及模拟器检查不关闭这些平台正式发布前的验收项。

| 入口 | 用途 |
|---|---|
| [多设备 Agent 调度与云端完整架构定稿（10-11）](plan/2026-10-11-multi-device-agent-cloud-architecture.md) · [完整实施Prompt](plan/2026-10-12-multi-device-agent-cloud-IMPL-PROMPT.md) · [双subagent交叉评审](review/2026-10-12-multi-device-cloud-cross-review.md) | 一个完整目标：Agent Host、自动调度、多租户、远程审批、可靠投递、托管执行、灾备与验收；Pro双轮复核及两名fresh subagent交叉评审完成；完整I0–I8交接、A01–A31验收与恢复边界已落盘；候选已整合到本地 main，最新完整性能仍 FAIL，当前事实见[执行记录](review/2026-10-12-multi-device-cloud-execution.md) |
| [模块化与开源工程底座最终方案（09-29）](plan/2026-09-29-modular-open-source-foundation.md) · [完整实施Prompt](plan/2026-09-29-modular-open-source-foundation-IMPL-PROMPT.md) · [交叉审查](review/2026-09-29-modular-foundation-cross-review.md) | 当前源码与旧P0–P8核查；5个workspace单元与AF00–AF08全程路线。三次Pro研究后，经1个subagent交叉审查并由宿主修订；新会话按Prompt连续实施，不逐阶段确认。授权范围内本地候选已实施；补充Linux arm64全量门禁和macOS x64/Rosetta交付、双架构DMG31项走查；实际阶段/证据/外部缺口统一见[AF执行记录](review/2026-09-29-modular-foundation-execution.md)，整体未完成 |
| [B1 可靠纯通知合同](../protocol/docs/contracts/source-delivery/README.md) | 来源隔离、事务幂等、受理查询与 pending 恢复；默认关闭、已并入 main（2026-10-01）、未部署；提供方本地 required 检查已通过，消费方自身准入与真实启用未执行；最新证据见 artifacts/b1-provider/2026-10-01/required-quota |
| [模块化底座 ADR](adr/0001-modular-foundation.md) · [未发布变更](../CHANGELOG.md) · [平台目录](platform-catalogue.json) | 实际技术裁决、兼容/回退、构建与真实设备/签名边界；许可和支持承诺未自动生效 |
| [HTTP/WS/CLI/IM 入口清单](api-entrypoints.json) | 当前入口、actor、领域写表上界与副作用；运行时权限仍由实现与负例门禁约束，写表为声明的上界，不等于每个授权分支都已执行 |
| [OpenAPI](../protocol/docs/api/openapi.json) / [AsyncAPI](../protocol/docs/api/asyncapi.json) / [合同索引](../protocol/docs/api/contract-index.json) | 从运行时路由与入口清单生成；未绑定响应 schema 的操作仍明确保留 wire 覆盖缺口 |
| [多端待确认与交互方案（09-23 定稿）](plan/2026-09-23-native-first-agent-attention.md) · [根因与最小接入增补（09-24）](plan/2026-09-24-agent-attention-root-cause-and-config.md) | 原机优先的观察/答复分离、三档设置；已融合 Fable 增补并修正根因强度。A0/A1 首批本地候选与自检已完成，见 canonical §11/§12（13 来源 HITL 覆盖与缺口）；未启用全局 hook、未部署，真实原生交互和各端后台展示待验；2026-10-01 会话活动时间候选见该方案 §13 |
| [Usage AI 消耗接入方案（09-23）](plan/2026-09-23-yousage-borrowing-assessment.md) | YoUsage/开源借鉴裁决、token与参考成本独立域、授权/UI/阶段验收；首批CodexBar + Web已实现、独立复核/完整本地门禁通过；默认关闭未部署 |
| [Usage AI 消耗启用说明](profiles/usage-consumption.md) / [首批验收](review/2026-09-23-consumption-implementation-result.md) / [多端导航验收](review/2026-09-23-consumption-navigation-result.md) / [设备概览验收](review/2026-09-23-consumption-ambient-result.md) | 固定读取器、明确日志根、OWNER授权、故障回滚及验证边界 |
| [实时语音运行时接入方案（09-23）](plan/2026-09-23-voice-runtime-borrowing-assessment.md) | Qwen 等六项目源码/文档研究、双 Pro 报告融合、复用现有 AgentInput/PresentationService；已推进内部会话边界候选，尚未装配实时 Provider/UI、未部署 |
| [多 Agent、多设备架构终稿（09-22）](review/2026-09-22-architecture-consolidated-final.md) · [首轮实施交接](review/2026-09-22-architecture-consolidated-final-IMPL-PROMPT.md) | 两份外部方案与 Fable 建议源码裁决；扩展边界、全平台归属、问题回报、验收/回滚及首轮实施交接；替代同日旧提案；架构候选已于 09-27 合并 main，现行验证见主线整合记录 |
| [IM 入口融合终稿](review/2026-09-22-im-entry-consolidated-final-Astra.md) / [C0 结果](review/2026-09-22-im-entry-C0-result-Astra.md) / [C0 复核](review/2026-09-22-im-entry-C0-review-Astra.md) / [首版连续实施 Prompt](review/2026-09-22-im-entry-C1-C3-IMPL-PROMPT-Astra.md) | 本主题唯一方案入口；C0 已复核；C1–C3 受限候选已完成[复核与四项修复](review/2026-09-22-im-entry-C1-C3-review-Astra.md)，最新见[收尾复核](review/2026-09-22-im-entry-C1-C3-closure-review-Astra.md)与[真实验收 Prompt / 信息表](review/2026-09-22-im-entry-REAL-ACCEPTANCE-PROMPT-Astra.md)，本轮见[连续收尾结果](review/2026-09-22-im-entry-C1-C3-closure-Astra.md)，原交接为[连续收尾 Prompt](review/2026-09-22-im-entry-C1-C3-CLOSURE-PROMPT-Astra.md)；完整 C3 续问/steer 仍关闭。见[运行合同与手册](profiles/feishu-private-channel.md)及[实施结果](review/2026-09-22-im-entry-C1-C3-result-Astra.md)；[正式应用及部分真实私聊验收](review/2026-09-22-im-entry-real-platform-result-Astra.md)已完成；[stdio 受控实例及协议修复](review/2026-09-23-im-entry-owned-runtime-result-Astra.md)已实现，07:39 最新 gate 1359/48；模型累计 5/8，真实飞书新会话原消息结果闭环、一次性额度拒绝、重启查询与撤权通过；补关 Goals/多代理等默认能力，完整 C3 仍关闭，手机完成显示已由本人确认；合成查询/中文分页/分项撤权已真实补验，未部署常驻 Gateway |
| [主线整合与双向核对（09-27）](review/2026-09-27-main-reconciliation.md) | 当前核对范围、缺陷裁决、门禁、review 和发布状态 |
| [r8 验收记录（09-20）](review/2026-09-20-r8-acceptance.md) | 历史记录。当时的三类金额单位没有进入现行合同；现行用量是 `used_percent` 与 `token_count`。该轮 Harmony 运行时、弱端和专用屏边界未关闭 |
| [资料包对照（09-12）](review/2026-09-12-knowledge-pack-reconciliation.md) · [r6 后复核（09-15）](review/2026-09-15-knowledge-pack-followup.md) | ChatGPT 资料包 24 环节与 Demo 的逐项裁决；09-15 记录 r6 之后仍成立的缺口、本次实施与未采纳项 |
| [决策与时间线](05-open-questions-and-next.md) | 已定方向及后续修订，以最新日期为准 |
| [运行手册](08-runbook.md) | 本机启动、配对、授权、备份与恢复 |
| [可选管理面补齐](plan/2026-09-20-optional-management-console.md) | 设备与 AI 接入清单、暂停/恢复、权限编辑及本轮验收范围；本地候选，未部署 |
| [全端 TTS 与用户自制形象融合终稿（09-23）](review/2026-09-23-tts-avatar-consolidated-final.md) · [实施结果](review/2026-09-23-tts-avatar-implementation-result.md) · [一次性实施 Prompt](review/2026-09-23-tts-avatar-IMPL-PROMPT.md) | 唯一现行方案；第十七轮已复核 Tab5 性能候选，补验断线恢复与录音/BGM 切换，修复低栈余量，C6 RPC 版本确认为 1.4.1。最终固件、历史长稳与未闭合边界见[现行评审](review/2026-09-23-tts-avatar-code-review.md)。前端适配另行处理；历史整体仍 NOT_ACCEPTED；源码已由 `4f62fc5` 收入 main，真机/长稳验收缺口保留 |
| [GM800 Linux 智慧屏方案](plan/2026-09-21-gm800-linux-display-plan.md) | 已定稿：独立弱屏 + Qt LinuxFB。2026-09-21 真机 LinuxFB 出图、网关可达；能力门未整体通过 |
| [核心协议](contracts/README.md) | 1.0/1.1 兼容和语音/用量边界 |
| [语音项目与任务会话方案＋实施 Prompt](plan/2026-09-21-voice-project-conversations.md) | 独立检查、双参考对照、项目新会话/原会话续问、queue/steer；本地候选，隔离原生与 iOS 模拟器已验，未部署 |
| [语音输入 UI 多端对齐方案（09-24）](plan/2026-09-24-voice-ui-surface-alignment.md) | anyvia-voice-pad-demo 为基线的分阶段对齐：iPad 主目标，Android 智慧屏/GM800 对齐，Android 伴随端、HarmonyOS 新增语音，Tab5/Passport 扩展项目模式；已由 `4f62fc5` 实施，`198604d` 补充走查修复；各端未闭合验收见方案和主线整合记录 |
| [设备语音助手契约](contracts/voice-assistant.md) | 能力协商、audio 上传与终态、助手查询、确认执行、迟到与隐私 |
| [语音助手设备接入](profiles/voice-assistant-onboarding.md) | 新设备适配接口、参考实现、诊断与分层验收清单 |
| [r6 增量协议](contracts/1.2.0/README.md) | 1.2 资源、对象授权、快照和增量 |
| [多端边界](profiles/r6-surfaces.md) | 各项目客户端、TLS、推送与 C2 未验事项 |
| [固件](../firmware/README.md) | Tab5 与 Passport 独立构建及历史真机记录 |
| [个人多端方案](plan/2026-09-09-personal-multi-surface-integration-plan.md) | r6 产品方向与范围；源码状态以当前核对为准 |
| [r7 真实闭环方案](plan/2026-09-15-real-loop-r7-plan.md) · [交接 prompt](plan/2026-09-15-real-loop-r7-plan-IMPL-PROMPT.md) · [执行记录](review/2026-09-15-r7-execution.md) | 从软件全绿到真实来源/设备/通知/恢复/七天日用；D1–D11 完成定义与 2026-09-15 逐项状态、仍待完成项 |
| [Siri / 快捷指令接入方案](plan/2026-09-16-siri-shortcuts-plan.md) · [交接 prompt](plan/2026-09-16-siri-shortcuts-plan-IMPL-PROMPT.md) · [执行记录](review/2026-09-16-siri-execution.md) | 已实施：设备入口 HTTP 文本助手、iOS App Shortcuts 与中文别名；P2 已在 iPhone Air 上跑通语音查询 |
| [助手用量查询](plan/2026-09-16-assistant-usage-plan.md) · [执行记录](review/2026-09-16-assistant-usage-execution.md) | 文本助手增加只读 `usage.overview`；现网已重启，iPhone Air 已装 1.0.3，HTTP 用量查询已验。2026-09-20 起 CodexBar `devin`、`grok`（Grok Build）与 `zai`（GLM）进入用量投影。2026-09-21 起网关扫描官方 Kimi Code / ZCode 及 DSH、CodeBuddy、OpenCode、Qwen、Qoder 等本机会话；Kimi / GLM 只投影订阅百分比，无订阅的 agent 投影 24h/7d token，同一 agent 内多 Provider 分账户展示 |
| [P240 可行性](P240_FEASIBILITY.md) | 音频、按键实测与尚不支持的功能 |

`00-inputs/` 是参考输入；`review/` 是带日期的历史证据与新审查；`device-surface-kit/` 和 `image2code/` 是合成设计材料。设计图不能证明原生实现、物理设备或真实来源完成。旧报告中的控制面绝对路径和 ignored artifact 只在当时本机有效，源码仓库不公开私有证据或凭据。历史架构剩余验收与整合准备：见 [连续实施记录追加段](review/2026-09-22-architecture-continuation-execution.md#剩余验收与整合准备2026-09-22-追加)，历史整合候选在 `artifacts/architecture-acceptance-integration/`；代码验收基线在 `artifacts/architecture-acceptance-review/`，包含当时后续文档与 Harmony 顺序补验的历史完整候选在 `artifacts/architecture-simulator-continuation/`。

最近一次一周源码整合、双向追踪、修复与验证见[10月4日核对报告](review/2026-10-04-week-reconciliation.md)。历史方案/设备/发布状态保持其各自证据边界。

多设备专项的当前操作入口见[多设备使用指南](multi-device-cloud-usage.md)与[运维/恢复指南](multi-device-cloud-operations.md)，结果以[唯一实施记录](review/2026-10-12-multi-device-cloud-execution.md)和仓外证据为准；全范围未完成。

2026-10-14 续作：公共完整门禁和适用本地平台检查已通过；基础及实际同步备库 full SLO 已通过；100 浏览器参与的两组完整 SLO 仍 FAIL，详见[当前实施记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-14-当前-main-本地续作公共门禁通过完整组合性能仍-fail)。

2026-10-14 追加三轮与远程 main 整合：保留刷新修复，性能实验回退；合并候选完整公共门禁、包消费与本地发行候选通过，完整浏览器 SLO 仍 FAIL。Git整合、推送和未验条件见[唯一实施记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-14-追加三轮与授权-git-整合)。

2026-10-15 历史复验：四对同库控制区分同步提交与准入，固定图只读原路径减为一次 SQL 往返。该轮普通／同步 SLO 通过及组合缺覆盖均为当时事实；当前结果已由文首 10-16 复验更新，原证据仍见[同一执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-15-同步提交与准入分离对照及只读往返修复)。

2026-10-16 历史轮次（E3）：三项局部性能试验经完整负载反证后撤回；保留等待分项诊断、同 PG 时钟测试参照及撤权观测收尾修正。当前四组均 11000 tasks／220000 ACK，两浏览器各 11000 原生 Paint，组合故障／重连／撤权／同步全表收敛已覆盖，但仅同步组本地 SLO 通过，普通主库故障及两浏览器仍 FAIL。完整公共 gate、94 Node／47 PG 等本地检查通过；Actions 预算及真实外部验收独立记录。详细逐窗口结果见[最新执行记录](review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-浏览器等待分解与完整负载复验)。本轮没有提交、推送、部署或修改日用服务。

### 2026-10-19 等待链续作

原请求等待链新增独立单位/组/PID、实际准入、socket/解析、scheduler/Hub时序。保留调度租约有界批次和Hub按租户串行合并两项局部修复；当前同候选四拓扑仍FAIL，不能宣称SLO主导根因已经闭合。14项必需本地门和新桌面隔离32项通过。原始本轮报告是原机证据：`/Users/LOCAL_USER/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/slo-chain-20261019T034439Z-743d46/REPORT.md`，按本机恢复映射解析；公开导航不把个人机器路径当可移植链接。

最新本地容量／等待链、三项性能候选撤回及桌面固定摘要构建结论，见 [多设备执行记录](review/2026-10-12-multi-device-cloud-execution.md) 的“2026-10-19 整链容量预算与逐请求等待链”。四拓扑 SLO 仍未通过。
