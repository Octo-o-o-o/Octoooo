# Mandate 草案增量只读审查

2026-10-10，baseline_inventory。审查 `artifacts/w04-mandate-development` 冻结草案及 `artifacts/w04-mandate-review-stage/manifest.json` 三方合并预览；schema mergeExit=1 尚未解决。未运行草案测试，未修改正式生产/测试，不是最终四路产品 review。

## 需在实际接入前关闭的额外问题

**MAN-01：Owner 激活没有冻结实际编译效果。** `PersonalMandates.activate()` 调用 `compiled()` 检查当前 verifier 结果，却只保留 proposal 中的 compiledActionRef。`validate()` 后续再取当前结果与当次 Grant 比较，没有与激活时完整结果比较。若同 ref 在激活后、Grant 创建前变更 parameterDigest 或来源，新 Grant 可以跟随变更；现有草案 T03.452 只测试已 admit 后参数变更，被旧 Grant digest 拦截，不能证明前一窗口安全。effectSchemaDigest 只校验 64 位 hex，compilerVersion 没有绑定或比较。冻结合同 §B 的效果变化不能复用旧批准，§D 要求校验实际效果。

建议保存 Owner 确认时的完整、受信且不可变编译快照或其服务端摘要，绑定效果 schema/compiler version、参数、原生请求/来源、trigger/causal root、处理与接收方授权、实际对象和连接/主持身份。后续 verify 必须精确匹配；或实现确有不可变性保证、变更新 ref 且失效传播的 registry，并实测。当前默认 verifier 为 unsupported，故这是接通真实 compiler 前的阻断缺口，不声称当前默认生产已成功越权。本文为源码路径分析，未做运行红测。

**MAN-02：孤立历史补扫不能直接复制 UUID 责任的前缀算法。** Mandate ID 允许 `:` 和 `_`。拟按 `case-revision:mandate:${id}:*` 扫描时，id `a` 会同时匹配 `a:b` 的历史；LIKE 中 `_` 还是通配符。必须限定去掉完整 prefix 后只有正整数 revision，并逐项验证 encrypted value.id/spaceId/caseId/revision。否则可能跨 Mandate 擦除或因其他 Case 身份拒绝而阻塞正常删除。这是针对拟实施删除修复的边界，现冻结草案仍仅从 refs 枚举，未运行或宣称该前缀攻击已发生。

**MAN-03：真实隐私授权验证仍是外部接线缺口。** proposal、compiled 中 processorReadGrantIds 与 recipientDisclosureGrantIds 目前只做字符串集合相等；本服务不读取实际授权的状态、目的、接收方、范围和期限。必须由未来真实 compiler/processor 出站层提供并在消费前重核。不能用集合名字看起来正确或 synthetic fixture 字符串作为 §D 两类授权已落实的证据。默认 unsupported 保持失败关闭，这项尚未实施验证，不能记为通过。

## 已知共享模式（主线已承担修复）

草案 `personal_mandate_state` 仅由投影 INSERT/UPDATE 推进，history 引用和 AEAD body 不影响水位；`eraseCaseMandates` 与 children guard 依赖 erased=0/现存 refs。已有 Obligation 独立反例证明这些模式不可靠，但不能把其红/绿结果直接当成 Mandate 测试。Mandate 修复需自己的正文变更、历史丢引用、预置 erased、错空间、旧库 gap、游标与删除 oracle。

## 授权、预算及恢复代码核对

- DispatchGrant 仍是实际效果权限；Mandate 作为附加限制接在 createGrant、validate、admit、consumePermit、reconcile。shared reserve 和 Grant reserve 同 SQLite transaction；未知结果不释放 shared reservation，cancel/revoke 收紧同 Case 派发。
- Owner-only activate/revise/revoke；candidate 只能 propose。默认 compiler 与 source host registry 明确 unsupported。hardConstraints 非空在尚未有确定性编译器时拒绝代表执行。host handoff 先可靠 pause/revoke，完成前查 admitted/unknown；完成仍 paused，不恢复旧 Grant/Mandate。
- shared budget 在修订后保留，防止重置预算；reservation/receipt/budget 保留用于删除后对账。authoritative receipt 的实际成本可能高于预留，记入实际成本并阻止未来继续，而非强行改写实际花费。必须由真正认证 reconciler 提供回执；synthetic tests 不证明提供者接线。
- 恢复后的 authorityEpoch/vaultGeneration/restriction mismatch 和 restoreQuarantined 禁止消费，原 active 内容仍是历史事实。DTO/UI 尚须解释“历史 active ≠ 当前可执行”；不应直接把 active 标签呈现成代表已恢复。
- 历史版本返回 historical:true；分页 HMAC 绑定 scope/Case/revision，数量 1–50，但缺历史连续性及正文水位的已知问题尚未由此关闭。

## 尚需实际验证

全部草案测试 README 明示 not_run，本报告保持该状态。至少补：激活后/Grant 创建前编译事实变更；effectSchemaDigest 或 compilerVersion 单独变更；相同 ref 的来源变化；真实 processor/recipient grant 过期/撤销；不同含冒号 ID 的孤立历史删除；两个真实 SQLite 连接争最后额度；restore 后旧预算 unknown 与真实回执结算；超过预算实际成本后的后续拒绝；历史 active 的 Owner 呈现。三方合并 schema 冲突解决、typecheck/build/注册合同与真实 HTTP 均需正式接入窗口验证。
