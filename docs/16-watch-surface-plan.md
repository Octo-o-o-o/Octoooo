# 16 · 手表优先方案：Watch as Receiver + Light-Input Surface（2026-09-01）

> 地位：owner 2026-09-01 裁定「手表提前实施」的 canonical 方案（Q8）。owner 手边有
> Apple Watch S9 可实测；长期覆盖 Apple Watch 与安卓系手表（华为 / vivo / OPPO /
> 小米 / 三星），**承诺按证据档位逐家建立，不做整体宣称**（docs/02 纪律）。
> 同日补充裁定：手表不只收通知，还要作为**输入面**——随时说话向网关提供 input
> （跑步中、睡前速记），以及对 AI 裁决请求的快速回复（语音或选项）。
> 红线不变：回程只进 `test-inbox`、不入带工具会话（docs/03 R5）；`acknowledged ≠ read`
> 不参与已读收敛（R7）；弱终端输入默认 draft（docs/11 §7）；验收 = 真实设备上
> 肉眼可见的行为（R1）。

## 1. 核心架构判断：v1 收、v1.5 说，都零手表端代码

主流手表生态都有系统级机制：**手机端 app 收到推送 → 手表自动镜像/桥接通知**；
watchOS 侧还有快捷指令（Shortcuts）可在表上听写并发 HTTP。因此分两个都不写
手表端代码的台阶：

- **v1（receiver）**：手表是现有 `away → ntfy-mobile` 路由结果
  （[src/routing.ts](../src/routing.ts) `candidatesByContext.away`）在手腕上的自然
  延伸——ntfy 手机链已有真机证据（docs/05 §4 2026-08-28 回执），要做的是
  **验证 + 调优 payload**，不是新链路；
- **v1.5（light input）**：利用 watchOS 快捷指令 + 现有 REST 回程端点实现
  「腕上说话 → 网关」，利用 ntfy 多 action 按钮实现「腕上点选裁决」（§3）。
  代码量分层明确：**仅 v1.5a（语音速记）零网关代码**——`POST /v1/replies` 已存在
  （[src/gateway.ts](../src/gateway.ts)：device token + `reply:create`，
  body `{text, activity_id?}`，落 test-inbox）；v1.5b（裁决按钮）需要 ntfy 多
  action 映射与回调签名收紧，随契约立项实施；
- 独立 watch app（PTT、对指定通知的语音回复、complication）依赖 docs/11 T2/T3
  与语音立项，归 v2+（§7）。

诚实边界：镜像与快捷指令行为由 Apple 系统控制（iPhone 需锁屏才镜像、Watch 需佩戴
解锁、watchOS 快捷指令动作子集），我们不控制也不掩饰。**手表在 v1 是「系统镜像
端点」而非本仓可独立路由/记账的 surface**：ledger 只能证明投递到 `ntfy-mobile`，
「到达手腕」只能由物理证据（照片/录像）升档。**v1 承诺「能到达手腕、腕上可读」；
v1.5 承诺「腕上一句话能落进 test-inbox、腕上一次点选能被记录」——均不承诺
「说了 AI 就去干活」**：那需要 T3 受控输入立项后才闭环（§3.3）。

隐私纪律（docs/11 §7：「通知默认最小信息」）：当前 adapter 发送完整 title+body，
该裁决尚未落地到实现——**全文 vs 摘要归呈现档位立项**（docs/05 §3.1-2）。因此
本方案的定位是**非敏感数据 spike**：所有实测一律使用非敏感占位文本，并把锁屏预览
表现记入证据；**手表作为承载真实内容的日常正式面启用，以呈现档位（通用摘要/最小
信息）落地为硬前置**，spike 通过不解除该前置。

## 2. 跨平台手表矩阵

证据档位沿用 docs/04 四档（[存在] → [上游声明支持] → [本项目实机构建通过] →
[端到端通过]），**逐单元格标注、不做整行/整表升档**（2026-09-01 二轮评审修正）；
逐家验证后按 [device-evidence-template.json](device-evidence-template.json) 补证据升档。

| 生态 | 镜像机制（收） | 输入机制（说） | 档位与实测状态 |
|---|---|---|---|
| Apple Watch（S9 / watchOS） | iOS 通知镜像到 Watch：[上游声明支持]（Apple 官方文档） | 「Watch 可运行兼容的快捷指令」与「通知 action 可在 Watch 呈现」各为 [上游声明支持]；但**「听写文本 + 获取 URL 内容」这组动作在 watchOS 的可用性、及 ntfy action 在腕上的实际表现，均仅 [存在] 档，留待 T9/T10 实测** | 本项目未实测，**本轮 owner 实测目标**（§4） |
| Wear OS（三星 Galaxy Watch、小米/OPPO 部分 Wear OS 型号） | 通知桥接：[上游声明支持]（官方机制，默认开） | 语音助手/自动化接力（Tasker 类）：[存在]，hack 档 | 本项目未实测 |
| 华为手表 | 通知同步机制：**待核**（尚无本仓可追溯来源，未达 [存在] 档收录标准；取得具体型号 + 手机 OS + 管理 app 版本 + 官方链接后入档） | 未调研 | NOT_VERIFIED |
| 小米（非 Wear OS 型号） | 通知同步机制：**待核**（同上收录标准） | 未调研 | NOT_VERIFIED |
| vivo / OPPO（自家系统型号） | 通知同步机制：**待核**（同上收录标准） | 未调研 | NOT_VERIFIED |

安卓系各家机制差异大，**按具体型号 + 手机 OS + 管理 app 版本逐一立证**，
不按品牌整体升档；任何一家不通过不影响其他行。

## 3. 输入面设计（v1.5，owner 2026-09-01 新增裁定的落法）

### 3.1 路径 A：语音速记（主动输入——跑步中、睡前「交代一句」）

链路（零网关代码，零手表代码）：

```text
抬腕（表盘快捷指令 complication 一点，或「Hey Siri, <指令名>」）
  → watchOS 快捷指令「听写文本」
  → 「获取 URL 内容」POST {gateway}/v1/replies
     headers: Authorization: Bearer <device-token> / x-octo-device-id: <id>
     body: {"text": "<听写结果>"}
  → 网关记 reply.received（correlation 新建）→ test-inbox
```

- **设备身份与凭证语义（2026-09-01 二轮评审补全）**：为快捷指令配一个专属 device
  （role `surface`，scopes 仅 `reply:create`——`assertRoleScopes` 允许该组合；
  target 现状 enum 只有 `web-surface`/`mac-notification`，v1.5a **复用 `web-surface`
  并如实标注语义凑合**，该设备不连 WS 故无实际投递影响；新增 `shortcut-input`
  target 属 enum/契约变更，留给立项）。token 填入快捷指令后是**可复制的轻凭证而非
  S9 硬件身份**——Apple 会在同一 Apple 账号设备间同步快捷指令。因此：泄露面按
  「凭证可复制」评估（scope 仅 `reply:create`、只进 test-inbox，无副作用面）；
  spike 结束后轮换 token；设备丢失即 revoke；不分享该快捷指令；传输在可信 LAN 内
  `http` 可接受（docs/08 现状约束），跨不可信网络该 REST POST 须走 **HTTPS**。
  现有配对仅走 WS `pair.request`，给 Shortcut 配对需 owner 一次性手工操作
  （可参考 [scripts/e2e.ts](../scripts/e2e.ts) 的配对逻辑做一条一次性命令）——
  **这个糙点如实记录**，docs/15 E1（enrollment ticket）落地后顺滑化；
- **触发现实**：S9 无 Action Button；可用触发 = 表盘放「快捷指令」complication
  一点即说、或 Siri 按名唤起（跑步抬腕友好）。睡前场景同理；
- **watchOS 快捷指令的「听写文本」「获取 URL 内容」动作可用性属待实测项**
  （§4 T9），实测不过则此路径降级为「iPhone 上的同款快捷指令」并如实记录；
- **去向与价值主张**：全部进 test-inbox（R5 不动）。v1.5 解决的是
  「**想法不丢**」——腕上一句话被可靠记录、带时间与设备来源，owner 回到强设备后
  由 AI 处理；「说了就自动派活」明确属 T3 受控输入，不在本方案承诺。

### 3.2 路径 B：裁决回复（被动响应——跑步中收到「需要你拍板」）

- 机制：ntfy 通知可带最多 3 个 http action 按钮；iOS 通知的 action 按钮会镜像到
  Watch 通知底部。现有 publish 已带一个「确认收到」action
  （[src/adapters/ntfy.ts](../src/adapters/ntfy.ts)），签名回调链已通——注意其
  journal 落账形态是 **`activity.delivered` 事件、payload `status:"acknowledged"`**
  （[src/activity-service.ts](../src/activity-service.ts) `acknowledgeDelivery`；
  枚举里的 `activity.acknowledged` 类型现实现不产生，2026-09-01 评审勘误）。
  目标形态 = 裁决类 Activity 携带 2–3 个**结构化选项**，映射为多个 action
  按钮，腕上点选 → 签名回调记录选择；
- **依赖**：①Activity 需要结构化 actions/options 字段；②draft 裁决需要**持久化
  契约**——现状 `reply.received` 只有 text/activity_id、test-inbox 只有文本列，
  承载不了结构化选择/nonce/消费态，须定义版本化 `decision.drafted` 事件（或 reply
  v2）含选项 id、同组消费状态与强确认引用。两者均归 docs/05 §3.1 短期第 2 项的
  契约立项（流程分级②），**本方案不抢跑 schema**；
- **安全语义（2026-09-01 二轮评审收紧，对齐 docs/03 R5）**：签名回调是弱认证通道
  （持有 URL 即可调用），而 R5 规定**弱输入永远不能授权工具调用、审批或其他副作用**。
  因此腕上点选**一律记为 `side_effect_allowed=false` 的 draft 裁决**（记录 + 提示
  强认证设备确认后才生效），**无「低风险直接生效」例外**——初稿的 L0/L1 直接生效
  设计已删除；回调通道可直接处理的只有 acknowledged 类无副作用信号（现状）。
  签名收紧（随 v1.5b 立项实施）：现状 HMAC 只覆盖 `channel:activityId`
  （[src/callbacks.ts](../src/callbacks.ts)），无法证明选了哪个选项——须至少绑定
  `activity_id + action_id + request_id + expires_at + nonce`，任一选项被消费后
  **原子作废同组全部选项**；后续强确认再绑定目标产品/宿主/会话/请求（docs/11 §7）；
- **对指定通知的语音回复**：ntfy 无 text-input action，镜像通知上做不到。v1.5 的
  迂回 = 收到裁决通知后走路径 A 说一句（不自动关联 activity_id，关联靠 owner 在
  强设备补，**该断裂如实声明**）；正解是原生 watch app 的文本/听写 action，归 v2+。

### 3.3 分期总结

| 台阶 | 内容 | 依赖 | 代码量 |
|---|---|---|---|
| v1 | 腕上收 + 读 | 无（实测即可） | 零 |
| v1.5a | 语音速记 → test-inbox | Shortcut 设备配对（一次性手工） | 零网关代码 |
| v1.5b | 腕上点选裁决（**一律 draft**，R5 无例外） | Activity actions 契约立项（docs/05 §3.1-2） | ntfy 映射 + 回调签名收紧 |
| T3 后 | 速记/裁决进入受控执行 | docs/11 T3 | 另行立项 |

## 4. Apple Watch S9 实测清单（owner 执行，配合方即可）

前置（一次性）：iPhone 已装 ntfy app 并订阅网关 topic（既有真机链）；iPhone
设置 → 通知 → ntfy → 允许；Watch「镜像 iPhone 提醒」对 ntfy 未关闭。

测试文本纪律：一律使用非敏感占位文本（§1 隐私纪律）。环境记录（一次性）：iPhone
机型/iOS 版本、S9/watchOS 版本、ntfy app 版本、网络形态、专注模式配置、回调可达性。

| # | 步骤 | 记录什么 |
|---|---|---|
| T1 | 仓库根目录（命令形态按 [docs/08](08-runbook.md) canonical，`octo` 未安装为可执行名；send 需环境变量 `OCTO_SOURCE_TOKEN`）：`pnpm exec tsx src/cli.ts context away`，然后 `pnpm exec tsx src/cli.ts send "手表测试占位正文" --title "手表测试"`；**从 send 返回取 activity id**，执行 `pnpm exec tsx src/cli.ts why <activity-id>` | 网关返回、why 的路由理由（应命中 ntfy-mobile） |
| T2 | iPhone 锁屏、Watch 佩戴解锁，等待推送 | Watch 是否收到、send 到腕上振动的时间差；锁屏时 iPhone 通知预览的呈现（隐私观察项） |
| T3 | 腕上查看通知 | 中文标题/正文渲染、截断位置、可读性照片 |
| T4 | iPhone 亮屏使用中重发一条 | 预期通知只在 iPhone（系统行为），确认 Watch 不重复打扰 |
| T5 | 腕上是否出现「确认收到」action 按钮；若有则点击 | 按钮可见/可点；点击后在网关 journal（`$OCTO_EVENT_LOG`，默认 `logs/events.jsonl`）中核对 **`activity.delivered` 事件且 payload `surface_id=ntfy-mobile`、`status:"acknowledged"`**（勘误：不产生 `activity.acknowledged` 事件；`inbox` 命令查的是 test-inbox 回发，与此无关）。本项为**可选观察项，不阻塞 v1 Pass** |
| T6 | iPhone 开勿扰/睡眠专注后重发 | 腕上表现（系统专注与网关 `dnd` context 是两层，记录即可） |
| T7 | （§5 priority 改动合入后）对比默认与 high/max 的腕上触觉差异 | 是否更明显、是否值得按档位映射 |
| T8 | 分两种断网分别测：①手机断网后 send、恢复网络观察（预期 ntfy 服务端补投）；②网关断网时 send（现状：publish 失败记 `failed`、**恢复后不重试**，[src/gateway.ts](../src/gateway.ts) publish catch 分支——如实记录，不当缺陷掩盖） | 两种场景各自的到达/丢失表现 |
| T9 | **输入面**（前置：先完成 Shortcut 设备配对——按 [docs/08](08-runbook.md) 配对流程手工做一次，或待 v1.5a 交付的一次性配对命令；再在 iPhone 上建快捷指令「听写文本」→「获取 URL 内容」POST `/v1/replies` 并确认同步到 Watch） | 两个动作在 watchOS 是否可用；听写中文准确度；预期 HTTP 202 响应；`pnpm exec tsx src/cli.ts inbox`（owner token 查 test-inbox）与 journal `reply.received` 是否落账；端到端耗时。**判定**：动作可用且 5 次中 ≥4 次落账 = Pass；动作缺失 = Fail（路径降级为 iPhone 快捷指令并如实记录）；其余 = Inconclusive（重测一轮） |
| T10 | **裁决按钮预研**：不改网关，用 `curl` 按 [ntfy 发布 API](https://docs.ntfy.sh/publish/) 直发消息到 `.env` 配置的 ntfy server/topic（带 access token 时加 `Authorization: Bearer`），**主测 2–3 个 `http` 类型 action**（v1.5b 的生产形态；目标 URL 指向无副作用探针端点，如本机日志服务或 ntfy 另一测试 topic），可另发一条 `view` action 作对照 | 多按钮在 iPhone 通知与 Watch 镜像上的真实渲染/可点性/展开方式（截图）；`http` action 点击后探针端点是否真的收到请求。**判定（以 `http` action 为准）**：腕上 ≥2 个 http 按钮可见、点击且探针收到请求 = Pass（v1.5b 值得立项）；腕上完全不显示按钮或点击不发请求 = Fail（v1.5b 改走 iPhone 通知或原生路线）；只显示部分/需展开/仅 view 可用 = **约束性 Pass**（立项时按约束设计）。仅为立项供数，不阻塞 v1 |

证据落点与脱敏纪律（2026-09-02 三轮评审补）：**原始材料（照片、录屏、完整 journal
摘录、快捷指令截图）一律落 gitignored 的 `docs/private/watch-evidence/`**——它们可能
含 bearer token、ntfy topic、回调 URL、私网地址、真实设备 ID；可提交的
`docs/review/watch-evidence.md` 只留**脱敏摘要**（结论、计时、状态字段），上述五类
信息一律不得出现，纪律对齐 [firmware/tab5/README.md](../firmware/tab5/README.md)
的 evidence 卫生标准，格式参照 [review/tab5-evidence.md](review/tab5-evidence.md)。

## 5. 伴随的最小代码改动（走正常门禁）

- **v1**：ntfy `priority` 配置开关已由 W-fix-2 交付（`OCTO_NTFY_PRIORITY`，证据
  [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）；真实 ntfy 与腕上触觉仍未验。
  注意 ntfy 的 priority 语义是**消息紧急度**，不应由 `away` context 代替（2026-09-01 评审）。
  正式的按紧急度映射依赖 Activity 属性维度（契约 1.1 已有 `urgency`，日用映射仍待实测）；
- **v1.5a**：零网关代码；交付物是一份快捷指令模板说明 + 一条一次性配对命令
  （文档化，不新增协议面）；
- **v1.5b**：依赖 Activity actions 契约立项后实施 ntfy 多 action 映射与回调收紧
  （短时效 + 单次有效 + draft 语义），不在本方案单独抢跑；
- **范围纪律：本方案不给 Activity schema 加任何字段**——priority/敏感度/actions
  全部归「路由与呈现维度」立项（docs/05 §3.1-2），避免 schema 碎片化演进；
- `send` 默认 title：W-fix-2 已改默认取首句／有界 code point（证据
  [review/w-fix-2-evidence.md](review/w-fix-2-evidence.md)）。2026-09-08 CORE 起，
  `sensitivity=high` 在 weak／通知侧改用固定公开标题「有更新」，不再把默认 CLI 标题
  送上弱端；full／owner 详情仍保留原文。
- ntfy `tags`/`click` 字段（外部发现 #14 补裁决）：T7 只覆盖 priority；tags/click
  是否启用随 T5/T7 实测结果一并评估（docs/05 backlog）。

## 6. 验收与证据规格（spike 纪律，结论回填 docs/05）

判定三态（2026-09-01 二轮评审补全覆盖，v1 与 v1.5a 各自独立判定）：

- **Pass（v1 收）**：正常链（手机在线、锁屏、Watch 佩戴）下**同条件连发 N=5 条**，
  ≥4 条在 **send 后 120 秒内**腕上肉眼可见且中文可读（超时按未达计），逐条记录
  send→腕上延迟（报告中位数与最大值）；journal 含对应 `routing.decided` 与
  `activity.delivered`。腕上 ack 回调为可选观察项（T5），**不阻塞本 Pass**；
- **Pass（v1.5a 说）**：腕上听写中文 **N=5 次**，≥4 次在**发送后 60 秒内**于
  test-inbox 可查、journal `reply.received` 完整、text 与所说一致（听写误差如实记录）；
- **Inconclusive**：N=5 恰有 3 次成功 → 换时段重复一轮 N=5；仍为 3 次则按 Stop 处理；
- **Stop**：N=5 中 ≤2 次成功，或 watchOS 快捷指令缺「听写文本」/「获取 URL 内容」
  动作（v1.5a 的 Fail 路径）→ 记录卡点与复现步骤，评估「独立 watch app」是否值得
  提前，默认仍后置；T10 判定独立（三态见 §4 表内），不影响 v1/v1.5a 结论；
- **Evidence**：`docs/review/watch-evidence.md`；消费方：docs/05 优先序、
  Activity actions 立项（T10 供数）、docs/11 T2 手表交互设计输入、
  安卓系手表逐家验证模板。

## 7. v2+ 方向（不承诺，逐项立项）

- 腕上 action 与已读收敛的关系：仍受 R7 约束（`acknowledged ≠ read`）；腕上
  「标已读」须走已配对 surface 语义，属独立立项；
- 原生 watch app：PTT、对指定通知的听写回复（UNTextInputNotificationAction 类）、
  complication 未读数、离线队列——定位为**复用 docs/11 T2/T3 产物的独立后续阶段**
  （docs/11 明确专用硬件不进 T0–T3、T2 仅 iOS/Android App，本条不改写该边界）；
  语音「开会录音自动入库」超出 Octoooo 边界（Q5：不做对话、不做项目记忆），
  属 SayDo/信息库侧，此处只记不做；
- Wear OS / 华为 / vivo / OPPO / 三星逐家验证（§2 矩阵升档），安卓侧输入面
  （通知 RemoteInput / 自动化接力）随各家验证一并评估。

## 8. Watch Lite 只读原型实验（2026-09-05 增补，不改写上文 v1 / v1.5）

[docs/21 §13](21-daily-use-convergence-plan-Astra.md) 与
[docs/22 W0](22-daily-use-convergence-IMPL-PROMPT-Astra.md) 另立隔离实验入口，在
[`experiments/watch-lite/`](../experiments/watch-lite/README.md) 交付合成数据上的原生只读
演示（SwiftUI App + WidgetKit complication）。本节**不改变** §1–§6 的零手表端代码验收，
也不把实验启动写成 S9 真机通过、真实来源接入或审批可用。Q8 既有 v1 镜像 / v1.5 轻输入边界
保留。W1 准备见 [`experiments/watch-lite/W1-preparation.md`](../experiments/watch-lite/W1-preparation.md)。
2026-09-06 repair-3 只改隔离实验投影（额度样本身份、畸形 `runs` 计数），不改写上文 Q8 / R5。
2026-09-06 repair-4 续修同一隔离实验（lastValid 窗口/方向身份、Run 必填字段完整性），仍不改写上文 Q8 / R5。
2026-09-06 repair-5 续修同一隔离实验（离线回退绑定请求账号、历史样本整份身份、freshness 结构可信性），仍不改写上文 Q8 / R5。
2026-09-06 repair-6 续修同一隔离实验（host.status 与 staleHosts 联合陈旧、quota/task-source 证据冲突不按数组首项取值），仍不改写上文 Q8 / R5。
2026-09-06 repair-8 续修同一隔离实验（重复订阅身份唯一化：相同去重、冲突未知、不按数组首项），仍不改写上文 Q8 / R5。
2026-09-06 repair-10 续修同一隔离实验（重复 run 身份唯一化：相同去重、冲突则集合不可信、不按数组顺序），仍不改写上文 Q8 / R5。
2026-09-06 repair-11 续修同一隔离实验（旧缓存任务身份唯一化：相同去重、冲突则集合不可信、不按数组顺序），仍不改写上文 Q8 / R5。
2026-09-06 repair-12 续修同一隔离实验（hosts 身份唯一化与 hostSeenAt 顺序无关派生：相同去重、冲突则集合不可信、取 max seenAt），仍不改写上文 Q8 / R5。
2026-09-06 repair-13 续修同一隔离实验（tasks 输出顺序规范化：唯一化后按 lastActivityAt 降序、opaqueId 升序，与输入顺序无关），仍不改写上文 Q8 / R5。
2026-09-06 repair-14 续修同一隔离实验（时间字段严格 ISO-8601：与 Aindle datetime({offset:true}) 等价，其余为 null，不经 Date.parse 宽松解析），仍不改写上文 Q8 / R5。
2026-09-06 supervisor 收口：该隔离实验（W0）经独立评审 GREEN 与六项冻结门禁后报告 PROTOTYPE_READY（模拟器；S9 真机未测），仍不改写上文 v1 / v1.5、Q8 / R5。
