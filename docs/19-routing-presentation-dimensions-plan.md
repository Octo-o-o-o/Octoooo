# 19 · 路由与呈现维度扩展契约方案（2026-09-02）

> 地位：承接 [docs/05](05-open-questions-and-next.md) §3.1 第 2 项的**契约方案**，供
> owner 裁决后进入流程分级②（三份核心契约对抗评审）。本文**不是施工授权**，不改
> schema、代码、测试或其它 canonical 文档。两组 owner choice（`source` 存储形态、
> `acknowledged` 死状态/死事件）保持并列，正文不替 owner 选择。
>
> 红线沿用：弱输入不得授权工具调用（docs/03 R5）；`acknowledged ≠ read`（R7）；
> 配对 ≠ owner 认证、弱终端默认 draft、点击不是已读、read 不是 approve
> （docs/11 §7）；通知默认最小信息尚未落到 adapter（docs/16 §1）。
> 「隐私输入强制路由到强认证设备」是**可能场景之一、非必须**（docs/05 §3.1），
> 本文只留规则槽，不写成已裁定硬承诺。docs/15 Q9 三问仍待决，本文不解答。

## 0. 本文地位、事实分层与范围边界

本阶段唯一交付物是本文件。验收合同 A1–A8 / R1 的覆盖见 §8；两组待填的 owner
decision record 见 §9。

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
  → { targets, presentation_by_target, action_policy_by_target, reasons }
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
通道资格检查）。

拟议 Device profile（全部闭集枚举；接入时声明，缺省如下）：

| 字段 | 语义 | 闭集 | 缺省（旧设备 / 未声明） |
|---|---|---|---|
| `form_factor` | 形态，对齐 Provider `kind` 的设备侧子集 | `computer \| mobile \| tablet \| wearable \| ambient \| iot` | 由 `target` 推导：`web-surface`→computer，`mac-notification`→computer；ntfy 通道不是 Device.target，不写在 Device 上 |
| `occasion` | 工作 / 生活场合 | `work \| life \| mixed` | `mixed` |
| `mobility` | 移动 / 固定 | `mobile \| fixed` | `web-surface`/`mac-notification`→`fixed` |
| `presentation_cap` | 该设备允许的最高呈现档 | `silent \| summary \| full` | `full`（与今日全文行为兼容；**不等于**通知默认最小信息已落地——那是 adapter 策略，见 §7.3） |
| `auth_class` | 服务端可验证的认证强度 | `weak \| strong` | `weak`。`strong` 仅当该设备持有 owner token 或未来「已批准强设备」证明；**客户端 Face ID 布尔值不算**（docs/11 §7） |

声明路径（拟议，施工合同落地）：

1. `hello` 宣告 `device_profile` capability 之后，`pair.request` 可带可选
   `profile` 对象；旧客户端不带 → 用上表缺省。未宣告 capability 的网关若收到
   `profile`，现行 `assertOnlyKeys` 会拒——故 **capability 与协议升版必须同批**
   （与 docs/15 对 `enrollment` 字段的要求同构）。
2. owner 人批（E0）或未来 E1 自动批时，可覆盖 `presentation_cap` / `auth_class`；
   请求方自报的 `auth_class=strong` **无效**，只由网关按凭证写入。
3. 使用时：`broadcastActivity` / adapter publish 读取该设备 profile，计算
   §2.4 的 per-target 呈现与 action 策略。

Provider 通道（`ntfy-mobile`、`activity-inbox`）不是 Device 行。它们的呈现封顶
由通道策略给出：`ntfy-mobile` 默认 `presentation_cap=summary`（落实 docs/11
最小信息）；`activity-inbox` 为 `silent`（只持久化）。这是通道策略不是 Device
profile，避免把未配对的 ntfy topic 伪装成已声明设备。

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

### 2.4 决策输出

升版后 `routing.decided` payload 在现有 `activity_id/targets/reasons` 上增加
（具体 JSON 形状进 schema 合同，字段语义如下）：

| 输出 | 语义 |
|---|---|
| `targets` | 允许投递的 Provider id 列表，顺序 = 偏好序。空数组 = 拒绝外部投递。 |
| `presentation_by_target` | 每个 target 的**有效**呈现档 `silent \| summary \| full`。有效档 = min(事方请求, 通道/设备 cap, 敏感度封顶, context 封顶)。 |
| `action_policy_by_target` | 每个 target 的 `draft_only \| none`。弱通道（receiver-only、未配对、`auth_class=weak`）一律 `draft_only`；无 actions 的 Activity 为 `none`。**不存在 `execute` 档**——工具调用不在本决策里授权。 |
| `reasons` | 人可读、稳定字符串；先约束后偏好；须含事/端/时各至少一条实际起作用的原因，或显式写「事维度未改变候选」。 |

`octo why` 必须能回放上述字段。adapter 必须服从 `presentation_by_target`：
`silent` 不 publish；`summary` 不得发送 `body` 全文；`full` 才发 title+body。

### 2.5 确定性优先级（高 → 低）

1. **硬拒绝（端 × 目录）**：未 allowlist、reliability 不在 {high, medium}、
   output 不含所需能力、设备已 revoke、缺少 `activity:view`。与现行
   `candidateAllowed` 一致。
2. **时约束**：`candidatesByContext`；dnd → 只 `activity-inbox` 且 silent。
3. **敏感度封顶（事 × 端）**：见 §3.2。可把某 target 的呈现降至 summary/silent，
   或从外部呈现里拿掉（仍可留 inbox）。**默认不**因敏感度把流量改写到「强认证
   设备」——那条是未启用的预留规则（§2.6）。
4. **呈现请求 × 设备/通道 cap（事 × 端）**：`min(requested, cap, 上一步封顶, context 封顶)`。
   有效档为 silent 且 target 不是 inbox → 该 target 不进入外部 `targets`。
5. **紧急度排序（事）**：在仍合格的候选上调整 preference，不复活被 1–4 拿掉的
   目标。`critical` 可以提高 ntfy/Mac 的通道 priority 映射，仍受 dnd/敏感度约束。
6. **回落**：无外部候选 → `activity-inbox`；inbox 未 allowlist → `targets=[]`。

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
| 查询/索引 | `CREATE INDEX activities_source_id ON activities(source_id)`（或等价 JSON 列）。`why` 不必反查事件。 |
| 审计一致性 | 不变量：`activity.source.id ==` 该 activity 的第一条 `activity.created` 信封 `source.id`。门禁：fixture + 校验器在 create 后比对。若日后允许「更正来源」，必须追加 `activity.updated` 并保留原 created 事件（append-only）。 |
| 迁移 | 扫描 `activity.created`，回填 `activities.source_*`；找不到 created 事件的行标 `source.id="unknown"` **不得**默认为 webhook。回填脚本可逆：DROP 列即回到 1.0.0 形状（见 §6.5）。 |
| 1.x 兼容 | 新字段只出现在 Activity schema 新版本。对 `protocol_version=1.0.0` 客户端 **下投影**：剥掉 `source` 与其它新字段，改写 `schema_version="1.0.0"` 再下发。不得指望旧 Ajv 校验器忽略新键（§6.3）。 |
| 利 | 读路径简单；列表/索引/UI 不必 join 事件；与 demo kv 同构。 |
| 弊 | 双写一致性成本；Activity 与信封重复；漏回填会造成「UI 有来源、ledger 无」或相反。 |

### 4.2 案 S2 — 事件投影

Activity 1.x 对象**不**增加 `source`。权威仍是 `activity.created` 信封的
`source`。需要展示或过滤时，由服务端投影：

```text
source_of(activity_id) =
  first event where type=activity.created AND subject.id=activity_id
  → envelope.source
```

| 路径 | 行为 |
|---|---|
| 写 | 维持现状：只写信封。禁止再复制到 Activity。 |
| 读 | 网关在 REST/WS 的**非 Activity 契约**附加物（例如 `activity.created` 消息已带 `event.source`，Web 可读 event 而非 activity）或单独 `GET /v1/activities/:id/source`。不得假装 Activity JSON 里有该字段。 |
| 查询/索引 | 在 `events(type, subject_id)` 上建索引；或维护**非契约**投影表 `activity_source_projection(activity_id, source_id)`——该表不是 Activity schema 的一部分，不得经 `validateContract("activity")`。 |
| 审计一致性 | 单一权威：journal。投影表丢失可从事件重建。不变量：投影 ⊆ created 事件。 |
| 迁移 | Activity 表零变更。若做投影表，从 journal 全量重建；回滚 = DROP 投影表。 |
| 1.x 兼容 | Activity 形状不变，旧客户端无感知。新客户端必须读 event 或新端点。demo「来源」kv 的产品化要改 UI 读路径，而不是等字段。 |
| 利 | 无双写；与「source 由网关构造」同构；Activity schema 更小。 |
| 弊 | 列表页 N+1 或必须非契约投影；过滤「某来源的未读」不能只靠 activities 表；容易有人后来又把字段塞回 Activity，造成第三次演进。 |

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
的 CASE，L761–764，可沿用）。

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
若 `activity.status === "unread"`，则：

1. `updateActivityStatus(id, "acknowledged")`；
2. append `activity.acknowledged`，`source: { id: "gateway", kind: "gateway" }`，
   `source_trust` 保持对 Surface 输入的 `untrusted` 映射——**信封 then 分支必须
   从「必须 owner」改为允许 `kind=gateway` 且 `side_effect_allowed=false`**，
   否则补 producer 会违反现行 schema。不得让 Surface 直接发
   `activity.acknowledged`（不扩 surface allowlist）。
3. payload 建议同时带 `surface_id`（今日 `activity_acknowledged_data` 没有该字段，
   升版时补），以便审计是哪一条 delivery 触发了权威态变化。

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
| 兼容 | 旧固件已接受 acknowledged 并显示；Web 若只判断 read/dismissed 隐藏，行为兼容。新事件类型旧客户端：见 §6.4 未知事件。 |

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
3. **WS `hello`**：`protocol_version` 升到与契约一致的新 const；增加
   `capabilities` 闭集（见 §6.2）与 `activity_schema` / `event_schema` 声明。
4. **入站 allowlist**：`POST /v1/events`、`pair.request` 的 `assertOnlyKeys`
   扩到新可选键——**仅当 hello/capability 已声明**，否则旧网关拒新键的行为保持。
5. **types.ts / 校验器 / golden fixtures**（施工阶段，不在本文落地）。
6. **Device profile 列**（store devices 表）与 pair.request 可选 `profile`。

明确**不**纳入本次升版（避免顺手第二次演进）：

- provider-inventory 字段（端 profile 在 Device 不在 inventory）。
- Device.owner / 按人路由（Q9 无关，Q6 backlog）。
- E1 `approved_via`、enrollment ticket、pairing.approved 的 source 约束
  （docs/15：那是 E1 自己的信封升版；若 E1 与本升版时间重叠，**合并成一次**
  envelope 升版，但 E1 语义仍由 E1 合同定义，本文不代写 Q9）。
- `decision.confirmed` / 工具转交（T3）。
- presence 生产者、真实感知。
- ntfy tags/click、CLI 默认 title（docs/05 backlog，独立小项）。

### 6.2 版本协商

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

客户端在 `auth` / `pair.request` 回告自己的 `protocol_version`（可选；缺省 =
只理解 1.0.0）。网关：

| 客户端 | 网关行为 |
|---|---|
| 声明 1.0.0 或未声明 | **下投影**为 1.0.0 形状再发送；不发新事件类型；`pair.request` 仍只允许旧键 |
| 声明新版本且 capability 交集非空 | 发送新形状；允许对应可选键 |
| 声明未知未来版本 | 拒绝认证（fail closed），不得半新半旧 |

E1 的 `enrollment` capability 不在本期实现；命名预留，避免两份合同抢同一字段
名（§7.2）。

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
| 旧网关 ← 新客户端 | 无 capability 时 `assertOnlyKeys` 拒收多余键；新客户端必须先看 hello |
| 新客户端 ← 未知未来字段 | 严格校验失败则丢弃该对象并记日志，不得「尽力解析」进权威状态 |
| 未知事件 type | 1.0.0 枚举外的 type：旧校验器失败；新客户端若协议已钉闭集，同样失败。禁止开放式 type |

案 A 删除的 `activity.acknowledged`：新网关永不生产；若 journal 历史出现该 type
（今日实现不写），只读重放时用只读兼容表解析，不得再 validate 为新 schema 合法
生产事件。

### 6.5 迁移与回滚

| 步骤 | 要求 |
|---|---|
| 备份 | 升版施工前走现有 backup 入口；无备份不得 ALTER |
| SQLite | 加列必须有 DEFAULT，对应 §3 缺省与 §2.2 缺省；案 A 改 CHECK 前扫描 status；案 S1 回填 source |
| Journal | append-only 不改写旧行；新事件用新 schema_version；读路径按事件自己的 schema_version 选校验器 |
| 双跑 | 不允许两个网关版本写同一库。升版窗口单写 |
| 回滚 | （1）停网关；（2）恢复备份库与 1.0.0 schema 文件；（3）禁止「只回代码不回库」。加列回滚用备份，不用 DROP COLUMN 赌数据 |
| 失败 | 迁移脚本非零即停，不启动网关 |

### 6.6 Golden fixtures（升版施工的验收物，本阶段只定义）

至少包含：

**正例**

- `activity-1.0.0-unread`：现行合法实例，新校验器应因 `schema_version` 拒绝
  （证明不是同一份 schema 偷偷变肥）。
- `activity-<new>-defaults`：只给旧 required 字段 + 新 schema_version，其余靠
  缺省补齐后合法。
- `activity-<new>-summary-high-sens-actions`：高敏、summary 请求、2–3 个 choice
  actions。
- `event-routing-decided-<new>`：含 presentation_by_target 与 action_policy。
- `event-decision-drafted-<new>`：`side_effect_allowed=false`。
- 按 D2：案 A 则有「Activity.status=acknowledged → 新校验失败」；案 B 则有
  合法 `activity.acknowledged`（gateway source）正例。

**反例（必须失败）**

- 1.0.0 实例多一个未声明键。
- 新实例 `side_effect_allowed=true` 的 surface/draft 事件。
- `actions[].kind` 为 `tool` / `http-exec`。
- 弱通道决策输出 `action_policy=execute`（该值不得进入枚举）。
- 未知 `schema_version`。
- 案 A：新 Activity 带 status=`acknowledged`。
- 把 `additionalProperties: false` 的 1.0.0 schema 拿去校验带新字段的 JSON →
  失败（回归，防止有人改 false 换绿）。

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

联动接口（本文钉死、E1 消费）：

1. 自动批写 Device profile 时，`presentation_cap` 不得高于 `summary`（在本升版
   落地之后）。升版未落地前，E1 不得开工——这与 docs/05「E1 与第 2 项联动」一致。
2. `auth_class` 由网关写 `weak`；E1 不得发 `strong`。
3. `hello.capabilities` 中 `enrollment` 由 E1 合同加入，不与 `device_profile` /
   `presentation_tiers` 抢名。
4. 若 E1 需要改 pairing.approved 的 source/security，必须与本次 envelope 升版
   **合并评审**或等本升版完成后再开 E1 的第二次信封变更——不允许两份合同各改
   一半 `$id`。Q9 另外两项（伪造网关、URI 规范）仍阻塞 E1，与本方案正交。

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

- 三份契约 `$id` / `schema_version` 同步为新 const；1.0.0 文件作为历史 fixtures
  保留或以测试内联快照锁住。
- §6.6 正反例全部进 `pnpm test:contracts`（或后继命令）；反例必须红。
- `additionalProperties: false` 在新 schema 上仍在；用 1.0.0 校验器校验带新字段
  的 JSON 必须失败。

### 8.2 路由矩阵

用人工 fixture（不接真实感知）跑 `routeActivity` 升版后的纯函数，至少覆盖：

| id | context | urgency | sensitivity | presentation_request | 通道/设备 cap | 期望 targets | 期望有效档 |
|---|---|---|---|---|---|---|---|
| R-home | home | normal | low | full | web/mac full | web-surface, mac-notification | full, full |
| R-away | away | normal | low | full | ntfy summary | ntfy-mobile | summary |
| R-dnd | dnd | critical | low | full | inbox silent | activity-inbox | silent |
| R-high-weak | home | high | high | full | web full + 访客 desk cap=summary | web-surface（owner 设备）可 full；访客设备不进 full 外部呈现 | 见 reasons |
| R-silent | home | normal | low | silent | web full | activity-inbox（或 web 但不 publish） | silent |
| R-empty | home | normal | low | full | 相关 provider 未 allowlist | activity-inbox 或 [] | 与现行回落一致 |

每条 reasons 含约束+偏好，且可 `why` 回放。紧急度不得让 R-dnd 出现 ntfy。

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
- Activity.read 后 delivery 终态为 `read`；dismissed 同理。
- 回调后 `activity_status` 在案 A 仍为 unread/read/dismissed（不变成 read）；
  在案 B 可为 acknowledged，**仍不是 read**。HTTP 回调响应继续分开返回
  `delivery_status` 与 `activity_status`。

### 8.6 兼容

- 1.0.0 客户端连新网关：能收下调后的 Activity，校验为 1.0.0 合法；收不到
  `decision.drafted`。
- 新客户端连未升版网关：hello 无 capability 则不发新键。
- Tab5 旧固件：忽略新 JSON 键；若 D2 选 B，acknowledged 仍显示；若选 A，收不到
  该 status。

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

1. 仅新增本文件；`git status` 无 schema/src/tests 改动。
2. §0 区分已实现/拟议/禁止施工；§1 每条现状有 file:line。
3. §2 定义事×端×时、字段、时机、输出、优先级。
4. §3 含 urgency/sensitivity/silent-summary-full/actions，弱通道 draft 无例外。
5. §4 两案并列，含读写/迁移/索引/审计/兼容/利弊。
6. §5 两案并列，delivery 与 read 终态都定义，三相不等。
7. §6 含升版边界、协商、兼容、迁移回滚、未知字段事件、fixtures；明确
   `additionalProperties:false` 不可当透明扩展。
8. §7 给出 v1.5b / E1 / 最小信息的接口与不抢跑边界。
9. §9 两组 decision record 待填，正文无「已决定/最终采用」。

---

## 9. Owner decision record（各二选一；未裁）

填写前两组均视为未裁，升版施工合同不得开工。不得在其它文档抢先写「采用 S1」
或「采用案 A」。

### D1 · `source` 存储形态

| 选项 | 一句话 |
|---|---|
| **S1** | Activity 冗余字段，与 `activity.created` 信封双写，读路径走对象 |
| **S2** | Activity 不增字段，读路径投影 `activity.created` 信封（可另建非契约投影表） |

- 裁决：□ S1　　□ S2　　□ 暂缓（暂缓则本升版整包不得开工）
- 日期 / 记录人：
- 理由（必填）：

### D2 · `activity.status="acknowledged"` / 事件 `activity.acknowledged`

| 选项 | 一句话 |
|---|---|
| **A 收窄删除** | 权威状态去掉 acknowledged；事件类型删除；ack 只留 delivery |
| **B 补 producer** | 首个 delivery ack 且 Activity 仍 unread 时，网关写入权威 acknowledged 并修正信封 source 约束 |

两案都包含 §5.1 的 delivery `read`/`dismissed` 终态。

- 裁决：□ A　　□ B　　□ 暂缓（暂缓则本升版整包不得开工）
- 日期 / 记录人：
- 理由（必填）：

---

## 10. 停止点

立即停止、不得「先写一半 schema」：

1. 试图在未填 §9 的情况下改 `docs/contracts/*.schema.json` 或生产代码。
2. 把 S1/S2 或 A/B 写成既成事实。
3. 将 `additionalProperties: false` 解释为旧客户端透明接受新字段，或改 `true` 换兼容。
4. 为弱通道 actions 增加 `side_effect_allowed=true` 或「低风险直接生效」。
5. 启用 `privacy_input_to_strong_auth` 却无 owner 当前消息明示。
6. 解答或绕过 Q9，或让 E1/v1.5b/T0 在本升版前抢跑。
7. schema 拆两次演进（先 source 后 ack，或先 Activity 后 envelope）。
8. 把设计 demo 的「来源」kv、手表镜像到达、Web 全文通知写成已满足本方案。

本文件结束。施工入口只应是：owner 填完 §9 → 流程分级②对抗评审 → 单独
IMPL-PROMPT。
