# Anyvia 连续实施候选复核与修复

日期：2026-09-22。候选：`/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`，分支 `codex/architecture-p0-p1`，HEAD `251f7134dd29623b29090979e996958b108d069f`。主仓只读，保留前序未提交工作，未 commit/push/发布/部署、调用真实 Agent 或操作物理设备。本轮当前宿主直接复核并修复；修复后的复测是本轮自检，不是另一个 reviewer 的独立 GREEN。

## 结论与范围

连续实施的主体方向成立：提醒有持久化恢复语义；Gateway、Web、SDK 有真实仓外消费者；平台依赖开始按产品隔离；只读 connector 有生产接入及贡献入口。保留这些实现，不重做架构、不迁目录凑阶段完成。

本轮对照现行收敛方案、P0/P1/P2 修复记录和连续实施报告，核对候选完整性，审查新增与修改的运行路径、测试、打包/CI/平台脚本及证据。入口时逐文件核对原 manifest 的 1460 个文件（含符号链接）和完整 patch 的 SHA-256。1460 是候选文件完整性数量，不是新改动数量，更不是 1460 项行为测试。主仓非 ignored 文件入口基线共 1401 个。

发现并修复下面五项。修复后根 gate、仓外发行流程、合同包消费者和边界检查通过。没有发现需要推翻架构的依据；这不等于所有设备、真实来源和公开发行已经验收，也不保证软件不存在未发现缺陷。

## 发现、修复与实际回报

| 优先级 | 已复现/核实的问题 | 修复 | 回报与证明 |
|---|---|---|---|
| P1 | SDK 先解析响应 JSON，再处理 401/403；反向代理返回 HTML/空响应时只报解析失败，缓存仍可能保留 | `src/client/client.ts` 先验证 generation，再处理失效状态并清空缓存，然后解析正常响应；保留解析后的 generation 检查 | 授权失效不依赖错误页格式。401、403 两个新增回归在修复前失败，修复后通过 |
| P1 | 项目 grant 撤销时设备仍在线；任务面板刷新返回 403 后只显示错误，原任务正文留在 DOM | `web/tasks.js` 统一清理会话、待发请求、输入、正文和状态属性；过期异步结果不覆盖新面板 | 实际 Gateway + 浏览器在项目撤权后清空正文并禁用提交；不依赖整台设备撤销或 WS 断线 |
| P1 | TLS 设备入口先按实际 `OPTIONS` 查白名单，独立 origin Web 的合法预检返回 404 | 对预检用 `Access-Control-Request-Method` 验证相同的精确设备路由白名单，再验证 Origin/请求头；CORS 加入已有 push DELETE 操作 | 合法 GET/DELETE 预检 204；Owner 路径和错误 method 仍 404；非允许 Origin/请求头仍 403；实际请求继续要求设备认证。修复前 TLS 回归收到 404，修复后通过 |
| P1 | 原 Harmony mock 验证脚本可能执行已有签名配置；前序日志明确包含 SignHap | 新增 `harmony-unsigned-preflight.py`，在构建前检查 root/module profile 的 signing 声明并拒绝；不输出签名材料、不改原配置 | 现有工程预检实际 exit 1、未启动构建；合成无签名/有签名 profile 回归通过。保留前序签名偏差，不将历史改写成 unsigned-only |
| P2 | SDK TS 源码与提交的 `web/client.js` 缺少强制一致性校验，修复可能没有进入浏览器 | `build-web-client.ts --check` 与 `pnpm check:web-client` 纳入根 gate；重建 browser bundle，SW cache v8→v9；更新贡献说明 | 贡献者修改 SDK 后忘记同步浏览器制品会直接失败；已有 PWA 能进入新缓存版本 |

Harmony 预检是对本工程已知签名声明的保守拦截，连空配置或注释中的声明也会阻止；不是任意自定义构建插件的无签名证明。后续应在独立临时候选准备明确 unsigned 的任务并审查任务图；不能删除原签名材料后声称原工程已安全，也不能再次直接运行现有 assembleHap 来试错。

## 本轮验证

证据目录：`artifacts/architecture-continuation-review/`。每次完整调用有原始日志、超时 runner 摘要和真实退出码；失败保留，不累计重跑次数为覆盖数量。

| 验证 | 本轮结果 | 证据与边界 |
|---|---|---|
| 完整 `pnpm gate`（通过项目隔离 runner） | exit 0；Node 1333/1333，Chromium 47/47；lint、typecheck、生成 bundle 一致性、合成 e2e、build 通过；日志无 skip | `gate.log` / `gate.json`；相对前序新增 2 个 SDK 状态用例和 1 个签名预检用例，TLS 扩展既有用例 |
| `pnpm test:delivery` | exit 0 | `delivery-after.*`；重新构建后复制到仓外，实际 Node 启动、SDK/connector 消费、独立 origin 浏览器、续问/丢回执/稳定 ID 重试/unknown 不重发/项目撤权/设备撤权通过；来源是合成替身 |
| `pnpm test:architecture-package` | exit 0，14 步通过 | `package.*`；事先逐包验证已有 9 个公开 tarball 与当前 lockfile 的 SHA-512 一致，再向新 consumer 的任务专属 npm cache 注入；原 npm ci 以 offline 执行。不是公网 registry 可用性证明 |
| 依赖边界 | exit 0 | `scripts/check-architecture-boundaries.ts`；SDK 无宿主依赖、Android 非全产品强制 GMS 的静态检查，不代替完整依赖树/运行验证 |
| TLS + Harmony focused | 3/3 通过 | `tls-harmony-after.log`；使用临时 TLS 证书和临时数据库，没有访问实际设备 |
| Harmony 当前 profile 预检 | 预期 exit 1、拒绝构建 | `harmony-preflight.log`；本轮没有运行 Harmony build/sign/install |
| 全量补丁与主仓保护 | 见 `final-candidate.json` | 从 HEAD archive + 全量 binary patch 在临时目录恢复，比较所有候选文件路径、字节/符号链接目标；主仓与入口基线比较。此项是可恢复性和完整性证明 |

新仓外发行目录：`artifacts/architecture-delivery-Zzp3Dx/`。实际浏览器截图 `web-task.png` 已查看，包含授权原会话选择、待发送输入、回执及 unknown 状态；测试同时核对 DOM 和网络。新增项目撤权回归使用与生产相同的 taskPanel/SDK 实例连接真实临时网关，使设备保持在线，避免原页面自动刷新抢先清空数据而掩盖缺陷。

新合同包：`artifacts/architecture-package-NWy7zM/anyvia-contracts-0.1.0-local.1.tgz`。新本地发行压缩包和完整补丁位于本 review 证据目录，以 `final-candidate.json` / `products.json` 哈希为准。旧包不删除，但本次修复后的交付必须使用新包。

保留失败：`sdk-before.log`（2 个非 JSON 授权响应失败）、`tls-before.log`（预检 404）、`project-revoke-before.*`（撤权后正文未清空）。`delivery-before.*`、`delivery-regression-before.*` 是回归场景搭建时的超时，不作为缺陷已复现或产品通过的证明。调整为隔离 panel 后才得到确定性修复前失败与修复后通过。

## 架构效果与尚未完成

已获得的具体收益：前端不再需要网关源码和 Owner 凭据即可实现设备续问；SDK 同步行为可以独立消费和测试；新只读来源可按能力接入；提醒恢复不再仅靠进程内状态；Android 无 GMS 产品不被 Firebase 强制拖入；贡献者有本地包、示例、检查和 CI 入口。

边界也必须讲清：gateway 仍是较大的模块化单体，仅提取了已落地的装配、传输、静态托管、Origin 和设备续问路径，不宣称所有路由完成领域拆分。现有 profile 是能力/呈现配置，不是授权。Apple、Android 和其他平台仍各有 UI 与同步实现，TS SDK 不等于所有语言 Kit 已统一；不为消灭代码行数再引入框架。只读 connector 不证明任意 Agent 可写，跨设备全文共享没有额外授权，不应混入本轮。

以下不是补一个 mock 就能关闭的事项。详细平台矩阵和原始恢复条件仍以连续实施报告 §平台矩阵为准：

| 剩余项 | 当前证据 | 关闭所需条件 |
|---|---|---|
| 第二真实可写 Agent | Codex control 与中立端口；Claude observer/Aindle usage 是只读；无 cwd connector 是替身 | 选定真实来源和官方接口，明确可操作的合成项目/会话、账号与调用授权；验原生会话绑定、grant、回执与断线不重复。不能把观察器提升为可写 |
| 原生/设备覆盖 | 前序 Swift 25、Android core 34、iPad/watch/companion 合成 UI、display 首屏等；本轮原生产品源码未变，未重跑所有平台 | iPhone/平板、Wear image、Harmony emulator/unsigned task、GT3 SDK/目标手表型号、Linux Qt5/LinuxFB/ALSA、Windows/macOS 独立源码与环境，按实际产品补证据 |
| ESP32 / 外仓圆屏 | Tab5 parser 仓外 C 检查；Passport/圆屏没有被重写 | 明确外仓候选和授权；真实 BSP 构建/硬件输入音频/桥接问答回程。不可用 test-inbox 替代 |
| 推送、音频、后台/长驻 | 构建或合成 UI 不能覆盖真实平台服务 | 指定账号/真机与最小授权后测试；清楚区分模拟器和物理设备 |
| 公开发行 | 有 CI 配置、贡献和本地发行文档；本次包带本机 SQLite ABI | 许可证及第三方材料边界、发布目标、远端 required CI、各平台 ABI 制品与正式签名。维护者选择许可证，不能由代理擅自决定 |
| 与主仓整合 | 主仓有并行工作，候选未合并/提交 | 明确要整合的主线基线，保留双方 dirty 内容，逐冲突核对，整合后的真实候选重新 gate；不能 reset/整目录覆盖 |

前序平台通过项是前序实施者的本地证据，本轮核对其记录与源码变化范围后保留，不升级成“本轮独立原生全验收”。本轮对 Gateway/Web/SDK 修复有重新执行的直接证据。也没有把本轮测试结束等同持续运行验收。

## 下一步

建议继续原实施任务，复用同一个 worktree，先读取本 review 和最新 manifest。其上下文已包含工具链失败历史、模拟器清理和原生边界；另起泛化“把 P3–P8 全做完”的任务容易重做已通过工作并覆盖这次修复。下一步目标应收敛为“候选整合前的剩余条件关闭”，而不是继续扩大架构。

完整可复制 prompt 见 [剩余验收与整合准备交接](2026-09-22-architecture-continuation-review-IMPL-PROMPT.md)。当前可安全修复并验证的本轮发现已处理；真实外部条件尚未满足的项保留未验。需要本人选择的许可证、来源/设备与外部操作范围集中一次提出，不每阶段重新索取继续许可。

## 2026-09-22 剩余验收追加（实施者自检，非独立复核）

用户后续要求的本地平台与整合准备已继续执行，完整明细见 [执行记录的追加段](2026-09-22-architecture-continuation-execution.md#剩余验收与整合准备2026-09-22-追加)。本 review 前文候选/制品与 gate 是历史固定证据，不再冒充最新工作树。

- 最新 worktree 候选、tracked/untracked 完整 binary patch、重建集合/字节/symlink 核对与产品指纹：`artifacts/architecture-acceptance-integration/final-candidate.json`、`candidate-full.patch`、`products.json`。
- 新通过：iPhone 配对/分页/动作/撤权和断线重连两个 UI 测试；Android 平板 5 项、display 完整链路 1 项；C3/P4 独立默认配置构建；Harmony 独立 unsigned PackageHap。Harmony 任务图顺序偏差、工具失败与未验模拟器如实记录，原 signing guard 保留。
- 最新主仓快照整合在临时副本通过 Node 1356、Chromium 47、完整 gate、仓外 delivery；候选本体生产代码未加入这些并行生命周期增量。整合差异与补丁单列，不能把 1356 归到原 review 的 1333 候选。
- 主仓存在运行期间并行修改；本宿主没有写主仓，保留前后只读清单，不宣称字节全程不变。真实 Agent、物理设备、后台推送、远端 required CI、许可/公开发行仍未验或未授权。

没有将模拟器、构建或实施者自检升级为独立 GREEN 或正式发行。
