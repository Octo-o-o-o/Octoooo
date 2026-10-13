# r6 完整软件候选与最终验收入口

本文件正文保留 r6 跨仓候选形成过程。后续整合和独立修复复核已经完成，GT3 按用户裁决暂缓，见 [重复整合记录](2026-09-13-r6-duplicate-consolidation.md)。2026-09-13 核心软件已并入 main 工作树；本次发布状态与新门禁见 [主线核对](2026-09-13-main-reconciliation.md)。历史“第三轮待结论”和旧 GT3 PARTIAL 不覆盖后续裁决；C2 真实来源、签名、实体设备与七天验收仍未完成。


## 范围和保全

五个隔离候选均在 `/Users/wangyixiao/WorkSpace/`：`Octoooo-r6-20260912-01a095b3`、`AI_Monitor-r6-20260912-01a095b3`、`Aindle-r6-20260912-01a095b3`、`q10-lab-r6-20260912-01a095b3`、`round-agent-monitor-r6-20260912-01a095b3`。原仓、在途 CORE、原 Aindle 服务、hook/历史和设备配置保留。未 commit/push/deploy/flash，未安装到物理设备。AI_Monitor 原本非 Git，使用完整源码 SHA256 清单；其余固定 HEAD + git-diff-v1。固定对象与制品清单位于 `artifacts/r6/final-review/`，不要把 artifact/构建缓存误算源码。

## 实现与对应证据

| 范围 | 实现/结果 | 证据入口 |
|---|---|---|
| S0 / CORE 合并 | 保全 tracked/untracked，三方裁决 CORE 修复；冻结旧 1.0/1.1 | `artifacts/r6/s0/`、C1 各轮 RED/GREEN 原件 |
| S1 授权/来源/用量/同步 | 对象级 grant、parent 受限身份、最小嵌套投影、两类只读来源 adapter、按账号窗口来源优先级去重、一致分页/增量/撤销 | `docs/contracts/1.2.0/README.md`、`src/authorization.ts`、`source-observations.ts`、`usage-facts.ts`、`sync.ts` |
| S2 Demo | 15 形态、225 截图与真实浏览器交互；不是 native 或真实设备证据 | `artifacts/r6/surface-lab/results.json`，17 图对照入口见 final-review/visual-map.json |
| Core 软件 | lint/typecheck、1075 默认测试、54 合同、三引擎132浏览器、e2e、build 及 Demo 遍历均 exit 0 | `artifacts/r6/software-20260912T201220Z/results.json` |
| Apple | iPhone/iPad 原生 SwiftUI，共用数据层，独立凭据；分页、read/dismiss、撤销、旋转、大字、未知/过期、用量返回 | AI 候选 `artifacts/r6/verify-apple-20260912T212825587995Z/results.json` |
| Android | Compose 手机/Pad、Android12 大字体和 BOOX 手动刷新；Keystore、FCM 手动开关；同组原生交互 | AI `artifacts/r6/verify-android-20260912T213610575554Z/results.json` |
| Harmony | ArkUI 手机/Pad、HUKS、PushKit、独立 GT3 child 身份/伴机桥接；原生同步/显式读态/撤销 | AI `artifacts/r6/verify-harmony-20260912T214721006008Z/results.json` |
| 三表 | Watch/Wear 原生模拟器及 GT3 伴机/协议测试命令通过；GT3 HAP 未构建 | AI `artifacts/r6/watches-final-partial.log`，报告 PARTIAL / 2，不能引用旧总 PASS |
| Aindle | 来源输入映射与只读 HTML/PNG/JSON 输出分离，独立 TLS 默认关闭；不公开旧8787 | Aindle `artifacts/r6/aindle-complete-gate.json` 与 `aindle-required.json`；Core `weak-surfaces/evidence.json` |
| Q10 | 相同受限投影、原 Term49 渲染/按键/分页、租约失效；43测试 | Q10 `artifacts/r6/q10-review-fix.json`；Core `artifacts/r6/weak-surfaces/q10-*.txt` |
| 圆屏 | 保留板级/PTT/USB；只读投影进入现有模型；固件和406主机测试等 full gate exit0 | Core `artifacts/r6/round-review-fix2.json`；`weak-surfaces/round-*.png` |
| Tab5 | 16条分页、握手、观察卡/用量、租约清空，保留音频/SD；实际 LVGL 离屏渲染、显式动作和固件构建通过 | Core `artifacts/r6/tab5-ui-final.json`、`tab5-unit-final.json`、`tab5-render/results.json` |
| 设备 TLS | 独立 HTTPS/WSS、主 HTTP 强制 loopback；owner/source/管理/reply/audio 拒绝，撤销立即失效 | `src/device-ingress.ts`、`tests/device-ingress.test.ts`；临时自签 TLS fixture，无真实入口 |
| 原生通知 | APNs/FCM/Harmony opt-in 配置，最小消息，当前授权/策略复核，持久化去重、停止清理 | `src/native-push.ts`、`tests/native-push.test.ts`；只证明签名/请求构造/状态机，不证明提供商接受与设备到达 |

Core 完整门禁后仅追加了 Tab5 LVGL 布局与窗口名称修复、离屏测试和文档；受影响四组19项固件测试与真实固件重新构建均通过，未把它们描述为第二次整套浏览器重跑。Q10 修复了既定 unittest 模块入口导入路径，直接/模块两种入口均42项通过。Android 生命周期与 Harmony 空 extraData 的原生回归曾失败，修复后的整组结果如上；旧失败日志保留。

## 最终 review 必须复核的边界

审查完整跨仓候选，重点检查 C1 后的新出口：native push、设备 TLS、Aindle `/v2/aindle/usage` 与受限输出、各平台生命周期/安全存储/迟到响应/手表身份、Tab5 分页与异步清空、Q10/圆屏过期与历史处理。保留真实 source task 与核心 read/dismiss 分工；不能把 fixture/mock 包装成真实源，也不能因模拟器通过而抹除 GT3 制品、签名、真实网络和七天缺口。独立 reviewer 只读，不运行真实来源/实体设备命令。

## 视觉与能力边界

17 张 selected 图以 `docs/image2code/20260909-2202-octoooo-first-wave/images/` 为准。对照表为每张图绑定至少一个实现截图和证据级别；225张 Demo 是全遍历截图，人工只检查代表态与实际原生/弱屏/LVGL图，不声称225张全部逐像素人工验收。原生使用系统组件及动态字体，图中任意日期/图标/计数不覆盖合同；Oasis 静态时钟、Scribe 前台网页、GT3 前台 Lite 页面不宣称系统锁屏或持续走时。

## 后续授权与外部条件

C2 草案与只读设备/签名盘点在 `artifacts/r6/c2-inventory/`；其中含用户设备标识的文件只在本机0600保存，不提交。已核到 iPhone Air 可经局域网连接，iOS27 beta build24A435；iPad 为不可用缓存条目；ADB/hdc 未发现实体目标。已有 Apple Team/证书已核，但候选 bundle 尚无对应 APNs profile；不要重问用户有没有开发者账号。需用户选择本次真实目标、签名/项目、准确入口和真实来源范围，不能猜选/复用其他应用证书用途。

2026-09-13 对四仓 GitHub main 的只读查询显示 protected:false、rules为空，见 `artifacts/r6/remote-required-checks.json`。本候选未推送，远端 CI 未运行；该查询不是发布授权。七天试用未开始，真实100通知事件/≥99%/腕上P95≤10秒均未测。

## 最终审查第一轮后的修复

第一轮完整候选独立审查为 RED，原件摘要在 `artifacts/r6/final-review/round-1/review.md`，该轮冻结对象保留。四项修复：圆屏 weak 身份贯穿正常/无效/过期/离线，broker/history 不合入；Q10 绘制与按键循环都检查租约并清除过期内容；Apple/Harmony 串行 POST/DELETE，Android UI 与后台 token service 共用串行注册且在锁内重查 opt-in，三平台拒绝迟到 enable/token 回调；Watch/Wear 冷启动与后台返回恢复凭据并先清空再同步。Apple/Android 关闭通知后的注销使用独立请求，重连时对停用状态再次注销，避免查询生命周期取消后长期残留。

新增 Q10 连续按键至80秒负例、圆屏四种模式的 broker/history 隔离、Watch/Wear 冷启动/后台返回原生测试通过。推送关闭的时序修复已编译，提供商真实到达仍未测试；第二轮必须重点复核其晚到/并发行为。修复后 Apple、Android 全组、Harmony 全组命令0，Watch/Wear 实测命令0，统一 watches仍 PARTIAL/2；最新原始命令索引见 `artifacts/r6/final-review/gate-evidence.json`。

圆屏完整门禁曾两次在不同旧 scope 点击用例失败，定位为未等待新画面序号发布；成功路径改为等待当前 frame_ok，旧帧拒绝断言保持，406项主机测试及后续完整门禁重新通过。Android12 两次 Compose 层级瞬时缺失，测试固定旋转基准并等待界面稳定后整组三形态通过；失败日志保留，不冒充首次全绿。

第二轮独立审查确认 Q10/圆屏/Watch/Wear 与 Apple/Android 原问题闭环，留下 Harmony 后台取消注销的 P2。现改为绑定原凭据的独立 push HTTP 请求，DELETE 不受 query generation/stop 清理影响，auth.ok 对停用状态补注销。`scripts/verify-harmony-push-race.mjs` 对实际 SurfaceClient.ets 转译执行（只替换系统/网络依赖）覆盖在途POST→关闭→后台、原绑定保留、迟到token拒绝、重新认证补DELETE；恢复旧guard的负对照失败，当前通过。新增检查纳入 Harmony 统一脚本，原生构建与手机/Pad全组0，见 AI候选 `artifacts/r6/harmony-review-fix2.json`。第三轮 required review 尚待结论。
