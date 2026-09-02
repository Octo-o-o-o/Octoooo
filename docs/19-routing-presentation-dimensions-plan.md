# 19 · 路由与呈现维度扩展契约方案（2026-09-02）

> 地位：承接 [docs/05](05-open-questions-and-next.md) §3.1 第 2 项的**契约方案**，供
> owner 裁决后进入流程分级②（三份核心契约对抗评审）。本文**不是施工授权**，不改
> schema、代码、测试或其它 canonical 文档。S2 评审时两组 owner choice（`source`
> 存储形态、`acknowledged` 死状态/死事件）保持并列；S3 已在 §9 按 owner 当前消息记录。
>
> 红线沿用：弱输入不得授权工具调用（docs/03 R5）；`acknowledged ≠ read`（R7）；
> 配对 ≠ owner 认证、弱终端默认 draft、点击不是已读、read 不是 approve
> （docs/11 §7）；通知默认最小信息尚未落到 adapter（docs/16 §1）。
> 「隐私输入强制路由到强认证设备」是**可能场景之一、非必须**（docs/05 §3.1），
> 本文只留规则槽，不写成已裁定硬承诺。docs/15 Q9 三问仍待决，本文不解答。
>
> 2026-09-02 c2：按
> [triage §3](review/2026-09-02-routing-presentation-dimensions-review-triage.fable.md)
> 未消费建议修订编址、REST 版本、S1 迁移 fail-closed、案 B 的 1.0 信封与多写事务、
> provider-inventory 实例边界、E1 联动，以及 events 索引 / `acknowledged_at` /
> `actions[].id` 门禁。c1 两份 review manifest 均未被 validator 消费，本文**不声称**
> c1 有有效 GREEN/RED。§9 D1/D2 仍待填，S3 才由 supervisor 按 owner 当前消息填写。
>
> 2026-09-02 c3：按 c2 三个 P1 补 WS 客户端输入 grammar、删除「未升版 REST 网关
> 返回 406」的追溯承诺、S1 预扫描改为 `activity.created` 数量严格唯一。`C2-P2-1`
> 仍 Deferred P2，本轮不补 fixture。§9 仍待填。
>
> 2026-09-02 c3 repair 2：补 `pair.request.profile` 的 `pairings.requested_profile`
> durable 暂存、批准复制、owner override 优先级与回显。不改已关闭的旧网关 406 /
> created 唯一性段落，不改 `C2-P2-1`，不填 §9。
>
> 2026-09-02 S3 owner record：D1 选择 S1，D2 选择 A；升版施工合同必须把
> Activity、event-envelope、provider-inventory 三份 schema 与 `devices.yaml`
> 实例放进同一升级/回滚窗口。该绑定边界 supersede c2 中“inventory 保持 1.0.0”
> 的方案选择；本阶段仍只生成施工合同，不修改 schema、实例或产品代码。

## 0. 本文地位、事实分层与范围边界

S2 的唯一交付物是本文件，验收合同 A1–A8 / R1 的覆盖见 §8。S3 已在 §9 记录两组
owner decision；S3 唯一新增交付物是单独的 schema 施工合同，仍不直接施工。

### 0.1 三层区分（已实现 / 拟议 / 本阶段禁止施工）

| 层 | 含义 | 本文怎么写 |
|---|---|---|
| **已实现** | 当前 HEAD 上可被 file:line 指到的代码、schema、固件行为 | §1 只陈述事实，每条给坐标 |
| **拟议** | 经 owner 裁决后、下一次契约升版与施工合同才可落地的模型 | §2–§7；两组 choice 并列 |
| **本阶段禁止施工** | 写方案时不得改动的对象 | 见 §0.2；违反即停 |

已实现 ≠ 拟议。不得把 demo 里的「来源」kv、docs/16 的 v1.5b 按钮、docs/15 的
enrollment ticket 写成已经存在的产品行为。

### 0.2 本阶段禁止施工（R1）

- 不修改 `docs/contracts/*.schema.json`、`src/types.ts`、`src/routing.ts`、
  `src/activity-service.ts`、`src/gateway.ts`、`src/providers.ts`、`src/store.ts`、
  adapter、固件、Web、测试或其它 canonical 文档。
- 不引入依赖，不跑真实外部操作（ntfy、设备、网络、launchd）。
- 不 commit、不 push。
- 不解答 docs/05 Q9（伪造网关形态 / 自动批默认档位 / `octoooo://join` URI 规范）。
- 不把「隐私输入强制路由到强认证设备」写成已经裁定的硬承诺。
- 不抢跑 docs/16 v1.5b 的 ntfy 多 action 映射与回调签名收紧，不抢跑 docs/15 E1
  ticket 自动批，不抢跑 docs/11 T0–T3。
- 正文不得用「已决定」「最终采用」「选定 S1/S2/A/B」偷选两组 owner choice。

### 0.3 一次性升版纪律

docs/05 §3.1 第 2 项与 [contracts/README.md](contracts/README.md)「实现现状注记」
已要求：`source` 存储形态与 `acknowledged` 收窄/补 producer **在同一次契约评审中
裁决，不允许 schema 两次演进**。本文把该次升版的边界写死（§6），施工仍须另出
IMPL-PROMPT。

---

## 1. 当前事实（已实现；坐标均为本会话读到的 file:line）

### 1.1 Activity 权威对象没有事维度，也没有 `source` 字段

[activity.schema.json](contracts/activity.schema.json) 顶层
`additionalProperties: false`（L7），`schema_version` 为 const `"1.0.0"`（L23），
required 为 `schema_version/id/owner/correlation_id/title/body/status/created_at/updated_at/read_at/dismissed_at/deliveries`
（L8–21）。`status` 枚举含 `"acknowledged"`（L29–32），但没有 urgency、
sensitivity、presentation、actions、source。

运行时镜像：[src/types.ts](../src/types.ts) `Activity`（L35–48）字段与 schema
一一对应，同样无上述属性。

SQLite：[src/store.ts](../src/store.ts) `activities` 表（L345–356）列为
`id, owner, correlation_id, title, body, status, created_at, updated_at, read_at, dismissed_at`，
CHECK 含 `'acknowledged'`；无 source/urgency 列，也无独立索引可按来源查询。

创建路径：[src/activity-service.ts](../src/activity-service.ts) `create()`
（L37–73）只写入 title/body/status=`unread`；`CreateActivityInput` 虽有
`sourceId`（L18），但只用于事件信封 `source`（L58），不写入 Activity 对象。
入站 HTTP：[src/gateway.ts](../src/gateway.ts) `POST /v1/events` 的
`assertOnlyKeys(body, ["title", "body", "correlation_id"])`（L389），`sourceId`
写死 `"webhook"`（L397）。旧客户端即使想带新字段，现行网关也会拒收。

### 1.2 `source` 已存在于 `activity.created` 事件，不在 Activity 上

创建时 journal：`type: "activity.created"`，`source: { id: input.sourceId, kind: "source" }`，
`payload.data` 为完整 Activity 对象（[src/activity-service.ts](../src/activity-service.ts)
L55–70）。信封 schema：[event-envelope.schema.json](contracts/event-envelope.schema.json)
`source` 为 `{id, kind}` 且 `additionalProperties: false`（L42–50）；
`activity.created` 的 inline data 引用 Activity 1.0.0（L336–357）。

事件持久化：[src/store.ts](../src/store.ts) `listEvents`（L817–828）按
`correlation_id` 取 envelope JSON，没有「按 activity id 取 creating source」的
专用索引；[src/routing.ts](../src/routing.ts) `why()`（L200–232）只找
`routing.decided`，不投影 source。

Web 产品页不渲染来源（`web/app.js` 无 `source` 字段）。设计 demo 有「来源」kv
（`web/design-demos/direction-a-console.html` 等），**那是 mock，不是 Activity
契约字段**——此即 docs/05 §3.1 所引外部发现 #4。

### 1.3 路由只看 context × Provider，Activity 属性不参与

[src/routing.ts](../src/routing.ts) `candidatesByContext` 按 `home/away/dnd`
硬编码目标（L37–57）。`routeActivity(context, providers)`（L90–134）签名不含
Activity；`RoutingService.decide(activity)`（L171–198）只用
`activity.correlation_id` / `activity.id` 写 ledger，决策本身取
`this.store.getContext().context` 与 inventory。过滤条件：allowlisted、
reliability ∈ {high, medium}、output 含 requiredOutput、可选 integration_mode
（L71–88）。空候选回落 `activity-inbox`，再没有则拒绝。

时维度现状：context 仅 `home | away | dnd`（[src/types.ts](../src/types.ts)
L20–26），由 owner `POST /v1/context` 写入（[src/gateway.ts](../src/gateway.ts)
L487–496）。**没有 presence 生产者**，没有按设备在线/屏前的感知。

端维度现状：配对设备表只有 `label/role/target/scopes`（[src/store.ts](../src/store.ts)
L323–333）；`deviceTargets` 仅 `"web-surface" | "mac-notification"`
（[src/types.ts](../src/types.ts) L112–113）。`pair.request` 只收
`type, device_id, label`（[src/gateway.ts](../src/gateway.ts) L939）。
Provider 清单有 `kind/input/output/integration_mode`（[src/providers.ts](../src/providers.ts)
L5–32；[devices.yaml](../devices.yaml)），那是目录级能力，不是某台已配对设备
在接入时声明的 profile。docs/15 §6 已把「设备 profile 接入时声明」留位，字段未定义。

下发：[src/gateway.ts](../src/gateway.ts) `broadcastActivity`（L1091–1124）按
`device.target ∈ routing.targets` 且 `activity:view` 推送**完整** `activity`
对象。没有按设备裁剪 body 的呈现档位。

### 1.4 呈现一律全文；通知最小信息未落地

- ntfy：`title: activity.title`, `message: activity.body`，外加一个「确认收到」
  http action（[src/adapters/ntfy.ts](../src/adapters/ntfy.ts) L38–52）。
  `priority` 仅配置级可选，不读 Activity 属性。
- Mac：`terminal-notifier` / `osascript` 同样发 title+body
  （[src/adapters/mac-notifier.ts](../src/adapters/mac-notifier.ts) L59–79）。
- Tab5：解析 `id/title/body/status/created_at`，忽略其它 JSON 键
  （[firmware/tab5/main/octo_network.c](../firmware/tab5/main/octo_network.c)
  L271–307）。`valid_activity_status` 接受 `unread/read/acknowledged/dismissed`
  （L219–222）；`activity_is_visible` 对 `read`/`dismissed` 隐藏，**对
  `acknowledged` 仍显示**（L214–216）。

docs/11 §7（L146）与 docs/16 §1（L38–42）均写明「通知默认最小信息」尚未反映到
adapter。`activity:view` 今日即完整正文（docs/15 §7-4）。

### 1.5 `activity.status="acknowledged"` 与事件 `activity.acknowledged` 无 producer

状态转换：[src/activity-service.ts](../src/activity-service.ts) 只有
`unread → read`（`markRead` L83–104）与 `unread/read → dismissed`
（`dismiss` L106–127）。`updateActivityStatus`（[src/store.ts](../src/store.ts)
L715–744）可被传入任意 `ActivityStatus`，但**没有调用方传入 `"acknowledged"`**。

列表：[src/store.ts](../src/store.ts) L710 排除 `read`/`dismissed`，若将来写入
Activity 级 `acknowledged`，它会像 unread 一样留在收件箱。

点击/回调：[src/activity-service.ts](../src/activity-service.ts)
`acknowledgeDelivery`（L157–183）只 `upsertDelivery(..., "acknowledged")`，
事件类型是 **`activity.delivered`**，payload `status: "acknowledged"`。
HTTP 回调（[src/gateway.ts](../src/gateway.ts) L463–477）返回
`delivery_status: "acknowledged"` 与**未改写的** `activity_status`。
HMAC 只签 `channel:activityId`（[src/callbacks.ts](../src/callbacks.ts) L10–12）。

信封里的死事件：`activity.acknowledged` 在 type 枚举中（event-envelope L29；
[src/types.ts](../src/types.ts) L55）。其 then 分支要求 `source.kind=owner`
且 `source_trust=owner`（event-envelope L395–413）。Surface 允许的事件类型
**不含** `activity.acknowledged`（L118–125：仅
`activity.delivered/read/dismissed`、`pairing.requested`、`reply.received`）。
即便有人想让 ntfy 回调发该事件，现行 schema 也会拒。

[contracts/README.md](contracts/README.md) L40–47 已记录上述差距，并声明正式
收窄或补 producer 归本立项、同一次评审裁决。

### 1.6 delivery 没有与 Activity `read` 对应的终态

delivery 枚举：`unknown | pending | delivered | acknowledged | failed`
（activity.schema.json L112–114；types.ts L10–15）。`markRead` 不更新
`deliveries[]`。Activity 已 read 后，各 Surface 的 delivery 仍停在
delivered/acknowledged。广播侧靠下发 `activity.updated` + 客户端按
Activity.status 隐藏（固件 `activity_is_visible`；Web 同类逻辑），delivery
行本身无 `read`/`cleared`。

### 1.7 版本协商几乎不存在；未知字段对校验器是拒绝，对部分客户端是忽略

- WS `hello`：`protocol_version: "1.0.0"`，`authentication: ["pair.request", "auth"]`，
  **无 capability、无 schema 版本表**（[src/gateway.ts](../src/gateway.ts) L785–789）。
- 事件/Activity/inventory 的 `schema_version` 均为 const `"1.0.0"`；
  `payload_version` 同为 `"1.0.0"`（[src/events.ts](../src/events.ts) L76–88）。
- 契约测试明确：未知版本拒绝、未声明字段拒绝
  （[tests/contracts.test.ts](../tests/contracts.test.ts) L91–99）。这就是
  `additionalProperties: false` 的真实语义——**不是**「旧客户端可透明接受新增字段」。
- 固件用 cJSON 按名取值，**多余键忽略**；但新的 `status` 枚举值会被
  `valid_activity_status` 当成 malformed 丢掉（octo_network.c L219–282）。
- `assertOnlyKeys` 在 REST/WS 入站侧拒绝多余键（gateway.ts L389、L939 等）。

### 1.8 弱通道已有的唯一「action」是无副作用 ack

ntfy 与 Mac 回调都只走 `acknowledgeDelivery`。`reply.received` 落 test-inbox
且 `side_effect_allowed: false`、`action_risk: L0`
（[src/activity-service.ts](../src/activity-service.ts) L200–208）。
没有结构化 options，没有 `decision.drafted`，没有 action_id/nonce 消费态。
docs/16 §3.2 已把这些列为 v1.5b 对**本立项**的依赖，而非已实现。

### 1.9 与本方案相关、但不在本阶段解决的已实现事实

- Decision Ledger：`routing.decided` 只记 `activity_id/targets/reasons`
  （routing.ts L187–194）；`octo why` 可读。
- Owner 字段在 Activity/Provider 级存在，Device 级无归属人（Q6：单人优先，
  按人路由不在本次升版）。
- E0 Web/CLI 人批已实现；E1 ticket 未实现（docs/15 §8）。
- 手表 v1 是 ntfy 镜像，ledger 只能证明投到 `ntfy-mobile`（docs/16 §1）。

---

## 2. 三维模型：事 × 端 × 时（拟议；A2）

路由与呈现是**一次纯函数决策**，输入为冻结快照，输出可复现、可写入
`routing.decided`。

```text
decide(activity_attrs, device_profiles, context_snapshot, providers)
  → { channels, targets, presentation_by_target, action_policy_by_target, reasons }
```

同一组输入必须得到同一组输出（确定性）。reasons 按下面 §2.5 的优先级
**从高到低**追加，先写约束（拒绝/封顶）再写偏好（排序），延续现行
`约束：` / `偏好：` 前缀（routing.ts L59–69、L100–108）。

### 2.1 事（Activity 属性；创建时写入，路由时只读）

创建时由 source adapter / `POST /v1/events`（升版后的 allowlist）提供；缺省
必须是网关填的闭集默认值，禁止「未设=未定义」。使用时路由与 adapter **只读**，
不得因投递失败回写事属性。

字段闭集见 §3。`source` 的存储形态见 §4 两案，不在本节预选。

### 2.2 端（设备 profile；接入时声明，使用时消费）

接入与使用是两个触发时机（docs/05 §3.1；docs/15 §6 留位）。本次升版定义
profile 字段，写入**已配对 Device 记录**，不塞进 Provider inventory（inventory
仍是目录级能力，devices.yaml / provider-inventory 1.x 的 kind/output 继续做
通道资格检查）。Device.`target` 只表示该设备走哪条 **Provider 通道**
（今日闭集 `web-surface | mac-notification`，[src/types.ts](../src/types.ts)
L112–113；[src/store.ts](../src/store.ts) L328），**不是**呈现/action 的编址键：
多台 Device 可以共享同一 `target`（devices 表只对 `id` 唯一，L323），
`broadcastActivity` 今日正是按 `device.target ∈ routing.targets` 扇出
（[src/gateway.ts](../src/gateway.ts) L1091–1124）。升版后的决策输出必须按
§2.4 的 `endpoint_id` 编址，禁止再把共享 Provider id 当成逐设备 policy 的 key。

拟议 Device profile（全部闭集枚举；接入时声明，缺省如下）：

| 字段 | 语义 | 闭集 | 缺省（旧设备 / 未声明） |
|---|---|---|---|
| `form_factor` | 形态，对齐 Provider `kind` 的设备侧子集 | `computer \| mobile \| tablet \| wearable \| ambient \| iot` | 由 `target` 推导：`web-surface`→computer，`mac-notification`→computer；ntfy 通道不是 Device.target，不写在 Device 上 |
| `occasion` | 工作 / 生活场合 | `work \| life \| mixed` | `mixed` |
| `mobility` | 移动 / 固定 | `mobile \| fixed` | `web-surface`/`mac-notification`→`fixed` |
| `presentation_cap` | 该设备允许的最高呈现档 | `silent \| summary \| full` | `full`（与今日全文行为兼容；**不等于**通知默认最小信息已落地——那是 adapter 策略，见 §7.3） |
| `auth_class` | 服务端可验证的认证强度 | `weak \| strong` | `weak`。`strong` 仅当该设备持有 owner token 或未来「已批准强设备」证明；**客户端 Face ID 布尔值不算**（docs/11 §7） |

声明路径（拟议，施工合同落地）：

1. 仅当本次 WS 会话按 §6.2.2 选出的 `session.capabilities` 含 `device_profile`
   时，`pair.request` 可带可选 `profile` 对象；旧客户端或不带该 capability 的
   会话不带 → 用上表缺省。现行 1.0 `assertOnlyKeys` 只收 `type/device_id/label`
   （gateway.ts L939）；未在 hello 里声明新协议的网关若收到 `profile` 会拒。
   故 **客户端不得在看到新 hello 声明前发送 `profile`**；capability 与协议升版
   必须同批（与 docs/15 对 `enrollment` 字段的要求同构）。校验成功后的规范化
   `profile` 必须与 requested protocol/capabilities 写入**同一** pairing 行
   （`pairings.requested_profile`，§6.2.2.1）；批准不得从 `ClientSession` 内存恢复。
2. owner 人批（E0）或未来 E1 自动批时，可显式覆盖 profile 字段。写入 Device 的
   **唯一**优先级是 **owner override > `requested_profile` > §2.2 缺省**；
   请求方自报的 `auth_class=strong` **无效**，不得进入 `requested_profile`，只由
   owner override 或网关凭证写入。每字段记录审计来源（§6.2.2.1）。
3. 使用时：`broadcastActivity` / adapter publish 按 §2.4 的 `endpoint_id` 读取
   该设备或通道的 profile/cap，计算 per-endpoint 呈现与 action 策略。同一
   `web-surface` 通道下的两台 Device 必须能得到两套独立结果。

Provider 通道（`ntfy-mobile`、`activity-inbox`）不是 Device 行。它们的呈现封顶
由通道策略给出，编址为 `channel:<provider.id>`（§2.4）。通道默认 cap：

| Provider.id（通道） | 默认 `presentation_cap` | 有无 Device 行 |
|---|---|---|
| `web-surface` | `full`（屏幕 Surface，不是通知） | 有；每台 Device 一个 `device:<id>` |
| `mac-notification` | `summary`（通知类通道，§7.3） | 有；每台 Device 一个 `device:<id>` |
| `ntfy-mobile` | `summary` | 无 Device 行；唯一 `channel:ntfy-mobile` |
| `activity-inbox` | `silent` | 无 Device 行；唯一 `channel:activity-inbox` |

这是通道策略不是 Device profile，避免把未配对的 ntfy topic 伪装成已声明设备。
设备自己的 `presentation_cap` 仍按上表缺省写入 Device 行；**有效档**取
`min(事方请求, 设备 cap, 通道 cap, 敏感度封顶, context 封顶)`。因此 R-home 的
Mac 通知有效档是 `summary` 而不是 `full`（通道 cap 更严）。

### 2.3 时（运行时 context；使用时读取）

本期**只消费已实现的** `context ∈ {home, away, dnd}`。presence / 屏前 / 勿扰
系统层是另立项的生产者（docs/05 M2：context 信号来源另行立项）。本文给
presence 留输入槽（`presence: unknown | at-surface | away-from-surface`），
默认 `unknown`，决策函数在 `unknown` 时**不得假装已知**，不得改变现有
home/away/dnd 约束。

context 约束（保持现状语义，升版后仍是硬约束）：

| context | 通道约束（已实现，拟议保持） | 呈现封顶（拟议） |
|---|---|---|
| `home` | 仅 Web 与 Mac 本地，排除移动推送 | 不因 context 单独降档 |
| `away` | 仅 receiver-only 移动推送 | 通道默认 summary（§7.3） |
| `dnd` | 禁止外部呈现，只留 Activity 收件箱 | 强制 `silent` |

紧急度**不得**突破 dnd 与敏感度封顶（无 break-glass，除非将来 owner 另裁）。

### 2.4 决策输出与端点编址

升版后 `routing.decided` payload 在现有 `activity_id/targets/reasons` 上增加
（具体 JSON 形状进 schema 合同）。**`targets` 不再是 Provider id 列表**；
Provider 通道与具体 recipient 必须分开编址，否则同一 `web-surface` 下的
owner Web 与访客 Desk 无法得到不同呈现/action policy。

#### 2.4.1 `endpoint_id` 语法（稳定、唯一、可落地）

当前模型里有两套身份，不得混用：

| 身份 | 来源 | 唯一性 | 用途 |
|---|---|---|---|
| **通道** `channel_id` | Provider.`id`（devices.yaml / inventory） | inventory 内唯一（[src/contracts.ts](../src/contracts.ts) L90–91） | allowlist、可靠度、output、context 候选、adapter 调用 |
| **设备** `device_id` | Device.`id`（[src/store.ts](../src/store.ts) L323 PK） | 全局唯一 | 配对、session、delivery.`surface_id`、WS 扇出 |
| **端点** `endpoint_id` | 下面闭集语法 | 决策输出内唯一 | 呈现档、action policy、broadcast、ledger/`why` 的 key |

```text
endpoint_id = "device:" <device_id> | "channel:" <channel_id>
device_id   = Device.id            // 今日 TEXT PK；配对签发，不因 target 共享而合并
channel_id  = Provider.id          // ^[a-z0-9][a-z0-9-]{1,62}$
```

映射规则（确定性，禁止「或」）：

1. 已配对、未 revoke、持有 `activity:view` 的 Device → **必须**编为
   `device:<Device.id>`。其 `Device.target` 只用来找到对应 Provider 通道
   （资格检查），**不得**作为 `presentation_by_target` 的 key。
2. 没有 Device 行的通道（今日：`ntfy-mobile`、`activity-inbox`）→ **必须**编为
   `channel:<Provider.id>`。不得为 ntfy topic 伪造 Device 行。
3. 禁止第三种前缀，禁止用 `Device.target`、`Device.label`、socket 指针当 key。
4. 同一 `endpoint_id` 在一次决策的 `targets` 中最多出现一次。

#### 2.4.2 输出字段、key 与顺序

| 输出 | 语义 | key / 顺序 |
|---|---|---|
| `channels` | 允许调用的 Provider id 列表（adapter 入口）。空数组且 inbox 不在列 = 拒绝外部投递。 | 元素 = `channel_id`。顺序 = `candidatesByContext` 数组序 + 现有 preference 降序（routing.ts L37–57、L95–97）。去重，稳定平局不读时钟。 |
| `targets` | 允许扇出的 **endpoint_id** 列表。空数组 = 无 recipient。 | 元素 = `endpoint_id`。生成：按 `channels` 序展开；有 Device 的通道把合格设备写成 `device:<id>`，并按 `Device.id` 字典序升序；无 Device 的通道写一条 `channel:<id>`。 |
| `presentation_by_target` | 每个 **endpoint** 的有效呈现档 `silent \| summary \| full`。有效档 = min(事方请求, 设备 cap, 通道 cap, 敏感度封顶, context 封顶)。 | 键集 **必须等于** `targets` 集合；不得用 Provider id 当键。 |
| `action_policy_by_target` | 每个 **endpoint** 的 `draft_only \| none`。弱通道（receiver-only、未配对、`auth_class=weak`）一律 `draft_only`；无 actions 的 Activity 为 `none`。**不存在 `execute` 档**。 | 键集同样必须等于 `targets`。 |
| `reasons` | 人可读、稳定字符串；先约束后偏好；须含事/端/时各至少一条实际起作用的原因，或显式写「事维度未改变候选」。 | 不是决策结果的替代；矩阵期望不得写「见 reasons」。 |

`octo why` / `GET /v1/activities/:id/why` 必须回放 `channels`、`targets`、
两张 by_target 表。`historyForDevice`（gateway.ts L1080–1088）升版后以
`targets.includes("device:"+device.id)` 判断成员，**禁止**再
`targets.includes(device.target)`。

broadcast / adapter：

- `device:<id>`：只推到该 `device_id` 的 session，使用该 endpoint 的呈现档；
  不得把同 `Device.target` 的其它设备算进这一条。
- `channel:ntfy-mobile`：调用 ntfy adapter，服从该 endpoint 的呈现档。
- `channel:activity-inbox`：只持久化，不 publish。
- `silent` 且通道不是 inbox → 该 endpoint **不进入** `targets`（从而也不进
  by_target 表）。inbox 的 silent 仍进入 `targets`。

adapter 必须服从该 endpoint 的呈现档：`silent` 不 publish；`summary` 不得发送
`body` 全文；`full` 才发 title+body。

### 2.5 确定性优先级（高 → 低）

1. **硬拒绝（端 × 目录）**：未 allowlist、reliability 不在 {high, medium}、
   output 不含所需能力、设备已 revoke、缺少 `activity:view`。与现行
   `candidateAllowed` 一致。
2. **时约束**：`candidatesByContext`；dnd → 只 `activity-inbox` 且 silent。
3. **敏感度封顶（事 × 端）**：见 §3.2。可把某 target 的呈现降至 summary/silent，
   或从外部呈现里拿掉（仍可留 inbox）。**默认不**因敏感度把流量改写到「强认证
   设备」——那条是未启用的预留规则（§2.6）。
4. **呈现请求 × 设备/通道 cap（事 × 端）**：`min(requested, 设备 cap, 通道 cap, 上一步封顶, context 封顶)`。
   有效档为 silent 且 endpoint 不是 `channel:activity-inbox` → 该 endpoint 不进入
   `targets`（对应 `channels` 若已无任何 endpoint 则也不保留该通道，inbox 除外）。
5. **紧急度排序（事）**：在仍合格的候选上调整 preference，不复活被 1–4 拿掉的
   目标。`critical` 可以提高 ntfy/Mac 的通道 priority 映射，仍受 dnd/敏感度约束。
6. **回落**：无外部 endpoint → `channels=["activity-inbox"]`、
   `targets=["channel:activity-inbox"]`；inbox 未 allowlist → `channels=[]`、
   `targets=[]`。

同优先级内：保持 `candidatesByContext` 数组顺序 + 现有 preference 数值作为
稳定平局键，禁止随机、禁止读时钟。

### 2.6 预留规则槽（未启用，不是硬承诺）

槽名：`privacy_input_to_strong_auth`。

- 输入：`activity.sensitivity`、是否将产生需确认的输入、设备 `auth_class`。
- 若将来 owner **另行裁定启用**：高敏且需要输入的 Activity，外部呈现与输入只
  面向 `auth_class=strong` 的设备；弱设备最多 silent/summary 且 `draft_only`。
- **本期默认关闭**。关闭时决策不得把流量「强制」改到强设备，也不得在 reasons
  里写作成已启用。能力字段（`auth_class`、`sensitivity`）仍定义，以便启用时
  不必二次升版。

家庭成员过滤同理：Device 无归属人字段，Q6 约束不变；只在 reasons 预留「按人
过滤未启用」，不新增 Device.owner。

---

## 3. 事属性闭集与弱通道 actions（拟议；A3）

### 3.1 `urgency`（紧急度）

| | |
|---|---|
| 闭集 | `low \| normal \| high \| critical` |
| 缺省 | `normal` |
| 写入 | 创建时；之后不可变 |
| 消费 | 仅 §2.5 第 5 步排序，以及通知通道的紧急度映射（docs/16：ntfy priority 是消息紧急度，不得用 `away` 代替） |
| 不变量 | 不突破 dnd、不突破敏感度封顶、不授权副作用 |

### 3.2 `sensitivity`（敏感度）

| | |
|---|---|
| 闭集 | `low \| high` |
| 缺省 | `high`（未知来源按高敏处理，避免默认泄全文） |
| 写入 | 创建时；之后不可变 |
| 消费 | 封顶呈现：`low` 不额外降档；`high` 时，`auth_class=weak` 或共享场合（`occasion=life` 且非 owner 独占强设备）的外部通道 cap 不得超过 `summary`；inbox 仍存全文供强设备拉取 |

共享 Desk 访客不可看高敏正文（docs/11 §7）落在这一条：访客设备 `auth_class=weak` +
`occasion=life` → summary 或 silent，不得 `full`。这是呈现封顶，不是「改路由到
另一台强设备」。

### 3.3 `presentation`（请求档：silent / summary / full）

| 档 | 对外部通道的含义 | inbox |
|---|---|---|
| `silent` | 不 publish、不亮屏打断 | 持久化全文，等 owner 主动打开 |
| `summary` | 只发最小信息（§7.3）：标题可保留，**不发 body 全文**；锁屏预览按系统设置，adapter 不得主动塞正文 | 全文仍在权威对象里 |
| `full` | title + body，与今日行为相同 | 同左 |

Activity 上的字段是**请求档** `presentation_request`，缺省 `full`（兼容旧
source 只发 title/body 的意图）。有效档是决策输出，不回写 Activity，以免不同
Surface 互相覆盖。

`silent-summary-full` 与 docs/11「通知默认最小信息」、docs/16「手表承载真实内容
的前置」的关系见 §7：契约定义档位；adapter 施工不得早于本升版落地。

### 3.4 `actions`（结构化裁决选项）

```text
actions: Array<{
  id: string,          // 稳定 id，同一 Activity 内唯一；[a-z0-9-]{1,32}
  label: string,       // 给人看的短标签，1–40 字
  kind: "choice"       // v1 只允许 choice；禁止 url/tool/http-exec
}>
```

约束：0–3 项（ntfy 按钮上限）；空数组 ≡ 无裁决。创建时写入，不可变。选项消费
是**另一条** draft 记录，不改 Activity.actions。

`id` 在同一 Activity 内唯一。JSON Schema Draft 2020-12 **不能**可靠表达「数组
元素某字段唯一」：`uniqueItems` 比较的是整个对象，两条 `id` 相同但 `label`
不同的 action 仍会通过。因此唯一性由 reference semantic validator 强制，与
今日 `deliveries[].surface_id` / `providers[].id` 同构
（[src/contracts.ts](../src/contracts.ts) `duplicateKeyErrors`，L63–95；
[docs/contracts/README.md](contracts/README.md) L10–14）。施工时在
`semanticErrors("activity")` 对 `actions` 调 `duplicateKeyErrors(..., "id", "/actions")`。
JSON Schema 可另加 `uniqueItems` 作 defense-in-depth，**不得**当作本不变量的
唯一门禁。重复 id 反例与命令见 §6.6 / §8.1。

### 3.5 弱通道 actions 一律 draft（硬不变量，无例外）

docs/16 §3.2 已删「低风险直接生效」。本方案升格为契约不变量：

1. 凡 `integration_mode=receiver-only`、签名回调、未配对通道、`auth_class=weak`
   的设备，对 `actions[]` 的点击/提交 **必须** 生成
   `security.side_effect_allowed=false` 且 `action_risk ∈ {L0, L1}` 的 **draft**
   记录，不得调用工具、不得 approve pairing、不得把回复注入带工具的真实 Agent
   会话（docs/03 R5）。
2. 拟议事件类型 `decision.drafted`（随 §6 一次升版进入 event-envelope，
   **生产者是 docs/16 v1.5b / docs/11 T3，不是本阶段**）：
   - `source.kind=surface` 或 `gateway`（网关代收弱回调时），`source_trust=untrusted`；
   - payload 至少含 `activity_id, action_id, request_id, nonce, expires_at, group_id, side_effect_allowed=false`；
   - 同组任一选项被消费后，**原子作废同组全部选项**；
   - 强确认另绑目标产品/宿主/会话/请求（docs/11 §7），那是 T3 的事。
3. 现行 ntfy/Mac「确认收到」不是 action 裁决，仍只记 delivery `acknowledged`，
   继续 `side_effect_allowed=false`。不得把 ack 回调扩成执行入口。
4. HMAC（v1.5b 施工时）须绑定 `activity_id + action_id + request_id + expires_at + nonce`；
   现状只签 `channel:activityId`（callbacks.ts L10–12），**不够**证明选了哪一项。
   本方案钉契约；实现留给 v1.5b。

没有「弱通道 + 低风险 = 直接执行」的开口。

---

## 4. Owner choice 1 · `source` 存储形态（两案并列；A4）

问题：demo 有「来源」kv，Activity 无字段；`activity.created` 事件已有
`envelope.source`（§1.2）。R4 要求存储形态待裁决，不预设补字段。

两案都不改变「信封 `source` 由网关按认证上下文构造、客户端自报无效」
（contracts/README.md 安全边界）。`POST /v1/events` 的来源 id 仍是网关写入的
allowlisted Provider（今日为 `webhook`）。

### 4.1 案 S1 — Activity 冗余字段

在 Activity 对象与 `activities` 表增加：

```text
source: { id: provider_id, kind: "source" }
```

`kind` 对 Activity 级来源固定为 `"source"`（Surface/owner/gateway 不作为
Activity 的来源）。`id` 必须能在 Provider inventory 里解析。

| 路径 | 行为 |
|---|---|
| 写 | `create()` 把 `input.sourceId` 同时写入 Activity.source 与 `activity.created` 信封 source。双写在同一函数、同一 SQLite 事务内（今日 create 已是同步写库 + append journal；须把两处纳入同一事务或可恢复幂等，避免「有行无事件 / 有事件无字段」）。 |
| 读 | 列表、详情、WS `activity.created`、demo「来源」kv 直接读 `activity.source`。 |
| 查询/索引 | `CREATE INDEX activities_source_id ON activities(source_id)`（正规化列，不是 JSON 表达式）。`why` 不必反查事件。 |
| 审计一致性 | 不变量：每个 Activity **恰好一条** `activity.created`；`activity.source.id ==` 该唯一信封的 `source.id`。`count ≠ 1`（含多条相同 `source.id`）不得回填。门禁：fixture + 校验器在 create 后比对。若日后允许「更正来源」，必须追加 `activity.updated` 并保留原 created 事件（append-only）。 |
| 迁移 | **fail-closed，禁止 `source.id="unknown"`，禁止默认 webhook**。详见 §4.1.1。回滚走 §6.5 备份恢复，**不以 DROP COLUMN 当主回滚**（与 §6.5「加列回滚用备份，不用 DROP COLUMN 赌数据」一致）。 |
| 1.x 兼容 | 新字段只出现在 Activity schema 新版本。对 `protocol_version=1.0.0` 客户端 **下投影**：剥掉 `source` 与其它新字段，改写 `schema_version="1.0.0"` 再下发。不得指望旧 Ajv 校验器忽略新键（§6.3）。 |
| 利 | 读路径简单；列表/索引/UI 不必 join 事件；与 demo kv 同构。 |
| 弊 | 双写一致性成本；Activity 与信封重复；漏回填会造成「UI 有来源、ledger 无」或相反。 |

#### 4.1.1 案 S1 回填：预扫描、事务、失败证据、回滚

今日 `create()` 先 `store.createActivity` 再 `journal.append(activity.created)`
（[src/activity-service.ts](../src/activity-service.ts) L54–71），**不是**同一
SQLite 事务；`events` 表也没有 `subject_id` 列（[src/store.ts](../src/store.ts)
L378–385）。因此「找不到唯一 created 事件」是可达状态，不能靠写
`source.id="unknown"` 蒙混——`unknown` 不在 [devices.yaml](../devices.yaml)
allowlist，也违反「`source.id` 必须是显式 allowlisted Provider」。

**预扫描（只读，零 DDL）**，对 `activities` 每一行**先计数，只有 `count == 1`
才能继续**；`count == 0` 或任意 `count > 1` 都必须在任何 DDL / 回填之前非零
停止。不得从多条同源事件中任选一条（不得 `ORDER BY occurred_at LIMIT 1`，
不得按相同 `source.id` 折叠成一条）。

1. 在 `events.envelope_json` 上**计数** `type="activity.created"` 且
   `json_extract(envelope_json,'$.subject.id') = activities.id` 的事件
   （施工阶段若已按 §4.2 落地 `subject_id` 列则改用该列；预扫描不得依赖尚未
   ADD 的列）。令 `count` 为该计数；`source_ids[]` 为各条信封 `source.id`
   （缺省则记 `null`，不去重）。
2. `count == 0` → 失败原因 `missing_created_event`。该行停止，不进入步骤 4。
3. `count > 1`（**包括**全部 `source.id` 相同、部分相同、或缺失）→ 失败原因
   `duplicate_created_event`。该行停止，不进入步骤 4。不再使用
   `conflicting_created_source` 作为「仅 id 不一致才失败」的开口。
4. **仅当 `count == 1`** 时，取这一条唯一事件再检查：
   a. 信封缺少可解析的 `source.id` → `source_id_missing`。
   b. `source.id` 不在当前 allowlisted Provider（`ProviderRegistry` 加载的
      devices.yaml）→ `source_not_allowlisted`。
   c. `source.kind ≠ "source"` → `source_kind_not_source`。

任一条失败：把 `{activity_id, reason, created_event_count, source_ids[]}` 写到
迁移报告（stdout / 约定日志），**exit 非零**；**不** `ALTER`、**不**写
`source_id` 新列、**不**启动网关。不得写 `unknown`，不得填 `webhook`。

全部通过（每一行都是 `count == 1` 且步骤 4 通过）：`BEGIN IMMEDIATE`；ADD
正规化列（`source_id TEXT` 等，DEFAULT 仅用于 DDL 形状、回填值必须来自该唯一
created 事件）；按该唯一事件 UPDATE；COMMIT。中途失败 ROLLBACK，保持无新列
或事务前形状。

施工后的 `create()` 必须把 Activity 行与 `activity.created` 放进**同一个**
`database.transaction`（与今日 pairing 路径同构，store.ts L477–495），避免再
产生孤儿行。

### 4.2 案 S2 — 事件投影

Activity 1.x 对象**不**增加 `source`。权威仍是 `activity.created` 信封的
`source`。需要展示或过滤时，由服务端投影：

```text
source_of(activity_id) =
  the unique event where type=activity.created AND subject.id=activity_id
  → envelope.source
  若 count ≠ 1（0 或多条，含相同 source.id）：失败，不得取 first / min(occurred_at)
```

| 路径 | 行为 |
|---|---|
| 写 | 维持现状：只写信封。禁止再复制到 Activity。 |
| 读 | 网关在 REST/WS 的**非 Activity 契约**附加物（例如 `activity.created` 消息已带 `event.source`，Web 可读 event 而非 activity）或单独 `GET /v1/activities/:id/source`。不得假装 Activity JSON 里有该字段。 |
| 查询/索引 | **不得**写 `CREATE INDEX events(type, subject_id)` 假装该列已存在。今日 `events` 列为 `event_id, correlation_id, type, occurred_at, envelope_json`（store.ts L378–385），`subject.id` 只在 JSON 里。采纳路径见 §4.2.1。可选**非契约**投影表 `activity_source_projection(activity_id, source_id)` 不是 Activity schema 的一部分，不得经 `validateContract("activity")`。 |
| 审计一致性 | 单一权威：journal。投影表丢失可从事件重建。不变量：投影 ⊆ created 事件。 |
| 迁移 | Activity 表零变更。events 表按 §4.2.1 加提取列或表达式索引。若做投影表，从 journal 全量重建；回滚 = 恢复备份（投影表可 DROP，events 新列仍走备份，与 §6.5 一致）。 |
| 1.x 兼容 | Activity **不增加 `source`**，但同批升版仍会增加 urgency 等字段，故 1.0.0 客户端仍须走 §6.2 / §6.3 下投影；不得写成「S2 则旧客户端完全无感知」。新客户端读 event 或 `GET /v1/activities/:id/source`。demo「来源」kv 的产品化要改 UI 读路径，而不是等字段。 |
| 利 | 无双写；与「source 由网关构造」同构；Activity schema 更小。 |
| 弊 | 列表页 N+1 或必须非契约投影；过滤「某来源的未读」不能只靠 activities 表；容易有人后来又把字段塞回 Activity，造成第三次演进。 |

#### 4.2.1 `source_of` 可执行投影与 events 索引（采纳正规化列）

`source_of(activity_id)` 的执行路径：

```sql
SELECT envelope_json FROM events
 WHERE type = 'activity.created' AND subject_id = ?
 ORDER BY occurred_at ASC;
```

运行时必须先 `COUNT(*)`；只有 `count == 1` 才读取那一行的 `envelope.source`。
`ORDER BY` 不是从重复行里挑一条的许可证——`count > 1`（含相同 `source.id`）
与 `count == 0` 一律按 §4.1.1 fail-closed。

因当前表无 `subject_id`，施工合同必须 **ADD 提取列**，不得引用不存在的列：

1. `ALTER TABLE events ADD COLUMN subject_kind TEXT;`
2. `ALTER TABLE events ADD COLUMN subject_id TEXT;`
3. `UPDATE events SET subject_kind = json_extract(envelope_json, '$.subject.kind'), subject_id = json_extract(envelope_json, '$.subject.id');`
4. 预检：`SELECT event_id FROM events WHERE subject_kind IS NULL OR subject_id IS NULL` 非空 → 迁移非零退出，不建索引、不启动网关。
5. `CREATE INDEX events_type_subject ON events(type, subject_id);`
6. 之后 `appendEvent` 同步写入这两列（值来自信封已有的 `subject`，不是新契约字段）。

等价备选（不采用为默认，仅当施工合同明示）：JSON 表达式索引
`CREATE INDEX events_type_subject_json ON events(type, json_extract(envelope_json, '$.subject.id'));`
查询改用同一 `json_extract` 谓词。默认仍是正规化列，避免每次扫描 JSON。

验收：迁移后用 `source_of` 对每条 Activity 取**唯一** created source；`count == 0`
或 `count > 1`（含多条相同 `source.id`）按 §4.1.1 同款 fail-closed（S2 不写
Activity.source，但投影/索引仍不得假装成功，也不得任选一条）。

### 4.3 两案都要满足的不变量

- 客户端自报 `source` **无授权效力**；入站仍 `assertOnlyKeys` + 网关填写。
- `source.id` 必须是显式 allowlisted 的 Provider（今日 webhook/cli 经同一
  source token）。
- 不得引入第二种「来源」语义（例如把 Device.label 当来源）。
- 本文件不选择 S1 或 S2。

---

## 5. Owner choice 2 · `acknowledged` 死状态 / 死事件（两案并列；A5）

问题：schema 与类型有 `activity.status="acknowledged"` 和事件
`activity.acknowledged`，实现不产生；ack 只在 delivery 层；delivery 无 read
终态（§1.5–1.6）。

共同不变量（两案都不得破坏）：

```text
acknowledged ≠ read ≠ approve
```

- **delivery.acknowledged**：某 Surface 上的显式点击/回调（R7）。无回调则为
  unknown/delivered/failed，**不是**已读。
- **Activity.read**：人已阅读的权威态；由持有 `activity:read` 的已配对
  Surface 调用 `markRead`（今日即此）。read 的隐藏是 presentation policy，
  不是 read 的定义（docs/06）。
- **approve**：配对或 owner 授权（pairing.approved / 未来 T3 强授权），**不是**
  Activity 生命周期状态。点击通知、点 action、标已读，都不是 approve。

### 5.1 两案共用的 delivery 终态补齐

缺口是「Activity 已 read/dismissed 后，delivery 行仍停在 delivered/acknowledged」。
两案都增加 delivery.status 值（随一次升版进入 schema）：

| delivery.status | 含义 | 谁写入 |
|---|---|---|
| `unknown` / `pending` / `delivered` / `failed` | 保持现状 | 网关投递 |
| `acknowledged` | 该 Surface 显式点击/回调；**不**改 Activity.status 为 read | `acknowledgeDelivery` |
| `read`（新） | 该 Surface 已获知 Activity 权威态为 read | `markRead` 成功后，对非 `failed` 的 delivery **fan-out upsert** |
| `dismissed`（新） | 该 Surface 已获知 Activity 权威态为 dismissed | `dismiss` 成功后同样 fan-out |

`acknowledged_at` 仍只在进入 `acknowledged` 时置位，后续变为 `read`/`dismissed`
**保留**该时间戳（store.ts 今日 upsert 已有「非 ack 不覆盖 acknowledged_at」
的 CASE，L761–764，可沿用）。**1.0 Activity schema 不能表达这条语义**：
今日 `delivery` 的 allOf 在 `status ≠ acknowledged` 时要求 `acknowledged_at: null`
（[activity.schema.json](contracts/activity.schema.json) L120–137）。因此升版必须
改 schema，而不是只改 prose：

| 新 delivery.status | `acknowledged_at` |
|---|---|
| `acknowledged` | 必为 date-time（与 1.0 相同） |
| `read` / `dismissed` | date-time **或** null：非 null 当且仅当该 surface 曾经 acknowledged；升版后的状态迁移不得把已有时间戳打成 null |
| `unknown` / `pending` / `delivered` / `failed` | 必为 null |

正反例见 §6.6。`read`/`dismissed` 是 **吸收终态**：迟到的 ack 回调不得把
delivery.status 从 `read`/`dismissed` 打回 `acknowledged`（今日
`acknowledgeDelivery` → `upsertDelivery` 无条件覆盖 status，store.ts L746–765、
gateway.ts L463–477，这条路径可达）。迟到 ack 的处理见 §5.3.2（两案共用：
no-op，200，不改 status，不丢已有 `acknowledged_at`）。

对应关系：

```text
Activity.status = read        ⇒ 各非 failed delivery → delivery.status = read
Activity.status = dismissed   ⇒ 各非 failed delivery → delivery.status = dismissed
delivery.status = acknowledged ⇏ Activity.status 变为 read
delivery.status = acknowledged ⇏ approve
```

固件/Web 仍以 **Activity.status** 决定是否隐藏（现状）。delivery.`read` 是给
ledger、跨端对账和 receiver-only 通道的终态，不把 ntfy 的点击升级为已读。

### 5.2 案 A — 收窄删除

从 **Activity** 权威状态与 **事件类型** 中删除死项，ack 只留在 delivery。

| 项 | 收窄后 |
|---|---|
| Activity.status | `unread \| read \| dismissed`（删除 `acknowledged`） |
| 事件 `activity.acknowledged` | 从 event-envelope type 枚举、`$defs`、types.ts `eventTypes` 删除 |
| `activity_acknowledged_data` | 删除 |
| SQLite CHECK | 迁移去掉 `'acknowledged'`；历史行若有（今日生产路径不应有）视为脏数据，迁移前扫描，非空则停 |
| 固件 `valid_activity_status` | 施工合同时改为三值；在此之前，旧固件接受四值是无害的（收不到该值） |
| 消费者 | 1.0.0 客户端若仍把 `acknowledged` 列为合法 Activity.status，下投影永远不发该值；新 schema 校验遇到该值应失败 |

Activity 状态机：

```text
unread → read | dismissed
read → dismissed     （保持今日「已读仍可关闭」若实现允许；若今日 markRead 后 dismiss 可行则保持）
dismissed 为终态     （store.ts L724–726 已禁止恢复）
```

delivery 状态机：§5.1。点击只走 `acknowledgeDelivery`，事件仍为
`activity.delivered` + payload `status:"acknowledged"`（与今日 journal 形态一致，
docs/16 T5 证据口径可继续用）。

| | |
|---|---|
| 利 | 契约与实现合一；消灭「枚举里有、从来没人写」的陷阱；与 R7「ack 在通道侧」同构；envelope 里 owner-only 的 `activity.acknowledged` 定义本就和弱回调对不上（§1.5），删掉可避免错误补 producer。 |
| 弊 | 对 1.0.0 是枚举收缩（破坏性）；glossary 写 Activity 生命周期含 acknowledged（docs/06 L13），升版时要改术语表（那是后续施工合同，本阶段不改）；若有外部消费者按四值穷举，需要发布说明。 |
| 迁移 | 读时：若发现 Activity.status=`acknowledged`（不应存在）→ 视为 `unread` 并记审计事件后改写，或停止迁移报错（施工合同二选一，须在 IMPL-PROMPT 写死；本方案推荐 **停止报错**，因为当前写入路径不产生该值，出现即数据损坏）。回滚：恢复 1.0.0 schema 文件 + 备份（§6.5）。 |
| 兼容 | 见 §6。旧客户端继续接受四值无妨；新网关不生产即可。 |

### 5.3 案 B — 补 producer

保留 Activity.status=`acknowledged` 与事件 `activity.acknowledged`，补上**网关**
生产者，并修正信封安全约束（今日要求 owner source，与弱回调矛盾）。

拟议语义：Activity.`acknowledged` = 「至少一处 Surface 给出显式交互，但尚未
read」。它是权威生命周期上的中间态，**仍不是 read，更不是 approve**。

生产者（唯一）：`acknowledgeDelivery` 在把 delivery 标为 acknowledged 之后，
若 `activity.status === "unread"`，则按 §5.3.2 在同一 SQLite 事务内：

1. CAS：`UPDATE activities SET status='acknowledged' ... WHERE id=? AND status='unread'`；
2. append `activity.acknowledged` 的**新版本**形状（§5.3.1），不得让 Surface
   直接发该 type（不扩 surface allowlist）。
3. payload 在新版本必须带 `surface_id`（今日 `activity_acknowledged_data` 只有
   `activity_id`/`status`，event-envelope L595–602），以便审计是哪一条 delivery
   触发了权威态变化。

状态机：

```text
unread → acknowledged | read | dismissed
acknowledged → read | dismissed
read → dismissed（若保持）
dismissed 终态
unread → read 仍允许（强 Surface 直接标已读，不必先 ack）
```

`markRead` 无论从 unread 还是 acknowledged 进入 read，都 fan-out delivery.`read`
（§5.1）。列表查询继续排除 read/dismissed，故 acknowledged 的 Activity **仍出现
在收件箱**（与固件 `activity_is_visible` 对 acknowledged 显示一致）。这是产品
语义：手机点了「确认收到」，桌上 Tab5 仍应看到直到有人标已读。

| | |
|---|---|
| 利 | 与 docs/06「Activity 生命周期含 acknowledged」对齐；收件箱能区分「从未交互」与「点过但没读」；不必收缩枚举。 |
| 弊 | 必须改 event-envelope 的 owner-only 约束，否则无法合法生产；权威 ack 由**第一条**弱回调升级，可能把 ntfy 误触写成「已确认」中间态（仍 ≠ read，但 UI 若展示不当会误导）；多一个状态要测。 |
| 迁移 | 历史 Activity 全是 unread/read/dismissed，无需回填。可选：若某行已有 delivery.acknowledged 且 Activity 仍 unread，是否回填为 acknowledged——须在施工合同写死；本方案要求 **一次性、可关** 的回填开关，默认关（避免把旧误点变成新语义）。 |
| 兼容 | 旧固件已接受 Activity.status=acknowledged 并显示；Web 若只判断 read/dismissed 隐藏，行为兼容。**事件** `activity.acknowledged` 不是「对新客户端才存在的新 type」——1.0 枚举已包含它，但形状不兼容，见 §5.3.1。 |

#### 5.3.1 案 B 与 1.0 信封：承认已有 type，禁止伪装成 1.0

`activity.acknowledged` **已经**在 1.0 type 枚举中
（[event-envelope.schema.json](contracts/event-envelope.schema.json) L29；
[src/types.ts](../src/types.ts) L55）。1.0 的 then 分支要求
`source.kind="owner"` 且 `source_trust="owner"`（event-envelope L395–413）。
拟议生产者是 gateway、触发输入是 untrusted Surface 回调，**不能**写成 1.0
合法实例，也**不能**靠「旧客户端忽略未知 type」过关——对 1.0 校验器来说这是
已知 type、错误形状，会直接失败。

| 版本 | 合法形状 | 谁生产 |
|---|---|---|
| **1.0.0** | `schema_version="1.0.0"`；`source.kind=owner`；`source_trust=owner`；payload `{activity_id, status:"acknowledged"}`；无 `surface_id` | 今日实现**不生产**（§1.5）。journal 若出现，按 1.0 只读解析。 |
| **新版本** | `schema_version="<new>"`；`source={id:"gateway", kind:"gateway"}`；`source_trust=untrusted`；`action_risk=L0`；`side_effect_allowed=false`；payload **必含** `surface_id` | 仅网关 `acknowledgeDelivery` 在 CAS 成功时生产。 |

规则（可判定）：

1. **禁止把新形状伪装成 1.0**：新网关生产的该事件必须带新 `schema_version`；
   1.0 校验器校验新形状必须失败（fixture §6.6）。不得改写
   `source.kind=owner` 来骗过旧校验器。
2. **1.0 客户端（WS 或 REST 选 1.0.0）抑制该事件**：不下发、不出现在 REST
   响应的 `event` 字段。Activity.status=`acknowledged` 仍可出现在 1.0 Activity
   JSON（1.0 status 枚举已含该值）。回调 HTTP 响应继续返回
   `delivery_status` / `activity_status`，不附带新事件信封。
3. **旧 journal 按自身 `schema_version` 只读解析**：1.0 行用 1.0 校验器；新行
   用新校验器。append-only，不把历史 1.0 owner/owner 行改写成 gateway 形状。
4. **新校验器不把 1.0 owner/owner 当作合法新生产实例**（`schema_version="<new>"`
   + owner/owner → 失败）。重放历史只走该行自己的版本。
5. Surface allowlist 仍不含 `activity.acknowledged`（1.0 L118–125 已如此）。

#### 5.3.2 案 B 多写：同一 SQLite 事务、CAS、幂等、补偿

今日 `acknowledgeDelivery` 是 `upsertDelivery` 之后再 `journal.append`
（activity-service.ts L157–183），`append` 写 `events` 行再写 jsonl
（[src/events.ts](../src/events.ts) L101–106）。案 B 再加 Activity 状态升级后，
任何一步单独成功都会造成「delivery 已 ack、Activity 已升级、事件缺失」或相反。

**共同事务边界**（等价可恢复协议只允许下面这一条）：

`deliveries` 行 + `activities` 行 + `events` 行必须在同一个
`database.transaction` / `BEGIN IMMEDIATE` 里提交（与 pairing 的
store.ts L477–495 同构）。jsonl 是提交**之后**的可重建副本
（`EventJournal.reconcileJsonl`，events.ts L117–119），**不是**第三份权威。
HTTP 200 只在 SQLite COMMIT 之后返回。jsonl 失败：记日志并 `reconcileJsonl`，
不得在 sqlite 未提交时返回成功。

**CAS**

```sql
UPDATE activities
   SET status = 'acknowledged', updated_at = ?
 WHERE id = ? AND status = 'unread';
```

`changes() = 1` 才 append **一条** `activity.acknowledged`。`changes() = 0`
表示已不是 unread（另一事务已升级，或已 read/dismissed）→ 不写该事件。

**幂等键**

| 键 | 作用 |
|---|---|
| `(activity_id, surface_id)` | 已有 deliveries PK。同一 surface 重复 ack：不覆盖原始 `acknowledged_at`，不写第二条 delivered-ack 事件。 |
| `(activity_id, type=activity.acknowledged)` | 每个 Activity 最多一条权威 ack 事件。事务内先查 `events`（或将来 `subject_id` 列）；已存在则不再 insert。 |

**场景表（唯一预期）**

| 场景 | SQLite | HTTP | 禁止结果 |
|---|---|---|---|
| 并发两个 callback、同一 surface | IMMEDIATE 串行；第一笔 ack delivery + 可能 CAS；第二笔命中幂等键，no-op | 两笔均可 200 | 两条 `activity.acknowledged`；两条不同的 `acknowledged_at` |
| 并发两个 callback、不同 surface | 两笔都可 ack 各自 delivery；CAS 只有一笔成功，只一条权威事件 | 200 | 权威状态写两次；事件数 > 1 |
| 重复 callback | delivery 已 acknowledged → 零行变更 | 200，返回当前 `delivery_status`/`activity_status` | 假成功新事件 |
| Activity 已 `read` / `dismissed`，或该 delivery 已是 `read`/`dismissed` | **吸收态**：不改 Activity，不把 delivery 打回 `acknowledged`，不写 `activity.acknowledged` | 200 no-op | 终态回退 |
| `journal.append` / `validateContract` 失败 | 整事务 ROLLBACK | 5xx，客户端可重试 | delivery 已 ack 但无事件 |
| 进程在 COMMIT 前崩溃 | SQLite 回滚 | 无 200 | 半写 |
| 进程在 COMMIT 后、jsonl/HTTP 前崩溃 | sqlite 为权威；重启 `reconcileJsonl`；客户端重试走幂等 | 重试 200 | 「事件缺失」的假成功（以 sqlite `events` 为准，不是 jsonl） |

没有单独的补偿事件：失败靠回滚，成功靠幂等重试。不得在事务外先 ack delivery
再「尽力」补 Activity/事件。

### 5.4 对照（不选择）

| | 案 A 收窄删除 | 案 B 补 producer |
|---|---|---|
| Activity.acknowledged | 删除 | unread 后首个 delivery ack 升级 |
| 事件 activity.acknowledged | 删除 | 网关生产；修正 source 约束 |
| delivery.acknowledged | 保留（点击） | 保留（点击，并可能触发权威升级） |
| Activity.read | markRead | markRead |
| delivery.read / dismissed | 两案都加（§5.1） | 同左 |
| approve | 无关 | 无关 |

---

## 6. 一次性 schema 升版边界（拟议；A6）

### 6.1 纳入本次升版的对象（一份契约合同，一次评审）

必须同批，禁止拆成「先加字段再改状态机」：

1. **Activity schema** `schema_version` 从 const `1.0.0` 升到新 const（建议
   `1.1.0`，由施工合同钉死）。新增 §3 事字段；按 §9 D1 加入或不加入
   `source`；按 §9 D2 收缩或保留 `status` 枚举；delivery 增加 `read`/`dismissed`。
2. **event-envelope** 同步升 `schema_version` 与 `$id`。按 D2 删除或修正
   `activity.acknowledged`；新增 `decision.drafted`（§3.5）；`routing.decided`
   payload 增加 §2.4 字段；`activity.created` inline data 改为引用新 Activity
   schema。
3. **provider-inventory schema 与正式 `devices.yaml` 实例**同步升新 const：即使本次
   不增 Provider 字段，也要把 `$id`、schema `schema_version` const、根目录
   `devices.yaml` 的每个实例版本、fixtures、加载验证与回滚作为同一原子升级边界，
   防止 schema/实例半升版。详见 §6.5.1。
4. **WS `hello` 与 REST 版本选择**（同一版本闭集与下投影，见 §6.2）：
   `protocol_version` 升到与契约一致的新 const；hello 增加 `capabilities` 闭集与
   `activity_schema` / `event_schema` 声明。REST **不**依赖 hello；WS 客户端输入
   见 §6.2.2，**不是**未定义的「capability 交集」。
5. **入站 allowlist**：`POST /v1/events`、`pair.request` / `auth` 的
   `assertOnlyKeys` 扩到新可选键——仅当**所选协议版本**为新版本（REST 看
   §6.2.1，WS 看 §6.2.2 的 `session.protocol_version`）。旧网关或 1.0.0 选择下
   继续拒新键。
6. **types.ts / 校验器 / golden fixtures**（施工阶段，不在本文落地）。
7. **Device 列**：profile 五列（`form_factor` / `occasion` / `mobility` /
   `presentation_cap` / `auth_class`，DEFAULT 对齐 §2.2 旧设备缺省）与
   `profile_source TEXT NOT NULL`（每字段来源 JSON）；另加
   `protocol_version TEXT NOT NULL DEFAULT '1.0.0'` 与
   `capabilities TEXT NOT NULL DEFAULT '[]'`（JSON 数组）。pairings 表加可空
   `requested_protocol_version` / `requested_capabilities` /
   `requested_profile`（规范化 JSON 或 NULL），供批准前暂存。权威在 SQLite
   行，不在 `ClientSession`。
8. **events 提取列** `subject_kind` / `subject_id`（§4.2.1；S1 回填预扫描也可
   用 JSON 提取，但 S2 查询路径必须有正规化列或明示的表达式索引）。

明确**不**纳入本次升版（避免顺手第二次演进）：

- provider-inventory **业务字段**（端 profile 在 Device，不在 inventory）。但其
  `$id` / `schema_version` 与正式 `devices.yaml` 实例仍按 S3 owner record 同批升版，
  这属于版本原子性，不代表新增 inventory 业务字段。
- Device.owner / 按人路由（Q9 无关，Q6 backlog）。
- E1 `approved_via`、enrollment ticket、pairing.approved 的 source 约束
  （docs/15：那是 E1 自己的信封升版；若 E1 与本升版时间重叠，**合并成一次**
  envelope 升版，但 E1 语义仍由 E1 合同定义，本文不代写 Q9）。
- `decision.confirmed` / 工具转交（T3）。
- presence 生产者、真实感知。
- ntfy tags/click、CLI 默认 title（docs/05 backlog，独立小项）。

### 6.2 版本协商（WS 与 REST 同一矩阵）

支持的协议版本闭集与 Activity / event-envelope 的 `schema_version` 对齐
（1.0.0 与 `<new>`；`<new>` 由施工合同钉死，本文建议 `1.1.0`）。**不能**只让
客户端看 hello：今日 `POST /v1/events`、`GET /v1/activities`、read/dismiss
等 REST 路径没有 WS session（gateway.ts L386、L668、L685、L704）。

拟议 `hello`（新协议版本）：

```text
{
  type: "hello",
  protocol_version: "<new>",          // const，与信封 schema_version 对齐策略由施工合同钉
  authentication: ["pair.request", "auth"],
  capabilities: ["device_profile", "presentation_tiers"],  // 闭集；E1 将来加 "enrollment"
  activity_schema: "<new>",
  event_schema: "<new>"
}
```

#### 6.2.1 REST 选择算法

REST 与 WS 落在**同一闭集** `{1.0.0, <new>}` 与同一套 §6.2.3 下投影上；**输入
字段不同**。REST 按下列顺序取**第一条出现的值**。WS **不读** HTTP 头，按
§6.2.2 从首包 JSON 计算。

1. 请求头 `Octoooo-Protocol-Version: <semver>`（精确匹配闭集中的一项）。
2. `Accept: application/vnd.octoooo+json; version=<semver>`，或
   `application/vnd.octoooo.v<semver>+json`。
3. 已认证 Device 行上持久化的 `protocol_version`（由 §6.2.2 的成功 pairing 批准
   或成功 `auth` 写入；仅 Device 行。source-token 的 `POST /v1/events` 没有这项）。
4. **缺省 `1.0.0`**。

冲突：头与 Accept 都出现但值不同 → `400`，`code=version_conflict`，不写库。

**已升版网关**对它**实际解析到**的未知 / 不在闭集版本选择（含未来版本）→
**fail-closed**：REST `406`，`code=unsupported_protocol_version`，body 含
`requested` 与 `supported` 数组。响应回显 `Octoooo-Protocol-Version: <selected>`
（含缺省 1.0.0 的成功响应）。单次 REST 头只作用于该响应，**不得**回写 Device
持久化版本。

**406 不是未升版旧网关的行为。** 当前 HEAD 的 `POST /v1/events`
（gateway.ts L386–432）只读 bearer 与 body 键，**不读**
`Octoooo-Protocol-Version` / Accept 版本参数；Node 对未被代码读取的请求头忽略。
合法 1.0 body（`title`/`body`/`correlation_id`）即使附带未知版本头仍 create 并
**201**。多余 body 键走现行 `assertOnlyKeys` → **400**，不是 406。不得把 406
写成旧网关的追溯承诺。

**新客户端在收到明确版本回显之前不得发送新形状。** 回显指：REST 响应头
`Octoooo-Protocol-Version`，或 WS `hello` 含 `capabilities` + `activity_schema`
+ `event_schema`，或 WS `auth.ok` 按 §6.2.2 回显所选版本。缺少上述任一声明时：
只发送合法 1.0 请求（REST body 仅三键；WS `pair.request`/`auth` 仅现行键），
或在本地中止、不发。不得预期旧网关以 406 拒绝新版本选择。

受影响 REST（同一算法，缺省 1.0.0）：

| 方法 / 路径 | 今日坐标 | 1.0 下投影对象 |
|---|---|---|
| `POST /v1/events` | gateway.ts L386 | 响应中的 Activity、Event、`routing` |
| `GET /v1/activities`（默认同步与 `scope=history`） | L668 | `activities[]`（今日无独立 GET `/:id`；列表元素与 read/dismiss 响应中的 activity 即详情形状） |
| `POST /v1/activities/:id/read` | L685 | Activity、Event |
| `POST /v1/activities/:id/dismiss` | L704 | Activity、Event |
| `GET /v1/activities/:id/why` | L499 | 决策回放；1.0 的 `targets` 投影为 `channels` |
| `POST /v1/callbacks/{ntfy\|mac}/:id/:sig` | L445 | 不附带新形状 `activity.acknowledged` 信封 |
| 其它返回 Activity/Event 的 REST | 如 replies 的 event | 按所选版本投影；无 Activity 的纯设备路径不改语义 |

`POST /v1/events` 的 `Content-Type` 若带 vnd 版本，必须与所选协议版本一致，
否则 `400`。1.0.0 继续 `assertOnlyKeys(["title","body","correlation_id"])`；
新版本才允许事属性可选键。该路径使用 source token，**不**要求先建立 WS hello。

| 所选版本 | 网关行为 |
|---|---|
| `1.0.0`（声明或缺省） | **下投影**为 1.0.0 形状再发送；不发新事件类型；案 B 的新形状 `activity.acknowledged` **抑制**（§5.3.1）；`pair.request`/`auth` 仍只允许旧键；REST 入站只收 1.0 键 |
| `<new>` | REST：本请求按上面 1–2 步显式选出 `<new>`。WS：`session.protocol_version` 按 §6.2.2 等于 `<new>`。发送新形状；允许对应可选键。**不**用「capability 交集非空」作分支。 |
| 未知未来版本 | 已升版网关拒绝（REST 406 / WS 关闭）；旧网关见上段，不承诺 406 |

E1 的 `enrollment` capability 不在本期实现；命名预留，避免两份合同抢同一字段
名（§7.2）。本期若客户端请求 `enrollment` → 按 §6.2.2 未知 capability 关闭。

#### 6.2.2 WS 客户端输入 grammar

今日事实：服务端连上即发 `hello`（gateway.ts L785–789：
`type/protocol_version="1.0.0"/authentication`，**无** `capabilities`、
**无** schema 声明）。未认证首包只有 `pair.request`（L811–813，
`assertOnlyKeys(["type","device_id","label"])`，L939）与 `auth`
（L815–817，`assertOnlyKeys(["type","device_id","token"])`，L1006）。
HTTP upgrade（L167–179）不读自定义头。因此客户端版本与 capability **只能**
从这两个首包的 JSON 字段进入，不能从 hello（那是服务端广告）或未定义的
「capability 交集」计算。

**服务端广告（不是客户端输入）**

1.0 hello 保持现状三键。升版 hello 为 §6.2 已写形状；`capabilities` **必须**
等于本期闭集 `["device_profile","presentation_tiers"]`（稳定顺序）。客户端
判定「这是已升版网关」当且仅当 hello **同时**含 `capabilities`（数组）、
`activity_schema`、`event_schema`。缺任一键 → 视为未升版：客户端只发 1.0 键，
会话强制 `protocol_version=1.0.0`、`capabilities=[]`，不发新形状。

**客户端输入字段（首包）**

| 字段 | 消息 | 约束 | 缺省 |
|---|---|---|---|
| `protocol_version` | `pair.request` 与 `auth` 可选 | 字符串，精确匹配 `{1.0.0, <new>}` | 省略：已有 Device 行则用其持久化值；否则 `1.0.0` |
| `capabilities` | 同上可选 | 字符串数组；元素必须 ∈ 本期闭集 `{device_profile, presentation_tiers}` 且 ⊆ 本次 hello.capabilities；禁止重复 | 省略：已有 Device 行则用其持久化数组；否则 `[]` |
| `profile` | 仅 `pair.request` 可选 | §2.2 对象 | 省略 → §2.2 缺省。仅当**本会话**所选 `capabilities` 含 `device_profile` |

未升版 hello：allowlist 仍是现行键（`pair.request` = `type, device_id, label`；
`auth` = `type, device_id, token`）。出现 `protocol_version` / `capabilities` /
`profile` → 与今日一样 `assertOnlyKeys` 拒绝（旧网关可达）。

已升版 hello：`pair.request` allowlist = 现行三键 + `protocol_version` +
`capabilities` + `profile`（`profile` 仍受下一步 capability 检查）。`auth`
allowlist = 现行三键 + `protocol_version` + `capabilities`。先解析字段并计算
`session.*`，再闸：`profile` 出现但 `device_profile ∉ session.capabilities` →
`capability_required`。即使所选是 `1.0.0` 也可显式带
`protocol_version="1.0.0"`；此时 `capabilities` 必须省略或 `[]`，非空 →
关闭，`code=capability_version_mismatch`，不写库。

**未知值（已升版网关，fail-closed，不持久化）**

| 输入 | 行为 |
|---|---|
| `protocol_version` 不在闭集（含未来版本、非字符串） | 关闭；`code=unsupported_protocol_version`；不写 Device / pairings |
| `capabilities` 非字符串数组，或含闭集外元素（含本期的 `enrollment`） | 关闭；`code=unsupported_capability` |
| 元素不在本次 `hello.capabilities` 内 | 同上，当作未知，**不得**静默丢掉后继续 |
| `profile` 出现但所选 capabilities 不含 `device_profile` | 拒绝；`code=capability_required` |
| `profile` 非对象，或含闭集外键，或某值不在 §2.2 对应闭集（含非字符串） | 拒绝；`code=invalid_profile`；不写 Device / pairings |
| 其它多余键 | `assertOnlyKeys` 拒绝 |

**会话选择（可判定；禁止「交集非空」）**

```text
hello_is_new ⇔ hello 同时含 capabilities / activity_schema / event_schema
requested_version =
  message.protocol_version            若字段出现
  else Device.protocol_version        若 Device 行已存在（含 DEFAULT '1.0.0'）
  else "1.0.0"
requested_caps =
  message.capabilities                若字段出现（去重，字典序）
  else Device.capabilities            若 Device 行已存在（含 DEFAULT []）
  else []

若 not hello_is_new:
  客户端不得带新键；session.protocol_version="1.0.0"；session.capabilities=[]
若 hello_is_new:
  requested_version 须 ∈ {1.0.0, <new>} 且 ∈ 服务端支持闭集，否则关闭
  requested_caps 每个元素须 ∈ 本期闭集且 ∈ hello.capabilities，否则关闭
  session.protocol_version = requested_version
  session.capabilities = requested_caps

send_new_shapes ⇔ session.protocol_version == "<new>"
allow_profile   ⇔ "device_profile" ∈ session.capabilities
```

`send_new_shapes` **只**由所选 `protocol_version` 决定。`capabilities` 只闸
入站可选键（`profile`；将来 `enrollment`），不参与「是否发新 Activity/Event
形状」的分支。空 capability 集 + `protocol_version=<new>` 仍发新形状、仍禁止
`profile`。

**持久化（首次 pairing / auth 成功之后）**

今日 `devices` 无版本列（store.ts L323–333）。升版 ADD：

- `devices.protocol_version TEXT NOT NULL DEFAULT '1.0.0'`
- `devices.capabilities TEXT NOT NULL DEFAULT '[]'`
- `devices.form_factor TEXT NOT NULL DEFAULT 'computer'`
- `devices.occasion TEXT NOT NULL DEFAULT 'mixed'`
- `devices.mobility TEXT NOT NULL DEFAULT 'fixed'`
- `devices.presentation_cap TEXT NOT NULL DEFAULT 'full'`
- `devices.auth_class TEXT NOT NULL DEFAULT 'weak'`
- `devices.profile_source TEXT NOT NULL DEFAULT '{"form_factor":"default","occasion":"default","mobility":"default","presentation_cap":"default","auth_class":"default"}'`
- `pairings.requested_protocol_version TEXT NULL`
- `pairings.requested_capabilities TEXT NULL`
- `pairings.requested_profile TEXT NULL`（规范化 JSON；NULL = 未声明）

Device 五列各带 §2.2 闭集 CHECK。`profile_source` 为每字段来源 JSON，值闭集
`owner_override | requested_profile | default`。旧行靠 DEFAULT 等于 §2.2 缺省
（今日两个 `Device.target` 的推导结果都是 computer / mixed / fixed / full /
weak）。

写入时机：

1. **`pair.request` 被接受**：把本次 `requested_version` / `requested_caps` /
   规范化 `requested_profile` 写入该 pairing 行，**同一** `createPairing` 事务
   （store.ts L477–495）。协议两列省略则 NULL（默认 1.0.0 / `[]`）；profile
   省略或规范化后为空对象则 `requested_profile` NULL。尚未有 Device 行，故
   这里不是 Device 持久化。细则 §6.2.2.1。
2. **pairing 批准成功**（`approvePairing`，store.ts L516–570 创建 Device）：
   把 pairing 的 requested protocol/capabilities 拷到 Device 两列；NULL →
   `'1.0.0'` / `'[]'`。profile 按 §6.2.2.1 优先级合并后写入五列与
   `profile_source`，与 Device INSERT/UPDATE **同一事务**。读取来源是 pairing
   行，不是 `ClientSession`。这是「首次 pairing 成功」的持久化点。
3. **`auth` 成功**（gateway.ts L1001–1036，Device 已存在）：若本条 `auth` 带了
   `protocol_version` / `capabilities`，校验通过后 **UPDATE** Device 两列
   （允许已配对设备重协商）；若省略，**不改列**，会话复用 Device 现值。
   `auth` **不**带 `profile`，**不**改 Device profile 五列。这是「首次 / 再次
   auth 成功」的协议持久化点。hello **不写库**。

旧 Device 行 ADD COLUMN 后靠 DEFAULT 变成 1.0.0 / `[]` / §2.2 profile 缺省，
与未声明客户端兼容。

**断线重连**

客户端再发 `auth`：省略协议两字段 → `session.*` = Device 列（复用上次成功值，
含 profile）。带字段 → 走上面校验，成功则覆盖 Device 的 protocol/capabilities
列并用于本会话；**不**改 profile 列。连到未升版网关时仍只发 1.0 三键，不得因
客户端本地记得曾选 `<new>` 就发新键。

`pair.request` 之后、批准之前断线或网关进程重启：待批 pairing 以 SQLite 为准。
owner `GET /v1/pairings` 与 `POST /v1/pairings/:code/approve` 必须能读到
`requested_profile`；重复 `pair.request` 走 §6.2.2.1 幂等比较。
`session.pendingCode`（gateway.ts L975）只用于向仍连接的 socket 推
`pairing.approved`，**不是** profile 或 protocol 的权威。

**服务端回显**

| 消息 | 回显 |
|---|---|
| `hello` | 广告：服务端支持的 `protocol_version` / `capabilities` / schema。不是本会话已选项。 |
| `pairing.required` | 1.0 形状保持现状。所选为 `<new>` 时附加 `protocol_version` 与 `capabilities`（已接受的请求值），以及规范化后的 `requested_profile`（NULL 则省略该键）。这是 staging 回显，不是 Device profile。 |
| `pairing.approved` | 现状字段保持。所选为 `<new>` 时附加将写入 / 已写入 Device 的 protocol/capabilities，以及 **最终已接受** profile（owner override 合并后）。 |
| `auth.ok` | 所选为 `1.0.0` 时保持今日形状（L1022–1031：`type` + `device`）。所选为 `<new>` 时必须附加 `protocol_version`、`capabilities`、`activity_schema`、`event_schema`（与所选协议对齐），且 `device` 含最终已接受 profile。随后 `sync` 的 Activity/Event 按 `send_new_shapes` 决定是否新形状。 |

新客户端把 `auth.ok`（或新 `hello` 声明）当作「可以发送/接收新形状」的回显。
未收到前只走 1.0。任何响应里的 profile 对象必须是服务端规范化结果，禁止回显
客户端原文。拒绝 / 过期 / 校验失败不得附带 Device profile。

#### 6.2.2.1 `pair.request.profile`：durable staging、批准复制、回显

今日 `handlePairRequest` 持久化的 pairing 只有 `code/device_id/label` 与时间
字段（gateway.ts L934–970；store.ts L335–342、L476–495）；`ClientSession` 只有
`pendingCode`（gateway.ts L47–52、L975）。`approvePairing` 从 SQLite pairing
行读 `device_id/label`（store.ts L516–570）。升版后 profile 必须走同一 durable
路径，不能只活在会话内存。

**闭集校验（入站）**

`profile` 仅 `pair.request` 可选。已升版且 `allow_profile` 时：

- 必须是 JSON 对象（非数组、非字符串、非 null）。
- 键 ⊆ `{form_factor, occasion, mobility, presentation_cap, auth_class}`；
  `additionalProperties` 拒绝。
- 每个出现的值必须是 §2.2 对应闭集的字符串（`form_factor` 六值、`occasion`
  三值、`mobility` 两值、`presentation_cap` 三值、`auth_class` 为 `weak` 或
  `strong`）。
- 失败：拒绝，`code=invalid_profile`，不写 `pairings` / `devices`。
- `profile` 出现但 `device_profile ∉ session.capabilities`：已有
  `capability_required`，同样不写库。
- 未升版 hello：现行 `assertOnlyKeys` 拒 `profile`（与协议新键相同）。

**规范化（写入 `pairings.requested_profile` 之前）**

1. 丢掉 `auth_class` 键：请求方自报无论 `weak` 或 `strong` 都无授权效力，
   **本列永不包含 `auth_class`**。非法枚举已在上一步拒绝，不会被规范化放行。
2. 其余已出现的键按固定序保留：`form_factor`、`occasion`、`mobility`、
   `presentation_cap`。
3. 省略 `profile`、或规范化后为空对象 → 存 SQL NULL。
4. 规范序列化：UTF-8 JSON、无多余空白、上述键序。这是幂等比较与日志的唯一
   形状。

**缺省**

`requested_profile` NULL 表示批准时按 §2.2 缺省填 Device。`form_factor` /
`mobility` 的推导依赖 Device.target，而 target 在 owner 批准时才选定
（gateway.ts L523–527），**禁止**在 `pair.request` 时把未知 target 的缺省写死
进 pairing 行。批准时用本次 body.`target`：`web-surface` → computer / fixed，
`mac-notification` → computer / fixed；`occasion=mixed`；
`presentation_cap=full`；`auth_class=weak`。

**幂等重复 `pair.request`**

比较元组（均已规范化）：

```text
(device_id,
 label,
 requested_protocol_version 或隐式 "1.0.0",
 requested_capabilities 或隐式 [],
 requested_profile 规范 JSON 或 NULL)
```

同一 `device_id` 存在未批准且未过期 pairing 时：

- 元组相等 → **幂等**：不换 `code`、不刷新 `expires_at`、不改 requested_*，
  返回同一 `pairing.required`。
- 元组不等 → 同一事务内 DELETE 该 device 的未批准行 + INSERT 新行（新 code、
  新 TTL、新 requested_*），与今日 store.ts L477–495 同构。
- 未批准但已过期：视作不存在，走 INSERT。
- 已配对且未 revoke：仍 409（gateway.ts L943–945），不改 pairing / Device。

**同一事务写入 staging**

`createPairing` 的 `BEGIN`/`database.transaction` 必须同时写入
`code/device_id/label/requested_at/expires_at` 与
`requested_protocol_version` / `requested_capabilities` /
`requested_profile`。禁止先插入 pairing 再另开事务补 profile。禁止把 profile
只挂在 `ClientSession` 上当作批准输入。

**批准复制与唯一优先级**

`approvePairing` 创建或 `ON CONFLICT` 更新 Device（store.ts L537–549）时，在
**同一事务**内写入 profile 五列与 `profile_source`。权威输入 = SQLite pairing
行 + owner POST body。进程重启后 owner 仍用 `GET /v1/pairings`（L577–581）读
待批行再 `POST /v1/pairings/:code/approve`（L517–541）；这两条路径必须能读到
`requested_profile`。

owner 批准 body 升版 allowlist = `role, scopes, target, profile`（今日 L523
三键；`profile` 可选）。owner 的 `profile` 闭集与 `pair.request` 相同，但
**允许 `auth_class=strong`**。未知键或未知枚举 → HTTP 400、
`code=invalid_profile`，pairing 仍 pending，不写 Device。

每字段最终值（可判定，禁止第三条路径）：

```text
value(field) =
  owner.profile[field]                         若批准 body 出现该键
  else pairing.requested_profile[field]        若 JSON 非 NULL 且含该键
                                               （auth_class 跳过本支：
                                                requested_profile 不含该键）
  else §2.2 缺省（用本次 body.target 推导）

source(field) ∈ {owner_override, requested_profile, default}
  对应上面实际命中的那一支
```

优先级钉死为 **owner override > requested_profile > §2.2 缺省**。hello、
`ClientSession`、事后 `auth`、客户端自报 `auth_class` 都不得成为来源。
`auth_class=strong` 只允许 `source=owner_override`（或将来网关凭证路径，本期
无该证明则只有 owner 显式键）。

`profile_source` 存五键 JSON，键序与上相同，每值 ∈ 来源闭集。revoke 后重配对
走 `ON CONFLICT ... DO UPDATE` 时，五列与 `profile_source` 一并更新，仍在该
事务内。

**拒绝 / 过期不落 Device profile**

- 过期：`approvePairing` 今日抛「配对码已过期」（store.ts L533–535）→ 不
  INSERT/UPDATE Device，不写 profile 列。pairing 行可保留历史
  `requested_profile`，但那不是 Device 权威。
- 从未批准直至 TTL：不创建 Device；若该 `device_id` 已有旧 Device（revoke
  后重配对失败/放弃），旧行 profile 不得被这次未批准 pairing 覆盖。
- 今日无独立 reject 接口。若施工合同另加 reject，同样禁止把
  `requested_profile` 复制到 Device。
- 入站校验失败的 `pair.request` 不插入 pairing 行。

**回显（只回显已接受值）**

| 消息 | profile |
|---|---|
| `pairing.required` | `<new>` 回显规范化 `requested_profile`（staging，NULL 则省略）。1.0 不附。不得把尚未批准的值标成 Device profile。 |
| `pairing.approved` 与 POST approve 200 | `<new>` 回显 Device **最终**五字段；可附 `profile_source`。1.0 保持现状字段。 |
| `auth.ok` | 1.0 保持 L1022–1031。`<new>` 的 `device` 含最终 profile。 |
| `GET /v1/pairings` | owner 待批列表含 `requested_profile`，供审批界面覆盖。 |
| `GET /v1/devices` | owner 已批准设备含最终 profile。 |
| 关闭 / 400 / 过期错误 | 不附 Device profile。 |

禁止回显客户端原文（尤其是被丢掉的 `auth_class=strong`）。

**敏感日志边界**

- 允许记录规范化后的 `requested_profile` / 最终 profile（闭集枚举）。
- 禁止把原始 `pair.request` JSON、pairing `code`、token、`token_hash` 与
  profile 打进同一条未脱敏日志（沿用 gateway.ts L923–931 的 redact）。
- `pairing.requested` 事件 payload 今日为 `{device_id, label, expires_at}`
  （gateway.ts L986–989）。1.0 形状不变；新版本可附加规范化
  `requested_profile`，**不得**附 code/token。
- `pairing.approved` 新版本 payload 可附最终 profile + `profile_source`，值
  必须从 SQLite COMMIT 之后的 Device 行回读，不得用请求内存。

**迁移 / 回滚（本阶段只定义，不创建 schema / 代码 / fixture 文件）**

- `ALTER TABLE devices ADD` 五列与 `profile_source`，均有 DEFAULT；
  `ALTER TABLE pairings ADD requested_profile TEXT NULL`。旧 pairing 行 NULL
  = 未声明；旧 Device 行 = §2.2 缺省。禁止回填 `"unknown"`。NULL 合法，无需
  预扫描停机。
- 回滚走 §6.5 备份恢复，不以 DROP COLUMN 当主回滚。
- CHECK 闭集与应用层校验双写；损坏的 `requested_profile` JSON 在批准时
  fail-closed（400/5xx，不写 Device），不得静默当缺省。

**施工合同可判定验收（本阶段只写文字）**

1. 合法 `<new>` `pair.request` 带 `capabilities:["device_profile"]` 与
   `profile:{occasion:"work",presentation_cap:"summary"}` → pairing 行
   `requested_profile` 为规范 JSON，含这两键、不含 `auth_class`。
2. 提交后重启网关，owner 只 POST `role/scopes/target`（无 profile）→
   Device.`occasion=work`、`presentation_cap=summary`，其余按该 target 的
   §2.2 缺省；对应 `profile_source` 为 `requested_profile` 或 `default`。
3. owner body 另带 `profile.presentation_cap="silent"` → 该字段为 silent 且
   source=`owner_override`；未覆盖键仍按第 2 步。
4. 客户端 `auth_class="strong"` → 入库无该键；Device.`auth_class=weak` 且
   source=`default`，除非 owner 显式写 `strong`。
5. 过期或从未批准 → `devices` 无该次 pairing 写入的新行 / 无对旧行 profile
   的覆盖（批准前 snapshot 比对）。
6. 相同比较元组的重复 `pair.request` 不换 code；只改 `presentation_cap` 则
   新 code，旧 pending 行删除。
7. `pairing.required` 不把 Device profile 标成已批准；`auth.ok` `<new>` 回显
   最终 Device profile，不回显客户端原文。

#### 6.2.3 1.0 下投影（REST 响应与 WS 帧共用）

对 Activity：剥除 §3 新字段与（若 D1=S1）`source`；`schema_version` 写回
`"1.0.0"`；`status` 若为案 A 已删除的值则本升版根本不生产。对 Event：只发送
1.0 type 枚举内、且形状满足 1.0 then 分支的信封。对 delivery 新枚举值：

| 新 status | 1.0 投影 |
|---|---|
| `read` / `dismissed` | 若 `acknowledged_at` 非 null → `acknowledged`；否则 → `delivered` |
| 其余 1.0 已有值 | 原样 |

`routing` 对象：1.0 响应只保留 `context/targets/reasons/event_id`，其中
`targets` **下投影为 `channels`（Provider id 列表）**，以保持旧客户端把
`targets` 当通道 id 的现有语义（今日 routing.ts L98、gateway.ts L425–429）。
新字段 `channels` / by_target 表不对 1.0 出现。新客户端读 `targets` 为
endpoint_id 列表。

### 6.3 `additionalProperties: false` 不是透明扩展

[tests/contracts.test.ts](../tests/contracts.test.ts) L96–99 已经锁死：在 1.0.0
schema 上多任何未声明键 → `valid: false`。因此：

- **禁止**写「旧客户端会忽略新字段所以 1.0.0 可加 optional」。Ajv 路径会拒绝。
- **禁止**把 `additionalProperties: false` 改成 `true` 来冒充兼容。
- 合法兼容只有：（a）新 `schema_version` const + 新 schema 文件；（b）网关对
  1.0.0 客户端下投影，剥除新键、把 `schema_version` 写回 `"1.0.0"`；（c）1.0.0
  校验器继续只吃 1.0.0 实例。
- 固件/浏览器「按名取值、多余键忽略」只能当作 **I/O 容错**，不能当作契约承诺，
  也不能替代下投影——因为同一 JSON 还会进 `validateContract` 与其它严格消费者。

新 schema **仍然** `additionalProperties: false`。未知字段在新版本上同样拒绝。

### 6.4 未知字段 / 未知事件

| 方向 | 规则 |
|---|---|
| 新网关 ← 旧客户端 | 入站无新字段；按 1.0.0 填缺省（urgency=normal、sensitivity=high、presentation_request=full、actions=[]、profile 缺省） |
| 新网关 → 旧客户端 | 下投影；未知（对新客户端而言的）事件类型不对 1.0.0 连接发送 |
| 旧网关 ← 新客户端 | 现行网关忽略未知版本头（gateway.ts L386–432 不读版本选择），多余 body 键走 `assertOnlyKeys` → 400 而非 406。新客户端在收到版本回显 / 新 hello 声明前不得发新形状；缺声明时只发合法 1.0 或本地中止（§6.2.1 / §6.2.2） |
| 新客户端 ← 未知未来字段 | 严格校验失败则丢弃该对象并记日志，不得「尽力解析」进权威状态 |
| 未知事件 type | 1.0.0 枚举外的 type：旧校验器失败；新客户端若协议已钉闭集，同样失败。禁止开放式 type |

案 A 删除的 `activity.acknowledged`：新网关永不生产；若 journal 历史出现该 type
（今日实现不写），只读重放时用只读兼容表解析，不得再 validate 为新 schema 合法
生产事件。

案 B：**不要**把该 type 当「新事件」交给 1.0「未知 type」规则。1.0 已认识该
type 但其合法形状是 owner/owner；新形状走 §5.3.1 抑制，而不是当成未知 type
下发。

### 6.5 迁移与回滚

| 步骤 | 要求 |
|---|---|
| 备份 | 升版施工前走现有 backup 入口；无备份不得 ALTER |
| SQLite | 加列必须有 DEFAULT，对应 §3 缺省与 §2.2 缺省；Device profile 五列与 `profile_source` 用 DEFAULT；`pairings.requested_profile` ADD NULL（旧行 = 未声明，不回填）；案 A 改 CHECK 前扫描 status；案 S1 回填 source 走 §4.1.1 fail-closed；events 提取列走 §4.2.1 |
| Journal | append-only 不改写旧行；新事件用新 schema_version；读路径按事件自己的 schema_version 选校验器 |
| 双跑 | 不允许两个网关版本写同一库。升版窗口单写 |
| 回滚 | （1）停网关；（2）恢复备份库与 1.0.0 schema 文件及 `devices.yaml`；（3）禁止「只回代码不回库」。加列回滚用备份，不用 DROP COLUMN 赌数据 |
| 失败 | 迁移脚本非零即停，不启动网关 |
| Provider inventory 实例 | 见 §6.5.1：schema `$id` / const 与根目录 `devices.yaml` 实例同批升版；加载、fixture、备份、回滚和防半升版门禁都在施工边界 |

#### 6.5.1 `devices.yaml` / provider-inventory 实例

运行时启动加载并 `validateContract("provider-inventory")`
（[src/providers.ts](../src/providers.ts) L42–49；gateway.ts L151）。正式实例是
仓库根目录 [devices.yaml](../devices.yaml)，`schema_version: 1.0.0`。

**S3 owner 绑定选择：升 provider-inventory 的 `$id` / `schema_version`，并与
`devices.yaml` 实例同批切换。** 理由不是业务字段变化，而是 owner 要求三份 schema
一次性升版；必须用同一提交、同一验证窗口避免严格 validator 下的 schema/实例半升版。

施工边界：

1. 加载路径保持 `ProviderRegistry.fromFile(config.providerInventoryPath)`。
2. 升版后 focused gate：用**已同步改为新 const** 的 devices.yaml 跑 inventory
   校验必须绿；网关启动不得因 inventory 失败。
3. 反例门禁：inventory schema 已升而 devices.yaml 未升、或实例已升而旧 schema
   校验，二者都必须失败；不得把任一半升版当兼容成功。
4. 版本/fixture：保留 1.0.0 inventory 历史 fixture，并增加新 const 的正式实例
   正例；根目录 devices.yaml 每个 `schema_version` 必须与新 schema const 一致。
5. 备份与回滚：备份集包含 sqlite + schema 文件 + `devices.yaml`。回滚恢复这
   三样。即使 yaml 本轮无 diff，也禁止「回代码不回 yaml」。

本次不增加 inventory 业务字段。将来若另加字段，仍需另立合同；不得借本次仅版本
原子性升级偷带字段。失败时恢复旧 schema + 旧 yaml，不得让正式实例在新 validator
下假绿。

### 6.6 Golden fixtures（升版施工的验收物，本阶段只定义）

至少包含：

**正例**

- `activity-1.0.0-unread`：现行合法实例，新校验器应因 `schema_version` 拒绝
  （证明不是同一份 schema 偷偷变肥）。
- `activity-<new>-defaults`：只给旧 required 字段 + 新 schema_version，其余靠
  缺省补齐后合法。
- `activity-<new>-summary-high-sens-actions`：高敏、summary 请求、2–3 个 choice
  actions。
- `event-routing-decided-<new>`：含 `channels`、endpoint_id 形状的 `targets`、
  与 `targets` 键集相等的 presentation/action_policy 表。
- `event-decision-drafted-<new>`：`side_effect_allowed=false`。
- 按 D2：案 A 则有「Activity.status=acknowledged → 新校验失败」；案 B 则有
  合法 **新版本** `activity.acknowledged`（gateway / untrusted / 含 surface_id）。
- `delivery-<new>-read-keeps-acknowledged_at`：status=`read` 且
  `acknowledged_at` 为 date-time（曾经 ack 再 read）。
- `delivery-<new>-read-without-ack`：status=`read` 且 `acknowledged_at=null`
  （从未 ack 直接 markRead）。

**反例（必须失败）**

- 1.0.0 实例多一个未声明键。
- 新实例 `side_effect_allowed=true` 的 surface/draft 事件。
- `actions[].kind` 为 `tool` / `http-exec`。
- 弱通道决策输出 `action_policy=execute`（该值不得进入枚举）。
- 未知 `schema_version`。
- 案 A：新 Activity 带 status=`acknowledged`。
- 把 `additionalProperties: false` 的 1.0.0 schema 拿去校验带新字段的 JSON →
  失败（回归，防止有人改 false 换绿）。
- 案 B：新形状 `activity.acknowledged`（gateway/untrusted）用 **1.0 校验器** →
  失败；同一 JSON 却标 `schema_version="1.0.0"` → 失败。
- `delivery-1.0.0-read-with-acknowledged_at`：1.0 校验器必须失败（证明保留
  时间戳不能靠 1.0 else=null）。
- `delivery-<new>-delivered-with-acknowledged_at`：新校验器失败。
- `activity-<new>-duplicate-action-ids`：两条 `actions[].id` 相同、label 不同；
  JSON Schema 可能仍绿，**semantic validator 必须红**。命令：`pnpm test:contracts`。
- `activity-<new>-source-unknown`（仅当 D1=S1）：`source.id="unknown"` → 失败。

Fixtures 放在后续契约施工合同指定目录；本阶段不创建文件。

---

## 7. 下游接口边界（拟议；A7）

本升版铺路，不抢跑施工。下游只许消费本节列出的接口；未列出的不得在本方案
「顺便」做掉。

### 7.1 docs/16 v1.5b（腕上裁决按钮）

| 本方案提供（契约） | v1.5b 才做（实现） | 禁止抢跑 |
|---|---|---|
| Activity.`actions[]` 闭集 | ntfy 多 http action 映射（≤3） | 现在改 ntfy.ts |
| `decision.drafted` 事件形状与安全字段 | HMAC 绑定 action_id/request_id/nonce/expires；同组原子作废 | 现在改 callbacks.ts |
| 弱通道 `action_policy=draft_only` 不变量 | T10 实测约束下的按钮展开/部分可见设计 | 把 T10 当生产证据 |
| delivery.acknowledged 口径不变（「确认收到」） | 裁决按钮 ≠ 确认收到 | 用 ack 回调执行选项 |

v1.5a 语音速记仍走现有 `POST /v1/replies` → test-inbox，**零依赖**本升版。
手表作为日常真内容面，仍以呈现档落地为硬前置（docs/16 §1）；本方案定义档位，
不在本阶段改 adapter。

### 7.2 docs/15 E1（自动批档位联动）

docs/15 §7-4：自动批只授只读最低档；在呈现档落地前，`activity:view` 等于全文。
Q9 第二问（默认 role/target/scope 组合）**仍待决**，本文不选具体组合。

docs/05 §3.1 已裁定：docs/11 T0、本升版、接入 E1 **无硬技术依赖，可由 owner
择一**，只有联动约束。本文**不**把本升版写成 E1 硬前置，**不**替 owner 排唯一
先后序，**不**解答或绕过 Q9。

联动约束（不是开工闸）：

1. **E1 先行**：必须按**现有全文语义**保守授权——`activity:view` 今日即完整
   body（§1.4）；1.0 Device 行没有 `presentation_cap`，E1 不得写入当前 schema
   拒绝的 profile 字段，也不得假装最小信息已经落地。自动批仍只授 docs/15 已写
   的只读最低档，该档在升版前 = 全文 view。
2. **本升版先行**：之后 E1 写 Device profile 时，`presentation_cap` 不得高于
   `summary`；`auth_class` 由网关写 `weak`，E1 不得发 `strong`。
3. **两份合同同时改 event-envelope**：必须**合并成一次**升版窗口，不允许各改
   一半 `$id`。否则通过 §6.2 版本协商按 capability 顺序落地（`device_profile` /
   `presentation_tiers` 与将来的 `enrollment` 不抢名）。
4. `hello.capabilities` 中 `enrollment` 由 E1 合同加入。Q9 三问（伪造网关形态 /
   自动批默认档位 / `octoooo://join` URI）仍是 E1 前置，与本方案正交，本文不代答。

### 7.3 docs/11 通知默认最小信息

契约映射：通知类通道（`ntfy-mobile`、Mac 通知、未来系统推送）的**通道默认**
`presentation_cap=summary`。summary 的内容策略：

- 人可见文本 = 短标题或固定句「有更新」，**不是** prompt/body 全文。
- `full` 仅当：事方请求为 full **且** 敏感度封顶允许 **且** 该通道/设备 cap 为
  full **且** context 非 dnd。今日所有 adapter 都相当于无条件 full，升版落地后
  才改变可见行为。
- 点击通知 → delivery.acknowledged，不是 read，不是 approve（已实现口径保持）。

docs/11 T2/T3 的原生通知策略消费上述档位，不在本阶段实现 App。

### 7.4 不抢跑清单（再陈述）

不在本阶段、也不在「升版施工合同」里顺手做：Host Bridge、T0 探测真实会话、
E1 ticket、v1.5b ntfy 映射、真实 presence、家庭按人路由、音箱/车机 surface、
把隐私规则槽默认打开。

---

## 8. 可判定验收规格（A8）

以下针对**升版施工合同**（owner 裁决之后）。本阶段（只写本文）的验收见 §8.9。

### 8.1 Schema / fixture

- Activity、event-envelope、provider-inventory 三份 schema 的 `$id` /
  `schema_version` 同步为新 const；1.0.0 文件作为历史 fixtures 保留或以测试内联
  快照锁住。根目录 `devices.yaml` 实例同步改为新 const；`pnpm test:contracts`
  必须同时证明新实例通过、schema/实例任一半升版失败。
- §6.6 正反例全部进 `pnpm test:contracts`（或后继命令）；反例必须红。重复
  `actions[].id` 反例以 semantic validator 为准，不得只靠 JSON Schema。
- `additionalProperties: false` 在新 schema 上仍在；用 1.0.0 校验器校验带新字段
  的 JSON 必须失败。

### 8.2 路由矩阵

用人工 fixture（不接真实感知）跑升版后的纯函数，至少覆盖下表。fixture 设备
（稳定 id，字典序 `dev-guest-desk` < `dev-mac` < `dev-owner-web`）：

| fixture 设备 | Device.target | auth_class | presentation_cap | occasion |
|---|---|---|---|---|
| `dev-owner-web` | web-surface | strong | full | mixed |
| `dev-guest-desk` | web-surface | weak | summary | life |
| `dev-mac` | mac-notification | weak | full | mixed |

通道 cap 按 §2.2：web-surface=`full`，mac-notification=`summary`，
ntfy-mobile=`summary`，activity-inbox=`silent`。无 actions。每条只有**一组**
`channels` / `targets` / 有效档，禁止「或」「见 reasons」。

| id | context | urgency | sensitivity | presentation_request | 期望 `channels` | 期望 `targets`（顺序） | 期望有效档 |
|---|---|---|---|---|---|---|---|
| R-home | home | normal | low | full | `web-surface`, `mac-notification` | `device:dev-guest-desk`, `device:dev-owner-web`, `device:dev-mac` | summary, full, summary |
| R-away | away | normal | low | full | `ntfy-mobile` | `channel:ntfy-mobile` | summary |
| R-dnd | dnd | critical | low | full | `activity-inbox` | `channel:activity-inbox` | silent |
| R-high-weak | home | high | high | full | `web-surface`, `mac-notification` | `device:dev-guest-desk`, `device:dev-owner-web`, `device:dev-mac` | summary, full, summary |
| R-silent | home | normal | low | silent | `activity-inbox` | `channel:activity-inbox` | silent |
| R-empty-inbox | home | normal | low | full | `activity-inbox` | `channel:activity-inbox` | silent |
| R-empty-none | home | normal | low | full | `[]` | `[]` | （无 endpoint） |

说明（仍不是「或」）：

- R-home：guest 与 owner 同为 `web-surface` 但档位不同，证明 key 是
  `device:<id>` 不是 Provider id。Mac 因**通道** cap=summary，即使设备 cap=full
  也是 summary。`targets` 内同通道设备按 Device.id 字典序，故 guest 在 owner 前。
- R-high-weak：`sensitivity=high` + `auth_class=weak` 把 guest 与 Mac 封顶在
  summary；owner `auth_class=strong` 不被这条封顶，保持 full。紧急度只排序、
  不改变档位。
- R-silent：有效档 silent 的外部 endpoint 不进入 `targets`，只留 inbox。
- R-empty-inbox：web/mac/ntfy **未** allowlist，inbox **已** allowlist。
- R-empty-none：inbox 也未 allowlist → 空列表。
- R-dnd：critical 不得让 ntfy 出现。

每条 reasons 含约束+偏好，且可 `why` 回放；reasons **不能**替代上表唯一期望。

### 8.3 隐私降级

- `sensitivity=high` + `auth_class=weak` → 外部通道有效档 ≤ summary，body 不得
  出现在 ntfy/Mac payload。
- `privacy_input_to_strong_auth` 关闭时，不得把 targets 改写成「仅强设备」。
- 打开该槽（仅当 owner 将来明示）才增加单独 fixture；本期测试断言默认关闭。

### 8.4 actions / draft

- 弱通道点击 actions → 只产生 `decision.drafted` 且
  `side_effect_allowed=false`；无工具调用、无 pairing.approve、无真实会话注入。
- 同组二次点击失败（原子作废）。
- 「确认收到」仍只改 delivery.acknowledged。

### 8.5 状态迁移

- 按 D2 执行案 A 或案 B 的迁移脚本；扫描报告行数为 0 或按合同处理。
- Activity.read 后 delivery 终态为 `read`；dismissed 同理。迟到 ack 不得回退。
- 曾经 acknowledged 再 read/dismissed：`acknowledged_at` 必须保留（正例
  `delivery-<new>-read-keeps-acknowledged_at`）。从未 ack 的 read：
  `acknowledged_at` 仍为 null（正例 `delivery-<new>-read-without-ack`）。把已有
  时间戳打成 null 的迁移必须红。
- 回调后 `activity_status` 在案 A 仍为 unread/read/dismissed（不变成 read）；
  在案 B 可为 acknowledged，**仍不是 read**。HTTP 回调响应继续分开返回
  `delivery_status` 与 `activity_status`。案 B 的多写必须满足 §5.3.2，不得出现
  delivery 已 ack、Activity 已升级、sqlite `events` 缺失。

### 8.6 兼容

- 1.0.0 客户端连新网关：能收下调后的 Activity，校验为 1.0.0 合法；收不到
  `decision.drafted`；案 B 收不到新形状 `activity.acknowledged`（抑制，不是
  伪装成 owner/owner）。REST 缺省头即 1.0.0 下投影。
- 新客户端连未升版网关：hello 无 `capabilities`/`activity_schema`/`event_schema`
  则 WS 只发 1.0 键；REST 若响应无 `Octoooo-Protocol-Version` 回显，只发合法 1.0
  body 或本地中止。**不得**预期未升版网关返回 406（现行路径忽略未知版本头，
  合法 1.0 body 仍 201，gateway.ts L386–432）。406 仅升版后网关对它实际解析到
  且不在闭集的版本选择。
- 新客户端连已升版网关：REST 显式选未知版本 → 406；WS 首包未知
  `protocol_version` / capability → 关闭，不写库。选择与回显见 §6.2.2。
- Tab5 旧固件：忽略新 JSON 键；若 D2 选 B，Activity.status=acknowledged 仍显示；
  若选 A，收不到该 status。

### 8.7 迁移 / 回滚

- 备份 → 迁移 → 校验 fixtures → 启动。任一步失败可用备份回到 1.0.0 行为。
- 回滚演练作为施工合同 focused gate（可用临时库，不必动真实数据）。

### 8.8 审计与不变量

- `acknowledged ≠ read ≠ approve` 有测试：回调不变 read；read 不写
  pairing.approved；actions draft 不写 side_effect_allowed=true。
- 案 S1：create 后 Activity.source.id == created 信封 source.id。
- 案 S2：不存在 Activity.source 字段（校验器拒绝）。
- routing.decided 与 why 一致；append-only journal 不改旧行。

### 8.9 本阶段（只写本文）验收

1. 仅修订本文件；`git status` 无 schema/src/tests/triage/docs/05 改动。
2. §0 区分已实现/拟议/禁止施工；§1 每条现状有 file:line。原 A1–A8 / R1 能力
   仍在：事×端×时、字段闭集、弱通道 draft、source S1/S2、ack A/B、一次性升版、
   兼容/迁移/fixtures、下游边界与可判定验收。
3. §2.4 用 `endpoint_id` 区分 Provider 通道与具体 Device；`targets` /
   `presentation_by_target` / `action_policy_by_target` / broadcast / why 的
   key 与顺序可判定。§8.2 每条矩阵唯一预期，无「或」「见 reasons」。
4. §6.2 REST 与 WS 同一版本闭集与下投影；`POST /v1/events`、Activity 列表/详情、
   read/dismiss 有选择、缺省 1.0.0、已升版网关未知 fail-closed、1.0 下投影。
   §6.2.2 给出 WS 首包字段、缺省、allowlist、未知值错误、pairing/auth 持久化、
   重连复用与回显；新形状由 `session.protocol_version` 计算，不用「capability
   交集」。未升版 REST 网关不承诺 406。
5. §4.1.1 删除/反驳 `source.id="unknown"`；S1 预扫描先计数，仅 `count == 1`
   继续；`count == 0` 或 `count > 1`（含多条相同 `source.id`）在 DDL 前非零
   停止，不写新列、不启动网关、不默认 webhook、不从多条中任选。
6. §5.3.1 承认 1.0 已有 `activity.acknowledged` type 及其 owner/owner 约束；
   新形状、1.0 抑制、旧 journal 按自身版本只读、禁止伪装成 1.0。
7. §5.3.2 案 B 多写有共同 SQLite 事务、CAS、幂等键与崩溃/重复/已 read 场景。
8. §6.5.1 / §9：三份 schema（Activity、event-envelope、provider-inventory）与根
   `devices.yaml` 在未来施工中原子升到 `1.1.0`；本 S3 仍只出施工合同，不施工。
   加载路径、半升版假绿门禁、备份回滚仍按 §6.5.1。
9. §7.2 与 docs/05「三候选无硬技术依赖」一致，无「E1 不得开工」硬前置。
10. §4.2.1 不引用不存在的 `events.subject_id` 列；给出 ADD 列 + 索引验收。
11. §6.6 / §8.5 含 `acknowledged_at` 保留的正反例；§3.4 / §6.6 含 actions id
    由 semantic validator 执行及重复 id 反例命令。
12. S2 review 时 §9 两组 decision record 尚未填写；S3 已按 owner 当前消息记录
    D1=S1、D2=A 与日期/记录人/理由。实机项仍 ⚠️，不声称 c1 有有效 verdict。
13. §6.2.2.1：`pair.request.profile` 校验成功后与 protocol/capabilities 同一
    事务写入 `pairings.requested_profile`；批准从该 durable 列恢复并与 Device
    写入同一事务；优先级 owner override > requested_profile > §2.2 缺省；
    客户端 `auth_class=strong` 不得落入 Device；拒绝/过期不落 Device profile；
    响应只回显规范化后的已接受值。本阶段不创建 schema/代码/fixture。

---

## 9. Owner decision record（已裁；S3 仅据此生成施工合同）

以下裁决来自 owner 当前消息；S3 可据此生成施工合同，但仍不得在本阶段直接修改
schema、`devices.yaml`、产品代码或测试。

### D1 · `source` 存储形态

| 选项 | 一句话 |
|---|---|
| **S1** | Activity 冗余字段，与 `activity.created` 信封双写，读路径走对象 |
| **S2** | Activity 不增字段，读路径投影 `activity.created` 信封（可另建非契约投影表） |

- 裁决：☑ S1　　□ S2　　□ 暂缓
- 日期 / 记录人：2026-09-02 / owner（由 supervisor 记录）
- 理由（必填）：Activity 冗余 `source`，与 `activity.created` 信封在同一事务双写；
  迁移找不到恰好一条 created 事件、source 冲突或 source 未进入 allowlist 时
  fail-closed，停止且不写 `unknown`、不默认 `webhook`。

### D2 · `activity.status="acknowledged"` / 事件 `activity.acknowledged`

| 选项 | 一句话 |
|---|---|
| **A 收窄删除** | 权威状态去掉 acknowledged；事件类型删除；ack 只留 delivery |
| **B 补 producer** | 首个 delivery ack 且 Activity 仍 unread 时，网关写入权威 acknowledged 并修正信封 source 约束 |

两案都包含 §5.1 的 delivery `read`/`dismissed` 终态。

- 裁决：☑ A　　□ B　　□ 暂缓
- 日期 / 记录人：2026-09-02 / owner（由 supervisor 记录）
- 理由（必填）：从 Activity 权威状态删除 `acknowledged`，从事件枚举删除
  `activity.acknowledged`；ack 只保留在 delivery 层。delivery 的 `read` /
  `dismissed` 吸收终态同批补齐，保持 acknowledged ≠ read ≠ approve。

### S3 绑定交付边界

- 三份 schema（Activity、event-envelope、provider-inventory）与根目录
  `devices.yaml` 实例一次性升到同一新版本窗口；不得拆提交或半升版。
- 本记录只授权生成/评审 `docs/20-contract-upgrade-IMPL-PROMPT.md`；实际 schema、
  实例、产品代码和测试施工等待 owner 下一条消息。

---

## 10. 停止点

立即停止、不得「先写一半 schema」：

1. 在没有独立施工授权时修改 `docs/contracts/*.schema.json`、`devices.yaml` 或生产代码。
2. 偏离 §9 已记录的 S1/A，或把未选择的 S2/B 混入施工合同。
3. 将 `additionalProperties: false` 解释为旧客户端透明接受新字段，或改 `true` 换兼容。
4. 为弱通道 actions 增加 `side_effect_allowed=true` 或「低风险直接生效」。
5. 启用 `privacy_input_to_strong_auth` 却无 owner 当前消息明示。
6. 解答或绕过 Q9。本阶段不实施 E1/v1.5b/T0；也不得把本升版写成 E1 的硬技术前置
   （与 docs/05 §3.1 三候选无硬依赖冲突）。
7. schema 拆两次演进（先 source 后 ack，或先 Activity 后 envelope）。
8. 把设计 demo 的「来源」kv、手表镜像到达、Web 全文通知写成已满足本方案。
9. 案 S1 回填写 `source.id="unknown"` 或默认 `webhook`，或 `activity.created`
   的 `count ≠ 1`（含多条相同 `source.id`）仍 ALTER/启动网关，或从多条中任选。
10. 把案 B 新形状 `activity.acknowledged` 标成 `schema_version="1.0.0"`，或向
    1.0 客户端下发 gateway/untrusted 信封。
11. 只定义 WS hello、不定义 REST 版本选择，却声称 REST 客户端「看 hello」。
12. 用共享 Provider `target` 当逐设备呈现/action 的 key，或在 §8.2 写「或」/
    「见 reasons」。
13. 把 REST 406 写成未升版旧网关对未知版本头的行为。
14. 把 `pair.request.profile` 只放在会话内存，或批准时不读
    `pairings.requested_profile`，或把客户端自报 `auth_class=strong` 写入
    Device。

本文件结束。施工入口只应是：owner 填完 §9 → 流程分级②对抗评审 → 单独
IMPL-PROMPT。
