# Namespace 合同与原认证恢复增量（2026-10-23）

候选 HEAD 为 `a65fa427a30db2ee1cbe73aeccf8351178062de1` 加保留中的工作区修改；整体仍为 `IN_PROGRESS`。J01–J22、P01–P08 全部 `NOT_RUN`，真实 OctoDesk 模型调用为零，72 小时为 `NOT_STARTED`。本页记录组件与合同增量，不能作为安装、物理认证或联合验收结果。

## SDK31 / 1.19

独立合同在 `artifacts/anyvia-octodesk-integration/contract/1.19.0-candidate.1/`，package `0.1.0-local.31`。manifest SHA256 为 `381bd29037a9b90bf71b13e79e79d07a3a5610586d8e315f69c40083aef24d52`，tarball 为 `6e32327fc53585b4721af2ee0070fe212416faf4403fe9bd47310b674372118c`。原 100 条命令全部保留，另有显式 33 条 Namespace 空 workspace 向量及 67 条拒绝转换向量。N−1 使用实际 SDK30 tarball 和原 1.18 归档，不把新版字段贴回旧 decoder。

Namespace 目标绑定实际 Execution resource ID、`native_memory_namespace_set` 类型和完整 Native Namespace 集合摘要；不生成假 Native workspace、Task、Agent 或模型。集合包含原 `ownerSystem/namespaceId/ownerKind/scopeLabel`，其中 opaque namespaceId 原样保留。Anyvia Source namespace 另按原资料授权处理，不混入 Native target 摘要。显式操作资格不代表 Native 支持或已经授予权限。

同一目标贯穿原 Personal scope、签名 invite、Native 原 approval 的 inviteDigest、原 Personal reference、接受的 effect 快照及短 Host2 ticket。同 epoch 修改类型、ID 或集合会被拒绝。Host/Native 校验短票据时必须使用原已批准 invite；旋转 epoch 不能通过修改当前 placement 或旧 invite 获得新的绑定。Namespace 批准集合必须与 invite target 完全对应，缩小集合应生成新的实际签名邀请。

作者实际正常隔离 npm 安装与安装后的 validator 已通过。独立有限静态审查 `review/sdk31-namespace-a3b7f275/` 核对 69 TEXT 和一个仅哈希 tar，首末零漂移，结论 `NO_NEW_FINDINGS_STATIC`；summary SHA256 为 `8394e7b9dc08d5b23c38d1908f29a318f2e99c7930385f5cbef49a0c2947230c`。独立动态为 `NOT_RUN`。对端报告 Mac 自身正常安装/validator 通过，尚不等于真实两端运行；待其公开清单单独收件。

本轮前置基线 `baseline/2026-10-23T10-16-04.399Z` 保存 1332 个 dirty 文件，dirtyManifest 摘要 `60908e35917f47ab70de0daeef4b7011b5321cbc3abf682d4a48806cdcbf8ca2`，index 摘要 `76b359dfb5c7f0cb53e4d3d3b5e8530ad3da5a8dcb81e82330ab510758c51de4`。该快照不是最终候选。

## 原 operationId 的显式再认证

原 Personal 技术 challenge 可以显式更新 UV 呈现版本，但保持原 operationId、命令正文摘要、截止时间、原 scope 和原 intent。仅在原持久 saga 证明尚未开始外部尝试时允许；Execution 没有 effect 不能证明未尝试。已尝试、unknown、offered 或 settled 均不得续证重放。

替换后的旧 proof 失效。已有 staged intent 的新 proof 在同一 Original 事务内消费；随后仍由原命令服务确认最新 Recovery 水位，才可开始首次外部调用。观察者退出不取消独立许可工作，重新认证需要当前合法身份、设备、原权限与新的本人决定会话。

原认证器提供显式升级用途：同一个原 key 的新 WebAuthn UV 和恢复短语确认后，原 counter 与反回滚 companion 同事务更新。列出旧 key、旧 Human 用途或 Owner 登录均不会自动升级；已撤销 key 不可复活。设置页面显示旧登记和当前用途，恢复短语只保留到本次操作结束。原域数据结构与 Source9 版本不变，不允许回退到缺少这些检查的二进制。

作者四文件 27 项、根与 Web 类型、全仓 lint 通过。随后独立静态审查 `review/auth-renewal-enrollment-7836b03f/` 发现 `AUTH-ENROLLMENT-GC-KIND`：新增合法 enrollment ceremony 未进入原 GC 已知 kind，导致整项清理进入 failed；作者已有效复现，`namespace-35-enrollment-retention-valid-repro.log` 保留，修复与有限复核继续。物理 UV 未验证。SDK31 冻结 tar 未被后续 Owner/BFF 改动覆盖；工作区后来生成的 Owner API/类型需按最终安装候选另封存。

后续：原 GC 识别合法 enrollment 的精确目标形状，并继续拒绝未知 kind/损坏目标；新 reader 只在首次允许重建已认证的 failed 技术图，保留原七日 grace、认证器与 companion。实际旧 reader 先失败、新 reader 恢复以及坏来源继续失败的五文件 29 项通过，根类型通过。有限修复审查 `review/auth-enrollment-gc-fix-cd96fcc6/` 的 16 项首末零漂移，`AUTH-ENROLLMENT-GC-KIND` 为 `CLOSED_STATIC`，summary SHA256 `c051051c58cbdb412bf01f73d0e126b239ed61b114cc5cfcec9f861b77d499d7`；独立动态仍 `NOT_RUN`。首次旧 reader 捕获与作者修改并行，被摘要检查拒绝；后在单独文件恢复的原字节严格匹配前轮独立哈希 `4894a62c31ef6f80696ffa9fa062d962f754a611360d899431359ba3dabf02c3`，才归档生成，未回退活动源码。

## 未闭合与失败保留

普通 Native 配对向导、Host 实际签名/配置、完整命令和数据使用 UI、Source compiler 原审批与持久 nonce、Native14 的签名强认证 assurance、真实 Recovery Source9、设备/平台/标准客户端、全部 J/P 和真实长稳仍是必需工程。Native14 当前默认拒绝，未改成 optional 或 unsupported。

Native `native-memory-read-original-v1` 已接收 58 个公开文件及 manifest，共 13,988,083 字节；intake SHA256 为 `3ea71956bea40051b1f9b9dd6c4870a383664cdc79b3646aa9eb1928358f36c9`。该公开版本原 Native M154/构建20的失败及历史读取限制保留；后续 M155 修复消息不能替代未接收的公开制品或真实 J17 证明。

本轮 schema/fixture 严格校验、类型、新测试及测试时钟/心跳/恢复限流的首轮失败均保存在账本。没有放宽类型/schema、心跳阈值、恢复限流、SLO 或验收分母。原四拓扑 full SLO FAIL 与 pnpm workspace metadata preflight FAIL 继续保留。完整检查尚未闭合，以上组件通过不提升整体状态。

后续依赖验证：原 pnpm11.20.0 对现有锁文件执行 offline/frozen/ignore-scripts 正常校验成功。`offline-validation-ff2e8582/` 保存前后所有依赖 manifest、native node/exe/dll 和链接；没有一项改变，根锁文件、内部锁文件与 `.modules.yaml` 均未变，仅原正常管理器将 workspace-state 的 protocol26 更新31。未手改缓存、重建依赖、联网升级或绕过预检。原失败仍在，新的完整 `pnpm gate` 已开始，尚未声明结果。

最新 Native 白名单 `native-sdk31-namespace-receipts-v1` 已接收 64 文件加 manifest，共 16,165,177 字节，intake SHA256 `d4f4182c7bfda4a067e3816ecf8273c03a7d4da286d4aee99a325d0c1204f071`。对方实际原库 v155 无正文回执索引/v156 原签名邀请持久化、SDK31 GUI 导出、461 组件及 build21 编译后预算 FAIL 分列保留；不复制其 DB、凭据、依赖或原生构建，也不把它们记成 Anyvia 联合 PASS。

具体日志位于 `baseline/2026-10-22T05-50-19.916Z/namespace-*.log`，逐项入口为 [acceptance-ledger.json](acceptance-ledger.json)。
