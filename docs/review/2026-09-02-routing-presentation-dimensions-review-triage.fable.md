# 路由与呈现维度扩展方案 · 评审 triage（2026-09-02）

> 候选：[docs/19](../19-routing-presentation-dimensions-plan.md)；task=`routing-presentation-plan`，
> stage=`s2`。c1 的两份 reviewer 建议未被 validator 消费；c2/c3 的结论与 ledger delta 另按
> 有效 manifest 记录。不得用 c1 建议替代 c2/c3 的有效 RED/GREEN。

## 0. 结论

**截至 S3 c2 的流程结论：`S3 COMPLETE / VALID GREEN / FULL GATE PASS / FINAL P2 SWEEP CLOSED`。**

- c1 仍是 `STOP_FOR_OWNER / INVALID_REVIEW`，以下 §1–§3 保留其原始证据，不追认 verdict。
- c2 在 HEAD=`acdf4af2d88a85f9caccdaf6869a1c0d960c810d`、git-diff-v1=
  `0947e882bf680efc18fcab6cb604297c47fa3cd2a1a11cbe5106b5046a9a1b80` 得到有效 RED；
  validator 返回 `next_action=stop_for_owner`，因此等待 owner 新周期授权。
- owner 于 2026-09-02 明确授权恢复；c3 经 2 次产品修复、2 次有效复审后，在同一 HEAD、
  git-diff-v1=`fc1cc8f75d832dbf45948763e8a21f507cd0dd9dacfda6639eea296d2d69c843`
  得到 ordinal 3 有效 GREEN，并通过冻结合同的三项完整门禁。
- S2 最终 tracked diff 仅 docs/19；没有 schema、`devices.yaml`、src、tests 或依赖改动；§9 仍未填。
- S3 已按 owner 裁决填写 docs/19 §9，并生成、评审
  `docs/20-contract-upgrade-IMPL-PROMPT.md`；c2 最终 candidate=
  `e6d3dfe01e9f43234046e32dd751517fbc7cc3243c5a09831adfa920ebb7dbcb`，有效 GREEN，
  三项 required gates 全绿。schema、`devices.yaml`、src、tests 仍未施工。
- 2026-09-02 已执行本任务唯一一次 final P2 sweep；`C2-P2-1`、`C3-P2-1`
  均以 `absorbed` 收口到 docs/20 的未来施工验收，不把合同落盘误报为产品已修复。

### c1 历史结论（原样保留）

**c1 流程结论：`STOP_FOR_OWNER / INVALID_REVIEW`。**

- 方案候选已落盘，HEAD=`b003c4572597e7d5ab2072af191ee4de38106df4`，
  git-diff-v1=`f74522c583313cabbfe6f1313871084fbb9f81394d29b320a6d2f9562bbb7cf0`。
- 候选 scope 检查通过：工作树唯一产品候选是未跟踪的
  `docs/19-routing-presentation-dimensions-plan.md`；没有 schema、代码、测试或依赖改动。
- 两次 Codex 输出都完成了只读检查并给出实质性建议，但 review manifest 均不满足冻结 schema；
  因此 supervisor 没有消费任何 GREEN/RED，`semantic_review_count_delta=0`。
- V2.3 本 cycle 的两次程序性恢复额度已用尽；`plan_recovery.py` 返回
  `next_action=stop_for_owner`、`reason=attempts_exhausted`。不得再启动第三个 reviewer，也不得由
  supervisor 手改 reviewer manifest。
- D1、D2 两组 owner choice 均保持未裁；本阶段没有改 schema 或施工。

## 1. 已核验的方案与范围证据

Grok docs-only runner：exit 0，`stopReason=end_turn`，实际 modelUsage=`grok-4.6-build`；日志
SHA-256=`6e256c45101fb5a0529f7d0a193ca092bec487af70957dba6b471295fac1f54f`。

```text
git status --porcelain
?? docs/19-routing-presentation-dimensions-plan.md

git diff --check                                      # exit 0
plan structure: §0–§10、D1、D2、兼容、验收、停止点  # exit 0

python3 ~/.octoworkflow/candidate_fingerprint.py .
{"algorithm":"git-diff-v1","fingerprint":"f74522c583313cabbfe6f1313871084fbb9f81394d29b320a6d2f9562bbb7cf0","head":"b003c4572597e7d5ab2072af191ee4de38106df4"}
```

方案已覆盖：

- 事 × 端 × 时三维输入、输出和优先级；
- urgency / sensitivity / silent-summary-full / actions；
- 弱通道 actions 只生成 `side_effect_allowed=false` draft；
- source S1/S2 两案；acknowledged A/B 两案；delivery 与 read 对应终态；
- schema 升版、新旧客户端兼容、迁移/回滚和 fixtures；
- docs/16 v1.5b、docs/15 E1、docs/11 最小信息的接口边界；
- 可判定验收章节、两组 decision record 和停止点。

以上只证明“章节存在与范围未越界”，不证明内容已通过语义评审。

## 2. 无效 review 的程序性证据

### 2.1 第一份输出

Codex `gpt-5.6-sol/max` runner exit 0，有 `turn.completed`；日志 SHA-256
`c7a4218de5973c6b4687552349f56691e4d5eb17004e64af681f962ec4ca8961`。但其 manifest
额外写入 `task/stage/cycle`，机械推进返回：

```text
{"rule_ids":["unexpected_field:top"],"state":null,"status":"invalid"}
```

该输出没有被消费，也没有占用语义 review 次数。recovery planner 返回
`review_invalid_replace`，允许一次全新零上下文 replacement。

### 2.2 replacement 输出

replacement Codex runner exit 0，有 `turn.completed`；日志 SHA-256
`20edeb1586dd70c97ffd674fa9af05280162e544c444b503bbe13408d2a92984`。其顶层字段已收窄，
但三个 P2 条目的 `resolution` 写成 JSON `null`，冻结 schema 要求字符串；机械推进返回：

```text
{"rule_ids":[
  "invalid_type:p2_ledger_delta[0].resolution",
  "invalid_type:p2_ledger_delta[1].resolution",
  "invalid_type:p2_ledger_delta[2].resolution"
],"state":null,"status":"invalid"}
```

再次没有消费 verdict 或 ledger delta。最终 recovery advisory：

```text
{"next_action":"stop_for_owner","procedure_retries_used":2,
 "reason":"attempts_exhausted","rule_ids":["attempts_exhausted"],
 "semantic_review_count_delta":0,"status":"ok"}
```

## 3. 未消费的 reviewer 建议（不等于有效 verdict）

以下 7 项按 replacement 输出原级别记录，**不改写、不重新分级、不合并进正式 P2 ledger**。它们是
下一 cycle 修订 docs/19 的输入，不授权当轮施工：

1. `B1 / P1 / A2+A8`：Device profile 是逐设备的，但输出按共享 Provider target 编址；同一
   `web-surface` 下不同设备无法得到不同呈现/action policy，路由矩阵还有“或/见 reasons”等非唯一结果。
2. `B2 / P1 / A6`：版本协商只定义 WS；`POST /v1/events`、`GET /v1/activities`、read/dismiss 等
   REST 路径没有版本选择和下投影协议。
3. `B3 / P1 / A4`：source 案 S1 对缺失 `activity.created` 的行写 `source.id=unknown`，却同时要求
   source 必须是 allowlisted Provider；现有 inventory 没有 `unknown`。
4. `B4 / P1 / A5+A6`：案 B 把 1.0 已存在的 `activity.acknowledged` 当“新事件”处理；拟议
   `gateway/untrusted` 形状会被 1.0 的 `owner/owner` 约束拒绝，需明确 1.0 抑制/合法投影。
5. `B5 / P1 / A5`：案 B 的 delivery → Activity → journal 多写缺事务/CAS/幂等/补偿边界。
6. `B6 / P1 / A6`：方案要求三份 schema 同步升版，但迁移/回滚未包含被严格校验的
   `devices.yaml` provider-inventory 实例。
7. `B7 / P1 / A7`：方案把本升版写成 E1 硬前置，和 docs/05 已裁定的“三候选无硬技术依赖、
   owner 可择一，只有联动约束”冲突。

replacement 还提出 3 个 P2 候选（未合并 ledger）：events 表无 `subject_id` 却出现索引建议；
`acknowledged_at` 保留语义缺 fixture/schema 对账；`actions[].id` 唯一性缺 semantic validator 或重复 ID
反例。由于整个 manifest 无效，这三项只能保留为未消费建议。

## 4. Owner decision record（S2 时未裁；S3 已 supersede）

本节保留 S2 当时状态作历史证据。S3 owner 裁决已写入 docs/19 §9：D1=`S1`、D2=`A`；
实际 schema / 产品施工仍等待 owner 下一条消息。

### D1 · `source` 存储形态

- `S1`：Activity 冗余 `source`，与 `activity.created` 信封双写；读/索引直接走 Activity。
- `S2`：Activity 不增 `source`，从 `activity.created` 事件投影；可另建非契约投影表。

裁决：□ S1　□ S2　□ 暂缓

### D2 · Activity acknowledged 死状态/死事件

- `A`：从 Activity 状态和事件类型收窄删除 acknowledged；delivery.acknowledged 保留为通道点击。
- `B`：补网关 producer，使首次 delivery ack 可把 unread Activity 提升为 acknowledged；仍不等于 read/
  approve，并须解决信封兼容与原子提交。

两案都要求 delivery 增加与 Activity `read`/`dismissed` 对应的吸收终态。

裁决：□ A　□ B　□ 暂缓

## 5. S2 阶段停止点（历史；已由 S3 owner 授权解除）

- 不修改 `docs/contracts/*.schema.json`、产品代码或测试。
- 不启动 E1、v1.5b、真实 presence、按人路由或任何真实通道。
- 不把本文件当成有效语义 RED/GREEN；若 owner 以后要求继续，应开启新 cycle，先对 docs/19 做
  docs-only 修订，再取得结构有效、可由 validator 消费的零上下文 review。
- 在有效方案评审与 D1/D2 明确裁决之前，不生成 schema 施工合同。

## 6. c2 有效 RED 与 c3 恢复闭环

### 6.1 c2 · 有效 RED

- Grok docs-only runner：exit 0，`stopReason=end_turn`，实际 modelUsage=`grok-4.6-build`；
  日志 SHA-256=`e5d1fe3ec08835e419a41e51cb49c06417bb60b1d92602952d9832a266f0503a`。
- Codex `gpt-5.6-sol/max` review ordinal 1：runner exit 0，`turn.completed`；日志 SHA-256=
  `6c686deaf07c9d81d818e0578c1905d921a57140d33229c710ef72b7e4ba235c`。
- 有效 P1：`B2-WS-NEGOTIATION`、`B2-OLD-GATEWAY-406`、`B3-CREATED-UNIQUENESS`。
- validator 原样输出：

```json
{"next_action":"stop_for_owner","policy_mode":"policy","policy_revision":"2.4.2","policy_source":"policy:policy.frozen.json","rule_ids":[],"status":"valid"}
```

### 6.2 c3 · 两轮修复与最终 GREEN

owner 新周期授权后，c3 机械结转 c2 三个 blocker：

1. repair 1：Grok exit 0，`stopReason=end_turn`，actual model=`grok-4.6-build`，日志 SHA-256=
   `ade054e49dcd49e7e2c7054f69e88e8842149ad7ed419494aacc4d4f70346757`。
2. review ordinal 2：有效 RED，只剩 `B2-WS-NEGOTIATION`——合法 `pair.request.profile`
   缺 durable staging 与批准复制；日志 SHA-256=
   `aab0f62efca8055d18f162d013c52aec1d61ccd00780f5844779c19e0be71f96`。validator：

```json
{"next_action":"auto_repair_within_budget","policy_mode":"policy","policy_revision":"2.4.2","policy_source":"sibling:v2-policy.json","rule_ids":[],"status":"valid"}
```

3. repair 2：补 `pairings.requested_profile`、规范化/幂等、同事务 staging、批准复制、
   `owner override > requested_profile > default`、审计来源与回显；Grok exit 0，
   `stopReason=end_turn`，actual model=`grok-4.6-build`，日志 SHA-256=
   `1c9b1f68ae5699bdc7731bb5b649a3c38789ca157ff7fd188ba25c203d393093`。
4. review ordinal 3：有效 GREEN，P0/P1 blocker 为空；日志 SHA-256=
   `92be997b3a0853ad26529598a55b76c66c1a60ae078a7cfb02c868a176ecaf83`。validator：

```json
{"next_action":"full_gate","policy_mode":"policy","policy_revision":"2.4.2","policy_source":"sibling:v2-policy.json","rule_ids":[],"status":"valid"}
```

完整门禁均 exit 0：

- `handoff-validation`：log SHA-256=`84a29d9f5d0519ae59b89acb4ec651d796f381a01ffcaf0e36cfbf95fcd44fb9`
- `plan-structure`：log SHA-256=`61ec6504416b0f16b1fe27147077e88ba6253af6e0d0d10d99e2803ef9f43aec`
- `review-manifest`：log SHA-256=`c487b9aa379054e5ca8c5c7b28eb73e16635160e4bb1ca940ec9437ce78a1c85`

`cycle_control --finalize` 返回 `status=finalized`，final candidate=
`fc1cc8f75d832dbf45948763e8a21f507cd0dd9dacfda6639eea296d2d69c843`。

## 7. Deferred P2 ledger（task 唯一台账）

> 本任务**唯一一次** final P2 sweep 已在最终 candidate
> `d492d04b7e8206811ddbe08705dca6dba2f90098` 上执行并收口。前置条件均已成立：
> 语义 GREEN（S6 review-2，manifest validator `status=valid`）、P0/P1 candidate 冻结、
> clean post-commit HEAD 的 required full gates（`pnpm gate` 六阶段）与全引擎浏览器门禁全绿。
> 不再有第二次 sweep。

### `C2-P2-1` · fixed

- first seen：`0947e882bf680efc18fcab6cb604297c47fa3cd2a1a11cbe5106b5046a9a1b80`
- last validated：`d492d04b7e8206811ddbe08705dca6dba2f90098`
- 内容：补 `acknowledged → dismissed` 后仍保留 `acknowledged_at` 的正例及破坏性反例，
  让失败原因直接落在时间戳保持条件，而不是先被 1.0 不支持 `status=read` 拦截。
- resolution：已在最终 candidate 落地并按 sweep 重验：正例 fixture
  `tests/fixtures/contracts/1.1.0/delivery-dismissed-keeps-acknowledged_at.json`
  （`status=dismissed`、`deliveries[0].acknowledged_at=2026-09-04T12:01:00Z`）由
  `tests/contracts.test.ts:485` 断言 1.1 绿；破坏性反例
  `tests/core.test.ts:1179-1184` 先断言 dismissed 后时间戳保留，再清空
  `acknowledged_at` 并要求 `src/store.ts:1107` `assertDeliveryAckTimestampInvariant`
  抛出「delivery acknowledged_at 不变量失败」。该 invariant 的判据是
  `acknowledged_at_retained !== null && acknowledged_at === null`（`src/store.ts:1119-1121`），
  失败原因精确落在时间戳保持条件，不是 1.0 枚举失败。迁移侧同源反例见
  `tests/core.test.ts:1202-1211`。

### `C3-P2-1` · fixed

- first seen：`fc1cc8f75d832dbf45948763e8a21f507cd0dd9dacfda6639eea296d2d69c843`
- last validated：`d492d04b7e8206811ddbe08705dca6dba2f90098`
- 内容：§4.1/§4.1.1 已钉 `activity.created count == 1`，但 §6.6 的完整 Golden fixture
  清单尚缺 count==1 正例，以及 count==0、count>1 同源/异源反例。
- resolution：已在最终 candidate 落地并按 sweep 重验：四份 fixtures
  `tests/fixtures/migrations/s1-count-eq-1.sql`、`s1-count-eq-0.sql`、
  `s1-count-gt-1-same-source.sql`、`s1-count-gt-1-diff-source.sql` 全部存在；
  count==1 正例 `tests/core.test.ts:933-940` 断言迁移后 `source_id` 等于唯一 created 的
  `source.id`；三组反例 `tests/core.test.ts:942-950` 断言抛 `missing_created_event` /
  `duplicate_created_event` 且 `activities` 无 `source_id`；DDL 前证明由
  `tests/core.test.ts:952-969` 给出——剥掉 `devices.target` 后统计 `ALTER TABLE` 调用数
  必须为 0，且 `devices` 不得新增 `target`、`activities` 不得新增 `source_id`。

### `S0-P2-1` · deferred

- first seen：`8cc4b33cfaf8d2bdd51f76fbd3785f84d87830619a84a321c9d776ca37253b23`
- last validated：`d492d04b7e8206811ddbe08705dca6dba2f90098`
- location：`tests/ops.test.ts:304`；`src/backup.ts:250-269`
- evidence：sweep 重验仍成立。`verifyOneOhRollbackBundle` 在 focused suite 中只以有效
  bundle 调用一次（`tests/ops.test.ts:304`，断言 `status=verified`）；A1-neg（缺 canonical
  1.0 schema 文件）与 A2-neg（库含 `source_id`）没有直接交给该 verifier 断言拒绝，
  同文件的回滚用例走的是手工恢复 + 结果断言（`tests/ops.test.ts:365-406`）。
- impact：产品实现本身已 fail-closed——`src/backup.ts:258-266` 逐个
  `assertOneOhSchema` / `assertOneOhDevicesYaml` / `assertOneOhActivitiesTable`；
  缺口只在 focused suite 未直接拦截这些 guard 被未来改坏，属 defense-in-depth 覆盖，
  canonical path 不受影响。
- resolution：按 IMPL-PROMPT §「final P2 sweep」规则 4（其它新发现的仍属 P2 条目只登记），
  本任务不返工，保持推迟；后续以「给 verifyOneOhRollbackBundle 直接补 A1-neg/A2-neg 用例」
  进 backlog。

### `S1-P2-1` · deferred

- first seen：`ffccc685fff850bbced8ce5d1f4a7638b1f7913138624d56cbce5efc6b2cdead`
- last validated：`d492d04b7e8206811ddbe08705dca6dba2f90098`
- location：`tests/contracts.test.ts:400-405,505-512,519-522`；
  `tests/fixtures/contracts/1.1.0/event-routing-decided-keyset-mismatch.json`；
  `tests/fixtures/contracts/1.1.0/event-decision-drafted-side-effect-true.json`
- evidence：sweep 重验仍成立。三组负例用复合非法输入，focused test 主要断言整体
  `valid=false`（keyset 一组已细化到 `expect.objectContaining({ keyword: "keysetEqualsTargets" })`，
  另两组仍只断言整体失败）。
- impact：未来若删掉其中一个单独约束，另一处非法字段仍可能让 focused suite 保持红而掩盖回归。
  当前逐项正式路径探针仍分别拒绝了每个单点变异，canonical path 不受影响。
- resolution：按 sweep 规则 4 只登记，本任务不返工，保持推迟；后续以「把复合负例拆成单点变异
  并断言具体 keyword」进 backlog。

### `S2-P2-1` · deferred

- first seen：`96b69ec293be3fff4843c28a68a145afe9a5f0ca46bd074d4c587980eb0ea5b0`
- last validated：`d492d04b7e8206811ddbe08705dca6dba2f90098`
- location：`src/contracts.ts:364-381`
- evidence：sweep 重验仍成立。`projectEventTo10` 把信封 `schema_version` 改写为 `1.0.0`，
  但只对 `activity.created` / `activity.updated` 与 delivery 形态的 payload 做投影，
  `decision.drafted` 这一 1.1-only event type 会原样保留，直接校验结果 `valid=false`。
- impact：`src` 中当前没有 `decision.drafted` 的 producer，该分支 canonical path 不可达；
  只有未来 producer 接入 legacy 投影后才会形成非法 1.0 信封，属 defense-in-depth。
- resolution：按 sweep 规则 4 只登记，本任务不返工，保持推迟；后续接入
  `decision.drafted` producer 时必须同批处理该投影分支（丢弃或映射），届时升为阻塞项。

### `S5-P2-1` · fixed

- first seen：`91abbe099988f81ae06805687503e47ff1b9cbc3`
- last validated：`d492d04b7e8206811ddbe08705dca6dba2f90098`
- location：`tests/gateway.test.ts:3270`
- evidence：测试标题声称 `routing.decided` 仍为信封 1.0，但同测试
  `tests/gateway.test.ts:3349-3351` 已断言存储事件 `schema_version === "1.1.0"`、
  1.1 校验绿、1.0 校验红；真实语义是「存储侧已是 1.1，只有强制 1.0 会话的出站投影才剥离
  1.1 属性」。
- impact：仅误导测试输出与后续诊断，不改变产品行为或断言结果。
- resolution：final P2 sweep 已机械修正标题为「强制 1.0 出站剥离 1.1 事属性，存储
  routing.decided 为信封 1.1」，仅改标题字符串、未动任何断言；受影响 focused 门禁
  （`typecheck`、`tests/gateway.test.ts`）已重跑并全绿。

## 8. S3 合同 c1/c2 监督交付闭环

### 8.1 c1 停止点

c1 最终 candidate=`c769be8402ea89888b31aefe6ff2fcea03f654826cf6d567022698c2c7327064`；
ordinal 4 有效 RED 确认 B1/B2 已关闭，但发现 B5（历史 delivery 终态 backfill）、
B6（terminal late-ack Gateway/result 闭环）、B7（1.1 POST 非默认事属性贯通）。c1 产品修复、
复审与 strategy reset 预算耗尽后停止，未 commit/push，等待 owner 新 cycle 授权。

### 8.2 c2 修复、复审与门禁

- owner 于 2026-09-02 明确授权修复 B5/B6/B7 并重新评审；c2 零成本结转三项 blocker。
- Grok repair 1：exit 0，`stopReason=end_turn`，actual model=`grok-4.6-build`；日志
  SHA-256=`b5eaf78e7d1f8386b1aeac8ea9b6ddc3e25654b9b6a261633186bec9d34f46a4`。
- 新 candidate=`e6d3dfe01e9f43234046e32dd751517fbc7cc3243c5a09831adfa920ebb7dbcb`；
  handoff validator exit 0，实施日志的 edit target 仅 docs/20。
- Codex `gpt-5.6-sol/max` ordinal 2：runner exit 0，`turn.completed`，日志
  SHA-256=`49ce2e1d8f939ef303ff7f0960d8ba307831c9bf73e7bf2ef08af49ad7b975d7`；
  有效 GREEN，P0/P1 blocker 为空，P2 delta 为空。validator 原样输出：

```json
{"next_action":"full_gate","policy_mode":"policy","policy_revision":"2.4.2","policy_source":"sibling:v2-policy.json","rule_ids":[],"status":"valid"}
```

required full gates 均 exit 0：

- `handoff-validation`：log SHA-256=`af38819ae8f8622a8052a5e6a7afeb5cf86d21274ce037a802858b16267e0b91`
- `contract-structure`：初始 matcher 把 `**focused gate（…）**` 错写成精确
  `**focused gate**` 而程序性失败；一次定向修正后 exit 0，log SHA-256=
  `809769155e31c2234e5ec95389b8ccc2691282a219d7968051f8610f75a6fc43`
- `review-manifest`：log SHA-256=`c487b9aa379054e5ca8c5c7b28eb73e16635160e4bb1ca940ec9437ce78a1c85`

`cycle_control --finalize` 返回 `status=finalized`。随后只执行一次 final P2 sweep，
机械收口本节上方两条 ledger；未开启第二次 semantic review，未修改 schema、实例、src 或 tests。
