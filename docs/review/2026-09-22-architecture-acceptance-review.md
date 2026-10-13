# Anyvia 剩余验收与整合准备：复核终稿

日期：2026-09-22。工作树 `/Users/wangyixiao/WorkSpace/Octoooo-architecture-p0-p1`；HEAD `251f7134dd29623b29090979e996958b108d069f`，分支 `codex/architecture-p0-p1`；未提交。当前宿主直接复核并修复，没有派发独立 reviewer。修复后的测试属于本轮自检。

## 结论

实施摘要整体有证据支持：新增 iPhone、Android 平板/display 的合成验收、C3/P4 编译、Harmony unsigned 包和临时整合快照确实存在。入口时独立核对 1465 个候选文件的内容、执行位与 symlink 目标，核对 10 份关键 runner 日志哈希及 6 类原生制品；1487 文件的既有整合快照与清单一致。前序 Gateway/Web/SDK/合同修复未被覆盖。

但不能原样直接收口。本轮发现并修复测试发现范围、重连证据、产品测试隔离三处问题，并加强分页断言。最终当前架构候选 gate 1333/47 通过。主仓持续并行变动，所以此前整合快照的 1356/47 不能用于此刻主仓，也不能替代当前候选 gate。

## 发现与修复

| 级别 | 问题与触发条件 | 处理与实际回报 |
|---|---|---|
| P1 | 根 Vitest 没有排除 `artifacts/`；保留的 integration-copy/integration-latest/main-snapshot-latest 被递归收集，重复运行不同候选，GT3 的 Node test 又被误当 Vitest suite | `vitest.config.ts` 明确排除 `artifacts/**`，贡献文档说明各快照必须在自身根运行。保留原测试和历史证据；不删除 artifacts、不压低断言。根 gate 不再混淆候选、重复计数或因证据目录存在而失败 |
| P2 | 新重连断言只看 `Set<device_id>.size`；同一 ID 重新批准配对，计数仍可为 1，无法证明原绑定未重建 | mock 记录实际成功批准次数 `pairing_approvals`；iPhone/display 比较断线前后批准次数与设备数。使用前后基线，兼容同一服务已有其他测试配对。两条真实模拟器链路重新通过 |
| P2 | display 专用 instrumentation 放在共享 `src/androidTest`，会被 companion 测试 APK 收集 | 移到 `src/androidTestDisplay`。重建两种测试 APK，检查 DEX：companion 不含 DisplaySyntheticUiTest、display 包含；display 实际 instrumentation 通过。避免手机默认测试运行智慧屏断言 |
| 验收增强 | display “下一页”只断言首条不见，空页面也能满足 | 增加下一页第 17 条事项确实存在的断言，与当前每页 16 条布局一致；最终完整链路通过 |

这些变更围绕验收有效性，没有修改生产 Gateway、SDK、Web、原生业务代码、BSP、权限或签名配置。保留前序 TTL、SessionRef、权限撤销清理、TLS CORS、SW v9、生成 bundle 校验与 attention intent 恢复。

## 真实验证与失败保留

本轮证据目录 `artifacts/architecture-acceptance-review/`：

- `gate.log/json`：首次完整 gate **exit 1**。293 个 suite 显示通过、3 个 artifact GT3 suite 失败，5396 是多份快照累计执行数，不能当唯一覆盖；Chromium/e2e/build 后续阶段未执行。
- `test-discovery.txt`：修复后没有 artifacts 路径。原 `tests/` 正常收集；GT3 原平台测试仍由原平台入口执行，没有删除。
- `gate-final.log/json`：**exit 0**，Node **1333/1333**、Chromium **47/47**；lint、typecheck、browser bundle 一致性、合成 e2e、build 通过，未显示 skip。不是 1356。
- `iphone.log/json`：加强后的 iPhone 17 Pro/iOS 26.5 重连 XCTest **1 项通过**，实际 App + 临时 Gateway/TCP 故障代理；专属模拟器删除记录在 `apple-sim-10523/cleanup.json`。
- `android-isolation-build.log/json`：两种测试 APK 离线构建 exit 0；`test-apk-isolation.json` 核验最终 DEX 包含关系。
- `display-final.log/json`：display **1 项完整交互通过**，包括第二页数据、已读/关闭、断线清理/恢复、批准次数不增、撤权空态；`android-sim-18787` 有日志、截图和清理记录。截图已查看。没有测试音频、物理触摸或后台长驻。
- 最终 `git diff --check`、全量 binary patch 从 HEAD 重建（包括文件集合/字节/执行位/symlink）见 `final-candidate.json`。不把重跑累计成更多测试。

原合同包 14 步、仓外发行和此前平板 5 项/C3/P4/Harmony 构建证据按源码范围与制品哈希复核后复用。本轮未改生产包源码，不重复执行无关固件编译/安装。此前 6 类原生制品文件哈希均与原产品清单一致；iPhone 33 个 bundle 文件逐项一致。新重连 test 的 App 来源、结果路径与测试源码在本轮清单单独记录，不替换旧证据。

Harmony 确有成功的 PackageHap 日志及 29 节点依赖闭包，没有 SignHap；但是该图是在先执行构建后补验的。接受其“此临时候选产出 unsigned HAP”的事实，不认定“构建前任务图门禁已按序执行”。本轮没有再运行 Harmony 构建/签名。若之后重建，必须先在独立 unsigned 副本写入并确认 inspection hook，成功取得图且在任务执行前中止，再移除检查 hook 执行已审任务。原 signing profile 预检继续保留。

## 整合边界

既有 integration-latest 对 start/stop 单实例、AgentInput timer、启动失败清理、只读 Codex 反向请求拒绝、Linux 并行 UI 和文档冲突的处理具有源码与 gate 证据。但它是固定历史快照，并未写回架构候选或主仓。架构候选旧本地包也不自动包含这些只在整合副本里的主线修复。

本轮入口主仓有 1416 个文件。复核期间主仓又变更了 AgentInput、Gateway、Codex control、飞书 channel、Web 和 Linux 音量/按键等路径。全部是只读观察，未回滚、覆盖或搬入本候选；具体入口/结束差异以本轮 manifest 为准。因此不能声称主仓字节未变，也不能直接 apply 旧整合补丁。旧 1356/47 的证据保留有效，但只对旧 snapshot 有效。

不要继续一边追逐主仓一边反复整合。下一步先让相关写入任务到达保存/交接点，固定双方 tracked+untracked 内容、HEAD、模式和 symlink；在独立临时目录按冻结内容整合。若期间还有新修改，要么另列后续批次，要么重新固定并验证，不能挂到旧通过记录上。保留主仓已有生命周期/协议修复，同时带入本轮 Vitest exclusion 与原生测试修复。

## 当前执行顺序：先模拟器，发布前再真机

按用户最新决定，开发、调试和架构整合阶段优先使用模拟器、合成 Gateway/Agent、合同消费者、host 测试及目标编译。**所有物理设备测试集中到对应平台正式发布前**；现在不要求提供/连接真机，不安装真机 App、不刷写、不操作目标板服务，也不采集真实麦克风。

缺少可用模拟器的平台，先完成 SDK/目标编译、协议/状态机与 host 测试；模拟器运行项如实标为未验，不能拿其他平台模拟器代替。ESP32、GT3 Lite、LinuxFB/ALSA 等没有等价完整模拟环境时，不为了补矩阵新造模拟器，也不虚报硬件通过。

真机延期不阻塞开发、模拟器调试、本地候选验收或架构整合；这些阶段仍执行其余适用门禁。正式发布前，对拟支持的设备型号/平台完成真实安装与升级/恢复、配对/撤权/重连、适用的音频/触摸/按键/推送/后台/资源与长驻验收。发现问题要修复并重验受影响项；未通过的平台不得标为已支持的正式产品，可从本次发行范围排除，不拖住无关平台。

模拟器通过、目标编译通过、真机待发布前验收分别记录。第二真实 Agent 的接口/账号验证与物理设备测试是不同事项：合成来源可先调试；真实来源的支持声明仍需对应接口验证和既有调用授权。许可证、远端 required CI、冻结整合与 commit/push/发布授权边界不因真机延期而取消。

## 环境与下一步

本机已具备 iOS/watchOS、Android 手机/平板/display、ESP-IDF C3/P4 的相应本地构建/合成验证条件，不要求重装。尚缺的条件要按目标提供，不能让每个设备都阻塞 Gateway/Web 的本地候选。

建议仍继续原实施任务；等冻结窗口或具体环境条件准备好后再推进，不另开“全量再做 P3–P8”的任务。原任务有模拟器、签名偏差和整合冲突上下文，本轮交接要求先读最新 manifest，不能使用旧文件恢复覆盖。后续可独立进行的环境核验先完成；最终只列必要的账号/设备/许可决定。

- [环境提供清单与填写模板](2026-09-22-architecture-environment-handoff.md)
- [继续原任务的完整 Prompt](2026-09-22-architecture-acceptance-review-IMPL-PROMPT.md)

当前未 commit/push/merge/publish/deploy/flash，没有真实 Agent 推理或物理设备操作。真机、真实第二来源、正式签名、许可证和远端 required CI 未验，不宣称全产品交付或独立 GREEN。

本次执行顺序调整仅修改文档和 Prompt，未改变代码或重跑测试；先前测试结果与 manifest 保留为当时固定候选证据，不能用旧指纹覆盖本次文档更新。


## 模拟器优先续作补验（2026-09-22）

本段是原实施宿主的补验记录，不是独立验收。仍使用原 worktree，HEAD `251f7134dd29623b29090979e996958b108d069f`、分支 `codex/architecture-p0-p1`。入口 1468 个 tracked/untracked 文件；相对本页原固定候选仅 4 份文档更新：docs/README、最新 IMPL-PROMPT、本 review、environment-handoff。已逐文件核对字节/执行位/symlink，保留全部更新；生产源码、测试与根配置没有漂移。原 `final-candidate.json` 保持不可变，新完整补丁和清单位于 `artifacts/architecture-simulator-continuation/`。

### 本次实际完成

- 关闭 Harmony 旧记录中的构建顺序证据缺口。在新任务目录复制已剔除签名配置的候选，核对原 41 个源码文件及明确的 profile/hvigor 转换。未读取签名私钥/密码，未改原工程 profile。
- inspection hook 写入并回读确认后，运行同一精确 `entry:default@PackageHap` 图；以 `INSPECTION_ONLY_STOP_BEFORE_TASK_EXECUTION` 和 exit **255** 在执行前停止。这是预期检查终止，不是构建成功。检查阶段没有 HAP，也没有已执行构建任务；实际闭包 **30** 节点，无 SignHap。相对旧 29 节点仅多 `entry:clean`，由 PreBuild 依赖，清理范围为本次新副本。
- 保存图并核对后移除临时 hook，再执行该指定任务：真实 exit **0 / BUILD SUCCESSFUL**，新 unsigned HAP SHA-256 `db7784a2742e604648d66f6d703005d718a6bb7263581f694b3c7d89096c6ad1`。HAP 无 native .so 条目；Hvigor 6.24.1、Harmony phone/tablet API24。没有 assembleHap、SignHap、安装或模拟器/物理设备操作。只证明该已核对候选的任务图，不推广为任意插件的签名保证。
- 修正 docs/README 末尾仍将 acceptance-integration 称为当前固定候选的过期索引。原架构终稿未修改。

证据：`harmony-sequence.json` 记录 hook 落盘、检查开始、图校验、构建开始和真实退出的顺序；`harmony-inspection.log`、`harmony-package-task-graph.json`、`harmony-build.log`、`harmony-ordered.json`、`harmony-product.json` 均在新证据目录。旧失败/顺序偏差日志仍保留，不被此次通过追溯改写。

### 检查复用与未运行

本次业务源码、合同包、测试和平台产品源码未改，因此不重跑 root gate、仓外 delivery、合同包 14 步、iPhone/Android/C3/P4。最新 root gate **1333 Node / 47 Chromium**、iPhone reconnect、display 完整交互及 APK flavor 隔离的原日志 hash/exit0 已重新核对；这是复用，不是新增独立覆盖。完整候选与制品核对结果写入新 `final-candidate.json` / `products.json`。旧 integration-latest 的 **1356/47** 仍只属于其历史快照。

本次唯一新增平台执行为上述 Harmony 检查+unsigned build；预期 inspection exit255 单列，不计作测试 pass，也没有用 skip/超时抵消失败。未运行 Harmony UI、Wear UI、Linux Qt 目标编译/运行、GT3 官方目标、真实 Agent、远端 required CI 或正式发行。没有新运行环境信息，不重复旧失败的 image/Wear/Linux 查询。物理设备统一为“真机待发布前验收”，不阻塞当前开发/整合。

主仓未写入。当前主仓已包含比旧整合更晚的 restricted policy、飞书受限控制、Codex invalidation、Linux 提醒音和按键等代码；具体兼容映射见执行记录新追加段。未提供冻结窗口，故没有对移动主仓再造一份“最新整合通过”，也未 apply/commit。先固定双方保存点，再开展三方整合与完整 gate。
