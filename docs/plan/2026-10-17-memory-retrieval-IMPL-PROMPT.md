# Anyvia 记忆检索首批完整实施 Prompt

将下方正文发给新会话即可。此文件是实施交接，不表示当前会话已开始产品修改。“完整”指按门槛完成 P0a→P0b→P1 的实际产品链；P2/P3 是条件扩展，不因本文自动进入。

---

请在当前会话直接承担实施，将 Anyvia 记忆检索方案的首批 P0a、P0b、P1 连续推进至可验证交付；不要只重新研究、写计划或只完成排序函数。先验证需求，再按既定门槛投入。必要条件未成立时停止受影响阶段，报告事实和缺口，不能为“全部完成”绕过门槛。

## 1. 工作坐标与先读材料

仓库：`/Users/wangyixiao/WorkSpace/Octoooo`。
交接时 HEAD：`7fd9c37e021af733ff7cc9a378a21e1a317419aa`。这是坐标，不代表工作树干净或新会话仍未漂移。开始时核实 HEAD、git status、AGENTS.md 与当前任务占用。

完整读取：

1. `/Users/wangyixiao/WorkSpace/Octoooo/docs/plan/2026-10-17-memory-retrieval-and-evolution.md`
2. `/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-10-17-memory-retrieval-cross-review.md`
3. `/Users/wangyixiao/WorkSpace/Octoooo/docs/plan/2026-10-09-complete-implementation/START-HERE.md`
4. `/Users/wangyixiao/WorkSpace/Octoooo/docs/plan/2026-10-11-multi-device-agent-cloud-architecture.md`
5. `/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-10-12-multi-device-cloud-execution.md` 最新状态。

已知有另一条多设备/SLO 工作的大量未提交修改，涉及 execution-schema、host-transport/server、postgres/execution、multi-device 脚本、docs/README 及相关文档。保护全部已有工作，不 reset/clean/stash 或覆盖其他任务。需要隔离时先检查现有 worktree，再创建隔离候选；必要未提交文档/依赖须明确带入并记录来源，不能假设从 HEAD 开 worktree 就包含此方案。新分支默认 codex/ 前缀。证据必须绑定实际候选路径和内容，不将主工作区测试当隔离候选测试。

## 2. 范围与授权终点

在本机实施、添加必要测试、更新用户说明与验证记录。复用现有框架和依赖。现有文件读取用于代码实施不等于允许扫描私人 Vault、所有聊天或导出真实资料。

不 commit/push/部署/启用日用实例，不全局安装，不自动下载模型，不向网页 Pro、云端评测器或外部 Agent 发送私人资料，不使用付费调用。需要新依赖先证明首批必要性，避免 native/服务依赖扩张。

首批不做 embedding、RRF、rerank、图谱、Reflection、Episode/AgentExperience、Skill 自动生成、长文片段对外编译和第二套维护系统。P2/P3 只保留触发条件与观察结果。现有维护能力已实现，不能当空白重建。

## 3. 执行顺序及停止点

### P0a：小额需求筛查

按正本 §11.0，约 5–10 个已授权自然任务，至少 3 个独立且可解释的真实缺口，并确认后续样本可获得。0.5–1 人日是粗估投入上限，不等同模型 token 预算，也不是必须等待一天。

先核现有材料是否有合适授权。若没有，一次集中说明所需最小样本/授权，继续可独立完成的合成合同探针；不能把合成问题冒充真实需求，不自动读取私人库。未过门槛不进入完整 P1。不要为凑 5–10 次任务生成“自然任务”。

### P0b：基线、标签与离线词法探针

区分现行产品行为基线与共同允许集上的 B0。比较 B1（精确ID、中文/混合词项、简单覆盖排序）和 B2（同词项 BM25）。仅在开发集调参，先冻结配置、标签、指标及阈值，再看测试集。依正本执行完整 gold/pooled 口径、未标注处理、source 家族划分、配对统计与预算一致性。

180 题是采用验证目标，不能伪造不足的真实样本。开发阶段有真实改善且成本可接受，才进入 P1。BM25 未胜出就保留简单排序。真实标签默认本地，不使用 LLM judge。

### P1：完整产品闭环

从 Owner 资料页找相关资料，展示来源/当前版本，选择完整字段，双授权编译，到原发送与一次性领取路径。新增能力可关闭，旧搜索和手动选择保持原合同。功能开关名由实际代码确定并写入说明，不在交接中捏造已有配置。

没有足够自然样本、14天/20次观察尚未完成、SLO 未通过时，可以如实交付已验证的关闭状态候选，但不能宣称完整产品验收或默认发布。不要阻塞会话等待两周，也不要自行创建自动化。给出后续可继续的采样与验收步骤。

## 4. 必须落实的核心设计

- Vault 是唯一事实权威；派生正文/筛选元数据驻内存，和原索引共享总预算及失效生命周期，不增加明文落盘副本。
- 服务端解析主体和允许空间；caller 只能收窄用途/case。先按允许范围、状态、期限和 semanticKey 优先级筛选，再 top-k；Case 硬规则独立加入。
- 旧 searchRecords 的严格输入、includeInactive 默认、recent 顺序、游标和返回形状保持。新 Discover 使用独立契约，首批不做相关性分页。
- 精确ID、版本、hash、路径不能被分词模糊匹配替代；保留短字、否定、混合语言。私人别名必须有当前有效的确认来源，不从叙述猜测。
- 沿正本候选上限、完整字段、token/字节预算处理。超预算明确拒绝或不选可选背景，不截断正文冒充完整字段。
- 不在 L1–L5、投递或最终授权事务执行索引构建/模型/全库解密，不以 async 函数冒充资源隔离。

重点实现 §6.5 和 F1，不能只复用旧 compile 就认为闭环：

1. 新独立 compileDiscoveredSelection 应用命令，复用原编译核心与双授权。
2. 服务端认证选择句柄绑定主体、space/purpose/case、revisions、字段、预算、完整水位含 changeSequence、policy/index 版本和期限。
3. 同一权威事务内完成当前水位/时间复核、同快照元数据的 policy 重算、所选源与 Case 回查、完整字段编译和记账；无 await，不调用禁止外层事务的 searchRecords，不解密全库兜底。
4. 新资料包保存受保护、版本化绑定，既有 validate/enqueue/handoff 验水位及最近影响优先级的到期时间。重启、缺绑定、关闭功能、旧版本客户端都不能降级绕过。旧资料包维持旧合同。
5. 变更后要求重新发现/确认，不能静默替换版本、扩大字段或加入未授权资料。记录保守全scope失效带来的重选频率。
6. 锁定、撤权、删除、源更新、确认、到期、恢复、密钥轮换、异步迟到均纳入失效与测试。只声明逻辑不可用/资源释放，不声称物理抹除。

首批使用现有维护链；其候选当前为 maintenance 用途、最多未来十分钟，不能偷改成长期全用途记忆或称已经长期可用。

## 5. 已核实的接入点

- `apps/gateway/src/adapters/sqlite/personal-search-index.ts`、`personal-vault.ts`
- `apps/gateway/src/modules/personal/domain/policy.ts`
- `apps/gateway/src/adapters/sqlite/personal-data-access.ts`
- `apps/gateway/src/gateway/personal-data-http.ts`
- `apps/web/src/owner/personal-data-owner.tsx`
- `protocol/src/personal-node.ts`、`packages/client`、组合根和现有严格HTTP schema
- `personal-maintenance-managed.ts`、`personal-maintenance.ts`、`personal-candidate-permissions.ts`
- `scripts/workspace-boundaries.ts`

不要只改后端漏 UI/client/schema。原有 SQLite 事务假设不能泛化到 PostgreSQL/多副本；不支持的拓扑明确关闭新能力，或证明等价权威边界后再开放。

## 6. 工具、门禁与证据

交接时确认：Node `/opt/homebrew/opt/node@22/bin/node` v22.23.2；pnpm `/Users/wangyixiao/.local/bin/pnpm` 11.20.0；Python `/opt/homebrew/opt/python@3.12/libexec/bin/python3`。这些路径供本机复用，漂移时核实，不盲目安装。现有 node_modules/浏览器依赖需现场检查。

以下命令 cwd 为实际候选根（原路径如上）；无需真实凭据。隔离树切换 cwd 后执行同样命令。现有配置应用浏览器路径；不要补虚构环境变量。

```sh
pnpm exec vitest run --project node --maxWorkers=2 tests/personal-search.test.ts tests/personal-search-lifecycle.test.ts tests/personal-search-gateway.test.ts tests/personal-data-access.test.ts tests/personal-data-access-gateway.test.ts tests/personal-data-owner.test.ts tests/personal-data-owner-http.test.ts tests/personal-data-owner-erasure.test.ts tests/personal-record-boundary.test.ts tests/personal-maintenance.test.ts tests/personal-maintenance-managed.test.ts
pnpm exec vitest run --config vitest.browser.config.ts tests/personal-search-ui.test.ts tests/personal-data-owner-ui.test.ts
pnpm check:boundaries
pnpm gate
```

上述是已存在命令/文件，不代表本轮已执行；现有测试不会自动覆盖新能力。添加并实际运行新 Discover、原子编译、跨连接竞态、重启/回滚、失效、Owner 到领取端到端测试；新增 browser 文件必须进入显式 include。将新增测试的实际完整 argv 写入报告。纯 mocked 排序/UI 测试不能替代真实Gateway/SQLite编译领取证据。

按正本 §11.4 逐包列 required gates，不适用不计通过。最终候选运行 repo gate；若修改涉及 native/其他面，补相应现有门禁。环境阻断/旧失败单列，不能把 required 跳过写成绿色。

性能评测沿正本 §11–12。在固定硬件/语料上记录 cold/warm p95/p99、RSS/native、event-loop lag、重建时间、过期重选率。新实验工具没有现成 argv，实施后先登记可复现参数和输出格式，再执行；不得伪造已存在benchmark命令。

交接时四拓扑 SLO 为 FAIL；开始时重查最新事实。当前 `scripts/test-multi-device-load.ts --help` 有真实负载参数，但它不能自动证明新个人检索的开关A/B。复用既有负载基线，增补真实检索并发负载后冻结 exact argv/seed/数据/开关，再执行适用对照。不要为此顺手接管另一会话的SLO修复或无限重跑；测试资源先确认归属/无冲突，使用有限上限和唯一输出目录。SLO不通过阻止默认发布，不阻止无依赖的离线工作；仅合成smoke不得声称全量SLO。

证据根（已创建、候选树外）：`/Users/wangyixiao/.octoworkflow/local/evidence/anyvia-memory-implementation-20261017/`。每次运行建唯一子目录，保留原始日志，不能覆盖失败回执；不写secret或私人正文/查询。长调用用有界可恢复runner持有，未知终态先恢复，不重复发起。不要把工期估计解释为无上限资源授权。

## 7. 完成标准和报告

按正本编号逐条报告：P0a需求门槛、P0b公平对照、P1完整产品链、§6.5竞态、§11.4适用硬例、§12效果/性能/日用、§14兼容回滚。人工输入只集中请求缺失条件，不对范围内每一步重新请示。

在证据目录生成 REPORT.md：实际候选路径/HEAD/status/关键文件哈希、改动目的、每项命令与退出码及日志、适用验收逐项结果、未运行/失败/不适用、已知副作用、真实收益及资源差异、开关/回滚步骤、剩余用户参与。仓库沿 docs/implementation 和 docs/review 约定保留精简结果入口，补 docs/README，不覆盖其他任务内容。

代码完成后，以固定候选进行非作者独立只读审查，重点检查权限/并发与产品收益/测试充分性；清楚标记其实际审阅对象。修复后复验受影响项。研究稿获准不替代代码审查或运行验收。

最终清楚区分：代码完成、自动测试通过、真实日用验收、SLO、默认启用、提交、部署。缺真实样本或观察时窗时给可继续的关闭候选与剩余事项，不称完整交付。P2/P3不作为完成P1的附加义务。
