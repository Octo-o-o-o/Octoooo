# r6 C1 本地候选与验收记录

状态：本文件累计记录历史 C1 过程。前五轮为 RED，第六轮结果见末段，为限定 S2–S4 依赖施工范围的 C1 GREEN；不是完整多端交付。当前主线整合与新增问题以 [本轮记录](2026-09-13-main-reconciliation.md) 为准。

## 固定候选与保全

- 原仓 `/Users/wangyixiao/WorkSpace/Octoooo` 保持原运行/dirty 工作，本任务未在原仓施工。
- 候选 `/Users/wangyixiao/WorkSpace/Octoooo-r6-20260912-01a095b3`，分支 `codex/r6-multisurface-20260912`，HEAD `eec5d6c612bc6f1af8240de5b3a9de8cc4938010`。
- 开工导入 674 个已核必要文件；逐文件 SHA 记录为 `artifacts/r6/s0/import-inventory.json`。83 项非本轮必要的未跟踪数据/制品留在原仓，没有递归复制私有数据库、凭据或账号配置。
- CORE 三方比较为 `artifacts/r6/s0/core-comparison.json`、`core-gateway.diff`、`core-store.diff`、`core-merge/`。采纳 owner 只读查阅、历史兼容、JSONL 不完整尾处理、私有追加回滚与 backup inventory；主仓 quota/STT/幂等/配置校验保留，冲突在候选整合。增加的 CORE O1 checklist 是只读文档副本，不沿用其验收结论。
- 最终 HEAD＋`git-diff-v1` 首轮见 `artifacts/r6/C1-candidate.json`，第二候选见 `artifacts/r6/C1-candidate-2.json`，第三候选见 `artifacts/r6/C1-candidate-3.json`，第四候选见 `artifacts/r6/C1-candidate-4.json`，第五候选见 `artifacts/r6/C1-candidate-5.json`，当前见 `artifacts/r6/C1-candidate-6.json`。候选本地 `.git/info/exclude` 只排除 `/artifacts/`；源码/文档/测试未排除。证据和 dist 制品单独记录 SHA256；没有 commit、push、merge、deploy。

## 阶段与证据级别

|阶段|本轮已做|尚未完成|
|---|---|---|
|S0|独立候选、dirty 导入核验、CORE 三方整合、项目本地锁定依赖；核源码/工具入口|跨平台正式构建 target 的最终固定随 S3 工程完成；不是平台构建通过|
|S1 A|独立对象授权、legacy 迁移/显式 grant、绑定世代、子表限制、最小投影与发送边界重查|C1 独立只读验收|
|S1 B|Codex thread/read 与 Claude hook 两类只读 adapter、fixture、事实/健康持久化、用量去重|真实来源、真实 hook、真实账号未接入；provider-api 仅优先级定义|
|S1 C|一致性物化快照、分页/水位、持久 delta、remove、过期/缺口重置、原子缓存 reducer|原生消费者接入；日志保留期运维策略|
|S2|复用原两份 Demo，增加15形态全尺寸实验页、225张合成截图与交互遍历|逐端原生交互、全部17图细节完全一致及实机视觉验收未完成；属于界面补充候选|
|S3|盘点已有工具与 GT3 源码|依赖合同的三端原生/三表实现、mock 构建制品和 verify-surfaces.sh 待 C1 通过|
|S4|保留主仓 Tab5 新源码；只读核 Aindle/Q10/圆屏边界|专用屏 r6 适配与编译、隔离跨仓候选待 C1 通过|
|S5|软件回归日志和审查材料|最终独立验收、C2 清单、实机/通知/外网/恢复、真实七天试用均未完成|

Apple/Harmony/Android/三表/Tab5/圆屏/BOOX/Oasis/Scribe/Q10，本轮安装、真实通知、外网切换、恢复与七天试用均为未执行。未购参考设备不假定存在。模拟浏览器视口不称模拟器，更不称真机。

## 软件命令

全部在候选执行，经 `scripts/r6-isolated.py` 清除继承的 OCTO_/DOTENV 配置，使用临时数据库和合成输入。长调用通过有 hard timeout/进程组清理的 runner，所有命令各自记录退出码。

|命令|结果|最终日志|
|---|---|---|
|pnpm lint|exit 0|`artifacts/r6/software-20260912T152553Z/00.log`|
|pnpm typecheck|exit 0|同目录 `01.log`|
|pnpm test|exit 0，1,061 tests|同目录 `02.log`|
|pnpm test:contracts|exit 0，54 tests；新 r6 合同另在默认测试集中|同目录 `03.log`|
|pnpm test:browser:all|exit 0，Chromium/Firefox/WebKit 共132 tests|同目录 `04.log`|
|pnpm e2e|exit 0|同目录 `05.log`|
|pnpm build|exit 0|同目录 `06.log`|
|node scripts/verify-surface-lab.mjs|exit 0，225 screenshots＋分页/读态/撤销/离线/键盘检查|同目录 `07.log`、`surface-lab/results.json`|
|两类 source fixture replay|各 exit 0|`artifacts/r6/source-replays.json`|

没有运行本轮远端 CI，没有 push。没有用本地通过替代 required remote checks 或发布许可。固件/原生/跨仓命令尚未运行，不能以工具存在报通过。

回归修复：收紧 summary 后旧断言及 legacy 无对象 grant 的测试前提随新合同更新；新增 scope/grant HTTP/WS 负例保留。修复范围变更错误清 token 导致无法重连；旧 socket/迟到动作响应不恢复旧投影。owner 初始 GET/动作回读的竞态测试隔离独立列表刷新，保留旧响应不能覆盖新状态的判定。浏览器 context 在每例结束关闭；CLI 两次子进程测试单例超时从10秒调整为30秒。失败日志保留，不算最终通过。

## 出口核验清单

|出口|对象/呈现策略|覆盖文件|
|---|---|---|
|旧 REST Activity/历史/详情、WS sync/activity updates|QueryAuthorization＋presentation，发送前 token/fingerprint 重查|gateway/core-daily/presentation/query-authorization tests|
|REST/WS read/dismiss/关联 reply|scope＋对象 grant；owner 查阅不授设备操作权|gateway、r6-contract、browser tests|
|audio.begin / STT 异步完成|对象 grant＋开始/完成绑定指纹；submit:false 保持草稿|audio、r6-contract tests|
|Mac/Ntfy 旧通知|最小标题/正文，不夹原始扩展字段|adapters、presentation tests|
|source/usage 新资源与旧 quota|source key/account-window key 与 scope；弱端账号匿名|source-observations、r6-contract tests|
|snapshot/delta|单事务水位、权限失效、跨设备拒绝、tombstone 不泄露未见 ID|sync、r6-contract tests|
|弱端 HTML/PNG|当前仅合成 Demo 截图；生产跨仓出口尚未接入|S4 待验，不能据浏览器图判生产安全|

详细行为及官方来源在 `docs/contracts/1.2.0/README.md`。独立 reviewer 应以本次实现和原始日志核验，尤其检查 source/usage 身份、parent 授权、旧绑定、异步发送、嵌套数据与旧协议，不依据作者结论自签通过。

## 17 图与形态映射

参考图片全部来自 `docs/image2code/20260909-2202-octoooo-first-wave/images/`，不以 reviews 中旧图为目标。10 desktop → web；11 iphone → iphone；12 harmony → harmony；13 android → android；14 android-pad → androidpad；15 watchos → watch；16 wearos → wear；17 gt3 → gt3；18 tab5 → tab5；19 round → round；20 boox → boox；21 oasis → oasis；22 scribe → scribe；23 ipad → ipad。30个人用量 → 手机/Pad/Web calm、attention、stale；31伴随用量 → 三表/Tab5/round；32墨水/Q10用量 → boox/oasis/scribe/q10。精确源文件名见 `asset-index.json`。

截图输出 `{profile}-{scene}.png` 与 `{profile}-{portrait|landscape|split}-{1|2}.png`。场景为 baseline/calm/running/attention/reading/stale/recovered/pair/empty。另验0/1/16/17/100项无漏重翻页、开详情不自动read、失败重试、离线禁操作、撤销清内容及Q10键盘。225张全部自动生成与脚本检查；人工检查为各形态关键页抽查，未声称逐像素全量视觉审阅。

## 工程入口与后续约束

本机已核 Node22.23.1、pnpm11.20.0、Xcode27.0(27A5194q)/Swift6.4；adb/Gradle、DevEco hdc/hvigor 可发现；不能据此声称SDK/module/签名可构建。AI_Monitor 当前仅 HuaWei_GT3 只读原型，三个手机/Pad工程入口仍待创建。GT3 desktop Python unittest/export-fixtures 与 watch HML/CSS/JS 保留复用，不视为 ArkUI 手机或系统表盘。

Aindle package check/test/build 及 Oasis FBInk/PNG 路线；Q10 `ai-terminal/test_q10_monitor.py` 与 Term49 路线；圆屏 ESP-IDF5.5.5、mini/firmware、mini/host/tests、gate-voice；Tab5 firmware/tab5 均已定位。圆屏 project-voice 在途合同、原 broker/PTT/范围状态必须保留，不能把其历史交接里的外部/监督授权转成本任务授权。本轮未修改这些原树、未触发其真实服务。

## C1 独立审查与修复

用户已明确授权启动 fresh、零上下文、只读 Codex reviewer。首轮固定候选为 RED，原始结论保留于 `artifacts/r6/C1-review-1.json`；不得用本地测试抹除独立 RED。

四项阻塞及修复：快照每次分页重查全部暂存项，较早页的敏感级别变化也使快照失效；history 在授权边界清空并以身份/连接世代拒绝迟到成功和错误；音频绑定 begin 时的 token 与授权指纹，缓冲中及 STT 返回后均重查；恢复冻结的 1.0.0 event schema，将新增 quota scope 留在 1.1.0，并过滤历史投影。

新增回归覆盖前页/当前页快照变化、history scope/rebind/reconnect、旧音频 chunk/end、跨设备音频 ID、只读子表、假 STT 进行中 grant/rebind，以及三份冻结 schema 的 SHA256。完整门禁记录为 `artifacts/r6/software-20260912T152553Z/results.json`，runner 为 `artifacts/r6/c1-full-fixes-3.json`。复审仅通过后才放行依赖合同的 S2–S4，最终全候选独立 review 仍保留。

第二轮独立审查仍为 RED（`artifacts/r6/C1-review-2.json`）：时间驱动 source/usage 投影变化未进入 delta；Mac 异步 fallback 沿用旧通知内容。已添加持久投影摘要与时间变化增量、通知会话 epoch/取消/当前投影重查，定向负例覆盖重启、分页、重复读取、未授权设备、取消和敏感度变化。新修复候选仍需完整软件门禁和 fresh 复审；前两轮 RED 保留。

跨仓保全已完成：`artifacts/r6/s0/cross-candidates.json` 记录 Aindle 181、Q10 74、圆屏 145、AI_Monitor 81 个文件校验，GT3 原始副本另有 tar 备份。尚未进行依赖新合同的跨仓修改。Aindle 基线 check exit 0；Q10 原有 41 项、GT3 原有 33 项测试 exit 0，仅说明隔离后的原有基线。

第三轮 C1 RED 发现 Mac 把授权查询 sync 当作通知创建、绕过 DND 路由（`artifacts/r6/C1-review-3.json`）。已将 sync 改为只同步/清理缓存，创建仅由 gateway 通过对象授权与路由的 activity.created 触发。相关 context 切换新增 notification.policy.changed，使挂起通知取消，防止 DND 切换后的 fallback。合成真实 HTTP/WS＋假执行器覆盖 DND 重连零通知、回 home 新 routed 事件一条通知和移除；未执行系统通知。

第四轮 C1 RED：迟到 Claude 事件被任务层拒绝后仍覆盖实例健康（`artifacts/r6/C1-review-4.json`）。修复健康观测水位排序、changed 判定、任务失败与连接健康分离、取消后的迟到健康写入，增加三组实际 adapter/SQLite 负例。来源修复未改变 Web/浏览器或 Demo；核心门禁 `artifacts/r6/software-20260912T154223Z/results.json` 六项全部 exit 0（1,064 默认＋54合同，lint/typecheck/e2e/build）。三浏览器132项和225张截图仍使用上一完整 `software-20260912T152553Z` 记录，未重复执行，不能混称本次全套重跑。

圆屏原有基线：固件 build exit 0；gate-voice 在404项 Python测试中1项失败（test_repair20_ask_clear_retry_blank_and_exit），后续 Node/预览门禁未运行。原始日志 `artifacts/r6/s0/round-gate.log` 保留，尚未修复、不能算圆屏软件GREEN。

第五轮 C1 RED：同一 Codex thread 的旧请求迟到成功以完成时间入库，覆盖较新任务状态（`artifacts/r6/C1-review-5.json`）。已把观测时间移到请求开始，同线程请求世代拒绝被替换的成功/失败响应；不同 thread 并发保持独立，stop 清理世代。新增晚成功/晚失败及跨 thread 并发负例。

第五次修复后的核心门禁 `artifacts/r6/software-20260912T154853Z/results.json` 六项 exit 0，默认1,067项、合同54项。未受来源适配器修改影响的三浏览器/截图继续采用 `software-20260912T152553Z`，未重跑。

第六轮 fresh、零上下文只读 C1 review 为 GREEN。HEAD eec5d6c612bc6f1af8240de5b3a9de8cc4938010，git-diff-v1 5a5cd765fc8e5fd6ee1524b1f6b96ed1ec9fa81522d6d3533444a559d2b52434；复核无漂移。前五轮 RED 保留。该结论仅覆盖 C1 合同，后续原生/跨仓修改仍须最终全候选独立验收。
