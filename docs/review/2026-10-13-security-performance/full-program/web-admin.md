# Web、Owner 与官网完整实施和调查方案

日期：2026-10-13。本文件只制定方案，没有修改业务代码、运行生产负载或访问真实服务/用户数据。所有功能、响应合同、权限和用户操作含义保持不变。W-01/W-02/W-03/A-01 沿用原发现编号；PF-F1/F2/F3 沿用性能补查编号；WA-M 编号是调查工作包，不是新增已证实缺陷或安全等级。

证据入口：[Web 方案](../plans/web.md)、[Owner 方案](../plans/admin.md)、[Web cross](../raw/web-cross-review.md)、[Owner cross](../raw/admin-cross-review.md)、[前端补查](../performance-followup/raw/frontend.md)、[前端与制品 cross](../performance-followup/raw/frontend-packaging-cross.md)。冲突时采用 cross 的收窄结论。以下目标是未来验收门槛，不是已经测得的性能。

## 执行前置与共享验收规则（WA-00）

WA-00 是 [共同基础 FP-01/FP-02](foundation-and-execution.md) 的 Web 落地说明，不另计一个发现或正式优化项；长期运行与调度使用同文件 FP-03/FP-04，范围限制使用 [覆盖边界](coverage-boundaries.md)。主登记将六个主责实现包、四个 WA-M 调查包分别登记，PF-F2/A-02仅关联联合验收，避免重复计数。

先读取 `C:/WorkSpace/AGENTS.md`、候选仓规则和贡献指南，记录 HEAD、dirty 文件摘要、锁文件摘要、操作系统/浏览器、实际 `process.version`、`process.execPath`、包管理器版本，以及 root/apps/web 的 `@anyvia/contracts`、`@anyvia/client` realpath。历史检查发现这四处 junction 指到 `C:/WorkSpace/Anyvia-theme-20261011-1630`；实际 Node 24.21.0 与 profile 横幅 22.23.2 不同，而 `.node-version` 指定 22.23.2。这些是当时证据，执行时重新核实，不能凭横幅判定版本。只在独立候选建立正确依赖，不重装正在使用的 checkout，也不删除现有 junction。

以同一候选重生成合同并构建 SDK，固定本仓依赖来源。诊断可用 Vite `write:false` 或独立 outDir，但 `runtime-notice-inputs` 插件仍会写原 dist，必须隔离其输出或在诊断模式禁用；记录所有 alias、插件差异。既有 4,883,946 B Owner 初始 JS / 560,336 B gzip 是“本仓源码+现有 generated+显式 alias+Node24”的诊断数据，不能当 Node22 完整发布基线。三套 schema 有重复的源码事实独立成立。

所有实验使用 synthetic ID、固定假身份、内存 HTTP/WS 或隔离本地 fixture 服务；浏览器默认阻断非 fixture origin，禁止读取 `.env`、真实日志、真实备份、真实账号及部署端。外部部署 headers 留为需另行授权的证据空白，不为补齐报告访问线上。计数门槛直接判定；时间/内存使用同机同浏览器同样本至少 5 次冷/暖各组，报告原始值和中位数，样本不足不标 p95。浏览器任务至少 Chromium，涉及 abort/worker/SW/离线需补 Firefox/WebKit 或明确未验。桌面内嵌 WebView 单列，不用浏览器结果替代。

每个实现包按“可复现失败或基线 → 最小实现 → 合同回归及证据”拆提交。SDK 修改走权威 `packages/client/src`，生成制品通过脚本，不手改 `web/client.js`/兼容 facade。运行受影响测试、类型检查、构建和 `check:web-client`；合同生成改动额外执行 architecture-package、contracts、workspace/boundary 检查，再按贡献指南执行规定门禁。含价格检查/外部网络的总门禁须先核实其离线能力，不能为跑门禁访问真实服务。失败和未验如实列出。

WA-00 可复制实施 prompt：

```text
执行 full-program/web-admin.md 的 WA-00。只建立独立、可重现的候选与离线合成测量基线，不改业务行为。读 C:/WorkSpace/AGENTS.md 和仓库规则，记录 HEAD/dirty hash、实际 Node execPath/version、锁文件、四处 workspace 包 realpath；修正仅限独立候选，不碰活跃 checkout。重生成本仓合同/SDK，构建分析隔离 runtime-notice-inputs 的写入。输出 Device/Owner 的入口及递归静态依赖、动态 chunk、worker、CSS/map、gzip/br 字节和模块清单及可执行测量脚本。不得访问真实服务/用户数据。历史 alias+Node24 数字只作参考，不标为本次基线。提交仅包含必要测量工具和报告，交代未测浏览器/宿主。
```

## 已有证据支持的实现包

### W-01：普通 JSON 请求的总期限和代次取消

- 入口：`packages/client/src/client.ts`、`session.ts`；调用端 `apps/web/src/device/assistant.tsx`、`tasks.tsx`；回归 `tests/device-client.test.ts`。媒体/health/quota 已有期限，不能笼统重写。
- 设计：由 client 持有身份代次 AbortController；bind/invalidate/stop 中止旧代次。请求组合 caller、代次、操作 deadline，覆盖 headers 和 body 读取，finally 清 timer/监听器。优先小型显式组合函数以统一 abort 原因和目标 WebView 兼容性；仅在平台矩阵通过后选原生 AbortSignal.any/timeout。普通读取与写入期限分别配置并记录依据，保留既有专用期限。超时写操作进入现有结果未知流程，沿用 request/turn ID，不新建 ID 自动重发。
- 拆分：先加 headers/body 双挂起及 ID 夹具；再实现 lifecycle；最后核 SDK 生成物及宿主 busy 终态。前置 WA-00；与 W-02 同一实施者串行，避免修改同一状态机。
- 量化验收：虚拟期限 D 到达后下一次受控事件循环请求 settle；stop/caller abort 同样 settle；无残留 timer/listener；每次用户动作最多一次业务 POST，原 ID 不变。新代次请求成功，旧响应提交次数为 0。并测 deadline/撤权同时触发、body 错误及重复 stop。
- 风险/回滚：期限过短误报慢请求，保留可调的操作策略；不以无限期限回退。组合实现可回退为更简单受测 helper，但仍保留旧代次 abort、期限和结果未知语义。

```text
实施 W-01，严格遵循 full-program/web-admin.md 的 WA-00 和 W-01。修改 packages/client/src/client.ts/session.ts 的普通 JSON 生命周期，合并 caller、身份代次与覆盖 headers/body 的总期限，清理所有监听器和 timer。保留专用媒体/health/quota 行为及迟到结果隔离；写操作保持原 request/turn ID 与结果未知语义，禁止自动重复 POST。先写合成双挂起/并发撤权测试，再实现，再生成 SDK 制品并检查漂移。报告各操作期限依据、abort 数、残留资源和 Device/WebView 验证范围。不能访问真实服务、账号或用户数据。
```

### W-02：保留单飞同步期间的尾随事件

- 入口：`packages/client/src/client.ts` 的 sync、`session.ts` 的 synchronize；`tests/device-client.test.ts`、与 `tests/sync.test.ts` 的协议夹具协作。前置 W-01 的清理边界。
- 设计：同一代次 in-flight 收到新同步触发时置 dirty；本轮原子提交后从权威 cursor 继续 delta。只允许一个传输；每次轮次开始消费 dirty，轮次中的新事件重新置位。推荐最多连续 2 轮后让出事件循环再按 dirty 调度，不能到上限就丢 dirty；持续风暴停止后必须收敛。错误保留可重试状态但不得无界即时重试；stop/换身份清 dirty 和排程，禁止自行复活。统一完成通知，避免把调用次数当完成次数。
- 拆分：暂停 snapshot 水位后注入唯一通知的失败夹具；实现 dirty/rerun；补 delta 尾页、风暴/错误/代次回归及 Device/桌面消费验证。
- 量化验收：单次事件落在 snapshot 或 delta 最后一页窗口且其后静默，释放 gate 后最多一次必要补查即可包含该变化；并发 sync HTTP 最大值 1。10,000 条 burst 不产生 10,000 个并发请求，无丢失的末尾唯一事件；有让步机会；stop 后新请求数 0。失败不得在无新事件/策略触发下自旋。
- 风险/回滚：风暴永久 dirty 导致繁忙；保留串行调度和让步，可调整连续轮数，不能回到吞尾随事件或用全局高频轮询遮盖。完整快照不可提前变为权威缓存。

```text
实施 W-02，先读 full-program/web-admin.md 的 WA-00/W-01/W-02。对真实 DeviceClient/DeviceSession 建内存 WS+Response 夹具，snapshot 固定水位后只发一条通知再释放响应；另测 delta 尾页。实现同代次 dirty/rerun 单飞与有界连续轮次让步，保留剩余 dirty，stop/撤权不得复活。验证最大并发1、末尾静默收敛、10k事件风暴可让步、错误无自旋和旧响应零提交。不要加高频全局轮询。业务语义不变，生成并检查 SDK 制品，不访问真实服务/用户数据。
```

### W-03：分页去重索引增量维护

- 入口：`packages/client/src/cache.ts`；`tests/device-client.test.ts`。前置 WA-00，可与 A-01 独立推进；后端每页全快照扫描由后端计划独占。
- 设计：pending snapshot 拥有 items+keys Set，同一轮 begin/append/fail/reset/commit 原子维护；每页只检查和插入新键，最终 Map 提交保持线性。先整页验证再追加，或异常立即废弃整个 pending，不能出现半页可继续提交。
- 拆分：操作计数夹具 → 增量 Set → 重复/乱序/失败生命周期回归。1k/5k/10k、每页50计 key 检查/插入与 commit 次数，总计应为 cN+O(页数)，10k/5k 比不超过 2.2（固定口径），最终列表与基线等价；记录额外 Set 峰值，不许超时换成删除去重校验。
- 风险/回滚：Set 不释放导致保留对象，必须 reset/fail/commit 后不可访问；可回退索引实现，不能撤掉同页/跨页重复拒绝、offset 检查和原子提交。

```text
实施 W-03：遵循 full-program/web-admin.md 的 WA-00，给 SyncCache pending snapshot 增量 keys Set，begin/fail/reset/commit 同步释放。保留完整快照原子提交和所有重复ID/offset校验。用1k/5k/10k合成项、页长50记录实际key操作计数，证明累计线性及列表等价；补空中间页、同/跨页重复、错误offset和重启。报告内存代价；不改后端同步算法，不访问真实数据。通过SDK构建与生成物漂移检查。
```

### A-01：Office worker 展开前预算，以及解析韧性回归

- 入口：`apps/web/src/owner/personal-artifacts-document.ts`、`.worker.ts`、`-client.ts`、`personal-artifacts.tsx`；`tests/personal-artifacts-document.test.ts`、`tests/helpers/artifact-documents.ts`。前置 WA-00。
- 设计：Word/Excel/PowerPoint 共用 bounded text builder；每次添加单元格/共享字符串引用/标题/分隔符之前扣减预算。保持现有 8,388,608 UTF-16 code units 上限的可接受范围，明确它不是 8 MiB 堆内存。按 code units 加总并记录 UTF-8 投影字节；若引入独立字节拒绝阈值，需证明不意外拒绝原合法中文/emoji 文件，不能默默收紧业务上限。分块 TextEncoder 或码点累计避免“为测字节先拼巨串”。单片段、所有 sheet/page 总量共用预算，worker 只发有界结果或结构化错误。保留主线程二次验证、ZIP解压预算、CRC、宏/XML拒绝、10秒终止和取消。
- 拆分：CRC 正确共享字符串膨胀样本 → builder 与三格式接入 → 浏览器 worker 消息/终止回归。附加 ZIP central/local 头不一致、重名条目、截断/非法offset 用合成文件评估当前行为；未证明漏洞，不提升等级。若需新增拒绝规则先确认文档兼容合同，再单独提交，不能借性能任务改格式业务。
- 量化验收：N−1/N/N+1 code units 边界，含中文/非BMP、跨sheet累计；超限成功消息数 0，超限前拒绝追加；全部成功消息长度≤N。正常公式仅显示缓存值，不计算。取消/锁定后 worker 活跃数回到0、旧结果提交0；真实浏览器记录峰值，不能把字符串长度当 RSS。
- 风险/回滚：分隔符漏算及代理对计数错误；预分配/分块可替换，但任何回退都保留生产方严格上限。格式拒绝规则可独立回退，不能回退到无界展开。

```text
实施 A-01，按 full-program/web-admin.md 的 WA-00/A-01 为三种 Office 格式加入共享有界输出构造器，在每次展开共享字符串/分隔符/标题之前检查总UTF-16 code units，保留现有可接受范围并明确单位。禁止先生成大字符串再截断。保留主线程二次检查、CRC/宏/XML防护、10秒worker终止。用纯合成CRC正确ZIP测试边界、跨sheet、中文emoji、公式缓存、锁定取消和超限零成功消息；中央目录一致性仅作韧性调查，未证问题不得称漏洞或擅自收紧格式。记录浏览器与Node shim证据区别，不访问真实文档/服务。
```

### PF-F1：合同生成拆分和页面按需加载

- 入口：`scripts/build-architecture-package.ts`、contracts package exports/generated、`packages/client/src/client.ts`、`apps/web/src/device/resources.tsx`、`apps/web/src/owner/responses.ts`、`main.tsx`、`apps/web/vite.config.ts`。前置 WA-00；合同入口变更需要 SDK/所有消费端统一构建回归。
- 设计择优：先生成 schema依赖图、入口可达图和重复模块清单。优先单一共享 ESM validator 源+按合同族命名导出，生成时静态引用具体验证器，保留兼容入口为 re-export。若 Ajv standalone 生成限制导致跨族共享不稳定，采用共享 schema基础模块+分族 registry，比较初始/交互字节和重复 code。不能将 CJS 全 registry 简单换名后宣称 tree-shake。Owner 路由 React.lazy/Suspense 并保留路由状态、错误边界、键盘焦点及加载失败重试；需要同步验证的响应不可等返回后才任意跳过校验，按操作先加载其验证器。PDF 已经动态 chunk/worker，保留，不计作新增首屏减负。
- 拆分：可重现 chunk 清单/非法payload基线 → 生成器/exports兼容与等价验证 → Owner页面和对应response registry拆分 → 冷路由/离线/制品回归。Device同步关键路径验证器首包保留，非关键资源按使用加载。
- 量化验收：所有既有有效/非法 fixture 接受结果100%一致；同schema共享实现不被 index/r6重复内嵌。比较初始递归静态依赖raw/gzip/br和点击后增量，试验目标为 Owner初始raw下降≥30%、Device≥15%，未达则解释构成并择优，不靠删校验凑数；路由第一次可操作中位数不得回退>10%，若噪声覆盖该差额则加样本而非判定。空壳加载不能冒充可操作。PDF chunk首屏请求仍0；全部路由冷加载/失败重试/离线边界通过。
- 风险/回滚：动态 registry破坏同步API、shared chunk使一个页面变更全部失效、离线缺 chunk。兼容 exports保留，按生成器和路由分别可回退；回退不删验证。若体积下降但关键交互变慢，关键组预载/合并，择优以真实使用路径总成本而非chunk数量。

```text
实施 PF-F1，先执行 full-program/web-admin.md 的 WA-00，重新建立真实候选基线。分析 schema依赖、入口可达与index/r6重复，生成共享ESM验证器及兼容re-export，按合同族拆registry；完整保持有效/非法payload判定。Owner页面lazy须同步处理其响应registry、加载错误和离线，Device保留同步关键校验。PDF已经lazy，不当新增优化。分提交交付生成器、路由、测量证据；列初始递归静态/按需/worker/CSS字节及交互时间，对照Owner30%和Device15%的试验目标，收益未达如实解释而不删校验。禁止访问真实服务或用户数据。
```

### PF-F2：公开静态资产交付协作包（后端主责）

- 入口：后端 `apps/gateway/src/gateway/static.ts`、`protocol-adapter.ts`、构建制品；前端 `vite.config.ts`、`draft-offline-plugin.ts`、HTML/SW。事实为静态响应继承全局 `no-store`，不是完全没有缓存策略。前端不与后端重复实施服务代码。
- 设计合同：只允许明确白名单、内容hash的公开JS/CSS等覆盖 immutable；个人API、带身份响应保留 no-store。HTML/SW重验证；Owner动态主HTML按其敏感边界保留 no-store，不能笼统公共缓存。构建期br/gzip和identity变体，正确 Accept-Encoding/q=0/Vary/Content-Length/ETag（按编码变体）/304；仅在identity被请求协商允许时回退identity；若所有可提供编码均不被接受，则按后端PF-F2约定返回406，不绕过q=0。优先异步文件读取/流，若选内存cache则限总字节并按制品版本失效。不得缓存私有附件或扩大SW allowlist。
- 拆分：前端产物manifest与编码fixture → 后端实现独立提交 → 前端冷/热/SW/更新联合验收。前置 WA-00；PF-F1先定最终chunk结构；可先固定HTTP合同并行工作。
- 量化验收：冷请求解码后字节hash与原文件完全一致；warm immutable同资源不重复传body，条件重验证304 body为0；编码拒绝、无可用压缩、代理模拟路径均正确。敏感API/Authorization请求进入公共cache数0；直接本地gateway与本地模拟代理两组采集实际wire bytes/读盘次数/event-loop delay，不能以压缩估计当实测HTTP。并发1/10/50合成静态请求比较，错误率0。
- 风险/回滚：错Vary/ETag导致内容混用、旧HTML新chunk不兼容；编码/immutable可单独关掉回identity/no-store，保持精确白名单和授权规则。回退服务与前端manifest成套验证。

```text
执行 PF-F2 的前端协作与联合验收，按 full-program/web-admin.md 的 WA-00/PF-F2，先与后端计划明确服务代码唯一owner，禁止重复改同文件。交付公开hash资产manifest、HTML/SW分类及编码变体fixture；验本地隔离gateway/模拟代理的cold/warm、q=0、ETag/304/Vary、解码hash、离线升级与并发。静态原来继承全局no-store，优化只能特例公开hash资产；敏感API/Owner动态HTML和Authorization禁止公共缓存。报告实际传输与同步读盘变化，不接触真实网关/CDN/用户数据。
```

### PF-F3：Owner 周期刷新不抢占仍有效的本轮

- 入口：`apps/web/src/owner/personal-workspace.tsx`、`client.ts`；`tests/personal-workspace-ui.test.ts`、`personal-workspace-browser-fixture.ts`。慢10秒周期被8秒interval反复抢占已由真实组件合成时钟复核，非真实服务延迟结论。hidden路径原已取消，不能称所有后台持续轮询。
- 设计：优先保留8秒节拍但 tick在in-flight时跳过/合并一位pending，完成后最多跟进一轮；另一选择是完成后8秒定时，资源更少但可见状态刷新延迟会增加，只有满足现有新鲜度合同才选。保留单轮15秒总期限、vault→spaces→vault lifetime核对；identity/权限失效/hidden/unmount立即abort。手动强制刷新、mutation后的失效刷新与周期tick分开，前两者可按现有语义取消旧轮；UI观察缓存不能作mutation expected权限值。
- 拆分：10秒饥饿/20秒挂起组件测试 → 调度器 → lifecycle与空间切换回归。前置 WA-00，可独立于W-01，因为OwnerClient为另一通道。
- 量化验收：10秒轮次在首次15秒期限内提交一次空间；20秒挂起15秒内进入明确终态；同一provider最大in-flight周期1，周期tick造成有效轮次abort为0，hidden期间新增周期请求0，旧代次提交0。快响应情况下每8秒最多一轮3请求（1350/小时前台标签为理论上界，不含初始、手动及子页请求），不承诺仅修饥饿就降低该上界。
- 风险/回滚：manual与周期混用导致取消语义丢失；可回退为简单单飞跳过，而不能恢复每8秒无条件abort。别为省请求删除前后vault核对。

```text
实施 PF-F3，按 full-program/web-admin.md 的 WA-00/PF-F3 修 PersonalWorkspaceProvider：周期tick合并/跳过in-flight，保留15秒总期限，显式区分manual/mutation失效与周期刷新。保留vault→spaces→vault权限lifetime、generation、hidden/锁定/unmount取消及内存清空。虚拟时钟验10秒周期能提交、20秒挂起15秒终态、周期abort0、并发周期1、hidden请求0、旧代次提交0；再补真实React浏览器fixture。快网1350请求/小时是原静态推算，不伪称已节省。禁止真实服务/用户数据。
```

### A-02：备份响应性的 Owner 联合验收

根因和实现由后端计划负责。前端入口从 Owner 当前备份页面搜索 `backup` 路由/操作确定，服务入口为 `apps/gateway/src/backup-cloud/owner-http.ts`；不能凭按钮“取消中”判服务已取消。前置后端异步hash/verify/restore候选及其取消合同。提交拆为 synthetic备份进度fixture、Owner联验两步。隔离大文件夹具并发读进度/取消/锁定，记录从点击到服务确认的分段延迟、心跳丢失、UI timer最长延迟；采用后端同一量化门槛，不另造冲突SLO。取消确认前不得显示已取消；退出后旧进度提交0、私有详情残留0。风险是前端掩盖后台仍工作；回滚仅UI提交，完整性校验不能删除。

```text
执行 A-02 Owner联合验收，遵循 full-program/web-admin.md 的 WA-00/A-02。读取后端同编号候选、取消确认和延迟门槛，在隔离合成备份fixture下测试进度、取消、锁定/撤权、页面离开和迟到回调。记录点击/服务受理/实际停止三段时间；按钮显示不算后端取消证据。后端同步hash/verify/restore只由后端实施，保留完整性校验。报告真实宿主未验项，不访问真实备份、云账户或服务。
```

## 调查包：先测量，满足条件才转实现

调查也必须交付可运行fixture、原始指标和裁决；以下已同时提供调查prompt及调查成立后可用的条件实施prompt，不再等待以后补写方案。“未达立项阈值”保留证据与复测触发条件，不从总计划消失。以下数值是用于比较复杂改造的暂定试验目标，不是排除有价值小改的硬门槛，更不是已测SLO。对于小而确定、低风险的无效工作，即使节省低于这些数字，也可用工作量证据、实现成本和回归风险判断实施。第一轮基线若不适配，须在实验前解释调整；不能事后改口径隐藏回退。

### WA-M1：官网访问、样式与资产预算

入口 `anyvia-site/index.html`、`guide.html`、`styles.css`、`refinements.css`、`site.css`、`appearance.js`、`app.js`、`site.js`、`_headers`、实际引用assets。当前官网已有设计dirty，调查先冻结摘要，不覆盖设计改动。目录内未引用的大PNG不是首屏请求；现有静态引用136,018 B含被覆盖CSS引用，不是waterfall。491 B head主题脚本有防闪用途，不机械defer；未发现官网周期fetch，不虚构轮询问题。

方案：离线本地静态服务器提供identity/gzip/br对照；桌面/移动视口、亮暗主题、首页/guide、冷暖缓存、CPU节流记录真实请求链、LCP候选、CLS、首屏图片解码、CSS coverage与级联来源。仅当同一规则在全部主题/断点/交互被确认无效再合并样式；优先消除重复覆盖，后考虑关键CSS或按页CSS，避免后者引入FOUC。实际LCP图才考虑尺寸/srcset/preload；折下图保留lazy。候选预算以实测首屏关键JS/CSS/图像raw+compressed分别封顶，后续同场景增长>10%需解释；不以目录总大小作门槛。

比较目标：可移除CSS重复≥10 KiB raw或关键CSS≥15%且视觉零差异；或真实关键图传输/解码占首屏预算≥20%且候选改善可操作/LCP中位数≥10%。未满足时仍保留预算门禁；已确认无效且可低风险移除的较小重复可单独实施，不强行引入关键CSS分流等复杂机制。提交依次测量脚本、预算清单、达标后单一优化；回滚单一CSS/图像提交。量化验收所有断点主题截图差异人工核实、无新增布局偏移、交互/锚点/语言/可访问性无回退。线上CDN/header始终标未验，当前授权不访问。

```text
调查 WA-M1，读 full-program/web-admin.md 对应章节，只用当前官网源码和隔离本地服务器。固定dirty摘要，测首页/guide、亮暗/移动桌面、冷暖、CPU节流的waterfall、CSS coverage、LCP/CLS和解码，不把未引用PNG或目录字节算首屏，不机械defer主题脚本。提交可复现脚本、分类型预算及候选方法对照；以10KiB/15% CSS、20%关键图占比与10%改善作复杂优化比较目标，小而确定的无效工作另按成本/风险评估，不因未达数值而排除。当前只调查，不改官网设计、不访问线上CDN/真实数据；若成立生成可复制的最小实施prompt与回滚点。
```

### WA-M2：隐藏 Device 的保活与多标签/同页轮询协作

入口 `apps/web/src/device/device.tsx`、`packages/client/src/session.ts`、Owner `main.tsx`、`personal-workspace.tsx` 及实际挂载子页。`active=false`只隐藏Device，session为Owner通知/历史动作保留；60秒source/desk/usage刷新看document.hidden而不看active。Owner页面静态import不代表所有子页同时mount；PF-F3 hidden已有停止。前置W-01/W-02/PF-F3，避免重复统计已修生命周期问题。

测量矩阵：active真/假×document可见/隐藏×inbox/source/desk/usage×1/2/5标签，模拟15分钟稳定与单次更新、通知点击/历史动作、锁定/换身份/leader标签销毁；分别数WS、heartbeat、sync、vault、spaces、timer、活跃请求及恢复到可用时间。必要消息、UI观察和无消费者轮询分别归因，不能用全部断网制造节省。

候选优先级：①仅暂停active=false无消费者的页面附加60秒refresh，保留session通知并在激活时单次补查；②同一身份代次、同一tab共享只读观察in-flight，有限鲜度内复用，失效广播；③只有前两者仍有明显重复才考虑跨tab。跨tab优先广播失效提示/节拍协调；SharedWorker或Web Locks+BroadcastChannel leader只在目标浏览器/宿主支持与身份隔离测试通过时采用。不得广播token、私有响应或复用另一tab的mutation expected；无支持时安全退回独立会话。跨tab共享授权数据需要单独设计审查，不能默认同origin等于同身份。

测量参照：证明≥2个相同可合并读同时在飞，或active=false在15分钟仍≥10次无消费者附加刷新，并证明通知/历史动作不依赖该刷新。任何已证无消费者且可安全停止的小型poll均可独立修复，不必等次数达到10。跨tab复杂协调的比较目标是在5标签将相同只读请求数至少降50%，故障接管在既有刷新周期内且单次事件不丢、不重复业务动作；否则保留单tab方案。先交测量/合同→本tab最小修复→跨tab另案三个提交组；回滚协调层退独立session，保留权限/取消/W-02收敛。量化验收identity epoch间复用0、旧代次提交0、通知/历史动作结果100%等价、隐藏恢复一次合并补查。

```text
调查 WA-M2，依 full-program/web-admin.md 建15分钟虚拟时钟与浏览器fixture，矩阵覆盖Device active/document.hidden、4页面和1/2/5标签。分别计WS保活、附加refresh、Owner只读poll及消费者，验证Owner通知/历史动作，不能直接停Device session。前置W-01/W-02/PF-F3完成后再量。比较暂停无消费者poll、同tab观察单飞、跨tab只传失效提示三种候选；按章节立项条件给收益与权限边界。当前只调查，不广播私有数据/token，不访问真实服务；输出达标候选的实施prompt及独立回退设计。
```

### WA-M3：离线 shell 内容摘要和升级原子性

入口 `apps/web/vite.config.ts` 的 offlineShell、`apps/web/public/pcm-capture.js`、`draft-offline-plugin.ts`、Device/Owner离线入口。当前Device revision对文件名清单hash；同名public文件单独改变可能不反映在revision。已有network-first、安装cache.addAll和激活旧cache清理，因此不能仅凭命名方式声称用户确定得到旧代码。前置PF-F1/F2产物manifest合同。

实验：基线A与仅pcm内容变化B、仅HTML变化、hashed JS变化、安装中断/缓存配额失败、旧页面保持打开/多标签、离线启动各组合，用纯本地fixture观测注册更新、cache key、脚本字节与可操作状态。立项条件为内容改变未触发目标更新，或复现新HTML旧依赖/反向组合不可用，或同cache名称安装写入影响活跃旧版。若成立，优先revision覆盖全部allowlist实际内容摘要（public、HTML、静态bundle），安装到独立版本cache，全量成功后激活，fetch只从当前CACHE回退避免跨版本caches.match；是否延迟清理旧cache须依据旧tab测试。Owner离线草稿保留加密和独立scope，不合并缓存域。

拆分：双版本fixture → 内容manifest → 有证据才改激活/清理。验收仅pcm变化revision必变、未完成安装不破坏旧版本、完整安装后每个文件内容对应同一manifest、Authorization/API缓存0、离线草稿不丢。风险为新SW抢占旧tab和配额翻倍；按manifest独立回退服务与前端版本，不清用户草稿。调查交付明确“可复现/未复现/平台未验”。

```text
调查 WA-M3，遵循 full-program/web-admin.md，在隔离浏览器profile和本地fixture构建A/B离线shell，只改pcm-capture.js、HTML和hash chunk分别实验，并覆盖安装中断、多tab和离线。当前network-first不能直接称缓存失效，记录真实字节/cache版本和更新触发。若复现才制定包含所有allowlist内容摘要、独立版本cache与原子激活的实施prompt；不得扩大SW白名单或清个人草稿。当前只调查，输出三引擎/宿主未验矩阵，不访问真实服务/用户缓存。
```

### WA-M4：长列表、图片与媒体缓存的 trace 驱动立项

入口 `apps/web/src/device/device.tsx`、`inbox.tsx`、Owner实际热点列表、`personal-artifacts.tsx`、`apps/web/src/presentation/device.tsx`及其资源请求链。先沿导入图确认实际模块，不预设所有列表/图片都慢。前置PF-F1和W-03，否则bundle/同步算法会污染渲染归因。

用1k/5k/10k合成列表、连续20次切页/打开关闭预览、稳定媒体版本/更新/撤权，采DOM节点、React commit、>50ms主线程任务、滚动掉帧、解码次数、资源请求与heap回落。若长任务可归因列表且影响交互，先稳定memo/selector和避免重复cache.list，再比较分页（需保留业务可见性）与windowing；虚拟化必须保留搜索、焦点、读屏、滚动锚点。图像只对已证解码热点试缩略尺寸/createImageBitmap和对象URL生命周期；媒体只对已证稳定版本重复获取试授权epoch+id+version有界LRU/in-flight合并，撤权立即失效，不对私有资源作公共持久缓存。

热点测量信号：相同版本20次打开重复下载/解码≥2次且非合同所需；或稳定复现>50ms列表/解码长任务并能归因；或关闭后资源计数/heap呈持续增长（先排GC时机）。复杂缓存/windowing候选以对应工作量下降≥50%为比较目标；较小且确定有收益的资源释放/重复计算修复不受此数值排除。主交互中位数不回退>10%作为试验告警线，有明确上限（如最大条目/字节/并发，基线后定值并测试超过上限）。拆分测量→单热点最小修复→生命周期/无障碍回归，禁止一次给全产品虚拟化。回滚windowing或cache层，保留正常业务列表和权限失效。

```text
调查 WA-M4，按 full-program/web-admin.md 用合成1k/5k/10k列表和20次媒体/预览生命周期记录真实浏览器trace、DOM/commit/长任务、下载解码及回收。先归因再比较selector/memo、列表windowing、缩略解码、epoch+id+version有界缓存；根据真实热点、收益和复杂度判断；数值仅为复杂改造比较目标，不排除低成本的确定收益。PDF已lazy，不重复立项；私有媒体不能公共缓存。必须说明键盘/读屏/搜索/滚动锚点与撤权验证方法，输出候选量化收益/资源预算/回滚。当前只调查，不访问真实服务或用户附件。
```

## 顺序与收口

建议先 WA-00，再串行 W-01→W-02，W-03/A-01/PF-F3为独立小包；PF-F1先生成器后路由，PF-F2服务主责留后端，A-02仅联验。测量包全数建立基线，不因非最高优先级被遗漏；WA-M2依赖生命周期修复，WA-M3依赖最终manifest，WA-M4依赖同步与bundle稳定。WA-M1与官网设计改动以固定候选衔接，不争写文件。

交付账本每项写候选commit、前置状态、合成输入摘要、命令、原始计数、冷/暖字节与时间、功能/权限回归、回滚提交、剩余平台证据。实施项以验收通过收口；调查项以“证据支持实施，绑定已准备的条件实施prompt”或“证据不支持改动+原始记录+复测触发条件”收口。数值比较目标不排除低成本的确定收益。待测不能写成已修；所有待立项项的业务变更仍须在原授权范围内，不自动部署、不访问真实系统。

## 四个调查包的现成条件实施 Prompt

以下现在即可派发，但以相应调查记录已经给出候选、权限/产品合同和可信收益依据为前置。若前置缺失，执行调查模式并报告缺口；不能把阅读本prompt当作自动批准生产变更，也不要求再补写方案才能动手。

### WA-M1 条件实施

```text
根据已完成WA-M1的waterfall、CSS覆盖/级联、主题断点和资源预算，在独立候选实施证据支持的最小官网优化。使用full-program/web-admin.md的方案，已确认无效的较小重复也可低风险移除；不要为达到固定百分比引入复杂拆分。分别提交样式去重、实际热点图片尺寸/加载策略或按页资源改动；只选调查支持的分支。保留主题防闪、视觉/语言/锚点/可访问性。复测相同冷暖场景和全部主题断点，记录收益及回退点；不得改动未冻结的设计工作、删除未引用资产库或部署网站。
```

### WA-M2 条件实施

```text
依据WA-M2的消费者/请求矩阵，按full-program/web-admin.md先实施同tab内确定无消费者poll暂停与只读in-flight合并；保留Device session通知/历史动作、恢复单次补查、撤权和身份epoch隔离。仅当本tab方案后仍有明确收益且浏览器支持/故障接管已证时，按批准设计实现跨tab失效提示或调度协调；不广播token/私有响应，不共享mutation expected。每层独立提交，可安全退回独立session。验证1/2/5标签、隐藏/激活、leader关闭、换身份和唯一静默更新；数据回填/重复业务动作必须为0，不接真实账户。
```

### WA-M3 条件实施

```text
依据WA-M3双版本实验，在full-program/web-admin.md与PF-F1/F2最终manifest合同下实施离线shell升级修复。优先内容摘要覆盖所有公开allowlist文件并使用独立版本cache；只有实验支持时再改激活、旧tab兼容和清理策略。完整安装后才切新版本，未完成安装保留旧版可用；按当前版本cache读取，避免跨版本文件拼接。保持Owner离线scope及草稿加密、Authorization/API零缓存。验证只改pcm/HTML/hash chunk、quota失败、断网、多tab和离线冷启动；不清真实用户缓存，不部署。
```

### WA-M4 条件实施

```text
根据WA-M4中能归因的trace选择一个最小热点实施：先selector/memo去重复，再考虑列表windowing；图片按展示尺寸缩略解码，媒体仅在同授权epoch/id/version做有界复用。用full-program/web-admin.md的候选设计，不因未达50%试验目标排除低成本的确定收益，也不为目标改业务可见数据或削弱校验。缓存条目/字节/并发上限必须明确并测溢出清理；撤权/离页/换身份无旧内容回填。列表保留键盘、读屏、搜索和滚动锚点。分提交并复测工作量、交互和内存回落，不访问真实附件或生产服务。
```
