# 实施决策日志

2026-10-09，W00。这里记录实施裁决，不替代证据或授权。

| ID | 决策 | 来源 / 理由 | 影响 |
|---|---|---|---|
| DEC-001 | 复用根 IMPLEMENTATION-STATUS.md 与本目录三个机器台账作为唯一当前实施索引 | START-HERE 第一节；检查未发现已有同类机器台账 | 历史文档和 Demo 维持来源角色，不把历史 PASS 搬进新矩阵 |
| DEC-002 | 状态初始全部 not_started，发现已有代码后先绑定文件与生产组合根，再记录当前候选测试 | baseline 05、09-J | 完成不是数目统计；141 个初始条目只表达必交 scope，不表达已经完成 |
| DEC-003 | 15 的快捷语音松手提交覆盖 12/13 的默认转写草稿；14 的全页记录/待回应覆盖 13 的半屏抽屉 | START-HERE 优先级、experience 14/15 | 旧章节追踪保留，按新约束验收；旧草稿不混入新快捷语音 |
| DEC-004 | dot、Grok Bot、Muse 保留独立 required profile，资料方向与控制方向分列 | START-HERE 第四节 | unknown 不改 unsupported；缺正式控制接口不会被模型 API、mock、原服务链接补成通过 |
| DEC-005 | 所有运行版本/最低系统/schema 未核实先置 null，真实 profile 验收前冻结 | baseline 09-A/I | 计划内版本不是当前官方兼容性证据，不无依据升级最低系统 |
| DEC-006 | 自动校验只能检查追踪结构、文件存在、摘要和证据一致性，不能证明测试内容真实或 oracle 正确 | baseline 09-J、用户禁止伪证 | passed 必须代码/装配/测试/候选/配置/制品/平台/真实证据绑定，最终仍须独立审查 |
| DEC-007 | 新增 SDK/manifest 必须有实际运行边界，manifest 本身不授予权限 | START-HERE 第六节 | 不以注册表实现代替生产连接器；支持矩阵并非运行时 connected 状态 |

恢复工作：先检查主台账、git 状态与本目录候选绑定。源码、配置、schema、签名或制品变化时评估并作废受影响证据；保留旧记录并设置 invalidated，不能改历史结果。修改 mandatory scope 必须引用用户明确裁决，再同步校验规则；本次没有删减范围裁决。

校验入口：`node scripts/check-upgrade-traceability.mjs`。负例测试：`pnpm exec vitest run --project node tests/upgrade-traceability.test.ts`。这两个命令通过只表明追踪工具可用，不关闭 W00/W01 或任何产品验收。

## W03/W04 实施裁决（2026-10-09 23:52）

- DEC-008：canonical schema 继续对实际字节 SHA256，不对哈希输入静默做换行替换。源文件和镜像统一LF，api-index遇CR直接失败，防Windows工作区与Git归档产生不同契约索引。Mac精确检查点失败与补丁后通过分别保留；T01.426真实临时文件验证拒绝CRLF。
- DEC-009：Case HTTP mutation必须携带编辑时捕获的PersonalWriteBoundary（nodeId/authorityEpoch/vaultGeneration/restrictionSequence），事务内与当前权威比较。网络重试不得自动取得新边界复活旧意图；Case revision与权限代次各自校验。T03.425真实延迟请求跨锁定解锁；T03.427所有本地变更路径的缺失/格式/过期边界反例。
- DEC-010：POSIX原生安全清理尚无可靠原语时，保留密文并诚实登记retained_for_safety；测试验证留存、不可下载及对应台账，不以Windows物理删除预期误判POSIX。失败上传事务回滚可能只有pending blob身份而无files ledger，保留孤儿清理限制，不伪造完整台账。
- DEC-011：本地Case暂停/接管/关闭只收紧Anyvia已有Grant与本地待发送队列；admitted变unknown且保留预算，不充当远端取消或未执行回执。完整Obligation/Mandate/native request仍按合同逐项实现，当前local executionConnected=false。
