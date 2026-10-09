# Anyvia 完整升级实施台账

本次唯一实施入口：`docs/plan/2026-10-09-complete-implementation/START-HERE.md`。
开始日期：2026-10-09。状态：in_progress。尚未形成 RC、未整体验收、未上线。

## 恢复与基线

- 初始源码 HEAD：`706e01b3c61cfb5fc6c380b6ff7c6ce88b9e7827`；基础实现检查点：`f6765851c569dda7601317b002c93df6f51f4397`。其后检索增量仍在工作区；检查点不是验收候选或 RC。
- 开始时已有未跟踪目录：`design-demos/`、`docs/plan/2026-10-09-complete-implementation/`，保留原状。
- 源码恢复包：`artifacts/complete-upgrade-recovery/20261009/source.bundle`，SHA256 `8B0B39A60DB16977627CC83D04A464BD8FB0C5BF0B1545440E138B8C9ED551DB`。
- 用户输入恢复包：`artifacts/complete-upgrade-recovery/20261009/user-inputs.tar`，SHA256 `D9608F7E835638571DDF471887CD8F7DEEC0634FF1370A935F99C9E8491EACDF`。
- 未修改日用 `.env` 或 `data/`；数据恢复点需在实际迁移前使用一致快照建立，源码归档不代表数据备份。
- 已完整阅读 START-HERE、baseline README/00—09、四路最终复核、experience 10—15、接入研究核对；历史原型证据仅用作设计依据。

## 实施与证据目录

`docs/implementation/2026-10-09/` 保存需求追踪、支持矩阵、外部依赖、决策、威胁模型、官方研究、基线盘点与证据索引。尚未生成的文件不视为已完成。

| 工作包 | 状态 | 当前工作 |
|---|---|---|
| W00 | in_progress | 来源归档、代码/运行盘点、现有门禁、官方接入核查、完整追踪 |
| W01 | in_progress | 领域合同、安全不变量与威胁模型 |
| W02 | in_progress | legacy 入口依赖解析/参考原型 lint 修复；工具链隔离实测；持久出站底座 |
| W03 | in_progress | 已接生产 Owner API 的加密资料、来源/候选/删除/空间；TXT/Markdown/JSON 候选导入接线；完整性能、密钥和历史往返仍待完成 |
| W04 | in_progress | 最终出站授权/预算底座；Case/委托/本人请求尚未实现 |
| W05 | not_started | 等待处理/披露合同与受控 MCP 接线 |
| W06 | in_progress | 正式 React 个人资料与文件导入页面接真实 API，尚非完整首页/onboarding/成果 |
| W07—W17 | not_started | 按冻结依赖推进，未以历史证据结项 |

## 分工与写入边界

- 主 agent：生产代码、集成、主台账、最终证据核对。
- provider_research：`provider-research.md`，只读官方接入研究与仓内现状。
- baseline_inventory：`baseline-inventory.md`、`test-results/complete-upgrade-baseline/`，盘点与旧基线测试。
- traceability：requirements/support-matrix/external-prerequisites/decisions/evidence-index/threat-model、追踪校验脚本及测试。

最终四角度实现 review 尚未开始；现阶段分工不等于最终独立验收。

## 下一步与未关闭条件

继续 W00 工具链证据，集成和复核个人资料 UI 与出站底座，然后推进全对象登记、密钥/导入/检索、Case/委托/本人请求及 MCP/连接器。详见 personal-foundation.md，不把当前增量作为完整 W03 结项。

旧基线：102 个 Node 文件、1323 pass、2 macOS skip；初始 gate 在 design-demos lint 失败，已修复参考目录边界。2026-10-09 19:27 整合 pnpm gate 通过：112 个 Node 文件，1401 pass、2 macOS skip；包含 build/lint/typecheck/client/boundaries/traceability。真实 Chromium 资料丢失ACK重试、PWA同源离线与文件导入共3项通过；隔离 e2e 通过。精确命令与源码/制品指纹见 evidence-index.json。原型历史证据不作新验收。

dot、Grok Bot、Muse 的官方资料方向已分别调查；真实账号/审核及反向控制仍 unverified/blocked_external。支持矩阵保留三项 required；无真实 provider PASS。

真实 provider 账号/平台审核、原生设备/证书、真实备份后端、5 位试用者、至少 7 天代表性观察与最终上线目标/窗口均需证据核实；未具备条件不计为 passed，也不停止独立可实施工作。

## 当前持续推进点（2026-10-09 19:33）

- W03 持久有效期时钟保护正在实施：readonly高水位、save/confirm/dispatch/import共享固定操作时间，防止重启回拨复活。此增量尚待整合回归，不沿用19:27的通过结论。
- 三引擎首次回归：Chromium 82项通过；Firefox/WebKit缺浏览器导致失败，已按锁定Playwright版本下载，待复跑这两个引擎。
- 原生增补首次失败为cc缺失；已在artifact隔离目录准备校验过的LLVM23.1.2并验证真实ASan/UBSan探针，两组原始固件测试3/3通过。复跑命令见local-c-toolchain.md。
- 独立增量review已修来源遗漏/删除擦文、重启时钟授权复活、测试指纹、丢失保存ACK重复条目；导入安全review6项通过。保留未保存草稿切后台清除的限制，加密草稿恢复未完成。最终四角度review仍未开始。
- `docs/implementation/2026-10-09/evidence/` 保存压缩原始result.json与原始日志副本，避免只依赖被忽略的test-results；失败证据不覆盖。全部候选SHA/签名RC/上线验收仍为空。

## 当前持续推进点（2026-10-09 20:03）

- CLOCK-01/02 已修并独立8/8复验：旧库与当前vault/dispatch共同持久下界，失败业务不回滚已观察时间；回拨仍允许本地收紧撤销/取消，unknown预算不释放。详见review-clock-increment.md。
- `20261009T114929661531Z-clock-ui-full-regression`：gate通过（113文件1417pass/2平台skip），tooling311、smoke1、native4通过；三浏览器202pass/4fail，故full失败且e2e未运行。执行期间独立测试补入，sourceChanged=true；构建引起artifactChanged=true。不得将此记录当冻结候选验收。
- 4项浏览器失败：Firefox/WebKit导入空间加载竞态正修复；WebKit语音baseline测试时序与Blob媒体兼容正在独立诊断。Windows WebKit实测HTTP WAV可播放、Blob/data WAV失败，未扩大凭据URL或伪造playing。
- UI-GEN-01已实现统一接收status时清理旧代次敏感状态，新增确定性GET响应屏障测试，待新构建三引擎验证。导入页仅在空间就绪后挂载，文件读取代次与请求预览代次拆开，待验证。
- W03加密不可变资料历史正在实施：backend归provider_research；历史全页组件/浏览器测试归traceability；HTTP/合同/API索引与集成测试归主线。迁移仅保留实际现存版本，不伪造旧正文；全部历史删除和旧写者拒绝必须验证。
- 下一次整合先跑历史/clock/import受影响服务HTTP与三引擎UI，再补必要全仓门禁。最终四角度、签名RC、真实provider/设备/备份、试用与7天观察仍未完成，不得宣布完整升级。

## 当前持续推进点（2026-10-09 20:14）

- 历史增量整合gate通过：`20261009T120928647991Z-history-integrated-gate`，116文件1440pass/2macOS skip；build/lint/typecheck/client/boundaries/traceability均通过，sourceChanged=false，构建导致artifactChanged=true。
- 资料代次/导入真实三引擎6/6与历史全页三引擎3/3通过，测试期间source/artifact都未变；历史独立安全review5/5通过。UI-GEN01/02经独立复核关闭；不会借此关闭完整W03或真机验收。
- Windows Playwright WebKit26.5的两条Blob音频测试仍真实失败，HTTP WAV对照可播放、无WebAudio fallback；baseline拦截时序已修。详见webkit-media-compatibility.md，不跳过或冒称Safari真机通过。
- 版本历史已实施：不可变密文、真实迁移缺口、旧写者拒绝、原子擦除、只读Owner分页API和完整页面。源文件及证据字节保留规则加入.gitattributes，避免检出换行转换破坏冻结输入/日志hash。
- 后续W03检索按冻结合同：默认严格vault仅解锁后内存索引，不持久化明文FTS/vector；完整10万数据/1GiB索引缓存/并发与延迟预算仍待实施验证。其余工作包和外部验收范围全部保留。

## 当前持续推进点（2026-10-09，基础检查点之后）

- 检索增量正在接线：Owner分页检索/重建合同、真实HTTP端点、UI进度与分页、纯内存索引、事务变更序号。尚未构建验证，不能沿用历史增量gate结论。
- 默认共享索引预算512MiB、每批至多32条/约8ms；多空间缓存和预算耗尽调度正接受独立复核。实际总内存、十万条和API延迟仍未取得通过证据。
- 压测生成器已规划100000条当前资料/20空间/中英各半/10%历史失效冲突；只执行了plan，未生成或测量。当前机器约28.8GiB内存，不等同8GiB参考节点；尚未接线的10GiB附件、Case事件和真实Agent连接不得用替代物结项。
- 历史检查点后隔离e2e与native回归通过，证据为`20261009T121603705611Z-history-e2e`、`20261009T121621362432Z-history-native`；已归档原始日志。归档61项包含失败/诊断记录，不代表61项验收通过。
- 当前分工：provider_research负责搜索服务/索引/变更触发器；traceability负责搜索UI和三引擎测试；baseline_inventory负责独立资源安全复核与压测生成器；主线负责协议/HTTP/API台账及整合验证。最终四角度review仍未开始。

## 当前持续推进点（2026-10-09 20:37）

- 搜索HTTP分页/权限/游标测试通过；新增搜索UI三引擎3/3通过。旧资料旅程首次8pass/1fail，揭示同代locked轮询会清空输入中的恢复口令，保留原始失败证据。
- 锁态poll问题先以真实GET响应屏障复现，再修统一status接收逻辑；三引擎3/3通过，旧资料/导入/历史三引擎9/9通过。均对应稳定源码/制品；不以模拟状态或时间代替真实轮询。
- 服务增量8文件92/92通过，`20261009T123502349532Z-personal-performance-safety-fixed`：出站按最多100个指定ID读取当前加密正文；context分组线性遍历；删除反向邻接遍历，仍原子清历史和来源/队列；本地提交立即销毁过时索引，跨SQLite连接在下一status/search/build检测水位清理。
- `20261009T123648197877Z-search-integrated-gate`通过：119文件1452pass/2macOS skip，含build/lint/typecheck/client/boundaries/traceability。sourceChanged=true：逐文件核对唯一变化是执行期间更新的本台账`IMPLEMENTATION-STATUS.md`，生产/测试/构建输入未变；artifactChanged=true来自构建。保留原始标志，不称冻结候选验收。证据已归档73条（含红测、失败与诊断），不是73项产品验收。
- 尚缺十万资料压测、实际总索引/缓存预算与8GiB参考节点、附件、完整历史往返、OS密钥材料保护与后续W04—W17。独立搜索审查继续；最终四角度review尚未开始。
