# 路由与呈现维度扩展方案 · 评审 triage（2026-09-02）

> 候选：[docs/19](../19-routing-presentation-dimensions-plan.md)；task=`routing-presentation-plan`，
> stage=`s2`，cycle=`c1`。本文件区分可机械核验的流程事实与**未被 manifest validator 消费**的
> reviewer 建议；不得把后者引用为有效 GREEN/RED。

## 0. 结论

**流程结论：`STOP_FOR_OWNER / INVALID_REVIEW`。**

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

## 4. Owner decision record（仍未裁）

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

## 5. 停止点

- 不修改 `docs/contracts/*.schema.json`、产品代码或测试。
- 不启动 E1、v1.5b、真实 presence、按人路由或任何真实通道。
- 不把本文件当成有效语义 RED/GREEN；若 owner 以后要求继续，应开启新 cycle，先对 docs/19 做
  docs-only 修订，再取得结构有效、可由 validator 消费的零上下文 review。
- 在有效方案评审与 D1/D2 明确裁决之前，不生成 schema 施工合同。
