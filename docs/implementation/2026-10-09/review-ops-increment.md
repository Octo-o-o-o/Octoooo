# 测试 / 迁移 / 运维独立增量审查

日期：2026-10-09。这是个人资料 / 出站账本 / 构建与证据工具的**部分增量 review，不是 W16 最终交叉验收**。只读源码及台账，用 Node22.23.2 + tsx 与 SQLite `:memory:` 复现；没有改变生产、共享依赖或日用数据。共享工作区仍在修改，以下以发现时具体路径和复现结果为准，修复后需复测。

## 最新复核状态（保留下方原始发现）

2026-10-09 19:12 +08:00：OPS-01、OPS-02 的修复由另一实施 agent 完成，本 reviewer 随后独立重放反例，均通过。OPS-03 按主线新委托由本 reviewer 修复并新增回归测试；这项属于实现者自测，后续总审查仍需主线核对。

| 发现 | 当前状态 | 新证据 |
|---|---|---|
| OPS-01 | fixed / independently rechecked | 空映射 enqueue 被拒；构造旧版遗漏映射的持久意图后，删除实际将 payload 清为 null；删后新意图仍拒绝 |
| OPS-02 | fixed / independently rechecked | 实际临时 SQLite 文件 close/reopen 后，失败操作观察到的 t+2000 高水位仍存在；重启回拨 t+500 的新意图被拒 |
| OPS-03 | fixed / self-tested | 5项 Python 回归和1项 Vitest 门禁包装通过；忽略的合同镜像/编译输出变化会分别影响 source/artifact 指纹，缺可执行文件也保存 fail 证据 |

OPS-01/02 独立脚本：`test-results/complete-upgrade-baseline/review-ops-recheck.mjs`。执行证据：`test-results/complete-upgrade/20261009T111211315596Z-ops01-02-independent-recheck/`；exit0，sourceChangedDuringCheck=false，artifactChangedDuringCheck=false。这次没有外部 Agent 请求，SQLite 临时文件只含合成数据。

该独立复核脚本位于排除的 test-results 目录，所以另行记录其 SHA256：`dd0a6393c94ec77bde41a1f0358dd98d7d7e4ed78f4449b83f7d4b3271f65efc`；登记 evidence-index 时应将脚本本身与执行输出共同绑定，不能只引用 runner 的 source hash。

OPS-03 修复：`scripts/run-upgrade-check.py` 保持旧命令行用法及 sourceBefore/sourceAfter/outputSha256 字段，新增 artifactBefore/artifactAfter/artifactChangedDuringCheck；生产 `docs/contracts/` 即使 ignored 仍进入源输入指纹，指定 `dist`、gateway/web/package dist、protocol/generated 及 legacy bundle 独立进入制品指纹。不会遍历任意 artifacts/data/logs 或读取 `.env`、secrets、credentials；不跟随 symlink/junction，遗漏链接显式标记。证据文字明确“不是签名 RC”。

OPS-03 测试：`tests/test_upgrade_check_runner.py`、`tests/upgrade-check-runner.test.ts`。证据 `test-results/complete-upgrade/20261009T111046798955Z-ops03-runner/`，5/5，exit0，source/artifact均未变；Vitest包装1/1及定向eslint另行通过。生产合同镜像及制品变更测试使用临时 Git 仓库，没有修改真实合同或编译文件。

主线复核补充：`scripts/api-index.ts` 还读取 `docs/api-entrypoints.json`，installer 复制 `docs/architecture-delivery.md`，delivery 读取 `docs/third-party-licenses/`，资产检查读写 `docs/asset-rights-inventory.json`。这些精确 production docs 已补入 source 范围；没有扩大到整份实施/私有文档。回归扩展覆盖六类生产 docs 的逐项变更，仍为5个顶层测试；最新证据 `test-results/complete-upgrade/20261009T111324459483Z-ops03-production-doc-inputs/`，exit0、source/artifact均未变。

这些局部缺陷现已修复，不代表 W02/W03/W16 或全平台/备份/真实来源验收通过。下列原发现保留以说明修复触发条件。

## 阻塞发现 OPS-01：省略来源绑定可绕过删除失效，并保留已删来源正文（P1）

位置：`apps/gateway/src/adapters/sqlite/personal-dispatch.ts` 的 `validate()`（约208行）、`redactPersonalDispatchRecords()`（约70行）、`enqueue()`。当前只检查调用者提交的 `recordRevisions` 条目，不要求其覆盖 grant 的 `recordIds`。删除清除也仅检查同一份可省略的映射。

独立实证：

1. 初始化内存 Vault；保存本人确认记录 A（正文 `review-sensitive`）。
2. 创建 grant，`recordIds=[A.id]`，精确 payload digest 绑定 `{text:A.text}`。
3. 使用同一 grant 以 `recordRevisions={}` enqueue，成功。
4. 删除 A；旧意图变 cancelled，但解密其服务对象仍为 `payloadErased:false`，payload 正文仍在。
5. 更强的独立复现：先删除 A，再使用同一 grant、空映射创建**新**意图；enqueue→admit→consumePermit 全成功并交出已删正文。

实际输出：

```json
{"case":"new dispatch after source deletion","enqueued":"pending","admitted":"admitted","payloadReleased":{"text":"review-sensitive"}}
```

原因：新意图取得删除后的新 epoch；grant 本身仍 active；validate 对空映射循环零次。全局 epoch 只能杀旧意图，不能弥补新意图缺失的来源依赖。这个问题当前发生在真实内部 authority API；HTTP 尚未开放消费许可且明确 executionConnected=false，因此本报告不声称已发生外部泄露。

建议：最终可消费意图的来源依赖必须由权威编译/服务确定，不能允许 caller 将它清空。当前底座可保守要求意图包含 grant 所绑定全部记录及当前精确版本；如果业务允许子集，须单独存储可信实际依赖且在删除时覆盖关联 grant/intent。增补“空映射/部分映射→删除→新enqueue→admit/consume”和“旧 payload 确实清除”的反例，不能只检查旧行 cancelled。

## 阻塞发现 OPS-02：重启抹掉时钟水位，已观察过期的 grant 可以复活（P1）

位置：`personal-dispatch.ts` 的实例字段 `lastTime=0` 与 `time()`；Vault 重开只提升 generation，不持久化可信时间水位或终局过期状态。

独立复现与 OPS-01 分离：grant 本来没有任何 recordIds，排除删除因素。时钟 t 创建 expiresAt=t+1000 的 grant；推进至 t+2000，enqueue 被明确拒绝；dispose Vault，时钟回拨至 t+500，重建 Vault+Dispatch 并解锁；相同旧 grant 的新意图又成功 enqueue、admit、consume。

实际输出：

```text
expiry observed and rejected
{"case":"clock rollback after restart","enqueued":"pending","admitted":"admitted","payloadReleased":{"text":"review-sensitive"}}
```

这违反 09§O 的“已 expired 不复活”。新 generation 只约束旧 intent，对重启后根据旧 grant 新建 intent 无效。

建议：持久记录已知时间/失效水位，检测重启后的显著回拨后禁止新自动行动并进入明确时钟核验；观察过期 grant/许可应进入不可逆终态。短效许可同时采用单调计时校验，不能只依赖 `Date.now()`。补充跨实例 / 跨重启测试，不仅在同一 service 对象中 clock.advance(-1)。

## OPS-03：检查器的“exact source”指纹遗漏生产合同与被执行制品（P2，最终证据阻塞）

位置：`scripts/run-upgrade-check.py:19` 的 `fingerprint()`；25行整体排除 `docs/`，且仅枚举 Git tracked/untracked 非 ignored 文件。生产运行/测试使用的 `docs/contracts/` 镜像和所有 ignored compiled dist 不在指纹中。

只读实测导入其 fingerprint 函数后：

```text
docs_contracts_included=False
compiled_dist_included=False
canonical_protocol_sources_included=True
```

因此运行 `test:smoke`/legacy入口测试时，即使被执行编译文件在命令过程中改变，`sourceChangedDuringCheck` 仍可为 false；合同镜像单独改变同样可能漏记。当前 runner 的 meaning 已说明不等于真实 provider/device 验收，这是正确边界，但 docstring 的 exact source/后续精确候选使用不能依赖现有布尔值。

建议：保留文档/原型过滤，但精确包含生产合同镜像；分别记录 source/input 与指定 build artifact 的前后 hash，执行编译产物的命令必须绑定其清单。避免为此散列整个含秘密的 data/artifacts 目录；只散列受控制品清单。加入指纹测试证明“改一个实际加载 schema”和“改一个 smoke 执行 dist 文件”可检测。运行器遇到 executable 不存在或自身异常时也应写 fail/block 终态证据，而不只留下空目录/log。

## 已核实的正向边界和验证盲点

- Personal 恢复隔离实际从 `backup.prepareRestore()` 的数据库事务调用 `quarantineRestoredWork()`→`quarantinePersonalWork()`；restoreQuarantined、epoch/generation、pending/admitted→unknown 有生产接线。未发现这条路径自动恢复旧行动权；不以此替代真备份后端/旧实例演练。
- Vault 和 dispatch 关键写入使用 SQLite 同步事务，网络尚未连入；plaintext dispatch 存于加密对象。以上删除漏洞说明“有加密”不能代替完整删除依赖。
- legacy 入口的 facade 将依赖解析保留在 gateway 包，沿用 isEntrypoint；现有四项 artifact 测试与 Mac Surface smoke 已真实通过。此次只读复核未发现新的阻塞入口问题。
- 多 worker 最后一次额度测试当前为同一 SQLite 连接上的 Promise 顺序执行，不能称为多进程争用证明。后续接 worker host 时应使用同一个临时文件的两条独立连接/进程，验证 busy、crash、commit 与预算 oracle；本报告不将它单列为实现漏洞。
- 需求/能力台账明确未完成和 executionConnected=false，避免了把底座叫做完整 Agent 接入。上述 P1 修复前不得关闭相关 SEC/删除/时钟项；即使修复，也不能把本 review 改称最终验收。

原始结论：发现两项已复现的内部权限/删除安全问题和一项候选证据缺口。修复及复核进度见文首最新状态；本次 review 不授权或执行生产切换。
