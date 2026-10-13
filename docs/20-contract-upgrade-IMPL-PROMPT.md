# 20 · 三份核心契约 1.1.0 一次性升版 · 实施交接 prompt

> 地位：承接 [docs/19](19-routing-presentation-dimensions-plan.md) §9 已裁 D1=S1、D2=A
> 与 S3 绑定边界的**施工合同**。本文件是可派发入口：仅当 owner 当前消息明确派发本文后
> 才开工。生成本文的 S3 会话只写本文件，不得改 schema / 实例 / 代码 / 测试。
>
> 方案原文若仍出现「S1/S2 并列待裁」「inventory 保持 1.0.0」「案 B」，以 §9 与本文为准。
> docs/19 c2 的 “inventory 保持 1.0.0” 已被 S3 owner record supersede。

## 0. Workflow V2 contract（原样保留，不得被后文放宽）

```workflow-v2
{"policy_version":2,"policy_revision":"2.4.2","reviewers_per_candidate":1,"max_repair_rounds":3,"max_rereview_rounds":3,"max_semantic_children_per_parent":1,"second_red_action":"progress_gated_continue","full_gate_policy":"once_on_final_candidate_then_only_after_relevant_change","recursive_review_allowed":false,"p2_default_action":"record_and_defer_to_final_sweep","p2_immediate_fix_requires_owner":true,"max_final_p2_sweeps":1,"max_same_root_cause_repairs":2,"max_strategy_resets":1,"task_mode":"supervised_delivery","first_red_action":"auto_repair_once","rereview_context":"fresh_zero_context","full_gate_timing":"after_semantic_review_green","post_green_continue":"preaccepted_next_stage_only","reviewer_write_scope":"review_artifacts_only","review_manifest_validator_required":true}
```

## 0A. 坐标核验（先做，漂移即停）

开工先在仓库根目录执行，结果必须与 supervisor 注入的派发坐标逐项一致；不一致则停止，
禁止「应该差不多」继续施工。

```sh
git rev-parse HEAD
git status --short --branch
python3 ~/.octoworkflow/candidate_fingerprint.py .
ls docs/contracts/*.schema.json docs/contracts/README.md devices.yaml docs/06-glossary.md
test -f docs/19-routing-presentation-dimensions-plan.md
test -f docs/review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md
```

生成本文时已核验的 S3 基线（**不是**本施工线的开工坐标；开工坐标以派发 receipt 为准）：

| 项 | 值 |
|---|---|
| 生成本文时 HEAD | `4b9d9fcd1eab6128a7c81ed27967829c63afa5df` |
| 生成本文时 git-diff-v1 | `0bed8ed232cdd6a666e30de67c244cbcd9e0376849880610503ceb267bd14e28` |
| 当时分支 | `feat/tab5-firmware` |
| 当时 dirty | `docs/19-routing-presentation-dimensions-plan.md`（supervisor owner record）；本文为 untracked 合同 |
| 当前契约 const | 三份 schema 与 `devices.yaml` 均为 `1.0.0` |
| 当前 `$id` | `urn:octoooo:schema:{activity,event-envelope,provider-inventory}:1.0.0` |

开工还要当场核对（与方案写作时坐标对比，过时则停）：

1. `docs/contracts/activity.schema.json` L3 `$id`、L23 `schema_version` const、L29–32
   `status` 仍含 `acknowledged`、L112–114 delivery 无 `read`/`dismissed`、L120–137
   `status ≠ acknowledged` ⇒ `acknowledged_at: null`。
2. `docs/contracts/event-envelope.schema.json` L3 `$id`、L20 const、L29 含
   `activity.acknowledged`、L336–357 `activity.created` 仍 `$ref` Activity 1.0.0、
   L395–413 该 type 的 then 仍要求 owner/owner、L685–700 `routing_data.targets`
   仍是 `provider_id`。
3. `docs/contracts/provider-inventory.schema.json` L3 `$id`、L10 const `1.0.0`。
4. 根目录 `devices.yaml` L1 `schema_version: 1.0.0`；无 per-provider 版本字段，
   **不要发明**。
5. `src/types.ts` `activityStatuses` 含 acknowledged（L1–5）；`eventTypes` 含
   `activity.acknowledged`（L55）；`Activity.schema_version` 字面 `"1.0.0"`（L36）。
6. `src/store.ts` `migrate()`（L322–396）：`activities` CHECK 含 acknowledged；
   `deliveries` CHECK 无 read/dismissed；`events` 无 `subject_id`；`devices` /
   `pairings` 无 profile / protocol 列。
7. `src/activity-service.ts` `create()`（L37–73）先 `createActivity` 再
   `journal.append`，**不是**同一 SQLite 事务；`sourceId` 只写信封。
8. `package.json` 门禁脚本仍为：`lint` / `typecheck` / `test` / `test:browser` /
   `test:browser:all` / `test:contracts` / `gate` / `backup` / `firmware:manifest` /
   `e2e` / `build`。不得发明新 pnpm script 名来充当门禁。
9. Canonical glossary 路径是 `docs/06-glossary.md`（不是其它名字）。
10. 任务唯一 P2 ledger 路径是
    `docs/review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md`
    §7；未结 ID 仅 `C2-P2-1`、`C3-P2-1`。禁止另建第二份台账。

漂移（文件不存在、版本号已变、D1/D2 记录被改、ledger 被复制）→ 停止报告。

## 0B. 批次与依赖

本文是**唯一一份**升版施工 prompt，不拆第二份 IMPL-PROMPT。七个预接受阶段
（S0–S6）必须按序竖切推进，禁止并行改同一批文件。唯一 final P2 sweep **不是**
第八个产品阶段，只在语义 GREEN、P0/P1 candidate 已冻结、required full gates
已绿之后执行一次（§4 / §6A）。

```text
S0 preflight-1.0-rollback
  → S1 schema-instances
    → S2 types-store-migration   ← Activity 1.1 类型/producer + CreateActivityInput 事属性 + 历史 delivery 终态 backfill + per-event prepare + 强制 1.0 outbound projection
      → S3 domain-events         ← 本阶段改造的 domain producers 与 envelope 1.1 原子切换；late/repeated ack 真正 no-op 的 result/Gateway 适配；listEvents 按行重放
        → S4 gateway-negotiation ← 把 S2 强制 1.0 改造成 REST/WS {1.0.0,1.1.0} negotiation；1.1 POST 事属性逐字段透传
          → S5 routing-consumers ← routing.decided producer 与 envelope 1.1 原子切换
            → S6 docs-full-gate
              → 语义 GREEN ∧ P0/P1 冻结 ∧ required full gates 绿
                → 唯一一次 final P2 sweep
```

**S0 bundle 是恢复 oracle，不是每阶段失败的默认动作。** 只有 S0 的
`verifyOneOhRollbackBundle` 产物是完整 1.0.0 回滚集。S0 bundle 在任何
canonical mutation / ALTER 前创建，内部始终是完整 1.0.0。
`verifyOneOhRollbackBundle(s0BundlePath)` 在各阶段都校验 **bundle 自身**
的 checksum、版本和内容；不得削弱。禁止 S1 升 canonical 之后再拍一份含
1.1 schema 的 backup 充当 1.0 快照，禁止 S2 另起第二套「升版前备份」语义。

禁止把 bundle 自校验与 live 状态校验混为一谈：

- S1 已合法把 live 三份 canonical schema 与根 `devices.yaml` 升到 1.1.0，
  所以 S2 **不得**要求这四个 live 文件的 sha256 等于 S0 的 1.0 bundle。
- S2 ALTER 前只要求：S0 bundle 自身仍验证为完整 1.0；尚未迁移的 live
  SQLite/JSONL 仍与 S0 bundle 对应数据快照一致；live 三 schema + yaml 则
  必须是 S1 已验收的原子 1.1.0 组合并通过半升版门禁。
- S2 迁移后和 S3–S6 只继续验证 S0 bundle 自身未损坏，并验证 live 端符合
  当前阶段预期；不得再要求已迁移 DB 或已升版 schema/yaml 与 1.0 bundle 相等。

### 两种互斥 rollback（B1）

合同中逐阶段只允许下面两种语义，**不能混用**。每个阶段的「回滚点」、
最终 rollback、停止点必须使用这两种措辞之一。禁止「只恢复 live 1.0
资产却保留 S1+ loader/history/test/code diff」，禁止「stage-local abort
却把已验收的 live 1.1 schema/yaml 恢复成 1.0」。

**1. stage-local abort / 回到上一已验收 checkpoint**

- **S0 未验收失败**：丢弃本阶段 `src/backup.ts` / `tests/ops.test.ts`
  diff；删除测试临时目录。不得动真实数据目录。尚未升版，不调用 full
  1.0 rollback。
- **S1 未验收失败**：回退 **全部 S1 diff**（必须含 canonical/history/
  fixtures、`src/contracts.ts`、`tests/contracts.test.ts`），再从 S0
  bundle 恢复 canonical 三 schema 与根 `devices.yaml`；回到纯 1.0
  baseline。不得只恢复 live 资产而保留 S1 loader/history/test diff。
- **S2 未验收失败**：数据库事务回滚，或从 S0 bundle 恢复 DB/JSONL；
  回退 **全部 S2 diff**。保留已验收 S1 的 1.1 canonical/history/
  dual-version loader/tests。此 checkpoint 仅供继续施工，service 保持
  停止；不得声称它是可发布 1.0 或 1.1 runtime。不得把 live schemas/yaml
  恢复成 1.0。
- **S3–S6 未验收失败**：只回退当前阶段 diff/事务，回到上一已验收
  checkpoint。不得把 live schemas/yaml 随手恢复成 1.0。

**2. full 1.0 rollback / 放弃整个升版**

先回退本 feature 从 S1 起的**全部产品/测试/文档 diff**到 pre-upgrade
HEAD，再**唯一**从 S0 bundle 恢复 SQLite、JSONL、三 schema、
`devices.yaml`；最后断言代码/loader/tests 与 live 资产全是 1.0
baseline。不得只恢复 live 资产而保留 S1+ loader/history/test/code
diff。不以 DROP COLUMN 当主回滚。禁止两个网关版本写同一库。

full 1.0 rollback 仍唯一使用 S0 bundle 恢复 live 资产。stage-local
abort 在 S2+ 最多从该 bundle 取 **SQLite/JSONL**（数据），不得借同一
动作把已验收 1.1 canonical 打回 1.0。

共享冲突点（后一阶段可改行为，前一阶段不得抢跑；S2 对后阶段文件的
唯一例外写在表内）：

| 文件 | 首次允许改动的阶段 |
|---|---|
| `src/backup.ts`、`tests/ops.test.ts` 中 1.0 rollback bundle / restore 用例 | S0 |
| `docs/contracts/*.schema.json`、`docs/contracts/history/`、`devices.yaml`、`src/contracts.ts`（双版本 loader / `normalizeActivity11` / inventory oracle；S2 可追加 1.0 下投影函数）、`tests/contracts.test.ts`、`tests/fixtures/contracts/` | S1 |
| `src/types.ts`、`src/store.ts`（DDL / `hydrateActivity` / `appendEvent` subject 列 / 历史 delivery 终态 backfill）、`src/providers.ts`、`src/events.ts`（`prepare`/`append` 按信封显式 `schema_version` 选校验器）、`src/activity-service.ts`（`create()` 正式 1.1 producer + `CreateActivityInput` 可选闭集事属性；其余现有 `append` 仅补显式 `schemaVersion:"1.0.0"`）、`src/gateway.ts`（constructor / `ActivityService` inventory 接线 + 强制 1.0 outbound projection 接线 + 现有 `journal.append`/`prepare` 补显式 `schemaVersion`）、`src/routing.ts`（**仅**给现有 `journal.append` 补 `schemaVersion:"1.0.0"`，禁止改 `routeActivity` / `RoutingDecision` / `decide()` payload）、`tests/core.test.ts`（含非默认事属性保留与历史 delivery backfill）、`tests/gateway.test.ts`（强制 1.0 出站正反例）、`tests/fixtures/migrations/`、因类型过渡必须补齐的测试字面量（见 S2） | S2 |
| `src/activity-service.ts` 的 `markRead` / `dismiss` / `acknowledgeDelivery`（与 envelope 1.1 原子切换；`ActivityEventResult` 可判定 no-op）、`src/store.ts` 的 `listEvents`（当前 L817）按行选版本重放、`src/gateway.ts` **仅** callback result handling（late/repeated ack no-op：不 broadcast、不解引用 null event、HTTP 回显 Store 当前 `delivery_status`；禁止 negotiation）、相关 `tests/core.test.ts` 与 `tests/gateway.test.ts` 的 late/repeated ack 正反例 | S3 |
| `src/gateway.ts` 协商行为（REST/WS 版本选择、headers、pair/auth grammar；1.0 选择必须复用 S2 同一投影）与 `POST /v1/events` 1.1 allowlist 解析后逐字段传给 `ActivityService.create`、`tests/gateway.test.ts` negotiation 与 1.1 非默认事属性端到端 oracle | S4 |
| `src/routing.ts` 行为（`routeActivity` / `RoutingDecision` / `decide()` 1.1 payload 与 envelope 1.1 原子切换）、`src/gateway.ts` 中 broadcast/history/why 消费 endpoint_id 以及 1.1 routing 的 1.0 下投影、`src/adapters/ntfy.ts`、`src/adapters/mac-notifier.ts`、`web/app.js`、`firmware/tab5/main/octo_network.c`、`tests/routing.test.ts`、`tests/adapters.test.ts` 行为段、`tests/browser.test.ts` 行为段 | S5 |
| `docs/06-glossary.md`、`docs/contracts/README.md` | S6 |
| 唯一 ledger 的状态/`resolution` 收口 | final P2 sweep（S6 之后，见 §6A） |

## 0C. 风险分级

**L3**（迁移 / 数据、跨边界合同、认证与呈现隐私）。依据：三份 schema `$id` 与
SQLite CHECK/回填、WS/REST 版本选择、弱通道 draft、敏感度封顶。L3 不降低实施/评审
隔离，不增加产品修复预算，不改模型。

task / 初始 stage / cycle = `contract-upgrade-1.1.0` / `preflight-1.0-rollback` / `c1`。
cycle-state 由 supervisor 写 `docs/plan/contract-upgrade-1.1.0-cycle.json`（目录可新建）；
实施线不手改六个计数。

## 0D. 阶段版本矩阵（B2）

这是唯一版本策略。禁止「S2 后所有新事件一律 1.1」、禁止
`EventJournal.prepare` 全局默认 1.1、禁止 S2 把 raw 1.1 Activity 经
现行 1.0 hello/REST 原样出站、禁止 S5 前用 1.1 validator 校验
`routing.decided` 旧三字段 producer。

**校验选择（S2 落地，S1 loader 供它使用）**

`EventJournal.prepare` / `append`（`src/events.ts` 当前 L74 / L101）按
**每个信封显式** `schema_version` 选择 1.0 或 1.1 校验器。
`NewEvent.schemaVersion` 为必填 `"1.0.0" | "1.1.0"`，禁止缺省、禁止
从「新事件」推断 1.1。缺失或未知版本 fail-closed。实现必须调用
`validateContractAtVersion("event-envelope", schemaVersion, envelope)`
（S1 已导出）；不得 `prepare` 内写死 `"1.1.0"` 再走
`validateContract`。`payload_version` 仍 const `"1.0.0"`。

**producer 与信封版本同阶段原子切换**

在某阶段升级一个 producer 时，该 producer 的 payload shape 与显式
envelope 版本必须同阶段切换。未在该阶段改造的 producer 继续显式写
`"1.0.0"`，并用历史 1.0 validator。

| 阶段 | 本阶段切换到 envelope 1.1 的 producer | 必须仍显式 envelope 1.0 |
|---|---|---|
| S2 | `activity.created`（`ActivityService.create`，inline data 为 Activity 1.1） | 所有未在 S2 改造的 producers，包括 `routing.decided`（`RoutingService.decide` 当前 L171–197，payload 仍 `activity_id/targets/reasons`）、`activity.read` / `activity.dismissed` / `activity.delivered` / `reply.received`、`system.context_changed`、gateway 内 pairing/device `journal.append`/`prepare`（当前 L542 / L605 / L634 / L976） |
| S3 | 本阶段实际改造的 domain producers：`markRead` / `dismiss` / `acknowledgeDelivery` 新写入的信封 | 历史 1.0 journal 只读；`recordDelivery` / `recordReply` / `routing.decided` / pairing/device / `setContext` 仍显式 1.0，直到各自阶段 |
| S4 | 无事件 producer 版本切换。把出站从「强制 1.0」改成 `{1.0.0,1.1.0}` negotiation；1.1 `POST /v1/events` 把事属性逐字段传给已落地的 `create()` | `routing.decided` 仍 1.0 三字段 |
| S5 | `routing.decided`：`channels` / endpoint_id `targets` / 两张 by-target 表的 producer **与** envelope 1.1 | S5 前旧三字段 producer 必须显式 1.0，不能被 1.1 schema 拒绝 |

`types.ts`：`Activity.schema_version` 从 S2 起字面 `"1.1.0"`（与
`create()` / `hydrateActivity` 同阶段）。`EventEnvelope.schema_version`
必须是 `"1.0.0" | "1.1.0"`，禁止收成只 `"1.1.0"`（否则未升级
producer 无法通过 typecheck）。`src/providers.ts` 当前 L35 的
`ProviderInventory.schema_version` 从 S2 起为 `"1.1.0"`。

**出站协议 vs 信封版本**

- S2 把存储/producer 切到 Activity 1.1 后，Gateway 对所有外部出站仍处于
  **强制 legacy 1.0 compatibility mode**。同阶段加入最小 outbound
  projection wiring：`POST /v1/events` 201 body（当前 L422）、
  `GET /v1/activities` list/history（当前 L668）、read/dismiss 响应
  （当前 L700 / L719）、`broadcastActivity` / `broadcastForActivity`
  （当前 L1091 / L1188）只发合法 1.0，不暴露 raw 1.1。不得声称现行
  1.0 hello（当前 L785–789，三键）可以发送 1.1 object。
- S2 只允许 compatibility guard / projection 接线。禁止在 S2 实现
  `Octoooo-Protocol-Version` 头、Accept vnd、WS 升版 hello grammar、
  pair/auth 版本选择。
- S4 再把上述「强制 1.0」改造成正式 REST/WS `{1.0.0,1.1.0}`
  negotiation：选择 1.0 继续用 **S2 同一投影**；选择 1.1 才发送 1.1
  Activity/已升版事件；未知 fail-closed。
- S5 才出现 1.1 `routing.decided`。1.0 协议会话对 1.1 routing 的下投影
  在 S5 接线；S4 不得假装 routing producer 已切 1.1。

**1.0 下投影（S2 实现 Activity/Event；S5 补 routing 1.1→1.0）**

- Activity：剥 `source/urgency/sensitivity/presentation_request/actions`；
  写回 `schema_version="1.0.0"`；永不发 `status=acknowledged`。
- Event：只发 1.0 type 枚举内且满足 1.0 then 的信封；把 inline
  Activity 同样下投影；`decision.drafted` 不对 1.0 发送（本轮也不生产）。
- delivery `read`/`dismissed` → 若 `acknowledged_at` 非 null 则
  `acknowledged`，否则 `delivered`。
- routing（S5 起才有 1.1 源）：1.0 只保留
  `context/targets/reasons/event_id`，其中 `targets` **下投影为
  Provider id 列表**（可与 `channels` 相同集合）。新字段 `channels` /
  by_target / endpoint_id 不对 1.0 出现。S2–S4 的 routing producer 仍是
  旧三字段，投影为恒等。

## 1. 必读文档（按序；不读不动工）

1. **本文件全文**（决策已钉死，不要回到 docs/19 的并列选项）。
2. [docs/19](19-routing-presentation-dimensions-plan.md) §4.1 / §4.1.1 / §5.1 / §5.2 /
   §6 / §7.4 / §8 / §9 / §10。§2–§3 的字段闭集与编址仍有效。跳过案 S2、案 B 的
   **选用**施工（其约束叙述可作反面对照）。
3. 唯一 P2 ledger
   [triage §7](review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md)。
4. [docs/contracts/README.md](contracts/README.md) 与三份 schema 全文。
5. 根目录 [devices.yaml](../devices.yaml)。
6. [package.json](../package.json) scripts。
7. `src/types.ts`、`src/store.ts`、`src/activity-service.ts`、`src/routing.ts`、
   `src/gateway.ts`、`src/contracts.ts`、`src/events.ts`、`src/providers.ts`、
   `src/backup.ts`、`src/callbacks.ts`（只读 HMAC 现状，本轮不改）。
8. `web/app.js`；`firmware/tab5/main/octo_network.c` 的 `activity_is_visible` /
   `valid_activity_status` / `upsert_activity`。
9. [docs/06-glossary.md](06-glossary.md)。
10. 现有测试：`tests/contracts.test.ts`、`tests/core.test.ts`、`tests/routing.test.ts`、
    `tests/gateway.test.ts`、`tests/adapters.test.ts`、`tests/browser.test.ts`、
    `tests/ops.test.ts`、`tests/firmware-manifest.test.ts`。

## 2. 红线摘要（违反任一条即停）

1. **D1 只允许 S1**：Activity 冗余 `source: {id, kind:"source"}`，与
   `activity.created` 信封在**同一** `database.transaction` 双写。禁止改走 S2
   投影、禁止第三种「来源」语义。
2. **S1 迁移 fail-closed**：对每一行 Activity，先只读计数
   `type=activity.created AND json_extract(envelope_json,'$.subject.id')=activities.id`。
   仅 `count==1` 且该唯一信封 `source.id` 可解析、在当前 allowlisted Provider 内、
   `source.kind=="source"` 才能 DDL/回填。`count==0`、任意 `count>1`（含同源）、
   source 缺失 / 未 allowlist / kind 不对 → 非零退出，**任何 ALTER 之前**。
   禁止 `source.id="unknown"`，禁止默认 `webhook`，禁止 `ORDER BY occurred_at LIMIT 1`。
3. **D2 只允许 A**：Activity.status 闭集 `unread \| read \| dismissed`；事件类型、
   `$defs`、`types.ts` `eventTypes` 删除 `activity.acknowledged` 与
   `activity_acknowledged_data`。新网关永不生产该 type。ack 只留 delivery。
   禁止补案 B producer，禁止把新形状伪装成 1.0。
4. **版本钉死 `1.1.0`，但 Event 信封走 §0D 矩阵、不是全局 1.1**：三份
   schema 的 `$id` / `schema_version` const、`devices.yaml` 根
   `schema_version` 均为 `"1.1.0"`（S1 原子窗口）。禁止 `1.2.0` /
   `2.0.0` / 未钉死的 `<new>`。运行时新写入的 **Activity** 与
   `hydrateActivity` 输出从 S2 起为 `"1.1.0"`。运行时
   **EventEnvelope.schema_version 禁止全局默认 1.1**：每个 producer
   按 §0D 在其升级阶段把 payload shape 与显式信封版本原子切换；未升级
   producer 必须显式写 `"1.0.0"` 并用历史 1.0 校验器。缺失/未知版本
   fail-closed。hello 的 `protocol_version` / `activity_schema` /
   `event_schema` 1.1.0 形状只在 S4 升版 hello 发出；S2 出站强制合法
   1.0。历史 `1.0.0` 只读/fixture 必须保留。
5. **三份契约 + 正式实例同一升级/回滚窗口**：Activity、event-envelope、
   provider-inventory 与根目录 `devices.yaml` 不得拆成两次演进或两次提交窗口。
   inventory **不增加业务字段**，但必须升 `$id` 与 const。半升版必须红。
6. **`additionalProperties: false` 保持**。禁止改 `true` 换兼容。1.0 校验器校验
   带新字段的 JSON 必须失败。兼容只允许：新 schema 文件 + 对选 1.0.0 的客户端
   **下投影**（剥新键、写回 `schema_version="1.0.0"`）。
7. **REST 与 WS 同一闭集 `{1.0.0, 1.1.0}`（S4 才是 negotiation）**。
   S2 出站是强制 1.0 compatibility，没有版本头、没有升版 hello。S4
   起 `send_new_shapes ⇔ session.protocol_version == "1.1.0"`，禁止用
   「capability 交集非空」分支。缺省 REST = 1.0.0，且必须继续走 S2
   同一投影。未知版本：已升版网关 REST 406 /
   `unsupported_protocol_version`，WS 关闭且不写库。**不得**承诺未升版
   旧网关对未知版本头返回 406（现行 `POST /v1/events` 忽略该头，合法
   1.0 body 仍 201）。不得声称现行 1.0 hello 可以发送 1.1 object。
8. **新客户端在明确回显前只发合法 1.0 或本地中止**。回显 =
   REST `Octoooo-Protocol-Version`，或 hello 同时含 `capabilities` +
   `activity_schema` + `event_schema`，或 `auth.ok` 按 docs/19 §6.2.2 回显。
9. **`pair.request.profile` 必须 durable**：与 protocol/capabilities 同一
   `createPairing` 事务写入 `pairings.requested_profile`。批准只读 SQLite pairing
   行，不读 `ClientSession`。优先级
   `owner override > requested_profile > §2.2 缺省`。客户端自报 `auth_class`
   无论 weak/strong 都丢掉，不得进 `requested_profile`；`auth_class=strong`
   只允许 owner override。拒绝/过期不写 Device profile。
10. **弱通道 actions 只有 draft**。`action_policy` 枚举只有 `draft_only | none`，
    禁止 `execute`。`decision.drafted` 只进 1.1 schema，本轮**不实现生产者**
    （留给 v1.5b）。不得改 `src/callbacks.ts` HMAC、不得给 ntfy 加多 action。
11. **`acknowledged ≠ read ≠ approve`**。delivery `read`/`dismissed` 是吸收终态。
    迟到或重复 ack 必须 200 **真正 no-op**：不写 delivery / Activity / event，
    不 broadcast，不解引用 null event，不丢已有 `acknowledged_at`。HTTP 回调
    继续分开返回 `delivery_status` 与 `activity_status`；`delivery_status`
    必须回显 **Store 当前** delivery status（`read` / `dismissed` /
    `acknowledged`），禁止所有分支硬编码 `"acknowledged"`。案 A 下
    `activity_status` 不变成 acknowledged，也不因 ack 变成 read。历史库
    迁移按 Activity 权威终态 backfill 非 `failed` delivery（见 S2）；`failed`
    保持 `failed`，不生成事件，不清空时间戳。
12. **journal 按每行显式 `schema_version` 校验**。append-only，不改写旧行。
    历史 1.0 行与 S5 前新写入的 1.0 行都用 1.0 校验器（仍认识
    `activity.acknowledged` 的 1.0 形状，仍接受 `routing.decided` 旧三字段）。
    1.1 行用 1.1 校验器。禁止用 1.1 validator 去校验尚未切换的 1.0
    producer 输出。
13. **两种 rollback 互斥；full 1.0 才用 S0 bundle 恢复四类 live 资产**。
    不用 DROP COLUMN。S0 bundle（SQLite + `events.jsonl` + 三份
    **canonical 路径名** schema + 根 `devices.yaml`）必须在 **任何 S1
    canonical mutation 与任何 ALTER 之前** 创建并
    `verifyOneOhRollbackBundle`。无该 bundle 不得改 canonical、不得 ALTER。
    **stage-local abort** 只回退当前阶段 diff（S2 另可回滚事务或恢复
    DB/JSONL），回到上一已验收 checkpoint；S3–S6 不得把 live 1.1
    schema/yaml 恢复成 1.0。**full 1.0 rollback** 必须先回退 S1 起全部
    产品/测试/文档 diff 到 pre-upgrade HEAD，再唯一从 S0 bundle 恢复四类
    live 资产，并断言代码/loader/tests 与 live 全是 1.0 baseline。禁止
    只恢复 live 资产而保留 S1+ diff。禁止两个网关版本写同一库。禁止第二套
    1.0 备份语义。
14. **禁止抢跑**：Host Bridge、docs/11 T0–T3 真实会话、docs/15 E1 ticket、
    docs/16 v1.5b ntfy 映射、真实 presence、按人路由、音箱/车机、打开
    `privacy_input_to_strong_auth`、解答 Q9、把本升版写成 E1 硬前置。
15. **客户端自报 `source` 无授权效力**。1.1 `POST /v1/events` 仍由网关填
    allowlisted Provider（今日 `webhook`）；body 出现 `source` 键 → 400。
16. **不改** `.env*` 真值、不调用真实 ntfy/设备/网络/launchd、不引入依赖、
    不改本文件、不 push、不 install。实施线不自审、不派 reviewer。
17. **禁止混合 rollback 与抢跑版本矩阵**。不得在 stage-local abort 里恢复
    1.0 live schema 却保留 S1+ diff；不得 `prepare` 全局 1.1 default；不得
    S2 产生 1.1 Activity 却让 legacy REST/WS 原样发送；不得 S5 前把
    `routing.decided` 旧三字段交给 1.1 validator。

## 3. 分阶段任务

所有 pnpm **非 login、非 TTY**，禁止 `bash -lc`。固定前缀：

```sh
env CI=true pnpm --config.verify-deps-before-run=false
```

下文写 `pnpm <script>` 均指该前缀。`gate_mode=local_first`。focused 只覆盖本阶段
直接相关的类型检查与测试；完整 `pnpm gate` 只在 S6、且必须在 **clean post-commit
release HEAD** 上由 supervisor 跑。长命令用
`python3 ~/.octoworkflow/await_external_cli.py --timeout-seconds <N> --log <log> --summary <summary> -- <cmd>`
在工具层等待；不要写模型轮询。

`payload_version` 保持 const `"1.0.0"`（信封包装未变）。inline Activity 的
`schema_version` 从 S2 `create()` / `hydrateActivity` 起为 `"1.1.0"`。
`EventEnvelope.schema_version` 按 §0D 矩阵逐 producer 显式选择，不存在
「新写入一律 1.1」。`/health` 的 `version` 字段（`src/gateway.ts` L370）
**不是**协议选择，本轮不改、不拿它当协商。

`src/backup.ts` 的 `manifest.schema_version: "1.0.0"` 是备份清单格式，**不是**
契约版本；S0 扩展备份文件集合时不要把它改成 1.1.0，除非另有备份格式合同。

---

### S0 · 1.0 rollback bundle preflight（stage=`preflight-1.0-rollback`）

**进入条件**：§0A 坐标核验通过；三份 canonical schema 的 `$id` /
`schema_version` const 与根 `devices.yaml` 仍为 `1.0.0`；工作区尚无对本轮
canonical schema / `devices.yaml` / SQLite 结构的施工 diff。漂移或已有
canonical mutation → 停止。

**允许改动**

- `src/backup.ts`：扩展 `createBackup` / `verifyBackup` 的 `files` 集，新增
  `verifyOneOhRollbackBundle`
- `tests/ops.test.ts`：1.0 bundle 创建、内容/版本断言、restore 正反例
- `scripts/backup.mjs` **仅当**必须转发已有参数（默认不改）

**禁止**：任何 canonical schema / `devices.yaml` 字节变化；`src/types.ts` /
store DDL / `activity-service` / gateway / routing / adapters / web /
firmware / glossary / README；发明 `pnpm backup restore`；commit/push；
第二套备份语义。

**必须（S0 bundle 是 full 1.0 rollback 的唯一 live 资产源）**

1. 升版窗口从本阶段起停写（测试用临时库除外；真实数据目录停写属 §4 检查点）。
2. 扩展现有 `createBackup`（`src/backup.ts` L181）写入且 `verifyBackup`
   （L124）校验下列 **canonical 路径名** 文件的存在与 sha256（在现有
   `octoooo.sqlite` / `events.jsonl` 之外）：
   - `docs/contracts/activity.schema.json`
   - `docs/contracts/event-envelope.schema.json`
   - `docs/contracts/provider-inventory.schema.json`
   - `devices.yaml`
   `manifest.schema_version` 保持备份清单格式 `"1.0.0"`。
3. 新增并导出 `verifyOneOhRollbackBundle(directory: string)`（同文件）。
   它必须先走 `verifyBackup` 的 checksum，**并且**断言内容/版本，禁止只断言
   文件存在：
   - 三份 schema：`$id` 分别为
     `urn:octoooo:schema:{activity,event-envelope,provider-inventory}:1.0.0`，
     顶层 `schema_version` const `"1.0.0"`；sha256 等于创建 bundle 时的
     canonical 快照。
   - 根 `devices.yaml`：`schema_version` 为 `1.0.0`；sha256 等于创建时快照。
   - SQLite：可打开且 `integrity_check=ok`；`PRAGMA table_info(activities)`
     **无** `source_id` 列（1.0 形状）。
   - journal：`events.jsonl` 通过现有 JSONL 校验。
4. focused restore 测试（`tests/ops.test.ts`，临时目录）：用 `new Store(tempDb)`
   走当前 HEAD 的 `migrate()` 得到 1.0 `activities` 表，再 `createBackup`。
   **不得**拿现有 `sample` 表备份用例冒充本条。先 `verifyOneOhRollbackBundle`
   绿；再故意把副本里的三 schema / yaml / sqlite 改成非 1.0（例如改 `$id`、
   yaml 版本、ADD `source_id`）；然后 **仅从 bundle 拷回** 上述四类文件
   （测试内 `copyFile` / serialize，不发明 restore script）；再断言：
   - 三 schema `$id`/const 回到 `1.0.0` 且 sha256 等于 bundle；
   - `devices.yaml` 根版本回到 `1.0.0` 且 sha256 等于 bundle；
   - sqlite `PRAGMA table_info(activities)` 仍无 `source_id`，且能读出改前
     写入的 1.0 行。
   只检查「文件在不在」的测试不得当作本条验收。
5. 实施汇报写下 bundle 路径。各阶段再跑 `verifyOneOhRollbackBundle(s0BundlePath)`
   都只校验 **bundle 自身** 仍是完整 1.0.0（checksum / 版本 / 内容）。live
   状态按阶段分开校验，禁止混用：
   - S1 改 canonical 前：live sqlite / jsonl / 三 schema / yaml 的 sha256
     必须仍等于该 bundle（升版窗口停写）。
   - S2 ALTER 前：bundle 自身仍验证为完整 1.0；尚未迁移的 live SQLite/JSONL
     仍与 S0 bundle 对应数据快照一致；live 三 schema + yaml 必须是 S1 已验收
     的原子 1.1.0 组合并通过半升版门禁。**不得**要求这四个 live 文件的
     sha256 等于 S0 的 1.0 bundle。
   - S2 迁移后和 S3–S6：只验证 S0 bundle 自身未损坏，并验证 live 端符合当前
     阶段预期；不得再要求已迁移 DB 或已升版 schema/yaml 与 1.0 bundle 相等。
   漂移 → 停止，**不得**另拍一份 backup 冒充 1.0 回滚。
   **full 1.0 rollback** 仍唯一从 S0 bundle 恢复四类 live 资产，且必须
   先回退 S1 起全部 diff；**stage-local abort** 不得借这句话把已验收
   1.1 canonical 打回 1.0 却保留 S1+ diff。

**验收（可判定）**

- `createBackup` 产物含 sqlite、jsonl、三份 canonical-name schema、根
  `devices.yaml`；`verifyOneOhRollbackBundle` 退出/返回成功。
- restore focused 测试证明 DB、三 schema、yaml **内容与版本**回到 1.0.0。
- `rg` 本文件与 `src/backup.ts` 不出现第二套「S1 后再取 1.0 snapshot」口径。

**focused gate（本地必须覆盖）**

```sh
env CI=true pnpm --config.verify-deps-before-run=false typecheck
env CI=true pnpm --config.verify-deps-before-run=false test tests/ops.test.ts
```

**回滚点（stage-local abort）**：丢弃本阶段 `src/backup.ts` /
`tests/ops.test.ts` diff；测试临时目录删除。不得动真实数据目录。尚未
升版，不调用 full 1.0 rollback。S0 bundle 必须在后续任何 canonical
mutation / ALTER 前已创建；full 1.0 rollback 仍唯一使用它。

**下一阶段进入条件**：focused 退出码 0；`verifyOneOhRollbackBundle` 对 S0
产物为绿；canonical schema 与 `devices.yaml` 字节仍为 1.0.0。

---

### S1 · schema + instances（stage=`schema-instances`）

**进入条件**：S0 focused 退出码 0；S0 bundle 已 `verifyOneOhRollbackBundle` 绿；
三份 canonical schema 与 `devices.yaml` 仍为 1.0.0 字节。不满足则禁止改
canonical。

**允许改动**

- `docs/contracts/activity.schema.json`
- `docs/contracts/event-envelope.schema.json`
- `docs/contracts/provider-inventory.schema.json`
- 新建 `docs/contracts/history/activity.1.0.0.schema.json`
- 新建 `docs/contracts/history/event-envelope.1.0.0.schema.json`
- 新建 `docs/contracts/history/provider-inventory.1.0.0.schema.json`
- `devices.yaml`（只改根 `schema_version`）
- `src/contracts.ts`（双版本加载 + `normalizeActivity11` +
  `validateActivityAgainstInventory` + 本阶段语义校验）
- `tests/contracts.test.ts`
- 新建 `tests/fixtures/contracts/1.0.0/` 与 `tests/fixtures/contracts/1.1.0/`

**禁止**：`src/types.ts` / store / gateway / routing / adapters / web / firmware /
glossary / README 行为段；inventory 业务字段；打开 Ajv `useDefaults`；把
动态 Provider id 写进 schema `enum`；硬编码 `unknown` 当 source 反例；
commit/push；在本阶段之后另拍 1.0 snapshot。

**先做**：再次 `verifyOneOhRollbackBundle`（S0 产物）。然后把当前三份 schema
**字节级**复制进 `docs/contracts/history/`，`shasum -a 256` 与复制源一致（也
必须等于 S0 bundle 内对应文件）。历史文件 `$id` / const 保持 `1.0.0`。
`docs/contracts/history/` 是双版本校验用的历史副本，**不是** 1.0 回滚集。
然后才改 canonical 文件。

**Activity 1.1.0 canonical 必须**

- `$id` = `urn:octoooo:schema:activity:1.1.0`；`schema_version` const `"1.1.0"`。
- 仍 `additionalProperties: false`。
- `status` enum = `unread | read | dismissed`（删除 `acknowledged`）。
- `allOf` 的 unread 分支不再包含 acknowledged。
- required 增加：`source`、`urgency`、`sensitivity`、`presentation_request`、`actions`。
- `source`：`{id: provider_id, kind: const "source"}`，`additionalProperties: false`。
- `urgency`：`low | normal | high | critical`。
- `sensitivity`：`low | high`。
- `presentation_request`：`silent | summary | full`。
- `actions`：0–3；item =
  `{id: pattern ^[a-z0-9-]{1,32}$, label: 1–40, kind: const "choice"}`，
  `additionalProperties: false`。JSON Schema 可加 `uniqueItems` 作 defense-in-depth，
  **不得**当作 `id` 唯一性唯一门禁。
- delivery.status enum 增加 `read`、`dismissed`。
- delivery `acknowledged_at`：
  - `acknowledged` → 必为 date-time；
  - `read` / `dismissed` → date-time **或** null；
  - `unknown | pending | delivered | failed` → 必为 null。
  删除 1.0「else 一律 null」那条，否则曾经 ack 再 read/dismissed 无法表达。

**event-envelope 1.1.0 canonical 必须**

- `$id` = `urn:octoooo:schema:event-envelope:1.1.0`；const `"1.1.0"`。
- type 枚举：删除 `activity.acknowledged`；新增 `decision.drafted`。
- 删除 `type_activity_acknowledged` / `event_activity_acknowledged` /
  `activity_acknowledged_data` 及对应 allOf 分支。
- `activity.created` / `activity.updated` inline data `$ref` =
  `urn:octoooo:schema:activity:1.1.0`。
- `activity_delivery_data.status` 与 Activity delivery 同期增加 `read`/`dismissed`。
- `routing_data` required =
  `activity_id, channels, targets, presentation_by_target, action_policy_by_target, reasons`。
  - `channels`：`provider_id` 数组，`uniqueItems`。
  - `targets`：字符串数组，pattern
    `^(device|channel):[a-z0-9][a-z0-9-]{1,62}$`，`uniqueItems`。
  - `presentation_by_target`：object，`additionalProperties` ∈ `silent|summary|full`。
  - `action_policy_by_target`：object，`additionalProperties` ∈ `draft_only|none`。
  键集等于 `targets` 由 semantic validator 强制。
- `decision.drafted` then：`source.kind ∈ {surface, gateway}`；
  `source_trust=untrusted`；`action_risk ∈ {L0,L1}`；`side_effect_allowed=false`；
  payload 至少
  `activity_id, action_id, request_id, nonce, expires_at, group_id, side_effect_allowed`
  且 `side_effect_allowed` const false。本轮无生产者。
- Surface 入站 type allowlist（schema then，L118–125 同类）**不**加入
  `activity.acknowledged`；`decision.drafted` 可列入 surface/gateway 合法 type，
  但网关 WS 入站本轮仍不接受该 type 作为客户端消息。

**provider-inventory 1.1.0 canonical 必须**

- `$id` = `urn:octoooo:schema:provider-inventory:1.1.0`；const `"1.1.0"`。
- 其它字段、闭集、`additionalProperties: false` 与 1.0 **逐字段相同**。
- `devices.yaml` 只把第 1 行改为 `schema_version: 1.1.0`；providers 列表零业务 diff。

**`src/contracts.ts` 必须**

- 同时 `addSchema` 历史 1.0.0 与 canonical 1.1.0（Activity 必须在 envelope 之前，
  因为 `$ref` `$id`）。
- `validateContract(name, value)` 按实例 `schema_version` 选择校验器；缺省/未知版本
  → `valid: false`。
- 导出 `validateContractAtVersion(name, "1.0.0"|"1.1.0", value)` 供半升版反例。
- `semanticErrors("activity")` 对 `actions` 调已有 `duplicateKeyErrors(..., "id", "/actions")`。
- `semanticErrors("event-envelope")`：当 `type=="routing.decided"` 且 1.1 形状时，
  `presentation_by_target` / `action_policy_by_target` 的键集必须等于 `targets` 集合。
- 保留既有 providers id / deliveries surface_id / subject 对齐语义。
- 现行 Ajv 构造为 `new Ajv2020({ allErrors: true, strict: true })`
  （`src/contracts.ts` L32）。**禁止**设置 `useDefaults: true`，**禁止**声称
  当前 Ajv 会自动填 Activity 1.1 缺省。缺省只允许下面的函数写入。
- 导出 `normalizeActivity11(value: unknown): unknown`（本文件）。对缺失的
  可缺省字段写入**精确**值：`urgency="normal"`、`sensitivity="high"`、
  `presentation_request="full"`、`actions=[]`。不发明 `source`，不写
  `source.id="unknown"`，不覆盖调用方已给出的非空字段，不把 `schema_version`
  从 1.0.0 偷偷改成 1.1.0（1.1 路径由调用方先钉 `schema_version="1.1.0"`）。
- 任何 1.1 Activity 成功校验路径必须 **先** `normalizeActivity11` **再**
  schema validation（`validateContract` 或
  `validateContractAtVersion(..., "1.1.0", ...)`）。禁止「新字段 required
  但无 normalizer」的成功路径：未 normalize 且缺那四个字段的实例必须 1.1
  schema 红。
- 导出 `validateActivityAgainstInventory(activity: unknown, inventory: unknown): ContractValidationResult`
  （本文件）。输入是 Activity **与** 测试/调用方提供的具体 inventory
  snapshot，不得在函数内写死 Provider id 表。内部顺序：
  `normalizeActivity11(activity)` → Activity 1.1 schema validation →
  `source.id` 必须等于该 snapshot 中 `allowlisted===true` 的某个
  `providers[].id`。不在 allowlist → `valid: false`（semantic keyword
  `sourceNotAllowlisted`）。**禁止**把动态 Provider id 写进 schema `enum`。
  **禁止**用硬编码字符串 `unknown` 当反例 id。
- 双版本 loader 供 S2 `prepare` 按信封显式版本选用。1.1 event-envelope
  canonical **会拒绝**旧三字段 `routing.decided`（缺 `channels` 等），这是
  schema 正确行为，不是把 S2 producer 切到 1.1 的理由。S1 fixture
  `event-routing-decided-1.1.0` 只证明 1.1 形状合法；S5 之前不得有
  producer 写该形状。1.0 历史 schema 必须仍接受
  `required: [activity_id, targets, reasons]` 且 `targets` 为
  `provider_id`（当前 L685–700）。本阶段禁止给 loader 设全局默认版本。

**验收（可判定）**

- 历史三文件 sha256 = 开工时 canonical 的开工快照。
- 1.1 canonical `$id`/const 均为 1.1.0；1.0 历史仍为 1.0.0。
- `pnpm test:contracts` 覆盖下方 S1 fixture 表，以及 defaults oracle 与
  inventory oracle；反例必须 `valid: false`。
- 用 `validateContractAtVersion("provider-inventory","1.1.0", 1.0 yaml)` 与
  `...("1.0.0", 1.1 yaml)` 均失败；两边都 1.1.0 成功。
- canonical 三份 schema 的 `$id` 与顶层 `schema_version` const、以及
  `devices.yaml` 根 `schema_version` 均为 `1.1.0`。`payload_version` 仍为
  `"1.0.0"`（信封包装未变），不要用全文件 `rg 1.0.0` 当半升版门禁。

**S1 Golden fixtures（文件落点）**

| ID | 路径 | 期望 |
|---|---|---|
| `activity-1.0.0-unread` | `tests/fixtures/contracts/1.0.0/activity-unread.json` | 1.0 绿；1.1 因 schema_version 红 |
| `activity-1.1.0-defaults` | `tests/fixtures/contracts/1.1.0/activity-defaults.json` | 见下方 defaults oracle |
| `activity-1.1.0-summary-high-sens-actions` | `tests/fixtures/contracts/1.1.0/activity-summary-high-sens-actions.json` | 1.1 绿 |
| `activity-1.1.0-status-acknowledged` | `tests/fixtures/contracts/1.1.0/activity-status-acknowledged.json` | 1.1 红（D2=A） |
| `activity-1.1.0-source-allowlisted` | 测试内动态 snapshot（正例） | 见下方 inventory oracle |
| `activity-1.1.0-source-not-allowlisted` | 测试内动态 snapshot（反例） | 见下方 inventory oracle |
| `activity-1.1.0-duplicate-action-ids` | `tests/fixtures/contracts/1.1.0/activity-duplicate-action-ids.json` | JSON Schema 可能绿；semantic `uniqueBy` 必须红 |
| `activity-1.0.0-extra-key` | 1.0 实例多一个键 | 1.0 红 |
| `activity-1.1.0-on-1.0-validator` | 带新字段的 JSON 用 1.0 校验器 | 红 |
| `delivery-1.1.0-read-keeps-acknowledged_at` | 1.1 Activity，某 delivery `status=read` 且 `acknowledged_at` 为 date-time | 绿 |
| `delivery-1.1.0-read-without-ack` | `status=read` 且 `acknowledged_at=null` | 绿 |
| `delivery-1.1.0-dismissed-keeps-acknowledged_at` | **C2-P2-1 正例**：`status=dismissed` 且 `acknowledged_at` 为 date-time | 1.1 绿 |
| `delivery-1.1.0-delivered-with-acknowledged_at` | `status=delivered` 且非 null 时间戳 | 1.1 红 |
| `delivery-1.0.0-read-with-acknowledged_at` | 1.0 校验器 | 红（1.0 无 delivery.read） |
| `event-routing-decided-1.1.0` | 含 channels、endpoint_id targets、键集相等的两张表 | 1.1 绿 |
| `event-routing-decided-1.1.0-keyset-mismatch` | by_target 键 ≠ targets | semantic 红 |
| `event-decision-drafted-1.1.0` | `side_effect_allowed=false` | 1.1 绿 |
| `event-decision-drafted-1.1.0-side-effect-true` | true | 红 |
| `event-activity-acknowledged-1.1.0` | 任意形状标 1.1 | 红（类型已删） |
| `actions-kind-tool` / `http-exec` | `kind` 非法 | 红 |
| `inventory-1.1.0-devices-yaml` | 根目录实例 | 1.1 绿 |
| `inventory-schema-1.1-instance-1.0` | 半升版 | 红 |
| `inventory-schema-1.0-instance-1.1` | 半升版 | 红 |
| 未知 `schema_version` | `2.0.0` | 红 |
| `weak-channel-action-policy-execute` | routing 输出含 `execute` | 红（枚举外） |

**defaults oracle（`activity-1.1.0-defaults`，必须可执行）**

`tests/contracts.test.ts` 必须按这次序跑，禁止只 `validateContract` 绿：

1. fixture 含 1.0 旧 required + `schema_version="1.1.0"` + 合法 `source`
   `{id, kind:"source"}`，**省略** `urgency` / `sensitivity` /
   `presentation_request` / `actions`。
2. `validateContractAtVersion("activity", "1.1.0", input)` 必须红（required
   缺字段；证明无 normalizer 不能过）。
3. `const normalized = normalizeActivity11(input)`。
4. 精确断言：`normalized.urgency === "normal"`、
   `normalized.sensitivity === "high"`、
   `normalized.presentation_request === "full"`、
   `Array.isArray(normalized.actions) && normalized.actions.length === 0`。
5. `validateContractAtVersion("activity", "1.1.0", normalized)` 绿。

**inventory oracle（动态 fixture，必须可执行）**

`tests/contracts.test.ts` 在测试内构造 inventory snapshot（不要读死
schema enum，不要用字符串 `unknown`）：

1. snapshot A：`schema_version` 与本阶段 inventory canonical 一致；至少一名
   `allowlisted: true` 的 provider（id 取自该 snapshot，例如测试内的
   `webhook` 或专测 id）。
2. 正例：Activity 经 `normalizeActivity11` 后 `source.id` 等于该 allowlisted
   id → `validateActivityAgainstInventory(activity, snapshotA).valid === true`。
3. 反例：同一份 schema 合法的 Activity，`source.id` 在测试运行时生成
   （匹配 `^[a-z0-9][a-z0-9-]{1,62}$`，且 **不** 在 snapshot A 的
   allowlist）→ `validateContractAtVersion("activity","1.1.0", activity)`
   绿（语法合法），`validateActivityAgainstInventory(activity, snapshotA).valid === false`。

**C2-P2-1 破坏性反例（本阶段先立 schema 正例；状态迁移反例在 S2/sweep 完成）**
不得用 1.0 校验器去「证明」dismissed 时间戳被清空——1.0 delivery 没有 `dismissed`，
会先被枚举拦截。破坏性证明见 S2 的 `assertDeliveryAckTimestampInvariant`。

**C3-P2-1** 的 count 正反例是 SQLite 迁移，不属于本阶段 schema 文件；本阶段把
inventory-aware source allowlist 的正反 oracle 落地，不写 `unknown`。

**focused gate（本地必须覆盖）**

```sh
env CI=true pnpm --config.verify-deps-before-run=false test:contracts
env CI=true pnpm --config.verify-deps-before-run=false typecheck
```

**回滚点（stage-local abort）**：回退 **全部 S1 diff**（必须含
canonical/history/fixtures、`src/contracts.ts`、`tests/contracts.test.ts`），
再从 S0 bundle 恢复 canonical 三 schema 与根 `devices.yaml`；回到纯 1.0
baseline。不得只恢复 live 资产而保留 S1 loader/history/test diff。本阶段
尚未 ALTER 运行时 DB；sqlite/jsonl 若未被本阶段改写则不必从 bundle 恢复。
禁止另做一份 S1 备份当作 1.0 回滚。**full 1.0 rollback** 见 §0B，不得与
本阶段 abort 混用。

**下一阶段进入条件**：上述 focused 退出码 0；defaults / inventory 两组
oracle 有测试名；半升版反例确实红；D2=A 的 acknowledged Activity 1.1 实例红；
S0 bundle 自身仍 `verifyOneOhRollbackBundle` 绿（完整 1.0.0）；live 三 schema
与根 `devices.yaml` 已是原子 1.1.0。**不得**要求 live canonical 的 sha256
仍等于 S0 的 1.0 bundle。

---

### S2 · types + store + producer（stage=`types-store-migration`）

本阶段是 **Activity 1.1 TypeScript 类型与正式 producer 的唯一原子切换**，
同时落地 §0D 的 per-event 校验与强制 1.0 outbound projection。类型、
`create()` 构造（含 `CreateActivityInput` 可选闭集事属性）、`hydrateActivity`
输出、同事务双写、旧库历史 delivery 终态 backfill、事件收窄（删除
`activity.acknowledged` 的 types 与生产路径）、Gateway 对
`ActivityService` 的最小 inventory 接线、`EventJournal.prepare` 按信封
显式版本选校验器、以及外部出站强制 1.0 投影，必须在本阶段一起完成。
禁止把类型留在本阶段、把 producer 留到 S3、把 Gateway inventory 接线或
1.0 投影留到 S4。禁止把 caller 已提供的事属性静默换成 defaults。禁止把
`CreateActivityInput` 闭集字段推到 S3/S5（HTTP 入站 grammar 仍 S4）。
禁止「先让类型编译通过」。禁止 `prepare` 全局默认 1.1。

**进入条件**：S1 focused 退出码 0；S0 bundle 自身仍 `verifyOneOhRollbackBundle`
绿（完整 1.0.0）；尚未迁移的 live SQLite/JSONL 仍与 S0 数据快照一致；live
三 schema + yaml 已是 S1 已验收的原子 1.1.0 组合且半升版门禁绿。**不得**
要求 live 三 schema / `devices.yaml` 的 sha256 等于 S0 的 1.0 bundle。

**允许改动**

- `src/types.ts`、`src/store.ts`（含历史 delivery 终态 backfill）、`src/providers.ts`
- `src/events.ts`（`NewEvent.schemaVersion` 必填；`prepare`/`append` 按
  信封显式版本选 1.0/1.1 校验器；`appendEvent` 写 `subject_kind`/
  `subject_id`；jsonl 仍在 COMMIT 后）
- `src/activity-service.ts`（正式 producer：`create()` 及它所需的最小构造，
  含注入 inventory snapshot / `ProviderRegistry`，以及 `CreateActivityInput`
  可选闭集 `urgency` / `sensitivity` / `presentationRequest` / `actions`；
  其余现有 `append` 仅补显式 `schemaVersion:"1.0.0"`，不改 payload）
- `src/contracts.ts`（仅追加 §0D 的 Activity/Event 1.0 下投影函数，供
  gateway 调用；不得改 S1 loader/oracle 语义）
- `src/gateway.ts`（constructor / `ActivityService` 对当前
  `ProviderRegistry` 的最小依赖注入接线；强制 1.0 outbound projection
  接线；现有 `journal.append`/`prepare` 补显式 `schemaVersion:"1.0.0"`）
- `src/routing.ts`（**仅**给 `decide` / `setContext` 的现有
  `journal.append` 补 `schemaVersion:"1.0.0"`）
- `tests/core.test.ts`（含非默认事属性保留、历史 delivery 终态 backfill
  正反例）、`tests/gateway.test.ts`（强制 1.0 出站与
  `routing.decided` envelope 1.0 正例；**不得**在本阶段写 1.1 POST
  allowlist / 事属性 HTTP 透传）
- 新建 `tests/fixtures/migrations/`
- 完成类型过渡所必需的最小测试字面量（只补 1.1 必填字段，或把
  `ActivityService.create` 的 `sourceId` 改成测试 inventory 的 allowlisted
  Provider，推荐 `webhook`；构造 `ActivityService` 的测试 call-site 传入
  注入的 registry / snapshot，不得靠生产 fallback）：`tests/adapters.test.ts`、
  `tests/private-fs.test.ts`、`tests/browser.test.ts`、`tests/routing.test.ts`
  （仅 `schemaVersion` 字面）、以及其它 `: Activity` /
  `create({sourceId: "test-source"})` 导致全仓 typecheck 或本阶段 focused
  失败的测试。禁止借机改 adapter / routing 编址或 gateway 协商。
- S1 已改文件的类型对齐

**禁止**：gateway REST/WS 版本选择、headers、升版 hello、pair/auth
grammar；把强制 1.0 投影做成「可选 1.1」；改 `routeActivity` /
`RoutingDecision` / `decide()` payload 键集；web/firmware 产品行为、
glossary；改 `src/backup.ts` 的 1.0 rollback 语义或另拍 1.0 snapshot；
把 `create()`、inventory 接线或 1.0 投影推到 S3/S4；把
`CreateActivityInput` 事属性映射推到 S3/S5，或把 HTTP grammar 抢到本阶段；
在历史 delivery backfill 中生成事件、清空 `acknowledged_at`、或把
`failed` 改成 `read`/`dismissed`；引入全局 registry；
让测试专用 fallback 成为生产路径；`prepare` 缺省 1.1；commit/push。

**`src/types.ts` 闭集（钉死）**

```text
activityStatuses = unread | read | dismissed          // 删除 acknowledged
deliveryStatuses = unknown | pending | delivered | acknowledged | failed | read | dismissed
Activity.schema_version: "1.1.0"
Activity 增加：
  source: { id: string; kind: "source" }
  urgency: "low" | "normal" | "high" | "critical"
  sensitivity: "low" | "high"
  presentation_request: "silent" | "summary" | "full"
  actions: Array<{ id: string; label: string; kind: "choice" }>
eventTypes：删除 activity.acknowledged；增加 decision.drafted
EventEnvelope.schema_version: "1.0.0" | "1.1.0"   // 禁止收成只 1.1.0
NewEvent.schemaVersion: "1.0.0" | "1.1.0"         // 必填，prepare 禁止缺省
payload_version 仍 "1.0.0"
ProviderInventory.schema_version: "1.1.0"         // src/providers.ts 当前 L35
Device 增加：form_factor, occasion, mobility, presentation_cap, auth_class,
  profile_source, protocol_version, capabilities
PairingChallenge 增加：requested_protocol_version, requested_capabilities,
  requested_profile（规范化 JSON 字符串或 null）
endpoint_id = `device:${device_id}` | `channel:${channel_id}`
form_factor = computer | mobile | tablet | wearable | ambient | iot
occasion = work | life | mixed
mobility = mobile | fixed
presentation_cap = silent | summary | full
auth_class = weak | strong
protocol 闭集 = 1.0.0 | 1.1.0
capabilities 闭集 = device_profile | presentation_tiers
```

**SQLite（沿用 `Store.migrate` + `database.transaction` / `BEGIN IMMEDIATE`）**

新鲜库：`CREATE TABLE IF NOT EXISTS` 直接用 1.1 列与 CHECK。旧库：表已存在则
IF NOT EXISTS 跳过，再走迁移。哨兵 = `PRAGMA table_info(activities)` 是否已有
`source_id`（与现有 `ensureCanonicalDevicesTarget` 同构，见 `tests/core.test.ts`
L324–390）。

旧库迁移顺序（可判定；任一步失败抛错，外层事务 ROLLBACK，不启动网关）：

1. **只读预扫描，零 ALTER**（C3-P2-1 / docs/19 §4.1.1）
   对 `activities` 每一行用
   `json_extract(envelope_json,'$.subject.id')` 计数 `type='activity.created'`。
   不得依赖尚未 ADD 的 `subject_id`。
   - `count==0` → `missing_created_event`
   - `count>1`（含全部/部分相同 `source.id`、或缺 id）→ `duplicate_created_event`
   - `count==1` 再查：缺 `source.id` / 不在
     `ProviderRegistry.fromFile(devices.yaml)` allowlist /
     `kind ≠ source` → 对应 reason。
   失败：stdout/日志写
   `{activity_id, reason, created_event_count, source_ids[]}`，throw，**此时
   `PRAGMA table_info` 仍无 `source_id`**。
   另扫 `activities.status='acknowledged'`：非 0 → 停（脏数据；今日生产路径不写该值，
   选 **停止报错** 而非改写成 unread）。
2. 全部通过后才 ALTER/rebuild：
   - `events` ADD `subject_kind TEXT`、`subject_id TEXT`；UPDATE 自
     `json_extract`；仍有 NULL → 失败。然后
     `CREATE INDEX events_type_subject ON events(type, subject_id)`。
   - `activities` ADD
     `urgency TEXT NOT NULL DEFAULT 'normal'`、
     `sensitivity TEXT NOT NULL DEFAULT 'high'`、
     `presentation_request TEXT NOT NULL DEFAULT 'full'`、
     `actions_json TEXT NOT NULL DEFAULT '[]'`、
     `source_id TEXT`（DDL DEFAULT 只为形状；回填值必须来自该唯一 created 事件，
     禁止填 webhook/unknown）。回填后 rebuild 表：CHECK status 仅三值、
     `source_id TEXT NOT NULL`、各枚举 CHECK。
     `CREATE INDEX activities_source_id ON activities(source_id)`。
   - `deliveries` rebuild：CHECK 含 `read`/`dismissed`。全部 ALTER 完成后、
     本事务 COMMIT 前再做 **历史 delivery 终态 backfill**（下一步 2b）。
   - `devices` ADD（均有 DEFAULT，对齐 docs/19 §2.2 / §6.2.2）：
     `protocol_version TEXT NOT NULL DEFAULT '1.0.0'`、
     `capabilities TEXT NOT NULL DEFAULT '[]'`、
     `form_factor TEXT NOT NULL DEFAULT 'computer'`、
     `occasion TEXT NOT NULL DEFAULT 'mixed'`、
     `mobility TEXT NOT NULL DEFAULT 'fixed'`、
     `presentation_cap TEXT NOT NULL DEFAULT 'full'`、
     `auth_class TEXT NOT NULL DEFAULT 'weak'`、
     `profile_source TEXT NOT NULL DEFAULT '{"form_factor":"default","occasion":"default","mobility":"default","presentation_cap":"default","auth_class":"default"}'`。
     五列加闭集 CHECK（不能 ADD CHECK 则走现有 devices_new rebuild）。
   - `pairings` ADD
     `requested_protocol_version TEXT NULL`、
     `requested_capabilities TEXT NULL`、
     `requested_profile TEXT NULL`。旧行 NULL=未声明，不回填。
2b. **历史 delivery 终态 backfill（B5）**。当前 1.0 允许 Activity 已 `read`
    而相关 delivery 仍 `acknowledged`（`tests/core.test.ts` L84–105）。
    本步在所有 DDL / 源预扫描通过后、事务 COMMIT 前执行，必须与 delivery
    CHECK rebuild、Activity migration **同一** `database.transaction` /
    `BEGIN IMMEDIATE`；任一步失败整体 ROLLBACK。不得生成事件，不得改
    journal。按 Activity 权威终态回填：
    - `Activity.status=read`：其所有非 `failed` delivery → `read`
    - `Activity.status=dismissed`：其所有非 `failed` delivery → `dismissed`
    - `failed` 保持 `failed`（不改 status，不改时间戳）
    - `unread` Activity 的 delivery 本步不改
    - 已有非 null `acknowledged_at` **必须原样保留**；null 仍为 null；
      禁止 `SET acknowledged_at=NULL` 或用 `updated_at` 填新时间
    - 幂等：对已是目标终态的行再跑一次，status 与 `acknowledged_at` 均不变
3. `hydrateActivity` 输出 `schema_version:"1.1.0"` 与 `source:{id:source_id,kind:"source"}`。
4. `createPairing` / `approvePairing` 的同一 `database.transaction` 写入新列
   （批准复制与 owner override 优先级按 docs/19 §6.2.2.1；本阶段把列和 SQL 备好，
   HTTP/WS 入站闸在 S4 接上）。
5. `upsertDelivery`：保留现有 CASE「非 ack 不覆盖 `acknowledged_at`」（store.ts
   L761–764）。增加吸收终态：当前 status 已是 `read`/`dismissed` 且新 status 为
   `acknowledged` → **不改行**。提供
   `assertDeliveryAckTimestampInvariant(activityId)`：曾非 null 的
   `acknowledged_at` 不得变 null。

**正式 producer（本阶段必须完成；S3 不得再改这些字面）**

`src/activity-service.ts` `create()`（当前 L37–73）与 `store.hydrateActivity`
（当前 L849–859）是 Activity 1.1 的正式 producer，必须与 `types.ts` 的
Activity 1.1 字面同一阶段切换：

1. `create()` 钉 `schema_version="1.1.0"`，写入
   `source: {id: input.sourceId, kind:"source"}`，再调用
   `normalizeActivity11`，再调用
   `validateActivityAgainstInventory(activity, inventorySnapshot)`。
   snapshot 必须来自构造时注入的当前 `ProviderRegistry`（或其明确的
   snapshot getter）的 `inventory`。生产路径钉死：Gateway 已持有
   `this.providers`（`src/gateway.ts` 当前 L123 / L151，
   `ProviderRegistry.fromFile(config.providerInventoryPath)`）；构造
   `ActivityService` 时传入该同一实例或对该实例的 snapshot getter。
   `create()` 必须使用这同一实例的当前 allowlisted inventory。
   **不得**在 `ActivityService` / `create()` 内隐式
   `ProviderRegistry.fromFile` 重载 `devices.yaml`；**不得**引入全局
   registry；**不得**写 `registry ?? fromFile(...)` 之类测试专用 fallback
   作为生产路径。测试可显式注入 registry / snapshot，但缺参必须无法通过
   typecheck，不得静默用 `unknown`。
2. **`CreateActivityInput` 非默认事属性（B7，本阶段钉 producer；HTTP 仍 S4）**。
   在现有 `owner?` / `correlationId?` / `title` / `body` / `sourceId` 之外，
   增加可选且闭集类型的：
   - `urgency?: "low" | "normal" | "high" | "critical"`
   - `sensitivity?: "low" | "high"`
   - `presentationRequest?: "silent" | "summary" | "full"`
   - `actions?: Array<{ id: string; label: string; kind: "choice" }>`
   `create()` 必须把调用方**已提供**的值原样经 `normalizeActivity11` /
   `validateActivityAgainstInventory` 后持久化；**只对缺失字段**使用
   `urgency=normal`、`sensitivity=high`、`presentation_request=full`、
   `actions=[]`。不得接受后静默替换为 defaults。`normalizeActivity11`
   已规定不覆盖调用方已给出的非空字段（S1）；本阶段 `create()` 不得另写
   一套「一律填缺省」路径。`actions` 仍过 id 唯一（`semanticErrors` /
   `duplicateKeyErrors`）与 inventory-aware 校验。`sourceId` 必须是该
   snapshot 的 allowlisted Provider（测试改用 `webhook` 或带测试 inventory
   的 registry；禁止再写 `test-source` 当正式来源）。
   `tests/core.test.ts` 必须同时覆盖：
   - **非默认正例**：直接 `create({ urgency:"critical", sensitivity:"low",
     presentationRequest:"summary", actions:[{id:"a1",label:"确认",kind:"choice"}]
     })`（再加 title/body/allowlisted sourceId）。断言 SQLite Activity 行、
     `activity.created` inline `payload.data`、随后 `hydrateActivity` /
     `getActivity` 的四字段**精确等于**调用值，不得只检查「字段存在」。
   - **缺字段才 defaults**：省略这四键时才断言 `normal/high/full/[]`。
   - **actions 反例**：重复 `id` 不得落库。
   S2 强制 1.0 出站仍须剥除这四字段（即使库内是非默认值）；不得把非默认
   值泄漏到 1.0 JSON。`POST /v1/events` 的 1.1 allowlist 与逐字段透传留 S4。
3. Activity 行与 `activity.created` 的 `store.appendEvent` 在**同一个**
   `database.transaction` / `BEGIN IMMEDIATE`。jsonl 在 COMMIT 之后写
   （沿用 `EventJournal.reconcileJsonl`，`src/events.ts` L117–119）。HTTP/
   返回成功只在 sqlite commit 后。幂等：同一 create 不得留下「有行无事件」。
4. `EventJournal.prepare`（当前 L74）按每个信封显式 `schemaVersion` 选择
   1.0/1.1 校验器，调用
   `validateContractAtVersion("event-envelope", schemaVersion, envelope)`。
   缺失/未知 fail-closed。**禁止**写死 `schema_version: "1.1.0"` 或
   「新事件默认 1.1」。`create()` 对 `activity.created` 显式传
   `schemaVersion:"1.1.0"`，inline data 必须是 1.1 Activity。其余本阶段
   未改造的 `append`/`prepare` 调用方（含 `routing.decided`、
   `markRead`/`dismiss`/`recordDelivery`/`acknowledgeDelivery`/
   `recordReply`、gateway pairing/device、`setContext`）显式传
   `"1.0.0"`，并用 1.0 校验器。`routing.decided` 旧三字段必须 1.0
   校验成功，不得交给 1.1 schema。
5. 事件收窄：`eventTypes` 删除 `activity.acknowledged`；生产路径不得
   `journal.append({type:"activity.acknowledged"`。删除任何 Activity
   acknowledged CAS / 该 type 的 prepare 分支。
6. 不变量测试（`tests/core.test.ts`）：create 后
   `activity.source.id === createdEvent.source.id`，且该 activity 的 created
   事件 `count==1`、信封 `schema_version==="1.1.0"`；模拟 `appendEvent`
   失败必须看不到 Activity 行。`RoutingService.decide` 产出的信封
   `schema_version==="1.0.0"`，且
   `validateContractAtVersion("event-envelope","1.0.0", event)` 绿、
   `"1.1.0"` 红。

**强制 1.0 outbound projection（本阶段必须接线；S4 才做 negotiation）**

S2 存储已是 Activity 1.1 后，Gateway 对所有外部出站仍强制合法 1.0。
投影规则见 §0D。接线点（今日坐标）：

- `POST /v1/events` 201 body（`src/gateway.ts` L422）的 `activity` /
  `event` / `routing`
- `GET /v1/activities` list 与 `scope=history`（L668 / L679）
- `POST .../read` 与 `POST .../dismiss` 响应（L700 / L719）
- `broadcastActivity` WS `activity.created`（L1122）与
  `broadcastForActivity`（L1188）
- hello 保持现行三键 1.0（L785–789）。不得声称该 hello 可发送 1.1 object。

禁止实现 `Octoooo-Protocol-Version`、Accept vnd、406/400 version 选择、
升版 hello、pair/auth 新键。1.0 投影函数可放 `src/contracts.ts` 或
`src/gateway.ts`；S4 选择 1.0 时必须调用**同一**函数。

**1.0 rollback（沿用 S0 bundle 作 oracle；两种语义见 §0B）**

ALTER 真实库前再次 `verifyOneOhRollbackBundle(s0BundlePath)`：只证明
**bundle 自身**仍是完整 1.0.0。同期 live 校验分开：尚未迁移的 live
SQLite/JSONL 仍与 S0 数据快照一致；live 三 schema + yaml 必须是 S1 已验收
的原子 1.1.0 组合并通过半升版门禁。**不得**要求 live 三 schema /
`devices.yaml` 的 sha256 等于 S0 的 1.0 bundle。漂移则停，**不得**再跑
一次 `pnpm backup` 当作 1.0 快照。本阶段不修改 `src/backup.ts` 的
rollback 语义。不要发明 `pnpm backup restore`，不要第二套快照。
stage-local abort 与 full 1.0 rollback 的步骤见本阶段「回滚点」与 §0B，
禁止把两者混写成「从 bundle 恢复四类资产且代码只回退 S2」。

**C3-P2-1 迁移 fixtures（必须证明失败在任何 DDL 前）**

| ID | 路径 | 期望 |
|---|---|---|
| `s1-count-eq-1` | `tests/fixtures/migrations/s1-count-eq-1.sql`（或测试内建库） | 迁移后 `source_id` 等于那条 created 的 `source.id`；有 `source_id` 列 |
| `s1-count-eq-0` | 同目录 | throw `missing_created_event`；事后 `PRAGMA table_info(activities)` 无 `source_id` |
| `s1-count-gt-1-same-source` | 两条 created、同一 source.id | throw `duplicate_created_event`；无新列 |
| `s1-count-gt-1-diff-source` | 两条 created、不同 source.id | 同上；无新列 |

禁止从多条里任选。空 activities 表（新鲜库）视为通过。

**C2-P2-1 破坏性反例（S2 落地，S6 sweep 复核）**

1. 插入 delivery `acknowledged` + 非 null `acknowledged_at=T`。
2. `upsertDelivery(..., "dismissed")` → status=`dismissed` 且 `acknowledged_at=T`。
3. 破坏性：对该行 `UPDATE deliveries SET acknowledged_at=NULL` 后调用
   `assertDeliveryAckTimestampInvariant` 必须失败。失败原因是时间戳不变量，
   **不得**先走 1.0 校验器（1.0 会因 status 枚举提前红）。

**历史 delivery 终态 backfill fixtures（B5；`tests/fixtures/migrations/` 或
`tests/core.test.ts` 内建 1.0 旧库后跑 `migrate()`）**

必须可执行；与 C3 相同：失败则事务回滚，不得留下半升版列/行。事件表
`count(*)` 与 jsonl 行数在 backfill 前后必须相等。

| ID | 旧库初态 | 期望 |
|---|---|---|
| `s2-hist-read-ack-keeps-ts` | Activity `read`；delivery `acknowledged` 且 `acknowledged_at=T` | 迁移后该 delivery `status=read` 且 `acknowledged_at=T`；无新事件 |
| `s2-hist-dismissed-pending-null` | Activity `dismissed`；delivery `pending` 且 `acknowledged_at=null` | 迁移后 `status=dismissed` 且 `acknowledged_at=null`；无新事件 |
| `s2-hist-terminal-failed-stays` | Activity `read` 或 `dismissed`；delivery `failed` | 迁移后仍 `failed`；时间戳不变；无新事件 |
| `s2-hist-migrate-twice-idempotent` | 上列任一行再跑一次 migrate | status / `acknowledged_at` / 事件数与第一次后逐字段相同 |

破坏性反例（必须证明遗漏 backfill 或清空时间戳会失败；失败原因不得先被
1.0 枚举拦截）：

1. 人为跳过 2b、使 Activity `read` + delivery 仍 `acknowledged` 残留 →
   `assertHistoricalDeliveryTerminalInvariant`（或等价断言）必须失败。
2. backfill 把曾非 null 的 `acknowledged_at` 写成 NULL →
   `assertDeliveryAckTimestampInvariant` 必须失败。

**验收**

- 类型闭集与 schema 1.1 一致；`rg activity.acknowledged src/types.ts` 无匹配。
  `EventEnvelope.schema_version` 与 `NewEvent.schemaVersion` 为
  `"1.0.0" | "1.1.0"`。
- `create()` 产出的 Activity 能通过 `validateActivityAgainstInventory`；
  缺字段时四字段为精确默认值；调用方已给非默认值时 Activity 行 /
  `activity.created` inline data / hydrate 结果精确保留；双写同事务测试绿；
  created 信封显式 1.1。
- 旧库 count 反例在 DDL 前失败（PRAGMA 证据）。
- 新鲜库直接 1.1 形状，无需回填。
- `acknowledged_at` 保留 CASE + invariant 测试绿。
- B5 四条历史 delivery backfill 正例与两条破坏性反例有测试名；事件数不增。
- S0 bundle 自身仍能 `verifyOneOhRollbackBundle`（完整 1.0.0）；本阶段未另造
  1.0 snapshot。不得要求已迁移 DB 或 live 1.1 schema/yaml 与 S0 bundle 相等。
- Gateway 构造 `ActivityService` 时传入当前 `ProviderRegistry` 或明确
  snapshot getter；生产 `create()` 使用该同一实例的当前 allowlisted
  inventory。`rg` 证明生产路径无隐式 `fromFile`、无全局 registry。
- `rg` 证明 `src/events.ts` 的 `prepare` 无全局 `"1.1.0"` default。
- `tests/gateway.test.ts` 证明：`POST /v1/events` 仍 201；同请求产生的
  `routing.decided` 以 envelope 1.0 校验成功、以 1.1 校验失败；POST
  响应、list/history、WS broadcast 的 Activity/Event **不含** 1.1 新字段
  （`source`/`urgency`/`sensitivity`/`presentation_request`/`actions`）且
  `schema_version` 为 `"1.0.0"`；hello 仍是三键 1.0。

**focused gate**

```sh
env CI=true pnpm --config.verify-deps-before-run=false typecheck
env CI=true pnpm --config.verify-deps-before-run=false test tests/core.test.ts tests/ops.test.ts tests/contracts.test.ts tests/gateway.test.ts tests/routing.test.ts
```

S2 改 `tests/gateway.test.ts` **只**加强制 1.0 出站与 `routing.decided`
envelope 1.0 正反例；`tests/routing.test.ts` 仅允许 `schemaVersion` 字面
与既有持久化断言，禁止改编址期望。禁止在本阶段写 headers、Accept、406、
升版 hello、pair/auth 版本选择断言，禁止写 1.1 POST 事属性 HTTP 透传
（那是 S4）。非默认 `CreateActivityInput` 与 B5 迁移 oracle 落
`tests/core.test.ts` / `tests/fixtures/migrations/`。

**回滚点（stage-local abort）**：数据库事务回滚（历史 delivery 终态
backfill 与 CHECK rebuild / Activity migration 在同一事务，失败即整体
ROLLBACK），或从 S0 bundle 恢复 SQLite/JSONL；回退 **全部 S2 diff**。
保留已验收 S1 的 1.1 canonical/history/dual-version loader/tests。此
checkpoint 仅供继续施工，service 保持停止；不得声称它是可发布 1.0 或
1.1 runtime。不得把 live schemas/yaml 恢复成 1.0。不以 DROP COLUMN
当主回滚。

**full 1.0 rollback**（放弃整个升版，见 §0B）：先回退 S1 起全部
产品/测试/文档 diff 到 pre-upgrade HEAD，再唯一从 S0 bundle 恢复
sqlite/jsonl/三 schema/yaml，并断言代码/loader/tests 与 live 全是 1.0
baseline。

**下一阶段进入条件**：focused 退出码 0；C3 四例与 C2 正/破坏性反例有测试名与
PRAGMA/SQL 证据；B5 历史 delivery backfill 正/破坏性反例绿；`create()` 1.1
producer、`CreateActivityInput` 可选闭集事属性与类型字面已同阶段落地
（非默认值精确保留，缺字段才 defaults）；Gateway inventory 接线与强制 1.0
投影已落地（含库内非默认值仍被 1.0 出站剥除）；`prepare` 按信封显式版本选
校验器；`routing.decided` 仍显式 1.0。REST/WS 版本选择、headers、pair/auth
grammar 与 `POST /v1/events` 1.1 allowlist 仍未改（留 S4）。

---

### S3 · domain service + events（stage=`domain-events`）

S2 已完成 Activity 1.1 类型、`create()` 正式 producer（含
`CreateActivityInput` 可选事属性）、同事务双写、历史 delivery 终态
backfill、事件收窄、per-event `prepare` 与强制 1.0 出站投影。本阶段
**不得** 再改 `Activity.schema_version` 字面、`create()` 的 1.1 构造 /
事属性映射、`normalizeActivity11` 调用顺序、`prepare` 的显式版本选择，
或把 producer 所有权抢回本阶段。本阶段实际改造的 domain producers 必须
与 envelope 1.1 **同阶段**切换。terminal late-ack 的 **domain 变更与必要
Gateway/result 适配必须同阶段**（B6）；版本协商仍在 S4。

**进入条件**：S2 focused 退出码 0；`create()` 已产出 1.1 Activity；S0
bundle 自身仍 `verifyOneOhRollbackBundle` 绿。不得要求已迁移 DB 或 live
1.1 schema/yaml 与 S0 的 1.0 bundle 相等。强制 1.0 出站仍在；negotiation
尚未落地。

**允许改动**

- `src/activity-service.ts` 的 `markRead` / `dismiss` / `acknowledgeDelivery`
  （payload 与 `schemaVersion:"1.1.0"` 一起改；`ActivityEventResult` 改为
  可判定 no-op）
- `src/store.ts` 的 `listEvents`（当前 L817）按行选版本重放
- `src/gateway.ts` **仅** callback result handling（今日 L463–477）：
  late/repeated ack no-op 适配。禁止碰 REST/WS 版本选择、headers、升版
  hello、pair/auth grammar、`POST /v1/events` allowlist
- 相关 `tests/core.test.ts` 断言
- `tests/gateway.test.ts` **仅** late/repeated ack 的真实 callback 路径
  与首次 ack 回归；禁止写 negotiation 用例

**禁止**：gateway REST/WS 版本选择、headers、升版 hello、pair/auth
grammar、1.1 POST 事属性 HTTP 透传（留 S4）；routing 编址、web/firmware；
回改 `Activity.schema_version` / `create()` 1.1 构造 / 事属性映射 /
normalizer 顺序 / Gateway inventory 接线 / 强制 1.0 投影 / `prepare` 全局
default；把 Activity 类型、正式 create producer 或 Gateway constructor
接线所有权移到本阶段；把 `routing.decided` 切到 1.1；commit/push。

**必须**

1. `markRead` / `dismiss`：Activity 状态更新、非 failed delivery fan-out 为
   `read`/`dismissed`、对应 `activity.read` / `activity.dismissed` 事件，同一事务。
   这些新写入信封显式 `schemaVersion:"1.1.0"`，并用 1.1 校验器。
2. **`ActivityEventResult` 可判定 no-op（B6）**。今日形状（`src/activity-service.ts`
   L21–24）是 `{ activity: Activity; event: EventEnvelope }`，Gateway
   无条件 `broadcastForActivity(..., event: result.event)` 且 HTTP 所有
   分支硬编码 `delivery_status: "acknowledged"`（`src/gateway.ts` L467–476）。
   本阶段必须改成可判定的 discriminated result，**或**令 `event` 在 no-op
   时为 `null`，并**同时**返回 Store 当前 delivery status。任选其一，focused
   测试必须按该形状断言；禁止第三种「永远有伪造 event」：
   - discriminated：
     `{ changed: true; activity: Activity; event: EventEnvelope; deliveryStatus: DeliveryStatus }`
     `{ changed: false; activity: Activity; event: null; deliveryStatus: DeliveryStatus }`
   - 或同一接口：`event: EventEnvelope | null` 且必有 `deliveryStatus`；
     不变量：changed ⇒ `event` 非 null；no-op ⇒ `event === null`
   `deliveryStatus` = Store 当前 `(activityId, surfaceId)` 的
   `deliveries.status`。无该 Activity 仍抛既有 `ClientError`，不发明假
   status。`acknowledgeDelivery` 是本阶段唯一允许返回 no-op 的方法；
   `markRead` / `dismiss` 成功路径仍必须 changed 且有合法 event。
   若 `create()` 共用该 result 类型，只把返回值标成 changed 且带 event，
   **不得**改 1.1 构造或事属性映射。
3. **`acknowledgeDelivery` 真正 no-op**
   - delivery 已是 `read` / `dismissed`：不写 delivery / Activity / event，
     返回当前状态；Gateway **不** broadcast，**不**解引用 null event；
     HTTP 200 的 `delivery_status` 必须是 `read` / `dismissed`，
     `activity_status` 返回当前权威值。终态与 `acknowledged_at` 不变。
   - delivery 已是 `acknowledged` 的重复回调：同样幂等，不产生第二事件 /
     不改时间戳；HTTP 200 `delivery_status` 为当前 `acknowledged`。
   - 若仍是 `delivered` / `pending` / `unknown`：标 `acknowledged`，事件
     仍为 `activity.delivered` + payload `status:"acknowledged"`（与今日
     journal 形态一致），信封显式 1.1，Gateway **broadcast 一次**，HTTP
     200 `delivery_status:"acknowledged"`。
   - **不**写 `activity.acknowledged`，**不**改 Activity.status 为
     acknowledged。禁止所有分支硬编码 `delivery_status: "acknowledged"`。
4. `Store.listEvents`（不是 `src/events.ts`；该文件无 `listEvents`）重放时按
   每行 `schema_version` 调用
   `validateContractAtVersion("event-envelope", version, envelope)`；缺失/
   未知 fail-closed。1.0 历史（含若存在的 acknowledged 行、S2 留下的
   1.0 `routing.decided`）只读。S2 的 `prepare` 选择逻辑不得改回全局 1.1。
5. `decision.drafted` 不在本阶段 append。`recordDelivery` / `recordReply` /
   `routing.decided` / pairing/device / `setContext` 仍显式 1.0。

**验收（service + 真实 callback 都必须有测试名）**

- `tests/core.test.ts` 现有「Activity 权威 read 与 delivery acknowledged
  独立持久化」（L84）改为：ack 后 Activity 仍 unread；markRead 后该
  delivery 为 `read` 且若曾 ack 则 `acknowledged_at` 仍在。
- `markRead` / `dismiss` / 首次 `acknowledgeDelivery` 新事件
  `schema_version==="1.1.0"`；预先插入的 1.0 `routing.decided` /
  `activity.acknowledged` 行经 `listEvents` 用 1.0 校验器读出成功。
- **首次 ack 正例**（service 与 `POST /v1/callbacks/{ntfy|mac}/:id/:sig`）：
  写恰好一条合法 `activity.delivered` 事件并 broadcast；HTTP 200
  `delivery_status:"acknowledged"`，`activity_status` 为当前权威值。
- **terminal late-ack no-op**（delivery 已 `read`/`dismissed`）：事件数不增、
  无 WS `activity.delivery.updated` 假更新、终态与时间戳不变；HTTP body
  的 `delivery_status` 回显 Store 当前 `read`/`dismissed`，
  `activity_status` 回显当前权威值。
- **重复已 acknowledged**：事件数不增、`acknowledged_at` 不变；HTTP
  `delivery_status` 为当前 `acknowledged`。
- `rg`：`src/gateway.ts` callback 路径不得再把 `"acknowledged"` 写成所有
  分支的 `delivery_status` 字面量。

**focused gate**

```sh
env CI=true pnpm --config.verify-deps-before-run=false typecheck
env CI=true pnpm --config.verify-deps-before-run=false test tests/core.test.ts tests/contracts.test.ts tests/gateway.test.ts
```

S3 改 `tests/gateway.test.ts` **只**加 late/repeated ack no-op 与首次 ack
回归；禁止 headers / Accept / 406 / 升版 hello / pair/auth 版本选择 /
1.1 POST 事属性透传断言。

**回滚点（stage-local abort）**：只回退本阶段 diff/事务，回到已验收 S2
checkpoint。不得把 live schemas/yaml 恢复成 1.0。**full 1.0 rollback**
见 §0B。

**下一阶段进入条件**：无 `activity.acknowledged` 生产路径（`rg` 生产 src 仅可能
出现在 1.0 只读分支注释/历史校验，不得 `journal.append({type:"activity.acknowledged"`）；
S3 改造的 producers 显式 1.1；late/repeated ack no-op 的 service 与真实
callback oracle 绿；HTTP `delivery_status` 回显 Store 当前值；
`routing.decided` 仍显式 1.0。REST/WS 版本选择、headers、pair/auth
grammar 与 `POST /v1/events` 1.1 allowlist 仍未改（留 S4）。

---

### S4 · gateway negotiation + downprojection（stage=`gateway-negotiation`）

**进入条件**：S3 focused 退出码 0；S0 bundle 自身仍 `verifyOneOhRollbackBundle`
绿。不得要求已迁移 DB 或 live 1.1 schema/yaml 与 S0 的 1.0 bundle 相等。

**允许改动**：`src/gateway.ts` 的协商行为（REST/WS 版本选择、headers、
pair/auth grammar）与 `POST /v1/events` 1.1 allowlist 解析后逐字段传给
`ActivityService.create`、`tests/gateway.test.ts` negotiation 与 1.1 非默认
事属性端到端 oracle。S2 已完成的 constructor / `ActivityService` inventory
接线、强制 1.0 投影函数与 `CreateActivityInput` 映射不得回退。S3 已完成的
callback no-op 适配不得回退。本阶段把 S2 的「强制 1.0」改造成正式
`{1.0.0,1.1.0}` negotiation：选择 1.0 必须调用 **S2 同一投影**；选择 1.1
才发送 1.1 Activity/已升版事件。S2 已改过 `src/gateway.ts`；本阶段是首次
允许改 **negotiation** 与 1.1 POST HTTP grammar，不是首次允许改出站投影
或 `create()` 事属性映射。

**禁止**：改 ntfy 多 action、callbacks HMAC、E1 enrollment；把 S2 的
Gateway→`ActivityService` inventory 接线改成隐式 `fromFile`、全局 registry
或测试 fallback 生产路径；重写 1.0 投影语义；把 `routing.decided` producer
切到 1.1（仍留 S5）；把事属性持久化/透传推到 S5，或扩大到 E1 / v1.5b /
真实 side effect；commit/push。

**REST（docs/19 §6.2.1）**

选择顺序，取第一条出现的值：

1. 头 `Octoooo-Protocol-Version: <semver>` 精确匹配 `{1.0.0,1.1.0}`
2. `Accept: application/vnd.octoooo+json; version=<semver>` 或
   `application/vnd.octoooo.v<semver>+json`
3. 已认证 Device 行 `protocol_version`（仅 Device；source-token 的 POST /v1/events
   无此项）
4. 缺省 `1.0.0`

头与 Accept 都出现但值不同 → 400 `version_conflict`，不写库。
已升版网关解析到的未知版本 → 406 `unsupported_protocol_version`，body 含
`requested` 与 `supported`。成功响应（含缺省 1.0.0）回显
`Octoooo-Protocol-Version: <selected>`。单次 REST 头**不得**回写 Device。
`POST /v1/events` 的 Content-Type 若带 vnd 版本，必须与所选一致，否则 400。

1.0.0：`assertOnlyKeys(["title","body","correlation_id"])`，响应走 S2 同一投影。
不得接受 1.1 事属性键；缺字段由 S2 `create()` / `normalizeActivity11` 填
`normal/high/full/[]`。
1.1.0：allowlist =
`title, body, correlation_id, urgency, sensitivity, presentation_request, actions`；
解析后必须**逐字段**传给 `ActivityService.create`（`urgency` /
`sensitivity` / `presentationRequest` / `actions` 与 body 键对应；省略的键
不要传，让 `create()` 填缺省）。仍由网关写 `sourceId:"webhook"`（须
allowlist）；出现 `source` 键 → 400。响应可含 1.1 Activity 新字段，且
**已提供的非默认值必须原样出现**，不得只「字段存在 / schema 绿」。
`routing.decided` 在 S5 前仍是 envelope 1.0 三字段，1.1 协议会话也按存盘
版本发送该信封，不得假装它已是 1.1。

受影响路径（今日坐标）：`POST /v1/events` L386；`GET /v1/activities` L668；
`POST .../read` L685；`POST .../dismiss` L704；`GET .../why` L499；
`POST /v1/callbacks/{ntfy|mac}/:id/:sig` L445；其它返回 Activity/Event 的 REST。
`sendJson`（L1439）必须能带协议回显头。

**WS（docs/19 §6.2.2 / §6.2.2.1）**

- 升版 hello：
  `{type, protocol_version:"1.1.0", authentication:["pair.request","auth"],
    capabilities:["device_profile","presentation_tiers"],
    activity_schema:"1.1.0", event_schema:"1.1.0"}`
  1.0 hello 三键形状仅当会话被判定为未升版客户端输入时作为**对端行为**，服务端
  升版后发出的 hello 是新形状。客户端判定已升版网关 ⇔ hello **同时**含这三键。
- 未升版 hello（测试里可模拟旧字节）：首包仍只允许现行键；出现
  `protocol_version` / `capabilities` / `profile` → `assertOnlyKeys` 拒。
- 已升版 hello：`pair.request` allowlist = 现行三键 + `protocol_version` +
  `capabilities` + `profile`；`auth` = 现行三键 + `protocol_version` +
  `capabilities`。会话选择算法逐字实现 docs/19 L1049–1075。未知值关闭，
  code 为 `unsupported_protocol_version` / `unsupported_capability` /
  `capability_required` / `invalid_profile` / `capability_version_mismatch`，
  不写库。
- `profile` 规范化、幂等重复 `pair.request`、批准复制、回显表：逐条实现
  docs/19 §6.2.2.1 的 7 条可判定验收（L1298–1314）。`GET /v1/pairings` 含
  `requested_profile`；`GET /v1/devices` 含最终 profile。owner 批准 body
  allowlist = `role, scopes, target, profile`（profile 可选，允许
  `auth_class=strong`）。
- `ClientSession` 增加 `protocol_version` 与 `capabilities`；**不是** profile
  权威。

**1.0 下投影（复用 S2，docs/19 §6.2.3）**

选择 1.0 时必须调用 S2 已落地的同一投影函数（规则见 §0D），禁止另写一套
剥键逻辑。选择 1.1 才发送 1.1 Activity。routing 1.1→1.0 下投影在 S5 接线
（本阶段 producer 仍是旧三字段，投影为恒等）。

**验收（测试名落 `tests/gateway.test.ts`）**

- REST 缺省头 → 响应 Activity 能通过 1.0 校验器；带新字段的 JSON 用 1.0 校验器红。
- REST 显式 `Octoooo-Protocol-Version: 1.1.0` → 新字段存在且 1.1 校验绿。
- **1.1 POST 非默认事属性端到端 oracle（B7）**：`tests/gateway.test.ts`
  必须用 1.1 选择提交非默认组合，例如
  `urgency=critical`、`sensitivity=low`、`presentation_request=summary`、
  非空 `actions`（合法 1–3 条 `kind:"choice"`，id 唯一）。然后断言：
  1. HTTP 201 body 的 Activity 四字段**精确等于**请求值（1.1 响应，未经
     1.0 下投影）；
  2. 持久化 list（含 `includeTerminal` / 直接 `getActivity` / 1.1
     list/detail 形状）精确等于请求值；
  3. `activity.created` inline data 精确等于请求值；
  4. 交给 `RoutingService.decide(activity)` 的 **routing 输入** Activity
     上这四字段精确等于请求值。本阶段不得改 `decide()` payload / 编址
     （仍留 S5），也不得要求 routing **输出**因此变化。
  只检查「字段存在 / schema 绿」不得当作本条通过。1.0 请求继续只接受旧
  三键；1.0 出站继续用 S2 同一投影剥除这四字段（即使库内是非默认值）。
  不得把这些字段推到 S5，也不得扩大到 E1 / v1.5b / 真实 side effect。
- REST 未知版本 → 406；头/Accept 冲突 → 400。
- 合法 1.0 body 加未知版本头：在**未实现协商的旧行为对照**不是本阶段网关
  （本阶段网关已升版，未知版本 406）。另用单元测试锁住「选择算法缺省 1.0 且
  合法三键 201」。不要写「旧二进制仍在本进程」。
- WS 首包未知 protocol/capability → 关闭、pairings/devices 无新行。
- `protocol_version=1.0.0` 且非空 capabilities → `capability_version_mismatch`。
- profile durable：带 `capabilities:["device_profile"]` 与
  `profile:{occasion:"work",presentation_cap:"summary"}` → pairing 行规范化 JSON
  不含 `auth_class`；重启 Store 后再 approve 无 owner profile → Device
  occasion=work、presentation_cap=summary；owner 再覆盖 presentation_cap=silent
  → source=`owner_override`；客户端 `auth_class=strong` → Device 仍 weak/
  default，除非 owner 显式 strong。
- 重复相同元组 pair.request 不换 code；只改 presentation_cap 则新 code。
- negotiation 正反例：显式 1.0 与缺省 1.0 的出站形状与 S2 强制 1.0 投影
  一致；显式 1.1 含 Activity 新字段且 `schema_version="1.1.0"`；未知
  fail-closed。S5 前 `routing.decided` 仍 envelope 1.0。

**focused gate**

```sh
env CI=true pnpm --config.verify-deps-before-run=false typecheck
env CI=true pnpm --config.verify-deps-before-run=false test tests/gateway.test.ts tests/core.test.ts tests/contracts.test.ts
```

S4 `tests/gateway.test.ts` 必须含 negotiation 正反例 **与** B7 非默认事属性
端到端 oracle。不得借本阶段改 ntfy 多 action 或 `routing.decided` 1.1
payload。S3 的 late-ack no-op 断言本阶段不得回退。

**回滚点（stage-local abort）**：只回退本阶段 diff，回到已验收 S3
checkpoint（强制 1.0 投影仍在，negotiation 与 1.1 POST 透传不在；
callback no-op 适配仍在）。不得把 live schemas/yaml 恢复成 1.0。协议
持久化列已在 S2，回滚协商代码不会留下半套 hello。**full 1.0 rollback**
见 §0B。

**下一阶段进入条件**：negotiation 正反例绿；1.0 选择复用 S2 投影；
profile 7 条验收有测试；B7 非默认事属性端到端 oracle 绿（201 / 持久化 /
created event / routing 输入精确相等）；`routing.decided` producer 仍显式
1.0。S5 只消费已持久化的事属性做编址，不再负责写入这些字段。

---

### S5 · routing + minimal consumers（stage=`routing-consumers`）

**进入条件**：S4 focused 退出码 0；S0 bundle 自身仍 `verifyOneOhRollbackBundle`
绿。不得要求已迁移 DB 或 live 1.1 schema/yaml 与 S0 的 1.0 bundle 相等。

**允许改动**：`src/routing.ts`（`routeActivity` / `RoutingDecision` /
`decide()` 的 1.1 payload **与** envelope `schemaVersion:"1.1.0"` 同阶段
切换）、`src/gateway.ts` 中 broadcast/history/why 消费 endpoint_id 以及
1.1 routing 对 1.0 协议会话的下投影、`src/adapters/ntfy.ts`、
`src/adapters/mac-notifier.ts`、`web/app.js`、
`firmware/tab5/main/octo_network.c`、`tests/routing.test.ts`、
`tests/adapters.test.ts`、`tests/browser.test.ts`、`tests/gateway.test.ts`
中 routing producer 原子切换与 1.0 下投影断言。S2 inventory 接线、S2 投影
函数与 S4 协商不得回退。

**禁止**：E1、v1.5b 多按钮、presence 生产者、按人路由、Host Bridge、打开隐私槽、
改 `web/design-demos/`、改 HMAC；只改 payload 却让信封停在 1.0；只把信封
标 1.1 却仍写旧三字段；S5 前旧三字段走 1.1 validator。

**路由纯函数**（替换今日 `routeActivity(context, providers)`，`src/routing.ts` L90）

输入：事属性（只读 S2 `create()` / S4 1.1 POST 已持久化的 Activity 字段，
不得在本阶段重新填 defaults 覆盖调用方已给的值）、已配对未 revoke 且
`activity:view` 的 Device 列表、context、inventory。输出唯一一组
`{channels, targets, presentation_by_target, action_policy_by_target, reasons}`。
编址与优先级逐字 docs/19 §2.4–§2.5。`privacy_input_to_strong_auth` **关闭**：
不得把 targets 改写成「仅强设备」；reasons 不得写成已启用。

通道默认 cap：web-surface=full；mac-notification=summary；ntfy-mobile=summary；
activity-inbox=silent。有效档 =
`min(请求, 设备 cap, 通道 cap, 敏感度封顶, context 封顶)`。silent 且非 inbox
的 endpoint 不进 `targets`。无 actions ⇒ `action_policy=none`；弱通道/receiver-only/
`auth_class=weak`/未配对通道有 actions ⇒ `draft_only`。

`RoutingService.decide` 把新字段写入 `routing.decided` **且** 显式
`schemaVersion:"1.1.0"`，用 1.1 校验器。旧三字段 producer 到本阶段必须
消失。`why` 与 `GET /v1/activities/:id/why` 回放 channels/targets/两张表。
`historyForDevice`（gateway.ts L1080）改为
`targets.includes("device:"+device.id)`，禁止再 `targets.includes(device.target)`。
`broadcastActivity`（L1091）：`device:<id>` 只推该 session；`channel:ntfy-mobile`
走 ntfy adapter 并用该 endpoint 档位。1.0 协议会话对 1.1 routing 走 §0D
下投影（`targets` 回到 Provider id 列表，不含 by-target / endpoint_id）。

**§8.2 矩阵**（禁止「或」「见 reasons」；设备 id 字典序
`dev-guest-desk` < `dev-mac` < `dev-owner-web`）

落 `tests/routing.test.ts`。fixture 设备表与 R-home / R-away / R-dnd /
R-high-weak / R-silent / R-empty-inbox / R-empty-none 的唯一期望以 docs/19
L1530–1562 为准。reasons 可额外断言含约束+偏好，但**不能**替代表内唯一期望。

**adapter 最小服从（不是 v1.5b）**

- `silent`：不 publish。
- `summary`：人可见文本 = `activity.title` 或固定句「有更新」，**不发 body 全文**。
- `full`：今日 title+body。
- 「确认收到」仍只走 `acknowledgeDelivery`。不得加第二个 http action。

测试落 `tests/adapters.test.ts`。

**Web 最小消费者**（`web/app.js`）

- hello 未同时含 `capabilities`/`activity_schema`/`event_schema` → 只发 1.0
  `pair.request`/`auth` 键；不得发 profile。
- 即使升版 hello，本轮 Web **可以**继续只发 1.0 键（合法降级）。若发 1.1 键，
  必须先看到回显。
- 按名使用 `id/title/body/status`；忽略未知键。inbox 仍
  `status==="read" \|\| status==="dismissed"` 隐藏（L263）；不得把
  delivery.acknowledged 当已读。
- 若收到 1.1 Activity 且存在 `source.id`，Desk 详情可展示来源；否则忽略。
- 浏览器测试：`tests/browser.test.ts` 证明 1.0 帧仍工作；新字段不把页面打崩。

**Tab5 固件最小消费者**（`firmware/tab5/main/octo_network.c`）

- `valid_activity_status`（L219–222）改为三值 `unread/read/dismissed`。
- 继续按名取 `id/title/body/status/created_at`，忽略新 JSON 键。
- 不发送 `protocol_version`/`capabilities`/`profile`（保持 1.0 下投影可解析）。
- `activity_is_visible` 仍隐藏 read/dismissed。

固件 focused（仅当 `.c` 变更；环境缺失则该子项标 ⚠️，不得称实机通过）：

```sh
source ~/.espressif/esp-idf-v5.5.5/export.sh
cd firmware/tab5
idf.py -B build-stage2-contract-1.1 \
  -D SDKCONFIG="$PWD/build-stage2-contract-1.1/sdkconfig" \
  -D "SDKCONFIG_DEFAULTS=$PWD/sdkconfig.defaults;$PWD/sdkconfig.stage2" \
  set-target esp32p4
idf.py -B build-stage2-contract-1.1 build
cd ../..
env CI=true pnpm --config.verify-deps-before-run=false firmware:manifest --stage p4-stage2 \
  --build-dir firmware/tab5/build-stage2-contract-1.1
env CI=true pnpm --config.verify-deps-before-run=false test tests/firmware-manifest.test.ts tests/firmware-action-retry.test.ts
```

**focused gate（软件，必须）**

```sh
env CI=true pnpm --config.verify-deps-before-run=false typecheck
env CI=true pnpm --config.verify-deps-before-run=false test \
  tests/routing.test.ts tests/adapters.test.ts tests/gateway.test.ts tests/core.test.ts
env CI=true pnpm --config.verify-deps-before-run=false test:browser
```

**验收**：§8.2 七行矩阵每行一组唯一结果；privacy 槽关闭有断言；Web/固件有
「忽略或最小展示」的测试或构建证据。`RoutingService.decide` 产出信封
`schema_version==="1.1.0"`，payload 含 `channels` / endpoint_id `targets` /
两张 by-target 表，且 `validateContractAtVersion(...,"1.1.0", event)` 绿、
`"1.0.0"` 红（旧三字段反过来：1.0 绿、1.1 红，证明切换前不能用 1.1
validator）。1.0 协议会话的 routing 出站不含新字段。

**回滚点（stage-local abort）**：只回退本阶段 diff；固件 build 目录可删。
回到已验收 S4 checkpoint（`routing.decided` 仍显式 1.0）。不得把 live
schemas/yaml 恢复成 1.0。**full 1.0 rollback** 见 §0B。

**下一阶段进入条件**：上述验收成立；focused 退出码 0；routing producer 与
envelope 1.1 已同阶段切换。

---

### S6 · docs（stage=`docs-full-gate`）

本阶段只改文档。**不**在本阶段执行 final P2 sweep，**不**把 ledger 标关闭。
完整门禁与唯一 sweep 的时序见本阶段之后的「最终交付顺序」。

**进入条件**：S5 focused 退出码 0；S0 bundle 自身仍 `verifyOneOhRollbackBundle`
绿。不得要求已迁移 DB 或 live 1.1 schema/yaml 与 S0 的 1.0 bundle 相等。

**允许改动**

- `docs/06-glossary.md`
- `docs/contracts/README.md`

**禁止**：schema / src / web / firmware / tests 产品行为；改 ledger 状态或
`resolution`；执行 final P2 sweep；commit/push。

**glossary 必须改**

- Activity 权威生命周期改为 `unread / read / dismissed`；删除「含 acknowledged」。
- `acknowledged` 定义为 delivery/Surface 显式点击，**不得等同 read**。
- 补充：Activity.`source` 是 1.1 冗余字段，与 `activity.created` 信封双写；
  当前契约版本 1.1.0，1.0.0 为历史只读。

**`docs/contracts/README.md` 必须改**

- 当前内部版本 1.1.0；1.0.0 历史 schema 在 `docs/contracts/history/`，
  `pnpm test:contracts` 同时跑两版。
- 实现现状注记：案 A 已收窄；delivery 有 read/dismissed 吸收终态；不再写
  「消费者应继续接受四值权威状态」。
- semantic validator：`actions[].id`、routing 键集。
- 版本选择：REST 头 / Accept / Device / 缺省 1.0.0；WS 首包 grammar；下投影。
- 加载：`ProviderRegistry.fromFile` 仍校验 inventory；正式实例 `devices.yaml`
  必须与 canonical const 一致。

**验收**：glossary / README 与 1.1 行为一致；本阶段未改 ledger 状态，未跑
sweep。

**focused gate**

```sh
env CI=true pnpm --config.verify-deps-before-run=false typecheck
```

**回滚点（stage-local abort）**：只回退本阶段文档 diff，回到已验收 S5
checkpoint。不得把 live schemas/yaml 恢复成 1.0。**full 1.0 rollback**
见 §0B。

**下一阶段进入条件**：本阶段文档落地后，实施线停止，进入「最终交付顺序」
第 1 步（语义 review），不是直接 sweep。

---

### 最终交付顺序（S6 之后；不是新的产品阶段）

严格按这次序，缺一步不得 sweep：

1. 实施线停。supervisor `RECONCILE` 后派 **一名** 全新零上下文 reviewer。
2. 语义 GREEN，且 P0/P1 candidate 已冻结。
3. supervisor 在 clean post-commit release HEAD 上跑 required full gates
   （下述 `pnpm gate` 块）。dirty / pre-commit 绿不得当该 commit 的证据。
4. required full gates **全绿之后**，才执行本任务 **唯一一次** final P2 sweep。
5. sweep 不得开启通用 semantic review，不得第二次 sweep。

**完整门禁（supervisor 在 clean post-commit release HEAD 上跑；实施线默认不跑
`pnpm gate`）**

```sh
python3 ~/.octoworkflow/await_external_cli.py --timeout-seconds 600 \
  --log /tmp/octoooo-contract-110-gate.log \
  --summary /tmp/octoooo-contract-110-gate.summary.json \
  -- env CI=true pnpm --config.verify-deps-before-run=false gate
```

必要时同一形态再跑：

```sh
env CI=true pnpm --config.verify-deps-before-run=false test:contracts
env CI=true pnpm --config.verify-deps-before-run=false test:browser
env CI=true pnpm --config.verify-deps-before-run=false test:browser:all
```

固件若 S5 改了 `.c` 且本机有 IDF，用 S5 的 manifest 命令。实机 Tab5 / 真实 ntfy
一律 ⚠️。

**验收**：semantic GREEN（独立 reviewer）且冻结合同 required gates 全绿，才可
进入唯一 final P2 sweep。缺一则停止。push/install 还要等 sweep 收口。

**回滚点（full 1.0 rollback）**：先回退本 feature 从 S1 起的全部
产品/测试/文档 diff 到 pre-upgrade HEAD，再唯一从 S0 bundle 恢复 SQLite、
JSONL、三份 canonical schema、`devices.yaml`；最后断言代码/loader/tests
与 live 资产全是 1.0 baseline。不得只恢复 live 资产而保留 S1+
loader/history/test/code diff。不以 DROP COLUMN 当主回滚。

### final P2 sweep（唯一一次；仅此时合法）

前置必须同时成立：语义 GREEN、P0/P1 candidate 已冻结、required full gates
已绿。否则不得动 ledger 关闭项，也不得借 sweep 改产品代码。

按最终 candidate 重验唯一 ledger，按根因去重：

1. 若条目只需补文档/证据：机械收口，不改产品代码。
2. 若范围内仍属 P2 且需要改产品代码：只合批 **一次**，仅重跑受影响 focused
   门禁；**不得**再开通用 semantic review，**不得**第二次 sweep。
3. owner 已要求本任务关闭：
   - `C2-P2-1`：正例 `delivery-1.1.0-dismissed-keeps-acknowledged_at` + S2
     破坏性 invariant。证据不得是 1.0 枚举失败。
   - `C3-P2-1`：count==1 正例与 count==0 / >1 同源 / >1 异源；失败 PRAGMA
     证明在 DDL 前。
4. 其它新发现的仍属 P2 的条目只登记；P3 进普通 backlog。
5. 关闭项状态只许 `fixed` 或 `absorbed`（升级为 P0/P1 用 `promoted`）；
   `resolution` 必须是非空字符串。禁止写 `resolved`。
6. 写最终 fingerprint。禁止第二次 sweep。

## 4. 节奏与检查点

自治推进七个预接受阶段（S0–S6）；每阶段 focused 非零则该阶段未完成，留在实施
线修（受 workflow-v2 预算约束），不要把 focused 红说成语义 RED。

**必须停、等 owner / supervisor 的检查点**

1. 坐标漂移、D1/D2 被改、或需要选 S2/B。
2. 真实 owner 数据目录上的备份恢复 / 不可逆覆盖（测试用临时库除外）。
3. 范围外：E1、v1.5b、真实设备、依赖升级、解答 Q9、打开隐私槽。
4. 产品预算耗尽、同根因第二次失败、或需新的外部事实。
5. push / install / 远端 main。
6. 本任务最终交付：语义 GREEN ∧ P0/P1 冻结 ∧ required full gates 绿 ∧
   唯一 final P2 sweep 收口之后，不再开新阶段、不再第二次 sweep。

不因 soft 上下文阈值、首次 compaction、跨日而拒绝已授权的下一预接受阶段。

实施完成当前 candidate 后**停止实施线**：不自审、不派 reviewer。由
`/supervised-delivery` 先 `RECONCILE` 再启动**一名**全新零上下文 reviewer。
首次可复现 P0/P1 由 supervisor 自动返工一次，并对新 candidate 做一次
fresh_zero_context 复审。有可核验进展时可在最多 3 次产品修复、最多 3 次复审内
继续；第二次红灯不自动等于找 owner。修复后重新派一名全新零上下文 reviewer
对新 candidate 复审。

## 5. 诚实汇报要求

- 完成度只用 ✅ / ⚠️ / ❌。每个 ✅ 给：file:line + 本会话 `git log` 的 commit
  hash（若尚无 commit 则写 dirty fingerprint）+ 测试命令与退出码摘录。
- 没做的写没做。固件无 IDF、无实机、无真实 ntfy → ⚠️，禁止报成通过。
- 负向需求（证明未越界）：未改 `src/callbacks.ts` HMAC；未给 ntfy 增加第二个
  action；未改 `web/design-demos/`；未新增 inventory 业务字段；未生产
  `activity.acknowledged`；未打开隐私槽；未引入依赖；`git diff --stat` 不含
  `package.json` 依赖段。
- S0–S5 结束时 schema/代码项可以 ✅；在 owner 未派发本文之前的 S3 文档会话里，
  那些项全是 ⚠️——不要把生成合同写成已经升版。
- 收尾自检：`git status --short`、`python3 ~/.octoworkflow/candidate_fingerprint.py .`、
  `git diff --check`、`rg` 范围。

## 6. 工作方式约定

- 从 supervisor 注入的 HEAD 建分支 `feat/contract-1.1.0`。若已在 `main`/`master`，
  先建分支再改。不要在 `feat/tab5-firmware` 上混入无关 commit。
- 实施线默认不 commit、不 push、不 install；由 supervisor 用明确 pathspec、
  简体中文信息提交。最终完整门禁必须在干净 post-commit release HEAD 上重跑；
  dirty 或 pre-commit 的绿不能当该 commit 的证据。
- 最小 diff；不顺手格式化无关文件。
- 遇阻：缺验收命令、坐标漂移、红线冲突 → 停止报告。非配额失败不换模型/provider。
- 候选完成后停止实施线。reviewer 只写 review artifacts。supervisor 消费 review
  前必须
  `python3 ~/.octoworkflow/validate_review_manifest.py <report.md> --expected-head <sha> --expected-fingerprint <sha256> --expected-ordinal <n> --cycle-state docs/plan/contract-upgrade-1.1.0-cycle.json --expected-task contract-upgrade-1.1.0 --expected-stage <stage> --expected-cycle c1`。

## 6A. Deferred P2 ledger

唯一路径：
`docs/review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md`
§7。跨会话只传该路径与未结 ID。禁止复制成 `*-DEFERRED-P2.md`。

状态闭集只用 `open / absorbed / promoted / fixed / deferred`（禁止 `resolved`）：

| 状态 | 含义 |
|---|---|
| `open` | 未关闭 |
| `absorbed` | 并入另一条目（关闭） |
| `promoted` | 升为 P0/P1（关闭 P2） |
| `fixed` | 已修复（关闭；优先） |
| `deferred` | sweep 后仍不在本任务范围，保持推迟 |

关闭项优先 `fixed` 或 `absorbed`。关闭项的 `resolution` **必须**是非空字符串。

| ID | 首次 seen | 本任务处置 |
|---|---|---|
| `C2-P2-1` | `0947e882bf680efc18fcab6cb604297c47fa3cd2a1a11cbe5106b5046a9a1b80` | 阶段内只登记、保持 `open`；**唯一 final P2 sweep**（语义 GREEN ∧ P0/P1 冻结 ∧ required full gates 绿之后）必须标 `fixed` 或 `absorbed`，并写非空 `resolution` |
| `C3-P2-1` | `fc1cc8f75d832dbf45948763e8a21f507cd0dd9dacfda6639eea296d2d69c843` | 同上 |

单阶段新发现的 P2 只追加该 ledger，不返工。P3 不进 sweep。S6 不得提前改这两条状态。

## 7. 会话上下文预算

soft、首次 compaction、跨日与 unknown usage 不强制 `RECONCILE`，只短 checkpoint
并建议交接；hard 或真实 context-limit 才 checkpoint/`RECONCILE`。已授权自动推进
时不重复确认。不因软阈值拒绝已授权的下一预接受阶段。不豁免零上下文独立 review
或质量预算。细则：`~/.octoworkflow/context-budget.md`。

---

## 附录 A · 命令速查（均须带 CI 前缀）

| 用途 | 命令 |
|---|---|
| 契约 | `env CI=true pnpm --config.verify-deps-before-run=false test:contracts` |
| 类型 | `env CI=true pnpm --config.verify-deps-before-run=false typecheck` |
| lint | `env CI=true pnpm --config.verify-deps-before-run=false lint` |
| 单文件测试 | `env CI=true pnpm --config.verify-deps-before-run=false test tests/<file>.test.ts` |
| 浏览器 Chromium | `env CI=true pnpm --config.verify-deps-before-run=false test:browser` |
| 浏览器全引擎 | `env CI=true pnpm --config.verify-deps-before-run=false test:browser:all` |
| 备份 | `env CI=true pnpm --config.verify-deps-before-run=false backup` |
| 完整门禁 | `env CI=true pnpm --config.verify-deps-before-run=false gate` |
| 固件 manifest | `env CI=true pnpm --config.verify-deps-before-run=false firmware:manifest --stage p4-stage2 --build-dir firmware/tab5/build-stage2-contract-1.1` |

`pnpm gate` = `lint && typecheck && test && test:browser && e2e && build`
（package.json L30）。不要发明 `test:firmware`。

## 附录 B · 生成本合同的 S3 会话停止点

生成并校验本文件后停止。等待 reviewer。在 owner 下一条实施授权之前，schema、
`devices.yaml`、src、web、firmware、tests 的物理升版项全部是 ⚠️，不得声称已完成。
本 S3 只出合同，不施工。
