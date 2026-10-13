# 2026-10-02 最近一周双向核对与修复

状态：可判断修复已实施；两个 subagent 已交叉复核并关闭已报告的源码问题。本机检查与 clean HEAD `2bc4b01` 的完整 gate 通过，GitHub 同步/CI 在提交后核验；最新远端状态以对应 HEAD 的 Actions 及本次最终回复为准。未公开发行、未替换日用实例。

范围从 2026-09-25 00:00:00 +08:00 至输入 HEAD `454c09612d154de09f9e43eea3e166417701ff87`。使用 Git 历史，不用 checkout mtime。20 个 commit（含两次 merge）、1179 个变更路径；247 份文档/结构化资料/CI 路径，其中 104 份 Markdown、2 份文本正文、138 份 JSON、2 份 CI YAML 与 1 份无扩展资料。另有 44 个实现配置/fixture 路径，单列清单与逐路径表，不混入资料计数。merge 逐父展开，故路径数比忽略 merge diff 的初始列表多 3。

完整 SHA、commit 逐路径、文档逐 commit 与首批修复 commit `cf00c58` 的固定快照 SHA256（全部对真实 Git blob 复核一致） 见[输入清单](2026-10-02-week-reconciliation-inventory.json)；[文档逐路径表](2026-10-02-week-reconciliation-ledger.md)覆盖每个资料路径。清单只固定本次输入和覆盖范围，不把路径登记当作逐句正确性或全运行状态证明。

## 整合与清理范围

启动时当前仓库只有 main 和主 worktree，干净且与 origin/main 同 SHA。所有已取回 origin 分支均无 main 之外的 commit，没有待合并的本地变更。已查本聊天附件和本机 Codex worktree 下同仓库 checkout，未发现另一待合并的 Octoooo checkout。desktop-release-9303 的 Octoooo 已被此前任务移除；desktop-release 中的 OctoWorkFlow 属另一项目，不清理。

## 文档 → 实现的裁决

| 主题 | 对照源码/消费者 | 裁决与边界 |
|---|---|---|
| 09-22 架构、P0/P1/P2 与 AF00–AF08 | protocol、packages、apps/gateway/src/modules、apps/web、scripts/workspace-boundaries.ts、ADR0001 | 09-29 底座方案及 ADR 为现行；早期实施/复核/Prompt 保留历史。Node24/SQLite13、Qt6 未采用有明确回退依据；不为了“升级完成”缩小 Node 下限 |
| 合同、SDK 与 API 资料 | protocol/src、protocol/docs/contracts、build-architecture-package、build-api-index、Device/Owner 客户端 | README 错把 schema 镜像及 src facade 当权威，修正到 protocol。实际 68 schema；部分 API 未绑定 payload schema 的缺口仍显式保留 |
| Windows / Mac 桌面与发行交接 | scripts/build-windows.ps1、compile-typescript、build-delivery、test-delivery、test-workspace-packages、两端原生工程 | Windows 合并后漏包生成及 Windows .cmd 启动兼容，按现有构建合同补齐；Mac walkthrough 使用 WebKit 未提前拒绝的目标端口验证原生导航边界。签名/干净机器门不由源码合并关闭 |
| 用量与消耗 | official-quota、quota-sampler、usage domain、consumption、React usage 与原生消费者 | 官方 quota 与 CodexBar cost consumption 是不同域，不删除仍有效的 cost reader。修正 Codex 账号读取、已取消采样继续启动子进程、stdout 过大/超时失败收束；新增运行适配器子进程测试。参考金额/partial/unknown 原语义保留 |
| 观察、注意力与 B1 | session-scan、session-local、AgentAttention、source-delivery service/repository/http、restore | 活动时间不能来自元数据 mtime，hook 水位/优先级及未知不重播沿现行实现。B1 专用来源凭据、epoch/幂等事务/pending/unknown/恢复隔离独立；默认关，消费方准入仍 false |
| 多端语音/项目/媒体 | Apple/Android/Harmony/Linux/Tab5/Passport、assistant、agent-input、presentation、avatar decoder | 09-24/25 语音对齐取代早期“核对后手动发送”的交互草案；项目输入/媒体取消/Agent取消分别保留。只读 Realtime M1 与未装配 M2–M5 是明确阶段状态，不能把普通 PTT 实现冒充 Realtime |
| IM | channels/feishu、codex-stdio、受控策略与授予、profiles/feishu-private-channel | 真实平台历史报告与合成测试分列；完整 C3/真实 Provider 缺口保留，不启用旧 Prompt 中未经当次采纳的真实调用 |
| UI、品牌与治理 | apps/web/src/shared、messages.zh-CN、四主题、贡献/治理/权利资料 | 官网 data-zh/data-en 与 React 消息键机制分开说明；不为了旧品牌文案虚构已支持英文产品。修正 source-host 的 prefer-offline 说明、合并日期、main 已推送状态 |
| Mosaico/外部输入/许可资料 | firmware 退出、platform catalogue、归档说明、第三方 NOTICE/资产盘点 | Mosaico 已退出且 Git 保留可恢复旧源码；不把另一个项目/输入报告当新增业务授权。公开许可、330 未核资产权利与维护承诺须 owner 决定，私有源码同步不自动公开发行 |
| CI 与测试发现 | public-checks.yml、windows-desktop.yml、core-daily sentinel、browser-diagnostics | 实际 CI 失败优先于历史本地 PASS。固定 Playwright 安装/运行目录；Android setup 的 packages 不再请求消失的 tools；sentinel 使用 Vitest static parse，保留根测试发现/嵌套排除断言 |

## commit → 文档逐项反查

| commit | 实施内容与对应文档 | 本轮处理 |
|---|---|---|
| 4f62fc5 | 多端语音/项目与既有工作集成；voice-ui、TTS、语音会话、消费/IM及原生文档 | 按现行 voice-ui 及 contract 对照；历史真机/长稳未验保留 |
| 573869b | Apple 门禁跟随翻页布局 | 保留行为断言；原生 gate 单列 |
| 107f652 | surfaces artifacts 目录 | 与本仓本地 artifacts 归属一致 |
| 198604d | 三个真机走查缺口 | 与 voice-ui 更新对照；不冒充本轮重新实机走查 |
| afb0c67 | 二轮真机记录 | 保留历史证据和鸿蒙锁屏限制 |
| 481d7b5 | 保存架构候选 | 09-27 ledger/架构执行记录；后续 AF 迁移覆盖权威路径 |
| 62a1ad7 | hook pending 状态优先级 | source observation/attention 与重启负例对照 |
| b825ea1 | 架构/控制/语音合并 | 09-27 reconciliation；审查现行模块调用而非只看 merge 名称 |
| 7cfff8c | 合同、消费与交付修复 | consumption/profile、合同与仓外交付；金额/partial 保留 |
| 5363916 | 浏览器 Anyvia 品牌断言 | 断言随实际制品标题，不重新改产品名 |
| e1822a3 | 精确出货标题断言 | 同上，保留 exact title 检查 |
| 333c41d | 当时门禁与 billing blocker | 历史有效；本轮 CI 已实际运行，另记新失败，不覆写旧事实 |
| 9defe0d | 授权本地验收与清理 | 历史终点，不能推定本轮豁免远端门 |
| dfcdb8d | pinned 桌面交接恢复 | Windows 验证/desktop-build-prompt；基线身份保留 |
| b087bbb | Windows NTFS/LPAC/App/安装器 | 现行模块合并完整性、Windows 构建与交付命令；补遗漏 |
| a700203 | 模块底座、合同/SDK、React、平台与治理 | AF执行记录/ADR/贡献与平台目录；校正文档权威、CI、语言说明 |
| a2cf8a3 | B1、官方 quota、活动时间、Mosaico 退出 | B1 README/manifest、runbook、attention §13；修正真实 quota 运行边界 |
| 47e1a8e | Windows 合入底座 | Windows paths/facade及构建入口；不把旧 Windows checkpoint 当现行全绿 |
| 7f39228 | Windows delta 补迁与文档 | 仍漏 Windows 构建子进程和包前置步骤，补齐；说明按现行权威目录修正 |
| 454c096 | Windows 路径与文档准确性 | 保留实际路径修复；main 推送状态已变化，更新现行发行说明 |

## 验证与未完成项

本轮实际日志/退出码在 `artifacts/week-audit-20261002/`。初次 baseline 因现有 better-sqlite3 为 Node ABI147，而固定 Node22 使用 ABI127 失败；原二进制已仓外备份，重建后临时 SQLite 启动通过。首轮修复检查的编译器路径受 workspace cwd 影响、随后测试 lint 失败均保留，不能计为 PASS。

已核本周 177 个现存 JSON 均可解析，68 个 schema 镜像字节一致；B1 manifest 所列 8 文件 hash 一致，README 修改后已同步 hash。此检查只证明结构与完整性。

| 实际检查 | 结果与证据 |
|---|---|
| `pnpm gate` | 最终源代码 `c5f4a2f` clean HEAD：exit 0，117 文件/1732 测试、Chromium 62 测试、E2E 与构建通过；`final-shutdown-gate.json/log`。此前 `cf00c58`、`dec6549` 门禁均通过；Harmony 显式类型另以真实 ArkTS 编译器复验 |
| 合同包、Web delivery、SDK 仓外消费、离线 installer | 修复后复跑全部 exit 0，`post-review/checks.json`；分别覆盖 14、双 Web、9、安装边界步骤 |
| Mac 桌面 | 31 项 walkthrough 通过、真实 arm64 DMG 生成；`repaired/final-desktop.log`，ad-hoc 候选，不代表公证发行 |
| Apple | `swift test`，29 tests / 0 failures；`native/apple.log` |
| Android | core 单测、Companion/Display/Wear 构建与三 lint exit 0；最后语音目标守卫修复后再跑 exit 0，`post-review/android.log` |
| Linux | host C++ core 编译与测试 exit 0；`native/linux-core.log`。隔离 Debian/Qt5 容器完整 App 编译、10 reconnect/6 presentation 测试通过，`linux-qt.json/log`；无 ALSA/板端实机证明，临时容器已清理 |
| GT3 | Python 37 tests 与 Node bridge tests exit 0；`native/gt3-*.log`。测试生成的随机 message_id 已恢复到原输入，未混入提交 |
| quota/B1/boundaries 定向 | 75 tests / exit 0；`review-focused.log`。最终 Windows fixture 私有写入 API 更改包含在 clean gate；Windows 实际 DACL 仍由 CI 复核 |
| HarmonyOS | 金额回归案例已补充；临时 unsigned 副本应用/default 与 ohosTest 均编译 exit 0，`harmony-unsigned-v2.json`；未运行真机测试，测试 HAP 编译不等于测试执行 |
| 两个独立源码 reviewer | runtime、安全/语音/恢复及 docs、交付/Windows 两角度交叉；已报告问题关闭。独立 EPIPE 反例修复前 exit 1、后 exit 0；不把源码 review 当完整平台 GREEN |
| GitHub CI | 初始 main 的两条 run 已失败并核日志；`d9a4fb7` Windows run 36959401821 因 checkout CRLF 触发 avatar decoder byte mirror drift 失败，已按下段修正；最终候选运行状态在 GitHub 对应 HEAD 的 Actions 及本次最终回复中核验，pending/RED 不称通过 |

### 第二轮交叉 review 修复

- pipe error 统一失败收束、先登记 RPC waiter，再写 stdin；单个 quota 客户端断管不杀 Gateway。
- Windows B1 读取实际 ACL metadata；测试首次创建使用 `writePrivateFileExclusive`，不放宽 DACL 判定。Codex quota 支持 PATH 中 `.exe` 或官方 npm JS，保持 shell=false；补 Windows必要环境。未知 Grok npm 布局不猜测，缺 executable 则 unavailable。
- Web Resources、Linux 会话摘要、Apple/Android/Harmony 金额入口优先识别 `money:*`，保留小数与币种；移动 board 金额单独卡片，余额/今日标签明确，不贴“本机 token”。保持 1.2.0 wire 兼容。
- Android 项目语音识别成功用实时 phase 交接提交；录音过程中保持手势 host，最新回调收束松手/取消。麦克风权限用 held、生命周期、代际、当前连接与目标快照约束，等待权限期间禁止换目标/新会话。
- Windows workspace/module 检查正规化路径，静态 server 用 relative containment，CLI 入口用 `pathToFileURL`；API index 路径输出统一 `/`；嵌套依赖过滤兼容原生路径。

### 权威来源核验

官方 Codex [GetAccountResponse](https://raw.githubusercontent.com/openai/codex/main/codex-rs/app-server-protocol/schema/typescript/v2/GetAccountResponse.ts) 与 [Account](https://raw.githubusercontent.com/openai/codex/main/codex-rs/app-server-protocol/schema/typescript/v2/Account.ts) 支持读取嵌套 `account.email`；本轮 adapter fixture 验证只发 initialize、initialized、account/read、account/rateLimits/read。固定 [setup-android action.yml](https://raw.githubusercontent.com/android-actions/setup-android/9fc6c4e9069bf8d3d10b2204b1fb8f6ef7065407/action.yml) 的默认 packages 包含 tools，本轮按真实 sdkmanager 失败日志改只请求 platform-tools。


Harmony 补充构建发现新增测试缺少 ArkTS 显式类型，修正为 `SyncItem` 后两个 unsigned HAP 构建通过；原签名配置未改，临时副本无签名材料且已清理。

实体设备/后台/长稳、真实第二 Agent/Realtime Provider、人工读屏、签名/公证、公开许可及资产权利不由本轮本地合成检查代替。没有修改日用服务、真实授权/配置、全局 hook 或公开下载发布。

### Windows 远端反馈修正

`.gitattributes` 设置 `* text=auto eol=lf`，vendored C 上游文件用 `-text` 保持记录的原始字节。不改本机/global Git config，不跳过生成一致性门。实际 `core.autocrlf=true` 仓外 checkout-index 对 2247 个现存普通文件比较字节，0 漂移；临时目录已清理。原 Windows run 的失败日志保存在 `remote/windows-failed.log`，修复后的平台 gate 仍必须重新执行。

第二次 Windows run 36959714042 已通过 workspace/合同包与原生 addon 编译，但制品构建的直接 Node 调用没有 `npm_execpath`。按固定 [pnpm/action-setup 源码](https://raw.githubusercontent.com/pnpm/action-setup/b906affcce14559ad1aafd4ab0e942779e9f58b1/src/install-pnpm/run.ts) 的 `PNPM_HOME=node_modules/.bin` 布局，resolver 增加 `../pnpm/bin/pnpm.cjs`，保持 Node + 参数数组，不解析 `.cmd` 或启用 shell。真实 Node 假 CLI 验证参数字面完整性，独立源码复核无阻断；实际平台门仍重跑。

### Public CI 停止竞态修正

`d9a4fb7` Public run 36959401838 的 Chromium 离线/重连两用例等待 Gateway.stop 超时；同源下一版 `d2cbef8` Public run 36959714029 全部成功，属于需收束的真实连接竞态，不能用后次成功抹掉先次失败。真实 TCP incomplete HTTP headers 反例修复前 exit 1，证明 main listener stop 仍等待活动连接。修复为所有 listener 先 close 拒绝新连接、再 closeAllConnections、最后等待 close callback；worker/readiness/持久化收束顺序保留。修复后 65 Gateway tests 与两离线浏览器用例通过，独立源码复核无阻断；19 个浏览器 skipped 为这次定向 -t 过滤，完整 gate 另验。HTTP 响应丢失不回滚已提交事务，仍由现有幂等/unknown 机制核对。日志：`http-stop-before.log`、`http-stop-after.log`、`offline-browser-focused.log`。

第三次 Windows run 36960959338 已越过 CLI 与 Gateway/Web 制品构建，但 `build-windows.ts` 写 `windows-validation/delivery-source.json` 前未创建父目录，干净 checkout 的 ENOENT 暴露本地旧产物依赖。已在该写入点创建验证目录；不提交旧 artifacts，不缩减测试步骤。

第四次 Windows run 36961303727 常规 NTFS ACL/拒绝 broad ACL、hardlink、junction、ancestor pinning 检查通过，SQLite sidecars 失败；增加底层 cause 日志继续定位，不放宽判定。独立评审同时发现 Windows OwnerPanel 尚使用旧 storage Owner 凭据、旧 identity 键与 legacy 走查入口，现行 React 已消费一次性内存 bridge 与 Gateway 绑定身份键，正在对齐并等待真实 WebView2 走查。

SQLite 原因由实际 CI owner/ACL 日志确认：提升 runner 的 TokenOwner/新 WAL/SHM owner 为 Administrators，只有 TokenUser FullControl inherited ACE。[Windows 新对象 owner 规则](https://learn.microsoft.com/en-us/windows/win32/secauthz/owner-of-a-new-object)与日志一致。修复只为新观察到的 sidecar 提供专用 pinned open：strict 私有父目录、无 reparse/hardlink/目录、owner 只允许 TokenUser/TokenOwner、全部 ACE 仍为 TokenUser；真实句柄 dev/ino/type 核对后 secure 将 owner 改 TokenUser 并保护 DACL，再 strict 复核。普通文件与之前存在的 sidecar 判定未放宽。两 reviewer 源码复核无阻断；POSIX private-fs/store 162 tests exit 0，Windows 加普通 read/已有 sidecar 拒绝、broad ACE 不修改 owner/ACL、hardlink 拒绝的回归，真实平台结果仍待新 CI。

Windows bridge 独立复核已关闭；实际抽取注入 JavaScript 的 Chromium 合成检查 exit 0（一次性凭据、新身份、吊销、偏好、reset、路径限制），`windows-bootstrap-probe.json`；不等于 C#/WebView2 原生验收。CI 后续独立 gate 使用 build 成功且未取消条件收集多处失败，不使用 continue-on-error，不抹掉前置 RED。

`6d48d5d` 本机完整 gate exit 0（`sqlite-final-gate.json/log`）；Windows run 36962759735 已通过真实 sidecar ACL 步骤，后续平台门仍进行。decoder source 确认 stage 默认 owner 与 helper TokenUser ownership 要求不一致，且遗漏 avatar-limits.mjs 的沙箱读取授权：Windows 改用 native 私有 mkdtemp、现有流式 CREATE_EXCL 私有复制；回归 fixture 同样私有创建；helper 仅增加实际 decoder 模块读/执行，不放宽其他文件/网络/Job 边界。POSIX 原复制行为保留。独立源码复核通过，类型/ESLint/头像测试 exit 0；真实 LPAC 执行待 CI。

`e53345f` Windows run 36963222836 的实际 ACL、decoder OS self-check（包括内存与deadline）与完整安装走查均已通过。root gate 汇总另发现 fixture/build `.cmd` 直启、MinGW 无 sanitizer 链接库、截图 /tmp 与 schema 生成默认 owner 差异；分别使用 pinned pnpmInvocation、既有 VS Clang/vcvars/runtime 形态、标准 tempfile、专用新生成输出句柄收束。schema 专用 API仍 strict private parent、仅 User/TokenOwner + User-only FullControl、拒绝reparse/hardlink，top-down 收束且 strict复核，普通chmod/open不变；已private节点只严格inspect，无额外owner修改。新增generated output目录/文件正例与broad ACL不修改负例。缺CLI路径正确映射ENOENT，存在未知wrapper仍unavailable。6个定向套件313 tests与ESLint/类型检查 exit0，两个reviewer复核后等待新CI。

`2bc4b01` 本机完整 gate exit0（`windows-remainder-full-gate.json/log`）。B1 Windows fixture最后修正硬终止的平台终态表达：同步marker在真实accept/claim后、self SIGKILL前写出，验证无spawn error/stderr、marker与Windows exit1/null signal或POSIX null exit/SIGKILL；重启unknown/published、单Activity与PUT/GET幂等断言全部保留。备份env fixture用真实私有API，生产备份门不放宽。两个reviewer复核无阻断、B1定向测试/ESLint/typecheck exit0；最新HEAD完整Windows门仍以Actions与最终回复核验。

### 仓外旧恢复副本的补充核对

发现 `/tmp/anyvia-attention-20261001/candidate` 是独立clone恢复材料，非本仓注册worktree。其 `codex/modular-foundation-ui=a700203`、`main=9defe0d` 均为当前main祖先。60个dirty/untracked输入路径逐项对照：54路径字节匹配main历史或删除已在main体现；6文件对a2cf8a3逐行diff确认仅后续B1接入、官方quota依赖注入边界和unused变量清理，未发现被main遗漏的独有实施。`external-candidate-reconciliation.json`保留全路径证据。该历史恢复副本未覆盖回main，也未删除；保留非本任务所有的恢复材料。本仓本地仅main与主worktree，未有待清理的其他注册分支/worktree。

Windows run 36964126386 后续定位：Mac错误出口env fixture改真实私有创建，安全判定和错误断言不变；消费UI多步走查与八次CLI解析用例使用30秒总预算，单步判定不放宽。旧版形象保存8秒HTTP上限小于首次沙箱自检及解码两阶段的各8秒上限，React默认15秒亦不足覆盖：仅图片保存请求使用30秒有界预算，decoder deadline/网络/文件/内存隔离原样保留。真实子进程测试先等待close再清理，Windows临时目录使用有界删除重试，避免可执行文件仍被占用。安装报告改为实际OSVersion与GITHUB_ACTIONS来源字段，移除固定Windows11 developer host误述。继续核验两reviewer及完整门禁。

两个reviewer增量复核发现并补齐：测试从spawn时记录close，停止超时仍finally清理gateway；缺失env启动夹具用Node --import tsx直接运行，避免tsx wrapper子进程继续持有SQLite。legacy图片保存绑定Owner代际与Gateway，Owner锁定/重新解锁、断连会取消并清除旧草稿；打包后及返回后检查绑定，发布后也先核绑定再授予。真实浏览器新增同Owner锁定再解锁的迟到保存响应回归，不让旧响应恢复新会话草稿。

最终HEAD 0d98794 本机完整gate exit0：117 suites/1732 tests、Chromium62、e2e及build；Public CI36966498258六jobs全部success。Windows36966498275权限/解码/安装走查、架构/固件/delivery均success，root gate只剩WAL备份组合测试默认10秒超时；该例连续执行三次备份及一次verify，还核数据库内容、JSONL、保留数量/删除、权限与manifest脱敏，不是10秒性能合同。仅为该多进程案例设30秒总预算，全部断言及生产备份实现原样保留。Windows root两个平台skip分别属于launchd/plutil与一项macOS适用路径用例，不冒充在Windows执行通过。最终平台结果仍以对应HEAD Actions为准。

597422b在全新依赖隔离worktree的完整gate exit0（isolated-final-head-gate.json/log），临时worktree已干净移除；Public36967761708全部通过。Windows36967761811备份用例通过，但默认10秒总预算又在不同两个组合用例出现超时。Windows测试默认总预算统一为30秒（既有显式预算仍优先、非Windows原样），启动/协议/沙箱/业务内部时限及所有断言不变；缺env启动夹具spawn时记录close并5秒有界硬终止，temp目录清理最多5次100ms retry。R6夹具收束只允许主动终止CONNECTING连接产生的确切预期错误，其他错误仍reject，等待实际close并5秒超时；真实HTTP服务器挂起upgrade回归验证不会发生未处理错误，正常closed可重复收束。继续等待新HEAD完整门禁。
