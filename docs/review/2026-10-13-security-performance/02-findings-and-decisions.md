# 合并发现、交叉裁决与当前价值

日期：2026-10-13。候选：HEAD `578de7478fb8336ff016e688c6efff92e18f1372` + 审计开始时当前工作区。主审完成结构梳理、关键源码回查、5份初审与5份 fresh 复核融合。原稿保留，不用修改原稿掩盖收窄或差异。

本轮共17个原始编号；W-03/M-04归为同类快照算法在不同端的实现。3项 P1（其中 M-01 是可用性缺陷，D-01 有明确本地攻击前提）、13项 P2、1项 P3。**这不是17个安全漏洞**：包含安全边界、隐私、可用性、性能与构建完整性。M-05/M-06留条件批次；其余按启用范围与实施依赖分批推进。没有证实无前提远程 Owner 接管，也没有给全产品安全/性能出具通过结论。

## 最值得先处理的部分

1. **B-01 配对挑战拥有权**：Owner批准正确六位码后，复制同一公开tuple的第二个匿名连接仍能收到同一个设备token。独立复核已通过实际WS消息处理与合法HTTP批准参数确认分发缺口，需尽早修。
2. **D-01 Windows失效实例信任**：网关意外退出/外部实例退出后，旧面板不撤销凭据；本地进程若接管原端口可接收后续请求。先修生命周期，再证明通道绑定；只加周期Probe不能声称消除竞争窗口。
3. **M-01 Android草稿恢复**：媒体index/outbox目录不在构造器白名单，open在展示旧文字前就失败。修改面小、直接阻断正常功能；应优先修，但必须保留目录和加密保护。
4. **M-02 Harmony录音取消**：异步create/start没有取消代次，离页后仍可迟到启动；普通手势还存在录音开始前松手未取消的问题。已有实际ETS转译mock的双重验证，原生效果待补验。
5. **A-01、W-01、W-02**：分别约束Office预览输出、让请求可结束、让唯一尾随更新自动收敛，适合与上述平台验证并行。

B-03/B-02/A-02、D-02、W-03/M-04是有源码或计数证据的日用性能改进，不需要先进行框架重写。D-03是下次Windows分发前的构建完整性门槛；M-03是Harmony相关能力启用/日用前的状态与轮询门槛。

## 最终裁决清单

`confirmed` 表示这条机制被另一位reviewer独立确认，不代表真实平台/网络/制品验收全部完成。`narrowed` 表示保留问题，但必须使用下列收窄后的前提和影响。

| ID | 类型/等级 | 最终裁决 | 实际问题与前提 | 现在怎么做 |
| --- | --- | --- | --- | --- |
| D-01 | 本地身份边界 / P1 | narrowed | 已打开Windows面板 + 网关意外或外部退出 + 本地替代listener；正常手动Stop已关闭面板 | 优先处理；验证攻击者能绑定却不能读私有home的新增权限边界 |
| D-02 | 性能 / P2 | confirmed | 每次偏好输入独立启动installer持久化，无合并；含runtime ledger时额外hash | 低成本合并保存；不声称每次都启动网关或所有React切页被阻塞 |
| D-03 | 构建完整性 / P2 | confirmed | 固定staging覆盖复制，旧WebView2存在则跳过，Inno递归收纳 | 下次Windows分发前改干净staging与制品清单；当前实际污染包未查到/未构建 |
| B-01 | 配对凭据边界 / P1 | confirmed | 可连WS、匹配待批准tuple、Owner批准窗口内，多socket共享token | 后端先统一挑战拥有权/恢复与旧端兼容 |
| B-02 | 同步容量/CPU / P2 | confirmed | 已授权空delta反复全投影、复制visible集合，活游标七天保留 | 有界游标/共享状态/续期/索引，保留重放与授权reset |
| B-03 | 事件热路径 / P2 | confirmed | 完整JSONL也每事件同步全量读取，再查event_id缓存 | 正常末字节检查、异常分块回扫，保留恢复与文件身份 |
| A-01 | 不可信文档资源预算 / P2 | confirmed | Owner主动预览XLSX；重复共享串先展开后在client拒绝 | worker展开前累计预算；不是XSS/代码执行 |
| A-02 | 在线备份响应性 / P2 | confirmed | 已配置备份，大包同步hash/verify/restore占用网关事件循环 | 归后端唯一实施；异步分块或受控维护进程 |
| W-01 | 请求生命周期 / P2 | confirmed | 普通JSON头/body长时间不返回，WS仍健康，SDK无默认deadline/传输取消 | 合并期限与代次abort；超时写操作保留原ID/未知结果 |
| W-02 | 跨屏同步正确性 / P2 | confirmed | 同步中的唯一更新被合并，旧snapshot/delta结束后无尾随刷新 | 有界dirty/rerun；不能以持续轮询或下一事件掩盖 |
| W-03 | 快照算法 / P2 | confirmed | TS客户端每页重建已有key Set；长可见历史才明显 | 与M-04合并设计，各自增量Set；后端分页关联优化单独归属 |
| M-01 | 可用性附带项 / P1 | confirmed | Android open/restore和mediaStores调用必遇目录冲突；纯文字独立edit/send不必失败 | 优先修真实工厂/白名单一致性；无自动损坏证据 |
| M-02 | 隐私/录音生命周期 / P2 | narrowed | 已有麦克风权限、异步启动窗口、OS允许完成；底层cancel或离页后迟到start | 启动代次+失败释放+捕获层预算；未证实后台无限录音或外传 |
| M-03 | 状态隔离/后台资源 / P2 | narrowed | Harmony曾使用项目对话；旧UI残留，后台timer在JS继续调度时可新发poll | 清远端投影、停timer、响应epoch；现有stop已销毁登记请求，不是服务端越权 |
| M-04 | 快照算法 / P2 | confirmed | Swift/Kotlin/ArkTS每页重建已有Set，同W-03 | 各端增量Set，共享行为向量，平台性能分别验 |
| M-05 | 成果预览资源 / P2条件 | narrowed | Owner明确共享16MiB内远端成果；Apple无显式像素预算，body构造图片/PDF | 先原生量测/有界缩略预览；UIImage构造不等于立即完整解码，未证实OOM |
| M-06 | 可用性附带项 / P3条件 | narrowed/降级 | Android把同步429当身份失效；默认Gateway同步无已证实429路径 | 代理/自定义入口确有429时做；不列默认部署紧急缺陷 |

## 核心源码坐标

坐标以本轮工作区为准；实施前重新核行号及上下文。更多支撑/反证见原稿与交叉报告。

| ID | 关键坐标 |
| --- | --- |
| D-01 | `surfaces/desktop/windows/Anyvia/GatewayHost.cs:199`；`OwnerPanel.cs:57`、`:72`、`:129`；`Program.cs:61`；`apps/web/src/owner/client.ts:25` |
| D-02 | `apps/web/src/shared/shell.tsx:21`；`surfaces/desktop/windows/Anyvia/OwnerPanel.cs:98`、`:122`；`GatewayHost.cs:82` |
| D-03 | `scripts/build-windows.ts:7`；`scripts/build-windows.ps1:15`；`surfaces/desktop/windows/installer.iss:28` |
| B-01 | `apps/gateway/src/gateway/protocol-adapter.ts:734`、`:750`、`:841`、`:852`；`gateway/identity-http.ts:30`、`:51` |
| B-02 | `apps/gateway/src/modules/sync/application/service.ts:41`、`:114`、`:129`；`apps/gateway/src/adapters/sqlite/sync.ts:49`、`:57` |
| B-03 | `apps/gateway/src/events.ts:113`、`:140`；`apps/gateway/src/private-fs.ts:1015` |
| A-01 | `apps/web/src/owner/personal-artifacts-document.ts:42`、`:43`；`personal-artifacts-document-client.ts:7`；`personal-artifacts-document.worker.ts:2` |
| A-02 | `apps/gateway/src/backup-cloud/service.ts:52`、`:62`、`:66`；`envelope.ts:17`、`:43`；`apps/gateway/src/private-fs.ts:1030` |
| W-01/W-02 | `packages/client/src/client.ts:44`、`:62`、`:70`、`:195`、`:214`、`:223`；`session.ts:145`；`apps/web/src/device/device.tsx:55` |
| W-03/M-04 | `packages/client/src/cache.ts:31`；`surfaces/mobile/apple/Sources/OctoCore/SyncCache.swift:103`；Android `core/src/main/java/org/octoooo/r6/SyncCache.kt:40`；Harmony `entry/src/main/ets/model/SyncCache.ets:71` |
| M-01 | `surfaces/mobile/android/core/src/main/java/org/octoooo/r6/EncryptedInputDraftStore.kt:31`；`PersonalNativeInputController.kt:34`、`:49`、`:51`、`:53` |
| M-02/M-03 | `surfaces/mobile/harmonyos/entry/src/main/ets/model/VoiceCapture.ets:14`、`:34`、`:40`；`pages/Index.ets:172`、`:179`、`:213`、`:1034`、`:1079`、`:1148`；`model/SurfaceClient.ets:116`、`:238` |
| M-05 | `surfaces/mobile/apple/App/PersonalArtifactsPane.swift:23`、`:24`、`:26`；`Sources/OctoCore/PersonalArtifactClient.swift:8`；`apps/gateway/src/adapters/sqlite/personal-device-artifacts.ts:23` |
| M-06 | `surfaces/mobile/android/core/src/main/java/org/octoooo/r6/SurfaceClient.kt:259`、`:363`、`:365` |

## 本轮实际验证到什么程度

| 问题 | 独立证据 | 明确不能推断 |
| --- | --- | --- |
| B-01 | 实际acceptSocket/message和identityHttp分发夹具，合法`web-surface`批准后普通与设备入口标记的两个peer收到同token；owner检查确有执行 | administration为合成stub；无真实TLS/网络或完整持久批准实验 |
| B-02 | 真实SQL仓储 + Node内存SQLite：100次空delta保留101游标，visible载荷4,848,101字节；prune计划SCAN | 非生产better-sqlite3驱动基准；不是实际磁盘/WAL占用 |
| B-03 | 原events实现配内存文件适配：64KiB/1MiB完整日志，热缓存和重复event均整读 | 非实盘延迟、非OOM或丢数据复现 |
| A-01 | 独立ZIP与真实worker/client逻辑：45,626字节输入先生产8,521,156字符，再由client拒绝 | Worker为内存shim，未测真实浏览器峰值；text.length单位为UTF-16 code unit |
| A-02 | 精确hash函数 + 内存同步I/O替身：整轮读取期间timer不能运行，源码确认在线同线程 | 人工延迟耗时不是真实磁盘耗时；没有云操作 |
| W-01/W-02 | 实际SDK头/body挂起无signal；实际DeviceSession事件夹具两回调只有一次HTTP请求 | 无真实浏览器、代理或网关并发端到端验证 |
| W-03/M-04 | TS增量分页真实getter计数、Harmony实际ETS转译合成；10k对象50/page重复扫描995,000个旧key | Swift/Kotlin与真机耗电/掉帧未测；原稿Node毫秒不外推 |
| M-01 | 两位独立阅读实际factory/require/open语义，精确目录差集 | 没有Android Keystore/controller运行验收 |
| M-02 | 两次独立实际ETS转译mock：cancel后延迟create仍start，未release，清理后释放 | 没有真实录音、权限弹窗或后台OS实验 |
| D-01/02/03、M-03/05/06 | 独立源码调用链与已有防护反证 | 未称Windows安装包污染、端口攻击实测、iOS OOM、默认429故障 |

主审回查了上述共享入口与关键根因；最终对盘点的2,400个文件重新SHA-256核对，未发现内容变化或缺失。本轮新增的是本目录文档和清单，未修业务实现。未运行全量gate、原生打包、平台签名/安装或线上负载测试。

## 重要差异与否定的扩大表述

- **配对夹具纠正**：后端初稿底层广播样例用`target:tab5`，实际HTTP合同不接受。复核用合法`web-surface`仍复现。采用复核证据，保留初稿；不把非法样例说成端到端成功。
- **Windows停止边界**：正常停止/退出先关面板；只有意外/外部退出的悬留面板落入D-01。8秒轮询依赖已装载connections等页面；不是所有面板都会自动发送。
- **Windows偏好成本**：每次启动的是installer工具并加载相关代码，不是启动真实网关服务。runtime全量hash有ledger前提，保存队列阻碍真实文档导航而非必然阻碍React内页切换。
- **Harmony停止边界**：SurfaceClient.stop已取消登记HTTP；M-03保留的是旧UI和timer之后新建请求。清配对后凭据为空，新请求本地失败。对话中有用户输入，不能把全部文字统称远端机密。
- **Android文字范围**：open/恢复被媒体工厂阻断，不等于独立编辑、共享文字保存和无媒体发送均失败，也未证实自动损坏旧稿。
- **图片与限流**：UIImage构造不保证立即完整解码，缺像素预算不等于已发生OOM；其他网关路由返回429不能证明sync路由返回429。M-06降P3。
- **XSS/匿名Owner越权**：没有发现满足本轮证据标准的路径；Owner内存凭据、API allowlist、服务端总入口授权、React被动渲染、MCP PKCE/精确绑定、草稿AEAD与失效栅栏等均是有效反证。不能为了五端各凑一条安全漏洞而忽略它们。

## 暂不扩大为实施任务

后台业务页面全体重写、替换SQLite/Node/React、全局缓存重构、HTTP弱屏一律禁用、任意依赖升级/CVE修复、所有采样器异步化，均无本轮足够证据或不属于最小修复。session-scan遍历、匿名配对资源速率、更多snapshot授权优化等保留为定向量测候选；不把未深读模块或无动态证据的怀疑塞入“必须马上修”的清单。

历史真机/门禁记录、目录存在、声明支持平台不代表当前验收。GT3/固件/第三方依赖/原生provider全栈等没有全量深入审计；具体覆盖见[项目地图](01-project-map.md)与各原稿。当前成果是有边界的五端审计和可执行方案，不是逐文件穷尽或发布认证。

## 十个subagent及原始材料

| 端 | 初审agent / 原稿 | fresh交叉agent / 裁决 |
| --- | --- | --- |
| 桌面 | `audit_desktop` · [原稿](raw/desktop-audit.md) | `cross_desktop` · [复核](raw/desktop-cross-review.md) |
| 后端 | `audit_backend` · [原稿](raw/backend-audit.md) | `cross_backend` · [复核](raw/backend-cross-review.md) |
| 管理后台 | `audit_admin` · [原稿](raw/admin-audit.md) | `cross_admin` · [复核](raw/admin-cross-review.md) |
| Web | `audit_web` · [原稿](raw/web-audit.md) | `cross_web` · [复核](raw/web-cross-review.md) |
| 移动 | `audit_mobile` · [原稿](raw/mobile-audit.md) | `cross_mobile` · [复核](raw/mobile-cross-review.md) |

五个reviewer均fresh、未继承初审作者聊天历史，只得到范围/命题/原稿入口，重新检查实际源码和反证。局部支持与冲突按证据采纳，未按发现数量投票。实施分组、验收和对应prompt见[实施与验收](03-execution-and-validation.md)。
