# 2026-09-22 架构连续实施记录

> 后续复核修复与最新候选见 [连续实施复核](2026-09-22-architecture-continuation-review.md)。本页保留原执行时的计数、制品与失败历史，不代表修复后的最新包。

授权范围：复用 `Octoooo-architecture-p0-p1` 整个未提交候选，当前宿主直接实施；未派发 reviewer/subagent，未 commit/push/publish/deploy，未启动真实 Agent 或操作物理设备。主仓只读。HEAD `251f7134dd29623b29090979e996958b108d069f`，分支 `codex/architecture-p0-p1`。本记录不宣称 P3–P8 全产品验收完成，也不将自检称为独立验收。

## 实际变更

| 阶段 | 本轮实施 | 交付边界 |
|---|---|---|
| A / P4 | Observation + 稳定 attention intent 同事务；Activity/event/intent 关联同事务；外层提交后 JSONL/通知；重启恢复 pending，sending 转 uncertain | SQLite 本地防重建、临时旧库迁移与故障注入。外部通知不承诺 exactly-once |
| B / P3 | 提取 Gateway composition、HTTP/WS、Origin、静态托管、设备续问用例；无 DOM TS SDK；生产 Web 实际消费任务/续问/回执/恢复；`/owner` 显式管理入口 | 仓外 gateway-only + 第二 origin Web + 实际 Node 启动脚本。默认设备流程不读 owner 凭据；同源路径不构成 XSS 安全边界 |
| C / P5 | Apple App/Watch 共用 OctoCore；SurfaceStore 改依赖 Combine；修正 iPad 事项行点击区域。Android core 由三个产品使用，Firebase 仅 companion，AudioRecord 仅 display | 不改 bundle/application ID、签名身份或权限默认值；companion 明示无录音，文字续问保留 |
| C / P6 | Linux 天气默认关闭、显式经纬度、默认 loopback；保留 Qt5/LinuxFB/ALSA 与主仓在途 UI；Tab5/Passport/GT3 原协议与 BSP 不变 | 本轮 C/C++ host 与已有合同复用；未迁移外仓圆屏或刷写 |
| D / P7/P8 | Claude hook observer、Aindle usage 注册并接生产入口；只读能力明确，ControlConnector 仍用现有中立端口；独立 SDK/connector 包、示例、贡献/运行/回滚文档、公共 CI | 第二真实 Agent 写入与 InteractionProvider 缺真实来源条件，不造空实现。跨设备正文共享未授权，保持隔离。许可/公开发布待所有者决定 |

可靠性行为改动入口：`src/attention-intents.ts`、`source-observations.ts`、`activity-service.ts`、`store.ts`、Gateway ingress。机械提取入口：`src/gateway/*`、`src/client/*` 与旧路径再导出。基线 diff 与当前全量 diff 分别保留，不能把前序 TTL/P2/review 修复误归为本轮新增。

## 证据与命令

所有本轮原始日志、真实退出码和 runner 摘要在 `artifacts/architecture-continuation/`；初始候选/主仓哈希在 `baseline.json`，初始 tracked diff 在 `baseline.patch`。失败日志未覆盖；新测试重复执行不累计为独立覆盖。GT3 Python fixture 测试生成了 16 个带随机 message_id 的文件，已逐文件验证初始 hash 等于 HEAD 后恢复初始 bytes；生成差异另存 `gt3-generated-fixture-noise.patch`，未覆盖任何前序 dirty 候选。

最终根 gate `gate-final.json` exit 0：lint、typecheck、Node 1330/1330、Chromium 47/47、合成 e2e、build 均通过；未显示 skip。计数为该次唯一用例，不加上早期重跑。`delivery-final.json` exit 0，实际仓外 Node 启动、SDK/connector、第二 origin 浏览器、丢回执/稳定重试/unknown/撤权通过；最终制品目录 `artifacts/architecture-delivery-eFYi5e`。

`test:architecture-package` 的 `package-final.json`、`package-final-2.json` 均 exit 1，止于网络 npm ci；3 个前置步骤（build、确定性重建、pack）成功，后续完整包用例未执行，随后只对已锁定的 9 个公开依赖读取已有缓存/公开镜像 tarball，逐包匹配 lockfile SHA-512，在新 consumer 的任务专属缓存运行原 `npm ci --offline`；完整 14 步在 `package-cache-recovery.json` exit 0，制品 `artifacts/architecture-package-KGcGSP`。未改 lockfile、断言、用户 HOME 或全局 npm 缓存。可复现恢复命令 `python3 artifacts/architecture-continuation/package-cache-tools/run.py`，该工具只是本机证据辅助，不进入发行物。不依赖 npm 的 C consumer 另在 `c-package/result.json` 5 个编译/执行步骤通过（ASan/UBSan）。边界检查通过；最终 diff 检查/指纹见交付清单。下面的平台证据是本轮实际执行记录，不是历史摘要。

- Swift 25 个测试通过；iOS/watchOS simulator SDK 构建通过。任务专属 watch 1 个只读分页/撤权 UI 测试通过；iPad 1 个真实合成 Gateway 配对/分页/read/dismiss/撤权 UI 测试通过。模拟器 UUID 创建/删除记录在各 `apple-sim-*/cleanup.json`。
- Android core 34 项（skip 0）通过；companion/display/wear 构建和 lint 通过，最后构建 `android-final-3.json`。部分重复构建为 Gradle UP-TO-DATE，不重算执行数量。`displayDebugRuntimeClasspath` 全树未包含 Firebase/GMS。companion 5 项合成 UI 测试通过；display 独立启动/首屏在 `android-display-landscape.json` exit 0（任务专属 1280×720 / 160 dpi）。明确拒绝仅本任务模拟器的媒体权限，观察到真实未配对首屏；这不是音频或续问行为验收。专属 emulator/ADB server 已停止。
- Linux C++ host、GT3 Node bridge 2 项、GT3 Python 37 项、Harmony 生命周期回归通过；详细计数以原始 log 为准。
- Harmony `assembleHap` 构建完成，但见下方签名偏差；这不等于模拟器安装/运行。

### 失败历史与修正

1. 初次发行缺动态 ajv-formats 依赖、esbuild filter 语法、合成 adopt source_key、浏览器 fetch 的 this 绑定：逐项修复，仓外 smoke 随后通过。
2. owner 浏览器用例仍打开默认设备页，修正为 `/owner`；iPad 初次模拟器型号和输出目录设置有误，修正；实际 UI 测试随后发现需切到用量，以及事项行点击区域无效，保留失败 xcresult 并修复后通过。
3. Android lint 暴露共享 AudioRecord 进入无 RECORD_AUDIO 的 companion；未加权限或压低 lint，改为真实产品能力边界，三产品 lint 通过。首次任务 AVD 路径不一致导致未启动；修正。display 截图先被系统首次全屏提示、随后媒体权限提示遮挡，不能算 UI 通过；在任务专属模拟器明确关闭提示、拒绝媒体权限后单独重验，未改产品权限声明。
4. gate 首次停在 connector 仓外示例静态 import；改为运行时包路径。第二次 lint 的类型 import 与 unused 变量已修复。发行哈希第一次遇 contracts 目录 symlink 的 EISDIR；改为记录 symlink 本身。
5. 合同包两次在全新临时 consumer 的 npm ci 遇 registry ECONNRESET；curl 直连与既有系统代理也失败。最终以锁定 SHA-512 验证已有缓存和公开镜像的相同 tarball，隔离缓存内原 14 步全部通过；未降低门禁。未经缓存的 npm registry 直连仍不可用，贡献者需可用网络或等价校验后的缓存。

### Harmony 签名偏差

工程 README 原称无签名配置，但实际候选已有 signingConfig。首次沿用 `assembleHap` 执行了 `SignHap`，生成了 unsigned 与 signed HAP；这超出本轮仅本地 unsigned 制品限定。未修改签名身份/配置，未安装、部署或发布；未再次执行签名。保留原始构建日志并仅将 unsigned HAP 列入本轮交付清单。不能称此构建“仅 unsigned”。后续运行模拟器仍阻塞，不能使用签名产物掩盖。

## 全平台归属与剩余条件

| 平台/能力 | 源码与模式 | 本轮状态、缺失条件与恢复入口 |
|---|---|---|
| Web | `web` + `src/client`，任务 sync 完整副本；保留旧设备 API | 仓外真实 Chromium 已验；静态 URL 配置和明确 Origin；见本地发行说明 |
| iOS / iPadOS | Apple App + OctoCore，完整副本 | Swift/iOS 构建、iPad 合成 UI；iPhone 本轮未单独模拟器复跑，物理设备/正式签名未验 |
| watchOS | Apple Watch + 同 OctoCore，独立只读副本 | 构建与专属 watch 合成分页/撤权通过；APNs、真实后台预算/手机镜像/真机未验 |
| Android 手机 / 平板 | companion + Kotlin core，完整副本 | core/构建/lint/手机模拟器 5 项；平板本轮未单独 UI，FCM 实际账号/物理端未验 |
| Android 智慧屏 | display + 同 core，完整副本、独立产品身份 | 构建/lint/无 GMS 依赖；专属模拟器启动首屏通过；真实触摸/音频/驻留未验 |
| Wear OS | wear + 同 core，只读副本 | 构建/lint；本机仅普通 Android 36 system image，无任务所需 Wear OS image，未启动 wearable UI，需匹配镜像或另行设备授权 |
| Harmony 手机 / 平板 | `mobile/harmonyos/entry`，完整副本 | 构建与生命周期脚本；本机 emulator 无法识别已存在 Harmony 6.1.1 API24 image，create 输出失败（CLI 仍 exit 0）。需匹配 emulator/image，之后专属实例跑 unsigned HAP 安装/合成 UI |
| Harmony 完整手表 | 同家族但产品/SDK 待核型号 | 缺指定型号、可构建 wearable target 与对应 SDK，不能以手机 HAP 或 GT3 代替 |
| GT3 Lite | `HuaWei_GT3`，受限 projection + bridge | Node/Python 合成 bridge；缺官方 Lite SDK/签名/设备。现有问答回程未改成 test-inbox |
| Linux 智慧屏 | `linux/display`，C++ 完整副本 + Qt UI | core host 通过；本机缺 qmake/Qt5 LinuxFB/ALSA 目标工具链，天气/全屏运行仍未验。主仓对应 dirty UI 未复制覆盖 |
| Linux 桌面 | Web/PWA；未定位通用原生工程 | 仅 Web 证据，不把 GM800 算桌面安装包 |
| macOS | Web/PWA；`mac-surface.ts` 为可信宿主通知工具 | 包含 callback secret 的通知工具未独立分发；普通 Mac App 工程仍待定位 |
| Windows | Web/PWA；独立桌面工程待定位 | 缺源码/安装入口与 Windows 实机验证环境，不声明安装包完成 |
| ESP32 圆屏 | 外仓 Round Agent Monitor，projection + USB/LAN 问答 | 已只读核实 HEAD `150ffae10c369020e2182056a523b68734c84312`，存在大量在途 dirty 工作；外仓不在本轮修改范围，未复制/迁移/控制服务。正式桥接迁移需明确外仓候选和问答回程验收，不能损失原功能 |
| AI Passport | `firmware/ai-passport`，现有旧协议子集/projection | 未改源码/IDF/刷写，不虚报 snapshot/delta 能力；需要独立产品构建/物理输入音频证据 |
| Tab5 | `firmware/tab5`，page-only 固定内存 | 生产 parser 仓外 C sanitizer 验证；未保存终页 cursor；BSP/P4/C6 未升级，未重刷或宣称真机通过 |
| 第二真实 Agent 写入 | Claude observer 已接中立只读 registry；Codex control 现有 | 缺确定的官方可写接口版本、账号/真实会话及操作授权；不调用付费模型或私人凭据 |
| 跨设备全文共享 | 可选独立授权设计 | 本轮不扩 grant；需明确允许共享哪些历史正文/设备及迁移规则 |
| 公开发行 / CI / LICENSE | `.github/workflows/public-checks.yml`、CONTRIBUTING | CI 配置已写，远端未执行；维护者/许可由所有者决定；无公网 publish、正式发行签名或安装 |

## 候选、制品与恢复

主仓 1400 个常规文件与基线逐文件比较无变化，原 contracts symlink 另核与 HEAD 一致。最终完整 patch（含新文件）、候选文件清单/hash、具体制品路径/hash 在 `artifacts/architecture-continuation/final-candidate.json`、`candidate-full.patch`、`product-artifacts.json`。发行目录自带 manifest、第三方 notices 与实际 Node ABI/OS/CPU；本地 dirty build 不是 release。文件列表比最终报告早晚差异以各 manifest 的内容哈希为准，不把报告修改当成制品内已包含。

回滚细节见 `docs/architecture-delivery.md`：保留新增 attention_intents 和 unknown 命令/绑定，备份整库/JSONL/配置；旧 worker 不会消费新 intent，须恢复兼容 worker，不删表或自动重投 uncertain。部署、真实库迁移与物理安装均未执行；未完成正式发行签名验收，Harmony 的 SignHap 偏差及模拟器/Android debug 签名与发行签名分开记录。

## 剩余验收与整合准备（2026-09-22 追加）

本段对应用户后续明确授权，仍由当前宿主直接完成。未派发、未提交、未操作真实 Agent/物理设备；整合只在任务自己的临时副本模拟。入口候选为 review 的 `f9562c66…` 全量补丁，HEAD/分支未变，1464 个文件的字节与 symlink 目标全部匹配。新增证据统一位于 `artifacts/architecture-acceptance-integration/`，旧日志与制品保留。

### 新完成的验收与实际回报

| 对象 | 本轮实际证据 | 限定 |
|---|---|---|
| iPhone 17 Pro / iOS 26.5 | 两个不同 XCTest 分别通过：合成 Gateway 配对、51 条分页/read/dismiss/撤权；TCP 故障代理断开连接后清空用量、恢复连接并保持同一配对。`iphone.json`、`iphone-reconnect.json` | 任务专属 UUID 已删除；源码真实 App，数据和服务为合成。不是 APNs、后台保活或真机验收 |
| Android 平板 / Android 36 arm64 | 1600×2560 / 240 dpi（最小宽度超过 600dp），companion 的 5 项 UI 测试通过，包括旋转、51 条分页/read/dismiss/撤权与身份切换。`android-sim-73182/companion-instrumentation.log` | 同一个 companion 产品的 tablet 分支；不是新 APK 产品，不增加录音权限 |
| Android display | 新 `DisplaySyntheticUiTest` 最终 1 项完整交互通过：配对、用量、下一页/回首屏、已读、关闭详情、Wi-Fi 断开后的清理/重连、原绑定计数不增、撤权后的空态。`display-final.json`、`android-sim-65959/display-screens/display-revoked.png` | “关闭”仅退出详情，服务端 dismissed 仍为 0；不把它宣传为忽略事项。音频、物理触摸、后台/驻留未验 |
| AI Passport C3 | ESP-IDF 5.5.5 在任务独立副本完整编译，app 0x29c8d0 bytes，3 MB 分区剩余 13%。`passport.json` | 使用公开 sdkconfig.defaults，无设备私有 defaults，无刷写 |
| Tab5 P4 | 相同已安装 IDF 的锁定产品配置完整编译，`tab5.json` | P4/C6 BSP 未升级；未刷写 P4 或 C6；目标依赖锁文件与原候选逐字节相同 |
| Harmony | 独立剔除 signing 声明的临时工程签名预检通过；`default@PackageHap` 成功，只产生 `entry-default-unsigned.hap`；精确依赖闭包 29 个任务、无 SignHap | 原配置/私钥未改，未安装 HAP；不能据此证明任意插件不签名 |
| 主线整合模拟 | 初始快照 gate Node 1333 / Chromium 47 + 仓外 delivery 通过。发现并行新代码后另建固定临时副本，最新 gate Node **1356** / Chromium **47** + 仓外 delivery 再通过 | 1356 包含主仓新增 23 个用例，只归最新整合副本；不写回 worktree 或主仓，不累计两次为覆盖数 |

新增源码仅涉及合成原生验证：mock Gateway 接受 display 的真实安装身份前缀；可选 `--fault-proxy` 使用 loopback TCP 代理注入断线；Apple integration runner 启用该模式；新增 iPhone 重连与 display 交互 XCTest/instrumentation。生产 SDK、Gateway、Web、合同包、SW v9 和前序 review 修复未改。新 helper 的 typecheck/lint、架构边界检查通过；原生测试 APK/XCTest 的相应构建完成。合同包源未变，复用最新 review 的原 14 步和已核对 SHA-256 日志，不再次触发 npm 网络或改缓存/lockfile。根 gate 的 review 1333/47 与最新整合 1356/47 是两个候选的证据，不混为同一组。

### 失败、修正与未运行

- Android 首次构建少了进程级 ANDROID_HOME，补齐后离线构建通过。display 早期尝试依次暴露权限弹窗/Activity 测试启动、合成服务遗漏 `display-` 自动批准、文本精确匹配、预加载页面重复按钮、撤权重新认证后页面切换等测试夹具问题；每次失败日志保留，最终只计 1 条完整链路。模拟器的媒体权限被拒绝并设为本次实例不再询问；没有改用户设备或产品权限。
- 初始整合副本没有独立 Git 根和 Chromium 路径，旧版迁移 archive 取错前缀、26 个浏览器用例未执行，gate 失败（1304 pass、3 fail、26 skip，另有 suite setup failure）。为副本准备本地只读引用对象的独立 Git 元数据与已安装浏览器后，原 gate 全部通过；没有修改断言或安装浏览器。
- Harmony Hvigor 6.24.1 的 `taskTree` 在未选构建任务时触发 `patchConfig` 内部错误，`tasks` 仅列出 help/init，不能记通过。先静态核查已安装插件中 PackageHap → 编译/打包依赖、SignHap → PackageHap 的方向。随后尝试安装临时 inspection hook 时路径写错，导致 hook 未落盘、unsigned 副本先执行了 PackageHap；原始退出码 0 与日志保留。之后正确安装 `taskGraphResolved` hook，保存实际 29 节点依赖图并以明确异常在任务执行前终止（该 exit 255 是预期检查终止，不是构建通过），最终移除临时 hook。顺序偏差如实保留；本轮没有运行 assembleHap 或 SignHap，没有 signed 新产物。
- Harmony Emulator 6.1.1.100 Beta1 与本地 API24 / 6.1.0.117 phone/tablet 镜像文件均存在，但官方 CLI 的 downloaded imageList 仍返回 “No images matching the criteria were found.”、exit 0。没有循环猜版本、改全局配置、接受新许可或下载镜像；模拟器安装/UI 仍阻塞于可被工具识别的镜像/实例配置。
- 本机 Android SDK 只有普通 Android 36 image，无 Wear OS image；Linux 无 qmake/Qt5 LinuxFB/ALSA 目标工具链。C3/P4 工具链本轮已关闭编译缺口，运行/输入/音频/内存驻留仍需物理设备授权。GT3 Lite SDK、Harmony 手表目标、Windows/macOS 独立原生工程仍未具备。旧 Swift/core/watch/iPad/GT3 通过项未为凑数重跑。
- 所有任务专属 Apple UUID、Android emulator/ADB server 与 mock Gateway 均有 cleanup 记录。构建日志与失败截图仅含合成数据；AVD/xcresult/unsigned 候选作为证据保留。

### 第二真实来源与圆屏接入准备

本机只读查询到 Claude Code **2.1.259**，`claude auth status --json` 经字段白名单保留 loggedIn=true、claude.ai/firstParty；不保留账号名、组织或凭据。这只证明本地认证状态，不证明接口连通、额度可用或已获调用授权。本项目未安装 `@anthropic-ai/claude-agent-sdk`，未补装、未读取会话正文、未发出推理。

- Observer：继续使用已经实现并经过 gate 的 `claudeHookObservation` / `claude-hooks` registry；官方 hook 的 session_id、hook_event_name 只归一化状态，现有 fixture 明确使用不可打开的 transcript_path 和正文 sentinel。PermissionRequest 仅成为 needs_attention，不返回批准。官方依据：[Hooks reference](https://code.claude.com/docs/en/hooks)。
- Usage：官方 SDK assistant/result 提供 token 事实；result 的成本是本地估算，resumed session 累计值不能逐次相加，也不能推出订阅 used_percent。现有 Aindle usage 入口保留；没有为 Claude 编造 quota 或把未知变成 0。依据：[Track cost and usage](https://code.claude.com/docs/en/agent-sdk/cost-tracking)。
- Control：官方 `query({options:{resume: session_id}})` 才指定原会话；`continue` 是目录内最近会话，不能映射为精确 SessionRef；fork 会创建另一会话。V2 session API 已移除，不据旧示例造接口。下一步应在固定 SDK/CLI 组合、专属合成项目与授权会话上验证 resume、原生结果核对和副作用不确定恢复；目前没有足够证据为跨进程重发提供原生幂等保证，因此不登记 control handler。依据：[Sessions](https://code.claude.com/docs/en/agent-sdk/sessions)。
- Interaction：AskUserQuestion 的受控回答与权限批准分离，不能用 observer grant 代替。依据：[Handle approvals and user input](https://code.claude.com/docs/en/agent-sdk/user-input)。

圆屏外仓只读 HEAD 仍为 `150ffae10c369020e2182056a523b68734c84312`，在途代码未移动。具体桥接边界已经核实：`mini/host/broker.py` 以 request_id + revision + session_id + tool_use_id 管理问题/选项/TTL，submit 后仍等 post_tool_use 证据，不应压缩成 test-inbox ACK；`voice_agent.py` 的 ClaudePrintAdapter 使用 `-p --tools '' --strict-mcp-config --no-session-persistence`，属于受限独立查询，**不是原会话续问**。前端继续 projection 与现有 Aindle snapshot.v2；后续只需授权后在宿主 bridge 将有限 observation/usage 映射进公开合同，明确 grant/租约并保留 broker 的问题回程、过期和 unknown 语义。USB、LAN、显示/BSP 与私人配置留原仓。外仓没有获准修改，故未创建/安装新 bridge 或调用现有服务。

### 主仓冲突、整合边界与回滚

主仓入口快照 1404 文件。运行期间其他工作持续改动主仓，因此**不能声称主仓字节全程未变**；本宿主没有向主仓执行任何写操作。初始/最新/最终只读清单及差异在 baseline、main-snapshot-latest 和 final-candidate 中。新增并行内容全部保留，没有恢复旧文件。最新整合代码使用 `main-snapshot-latest/` 的固定字节，之后主仓新增的文档不自动算已测试。

| 重叠路径 | 具体处理（仅临时副本） |
|---|---|
| `src/agent-input.ts` | 主仓 TTL 修复在候选 service/dispatcher 中已存在；保留候选 composition 入口，将主仓 start 单 timer、stop 终态规则映射到 `src/agent-input/service.ts`，新增生命周期/设备隔离用例通过 |
| `src/gateway.ts` | 主仓 starting/stopping promise、启动失败停 worker、关闭前等待启动与候选 attention drain/settle 自动文本合并；完整 gate 验证，无双 dispatcher |
| `src/adapters/codex-read-transport.ts` | 主仓新增反向 RPC 拒绝、同 ID 请求/响应隔离完整保留；严格协议回归通过 |
| `tests/agent-input.test.ts` / 新 C0 测试 | 主仓 TTL、身份和生命周期用例与候选接口重构回归合并，未删断言 |
| Linux `main.cpp` / README | 保留主仓音量与网络恢复逻辑，合入候选天气默认关闭/显式坐标/loopback；README 冲突按这两个行为共同保留。Qt 目标测试仍未验，不能用 Node gate 抵消 |
| `docs/README.md` / canonical final | 索引保留双方入口；已定方案仅路径说明不同，整合副本保留主仓相对链接，worktree canonical 方案未重写 |

建议 4 个可审阅提交边界，实际执行仍未授权：①合同/发行/Test Kit 与贡献入口；②中立 Agent 核心及最新主仓生命周期/协议修复；③attention intent 独立行为修复；④Gateway/Web/SDK 与平台依赖/原生验收。②③④有组合入口依赖，应按实际补丁逐个固定并过 gate，不承诺任意拆分后立即可独立发布；不为形式再拆大量 PR。主仓 `.idea` 与其他评估/GM800 工作不混入架构提交。

整合补丁只用于审阅，不能在变化中的 dirty 主仓直接 apply。先保存当前主仓 tracked+untracked 全量候选，再按快照对比；最终整合需以届时主仓内容重新固定。源码撤回按上述边界逐个反向补丁（先检查）；运行回滚仍按 architecture-delivery：停唯一 worker、备份 DB/JSONL/配置、保留 attention_intents、pending/unknown 与原生绑定，使用兼容 worker，不删表、不自动重投 uncertain。此次没有迁移真实数据库。

### 集中所需条件

1. **本地环境**：可识别的 Harmony image/实例配置或允许安装匹配版本；Wear image；Linux Qt5/LinuxFB/ALSA 目标环境；GT3/Harmony wearable 的准确产品与官方 SDK。没有自动下载或更改全局工具链。
2. **真实来源与设备**：为 Claude 指定允许的 SDK/CLI 版本、专属项目/会话、推理预算与可执行动作；为每台设备明确安装/物理交互/推送后台/持续运行授权。已有登录不等于授权。
3. **整合与公开**：选择许可证、可公开代码/字体/图片范围、维护者和目标平台；另行批准 commit/push/merge/远端 required CI/发布签名。darwin/arm64 的 SQLite 本地发行物不能标成 Linux/Windows 通用包。

当前可以直接审阅完整候选和最新整合提案；上述条件之外，没有新增架构抽象、扩张跨设备正文 grant 或未说明的发布动作。

最终快照补充：整合 gate 后主仓并行任务又加入 `@larksuiteoapi/node-sdk` 1.74.0、相应 lockfile 和 `protobufjs: false` 构建策略，并持续补充 C0/C1–C3 文档。已只读识别并登记；这些变更**不在通过 1356/47 的固定整合快照中**。它们涉及另一个在途入口任务，未擅自搬入架构候选或变更其依赖。实际整合的新增条件是先固定双方候选，再合并该依赖集合并重跑受影响门禁；不能把本次快照通过当成此刻移动主仓可以直接 merge。


## 剩余验收后的复核入口

后续发现并修复根测试误扫描 artifacts、重连计数证明不足、display 测试 flavor 隔离，并加强分页断言。最新候选和本轮通过/失败证据见 [验收与整合复核](2026-09-22-architecture-acceptance-review.md)。本页上方计数和制品保留其历史候选语义。


## 模拟器优先续作与整合前差异（2026-09-22）

用户本次仅新增“真机统一延期到对应平台正式发布前”，没有冻结窗口、主仓写回或外部操作授权。当前宿主已完成可独立关闭的 Harmony 构建前检查顺序补验：30 节点无签名任务，预期检查 exit255 先于 unsigned build exit0；详细证据和最新候选见 [验收复核追加段](2026-09-22-architecture-acceptance-review.md#模拟器优先续作补验2026-09-22)。此轮不改业务源码、不复跑已一致的 1333/47 gate；历史物理设备缺口全部按最新策略解释为发布前验收，不再作为当前整合阻塞。

### 主仓只读核对的新增语义

以下是实际 diff 中看到的整合要求，尚未合并或运行验证，不把文本可合并等同兼容通过：

| 主仓路径/变化 | 映射到架构候选时须保留的行为 |
|---|---|
| `agent-input.ts` / `agent-control/contract.ts` | start 单 timer、stop 终态及新 wake timer 清理；受限设备表、dispatch release gate、创建回执 policy 验证、既有 session policy 不足拒绝、受限 steer 拒绝。应落入候选 service/dispatcher/records 及中立能力边界，不能直接覆盖成旧 facade 或让核心重新解析 Codex wire。 |
| `adapters/codex-control.ts` | `codexPolicy` 从真实 create/resume 回执归一化权限；thread/status/changed、turn/started/completed 仅失效通知后触发精确查询，不直接当执行成功。候选 connector 需要承接 invalidation，同时保留原生反向 RPC 拒绝和响应隔离。 |
| `agent-input.ts` 事务内 submit | 主仓在外层 DB transaction 内改为 microtask 唤醒。整合需验证派发不早于外层事务提交，并保留候选 TTL/授权末端重检、unknown 不重投与设备正文隔离。 |
| Gateway / `channels/feishu/*` | 飞书 start/stop、受限 dispatch 回调、配置关闭、Owner-only 管理、专属配对拒绝普通批准、秘密脱敏与 scope 查询；与候选单一 authorization、attention commit/恢复组合，不引入第二队列权威。 |
| package.json / lock / workspace | 飞书 SDK 1.74.0 与 protobufjs 构建策略要同候选发行依赖一起处理；仓外 delivery 必须重新跑，旧本机 SQLite 包不能变成 Windows/Linux 通用包。 |
| Web Owner 管理 | epoch/token 隔离的飞书管理与恢复按钮需保留；不影响普通设备 taskPanel 的项目撤权清空和 SDK generation 隔离，Owner 路由不能进入 TLS 设备预检白名单。 |
| Linux main/MusicPlayer/KeyPad/AmbientPrefs/GatewaySession | 保留最新音量滤镜、ALSA 回退、短播放故障处理、录音/提醒音互斥、hitl_chime 偏好，以及短按音量/长按亮度、按键线程 join 和断流 reset；候选天气默认关闭、显式坐标、endpoint 配置不能覆盖这些在途代码。需主仓保存点后的 Qt 构建/UI 与 host 行为测试，Node gate 不替代。 |

上轮 4 个推荐提交边界和数据回滚步骤仍适用，不额外拆大量 PR。实际冻结时应将最新飞书安全策略与中立 connector 的映射归入 Agent/Gateway 整合边界，并连同其反例测试验；未获授权不提交。回滚保留 pending/unknown/attention intent 与原生绑定，不能以删表或盲重投“恢复”。

### 本轮边界与下一步

新证据目录 `artifacts/architecture-simulator-continuation/` 保存入口/结束全量文件清单、主仓并行差异、完整 binary patch 和重建验证。本宿主所有写操作仅在候选内，主仓只读；入口/结束不一致的路径据实记录为期间变化，不恢复它们。临时 unsigned 副本和构建产物保留作证据，无创建运行服务/模拟器，因而没有设备或服务清理动作。

下一步仅整合依赖冻结窗口：指定双方可冻结的保存点、目标分支和仍在写入的任务；届时两次读取稳定后，在独立临时副本三方整合、执行完整 gate/仓外 delivery/受影响合同与平台检查。无需同时授权主仓写回或提供真机。Wear、Harmony UI、Linux/GT3 目标条件按环境清单分别补齐；真实 Claude、许可、远端 CI 与发布另行决定，不阻塞其余本地工作。
