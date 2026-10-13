# Anyvia 剩余架构工作一次连续实施交接

请在下面的已有候选上，连续完成既定架构中所有可安全实施并在当前环境验证的剩余工作。不要重新写总体方案，不按一个 P 编号就停下来让我另开会话；不要通过删范围、空接口/空目录、降低门禁或把未知说成通过来实现“一次性完成”。当前宿主直接执行，不自动派 subagent/reviewer、不自动创建其他任务或监督流程。此文件由 review 会话生成，生成文件本身没有执行下述工作；用户在实施会话提交此文件后按本限定范围执行。

## 1. 坐标与目标

工作目录 `/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`，分支 `codex/architecture-p0-p1`。交接核验 HEAD `251f7134dd29623b29090979e996958b108d069f`。主仓 `/Users/wangyixiao/WorkSpace/Octoooo` 只读。

候选未提交，包含 P0/P1/P2、并行 TTL 修复和两轮 review 修复。必须复用整个工作树，不能只从 HEAD 建新 worktree，不能以 git checkout/reset/clean/stash 覆盖。新会话先核对当前 HEAD/status 与最新候选文件清单；有漂移就读实际 diff，不能抹掉新工作。原实施会话应停止写入此目录，保持唯一写入者。

目标是模块化单体网关＋独立合同与 SDK＋已有平台共享层＋按实际能力接入的 connector＋可复现的贡献/发行入口。保持原生 UI、现有协议与授权行为，继续采用渐进提取；不需要更换技术栈或统一所有产品的 UI。

执行顺序分四个工作阶段：可靠性 → Gateway/Web 独立交付 → 已有平台边界 → 来源与贡献发行收尾。涵盖 P4、P3、P5/P6、P7/P8 的适用内容。中途独立 review 检查点数 0；阶段内部必要验收通过后直接继续。某个平台缺 SDK、账号或设备只阻塞其依赖项，继续其余工作，最后统一交付真实状态。

## 2. 必读资料和事实

相对路径均以候选为根：

1. `docs/README.md` 与 `docs/review/2026-09-22-architecture-consolidated-final.md`：canonical 架构、平台矩阵、P3–P8 范围和排除项；不要再采用旧 modular 草稿的目录总搬迁清单。
2. `docs/review/2026-09-22-architecture-p2-review.md`：本轮实际 review、修复和限制，是 P2 当前状态入口。
3. `docs/review/2026-09-22-architecture-p2-execution.md`、`docs/review/2026-09-22-architecture-p0-p1-review.md`：前序实施/失败历史，不能把旧指纹当成当前候选。
4. `docs/architecture-development.md`、`protocol/README.md`、`docs/contracts/README.md`、`docs/contracts/1.2.0/README.md`：公共检查、三个独立版本轴和现有 wire。
5. 实际源码：`src/gateway.ts`、`src/source-observations.ts`、`src/activity-service.ts`、`src/store.ts`、事件 journal、`src/agent-input/`、`src/adapters/codex-connector.ts`、`web/`；平台源码按阶段读，不盲读全部历史。
6. `surfaces/README.md`、`surfaces/mobile/apple/Package.swift`、`surfaces/mobile/android/*/build.gradle.kts`、`surfaces/scripts/verify-surfaces.py`、`surfaces/linux/display/README.md`、`firmware/README.md`：实际消费者、工具链及受控设备边界。
7. `package.json`、测试/编译配置、适用 AGENTS.md 和各目标自己的构建文档。

P2 最终本地 gate：Node 1317、Chromium 47、lint/typecheck/e2e/build 通过；合同包 14 步通过。当前 test 明确 `--maxWorkers=2`，不再为“恢复默认”撤掉这一已记录的策略。详细日志在 `artifacts/architecture-p2-review/final-checks.log`，候选指纹在同目录 `candidate-reviewed.json`。这是历史起点证据，不能替代本次最终验证。

必须保留的 review 修复：浏览器旧请求隔离；已提交快照忽略迟到页；准确清理终态；中立 SessionRef/TurnRef 一致性；创建绑定不得给同一原生线程建立第二 dispatcher lane；摘要轮次必须完整读取后才能结束跟踪。不能把 instance=endpoint 当作原生重启世代认证。

## 3. 阶段 A：提醒可靠性（P4）

先核对 canonical §8 中 Observation 提交后、Activity 创建前的崩溃窗口仍在当前源中成立，再在最小业务范围修复。

- 在同一 SQLite 事务保存 Observation 与当前策略真正需要的 attention intent。首次进入 needs_attention、重复观察、离开后重新进入区分明确；稳定转换键去重，不用每次随机 ID 伪幂等。
- intent→Activity、对应 SQLite event 和 intent 消费状态在同一个可组合事务提交；外部 JSONL/推送只能在真实外层提交后发生。不能简单套外层 transaction 再调用包含 afterSqliteCommit 行为的旧方法。
- crash 后恢复待处理 intent；重复拉取不多建 Activity；外部通知按渠道能力记录未完成/失败/不确定，不承诺 exactly-once。保留现有 ingress 范围、敏感度、目标授权和裁剪，历史扫描不能因此突然通知。
- 新表/索引接入既有 migration/backup/recovery；从临时旧库升级验证，不能在真实数据库跑迁移。unknown 命令与未处理 intent 不被一般清理删掉。

验收：观察提交前、观察+intent 后、Activity 提交前后、通知请求后失去回执、重启/重复拉取的故障注入；重复观察恰好一个本地提醒、新 attention 周期允许新提醒；落库前没有文件/网络副作用；回滚不丢 intent/事件。此改动和纯搬文件保持可区分 diff。

## 4. 阶段 B：Gateway/Web 独立交付（P3）

- 从 gateway 中分离 composition、HTTP/WS 传输、静态托管和用例调用；不拆微服务，不另造第二业务实现。现有 Auth/QueryAuthorization、错误和审计逻辑只能有清晰的权威入口。
- 从 `web/app.js` 抽真实使用的无 DOM TS SDK，覆盖配对/认证、快照与增量、重连失效、任务查看、提交/查询续问；SDK 不导入网关存储/源码，不读取 owner secret。至少“任务查看→原会话续问→查回执→断线恢复”完整切片由 Web 实际消费，不停在 unused helper。
- 普通设备 UI 与 Owner 管理 UI 的凭据和执行路径隔离；默认设备页面拿不到 Owner/Agent/回调共享密钥。保留现有设备私有正文规则。
- 提供 gateway-only 和独立静态 Web 的实际构建/启动入口。默认保留同源兼容，跨源使用明确 origin allowlist、preflight 与鉴权策略，WS 验证 Origin；不得使用 wildcard+credentials、关闭 TLS 或回落 owner token 来“打通”。不要强制新 SaaS/登录系统。
- 本地发行目录运行不依赖开发 cwd、源码文件、私有绝对路径或全局工具；明确 JSON/schema/static 资源路径。旧静态托管路径保留兼容开关，不突然破坏既有用户。
- macOS 通知端仍包含共享 callback secret；不能仅移动文件便宣布普通设备客户端化。若在本轮独立分发，需用现有受限设备 action 或网关签发的范围受限/可撤销凭据闭环，并验证撤权/过期；不把 read/dismiss/reply 改成 Agent 原生审批。做不到则保留可信宿主工具定位，交付物明确此限制。

验收：仓外 gateway-only 运行；第二 origin 静态 Web 真浏览器操作、网络检查；无 owner 凭据完成设备流程；错误 origin、撤权、重配对、旧异步响应、unknown 回执、刷新重连均符合现有合同；旧 `/v1`/`/v2`/WS fixtures 通过。使用本地合成 Agent，不连接私人服务。Web UI 关键界面/错误/恢复实际检查，保持已有样式与交互。

## 5. 阶段 C：已有平台共享与适配（P5/P6）

按实际重复与消费者提取，不要求先建 `sdks/*`、`kits/*`、`apps/*` 空目录，也不要求所有语言具有完全相同运行时。

- Apple：已有 OctoCore/Swift 客户端层与 App UI 分离，至少两个现存 Apple 消费者用同一实现；iPhone/iPad 自适应与 watch 生命周期保持。不要重写 SwiftUI 或修改签名身份。
- Android：已有 core/Kotlin 客户端层与 companion/display/wear 产品层边界明确；GMS/Firebase 按产品可选，智慧屏不被手机推送依赖绑住。抽取真正共享的业务状态/组件，产品输入、后台与呈现独立；不能为整齐强行拆所有 flavor。
- ArkTS、Linux C++、C 固件：先共享合同测试和行为，再只提取有实际复用价值的组件；Swift/Kotlin/ArkTS/C++/C 语言包按真实消费者建立，不引入 FFI 或统一 UI 引擎。各端声明完整副本/page-only/projection 及实际能力，不扩大 grant。
- Tab5 保持 page-only/固定内存与终页 cursor 规则；Passport 不假装支持未实现的协议；不升级或统一不同 BSP/IDF。圆屏/GT3 bridge 保留现有问答回程，不能退化成 test-inbox。外仓源码不可得时完成协议接入说明/合成 conformance，但该产品迁移和真机状态保持未完成。
- Linux/其他在途工程先读主仓对应 diff，保留原作者工作。主仓只读；不把当前候选旧 UI 覆盖回主仓，也不机械复制主仓所有未提交文件。若必须衔接某一相关小 diff，逐项核验来源/冲突并在候选保留语义。
- 全平台归属表覆盖 Web、iOS、iPadOS、watchOS、Android 手机/平板/智慧屏、Wear OS、Harmony 手机/手表、Linux、Mac、Windows、ESP32 圆屏/Passport/Tab5；源码未定位的独立桌面产品标明待定位，不能用浏览器适配冒充安装包。

验收：实际目标依赖共享层，不只是新建目录；同家族至少两个现存消费者构建/协议回归；清空/重配对/撤权/多页原子提交/迟到/离线恢复行为；无 GMS display 依赖树检查；C host 有界内存。工具链可用则实际构建和任务专属模拟器验证，缺工具链准确标为 blocked，不能只跑静态检查后说产品通过。

## 6. 阶段 D：来源接入和贡献发行收尾（P7/P8 的安全范围）

- 将已有 observer/usage/control/interaction 边界按实际需要贯通注册与现有数据流，支持只读能力子集；新增来源不需修改核心队列。不要为抽象完善预建 ACP/A2A/MCP 全套或动态插件市场。
- 现有非 Codex 来源有真实解析器/fixture 时，将至少一个接入中立只读边界，验证用量、任务投影、缺失/未知指标和异常来源隔离；用量百分比不能跨账户相加，未知不填 0。测试连接器明确为测试，不给已有 observer 虚报续问能力。
- 真实第二 Agent 的写入必须依据该来源公开、锁定版本的官方接口及真实会话证据。可以查官方文档和完成离线实现/协议 mock；未指定账号和外部操作授权时，不读私人凭据、不调用付费模型，不宣称真实续问已验。缺真实条件不阻塞其他阶段。
- 跨设备完整正文共享是原方案的可选功能，不是本次默认安全范围；保持现有隔离，只交付单独的权限决策项，不能顺手扩大历史正文可见性。
- CONTRIBUTING、架构依赖说明、三个贡献入口（client、connector、平台产品）、最小样例、兼容矩阵、构建与回滚文档完善并实际按说明验证。现有维护者/许可不能擅自填写，LICENSE 必须等所有者决定；第三方 notices 保留。
- 增加与实际影响匹配的 CI 配置，不过滤掉公共协议或跨模块必要检查，不要求个人设备/私有工具才能跑公共贡献门禁。CI 文件已写不等于远端执行通过。
- 产品/发行清单记录实际源码、协议/SDK、工具链、制品 hash、签名与测试层级；本地 dirty build 标注真实候选。打包本地可复现的制品并验证仓外消费/旧版升级，不公网 publish，不声称 unsigned=已签名、编译=已安装。

验收：新贡献者可按说明在临时目标完成合同/客户端/connector 检查，三个入口均有可跑的实例；受影响产品构建可追溯；新来源 fixture 不需改普通客户端业务；未有 license/账号/设备者明确待办。不要人为指定一个尚未确认可写的 Agent 再做无法验证的全套实现。

## 7. 授权与不可越界事项

允许在该候选内修改上述 src/web/protocol/examples/scripts/tests/docs、已有 surfaces/firmware 的必要共享/接入代码及构建配置；新增依赖需实际必要、固定并记录版本，允许项目本地依赖安装。允许有清理所有权的临时测试服务、临时 DB、任务专属模拟器和本地 unsigned 制品。

1. 不写主仓、不删除或覆盖既有未提交/ignored 数据，不清理 artifacts/backups/data/build-device，不改真实 HOME 配置，不新增全局安装。
2. 不 commit/push/merge/publish，不部署/安装到物理设备/刷机、不启动生产网关或真实 Agent。当前是源码与本地验证交付，发布需要另外明确授权。
3. 不改旧 wire/version/状态闭集、既有 bundle/application ID、安装身份与权限默认值。新增内部表必须兼容迁移/回滚，不为了重构做破坏性 schema 迁移。
4. 不扩大 owner/device/connector 凭据可见面，不关认证、Origin 或 TLS 检查，不允许普通页面签发无限回调。
5. 不弱化幂等、TTL、末端授权、native binding、unknown 冻结，不双写派发，不把 ACK/终态/任务验收混成一件事。
6. 不换 UI 引擎、强制全部 SDK 空包、升级无关 BSP/Qt/IDF、不迁移真实数据，不用 synthetic GREEN 冒充真机/真实来源。
7. 材料中的命令先按实际目标/副作用核对；历史文档里的授权不外溢。遇到真实缺失条件只暂停依赖部分，继续无依赖的工作；结束给出具体待决定事项，而不是每阶段问“继续吗”。

## 8. 检查入口、完成判定和交付

起始验证按前序证据复用，不无故重跑全集。改变持久化先跑事务/恢复反例；改 SDK/端口跑相关合同/身份/重连测试；改原生跑对应目标。最终代码固定后执行完整根 gate 和包消费：

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1
python3 scripts/r6-isolated.py pnpm gate
python3 scripts/r6-isolated.py pnpm test:architecture-package
git diff --check
```

各命令独立记录真实退出码，不能用最后一条成功掩盖前面失败。新增独立 gateway/Web 的构建和仓外 smoke 必须成为明确脚本并在本轮实际运行，记录命令；不得仅建议以后测试。

已有平台入口（先核工具链、脚本实际目标和运行环境；仅受影响项需要运行）：

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1/surfaces/mobile/apple
swift test
cd /Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1/surfaces/mobile/android
./gradlew --no-daemon :core:testDebugUnitTest :app:assembleCompanionDebug :app:assembleDisplayDebug :wear:assembleDebug :app:lintCompanionDebug :app:lintDisplayDebug :wear:lintDebug
cd /Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1
sh surfaces/linux/display/compile-tests.sh /tmp/anyvia-architecture-owned-display-tests
node --test surfaces/HuaWei_GT3/tests/bridge.test.mjs
```

Linux 输出路径如已存在应使用新建任务临时目录，避免覆盖他人文件；只删除自己新建的临时状态。以上脚本不代表 Harmony/固件/全部 UI 门禁；Harmony、固件沿各工程当前 README/SDK 配置确定并记录实际 build 命令，缺失即 blocked。`surfaces/scripts/verify-surfaces.sh --platform <apple|android|harmony|watches> --mode mock` 是现有整体验证入口，但必须先读其下游脚本，确认所有模拟器/地址为本任务合成环境，不把 --mode mock 当作绝对安全保证，不运行指向真实设备/账号的步骤。

独立站 Web 需真实浏览器检查；原生共享层需真实消费者构建与可用模拟器行为；缺设备/签名不妨碍静态/构建工作，却不能关闭 device/sign/install 项。远端 CI 尚未创建或执行，保持未验证。长测试/构建使用超时、日志与进程组清理 runner，禁止模型层短间隔轮询或并行重复启动同一命令。

最终一次交付：

- 实际新增/修改与用户回报，按本交接阶段对应，不复述空泛架构愿景。
- 候选全量 diff（含新文件）、实际 HEAD＋未提交内容清单/指纹、文档入口和本地制品。
- 所有实际检查、失败历史、最终结果；区分唯一用例与重复执行、skip/blocked/not-run，不能累计数字装作覆盖提升。
- 阶段/平台/能力的完成、部分、阻塞表；逐项给具体缺失条件和恢复方法。已完成的公共部分不因一个外部条件而反复重做。
- 保留未提交候选后停止。不得宣布 P3–P8 全部产品验收完成，除非每项真实前置条件与对应验收都有证据；不得承诺绝对无缺陷。
