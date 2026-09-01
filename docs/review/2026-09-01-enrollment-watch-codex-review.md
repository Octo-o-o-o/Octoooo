# 2026-09-01 · docs/15 + docs/16 + docs/05 修订的 Codex 零上下文交叉评审 triage

## 元数据

- reviewer：Codex `gpt-5.6-sol`，`model_reasoning_effort="max"`，`codex exec -s read-only` headless
  （禁载本机 MCP 工具面），经 `~/.octoworkflow/await_external_cli.py` 包装后台执行，正常完成（exit 0）。
- 评审对象：docs/15-device-enrollment-design.md、docs/16-watch-surface-plan.md（**评审快照为
  输入面章节加入前的版本**，见「版本差异」）、docs/05 本轮增量、README 索引两行。
- 评审结论：总体 **RED**——3 P0 / 7 P1 / 3 P2。主会话对每条关键断言用独立命令重新核实后
  **全部采纳**，修复已落盘；本文件为 triage 记录，原始报告全文附文末。

## P0（全部独立核实成立，已修）

| # | Codex 断言 | 独立核实（本会话真实读取） | 修复落点 |
|---|---|---|---|
| P0-1 | 共享 join password 自动批可绕过 revoke：`pair.request` 允许已撤销 ID 重新申请，approve 的 UPSERT 把 `revoked_at` 重置 NULL；`jp:proof` 无安全协议定义，evil twin 可捕获 | `src/store.ts` devices UPSERT `revoked_at = NULL`（ON CONFLICT 分支）属实；`src/gateway.ts` `handlePairRequest` 仅拒绝 `revoked_at === null` 的已配对设备，已撤销可重配属实 | docs/15：C3 改为**一次性 ticket 优先**（绑定 role/target/scope、原子一次性）；join password 自动批后置且前置 = 伪造网关 OQ；§7 新增第 9 条（已撤销身份不得经自动路径复活 + 泄露熔断/轮换）；§8 阶段表重排 |
| P0-2 | `approved_via` 与冻结事件契约不兼容：`pairing_approved_data` `additionalProperties:false` 且仅 `approved_by`，事件强制 `source.kind=owner`，运行时真实校验 | `docs/contracts/event-envelope.schema.json` `pairing_approved_data`（`additionalProperties:false`、required 含 `approved_by`）与 `event_pairing_approved`（`source.kind` const `owner`）属实；`src/events.ts` prepare/append 走 schema 校验属实 | docs/15 §6「批准审计」行改写：明确**不是冻结 1.0.0 内的兼容式新增**，须升级 payload schema 版本并定义自动批的真实 source 语义，走流程分级②契约评审；`hello` 需新增 enrollment capability 声明（现状无 capability 字段） |
| P0-3 | S9 清单引用不存在的 journal 事件与错误命令：回调实际落 `activity.delivered` + payload `status:"acknowledged"`（`activity.acknowledged` 事件类型存在于枚举但实现不产生）；`octo inbox` 只查 test-inbox 回发；`octo why` 必须带 activity id | `src/activity-service.ts` `acknowledgeDelivery` append `type: "activity.delivered"`、payload `status: "acknowledged"` 属实；`src/cli.ts` `why` 强校验 UUID 参数属实；`inbox` 即 listReplies 属实 | docs/16：§3.2 勘误落账形态；T1 改为「send 取 id → `octo why <id>`」；T5 改为查 journal `activity.delivered` + `surface_id=ntfy-mobile` + `status:"acknowledged"`，并标注 `octo inbox` 与此无关、T5 为可选观察项不阻塞 Pass |

## P1（全部核实成立，已修）

1. **C5「Web 代批」早已实现**：`web/app.js` `approvePairingCode` + 待批列表渲染属实（本会话
   读取确认）。docs/15 C5 改为现状勘误（已实现的是 owner token Web 批准），增量仅剩
   delegated `pairing:approve` scope（未来项）；§8 增加 E0（已存在）行；docs/05 §3.1-3 同步。
2. **通知全文与 docs/11 隐私裁决张力**：docs/11 §7「通知默认最小信息（『有更新』而不是
   prompt 正文）」属实；现 adapter 发全文属实。docs/16 §1 新增隐私纪律段：实测一律非敏感
   占位文本、锁屏预览记入证据（T2）；全文 vs 摘要归呈现档位立项；docs/15 §7-4 联动说明。
3. **矩阵档位措辞不规范/覆盖不全**：docs/04 四档无「公开常识」档属实。docs/16 §2 统一为
   [上游声明支持] 档（含 S9 行）；华为行解除「须华为手机」绑定（标待核）；新增小米
   Mi Fitness 行（待核）；vivo/OPPO 注明按具体型号+OS 逐一立证。Codex 引用的外部链接
   未在本会话独立打开核验，故相关表述一律以「待核」保守落笔、不升档。
4. **S9 验收不可重复**：docs/16 §4 增加环境记录要求；§6 Pass/Stop 量化为 N=5、≥4 成功、
   延迟报中位数与最大值；ack 明确为可选观察项。
5. **T8 断网对象不明 + publish 失败不重试**：`src/gateway.ts` publish catch 记 `failed`、
   无恢复重试属实。T8 拆为手机断网/网关断网两场景，现状如实标注；durable delivery 议题
   已在 docs/05 backlog（既有条目），不新开。
6. **§3.1 缺可执行总序**：docs/05 §3.1 头部新增总序段——docs/10 仍是当前施工入口；
   S9 为零代码 owner spike 不阻塞；第 2/3 项为下一份合同候选；Host Bridge T0 按 docs/11
   入口条件在 docs/10 出口后推进；「历史流程分级」引用改为 §0 现行范围规则 + 流程分级②。
7. **自动批缺 role/target 边界**：`gateway.ts` approve 需 role/scopes/target 属实。
   docs/15 §6 自动批行改为「只读最低档 role/target/scope 组合依 `assertRoleScopes`
   在立项时定死」，并与呈现档位立项联动（`activity:view` 现状仍得全文）。

另 P1 内含两处事实修正：C6 补 getUserMedia Secure Context（HTTPS/localhost）前置；
docs/15 §6 固件相对路径 `../../firmware/...` 修为 `../firmware/...`（本会话 `test -e` 复核断链属实）。

## P2（已修/已记）

- `octoooo://join` URI 规范化（percent-encoding、长度、重复参数、scheme 注册方）→ docs/15 §9 OQ；
- 「系统镜像端点」定位措辞 → docs/16 §1 采纳（ledger 只证到 `ntfy-mobile`，腕上到达靠物理证据）；
- 「Q6 兑现一半」易误读 → docs/05 §3.1 与 §4 改为中性表述（当前模型差异；Q6 裁决 =
  单人优先仅留缝隙，不构成 Device 字段承诺）。

## 版本差异声明（诚实边界）

Codex 评审快照的 docs/16 不含「§3 输入面设计」（腕上语音速记 / 裁决回复）——该章节为
owner 在评审窗口内新增裁定后补入。处理方式：输入面章节按**同批 findings 自查修正**
（P0-3 勘误已同步进 §3.2；其 T9 的 `octo inbox` 用法经核实为正确——查询对象正是
test-inbox 回发），但**未经独立外部复审**，已在 docs/05 §4 回执如实标注。其关键技术
前提（`POST /v1/replies` 存在、鉴权为 `Authorization: Bearer` + `x-octo-device-id`、
落 test-inbox）均经本会话直接读取 `src/gateway.ts` 确认。

## 遗留（不在本轮修复）

- docs/11「通知默认最小信息」与 ntfy adapter 发全文的张力：归呈现档位立项（docs/05 §3.1-2）；
- publish 失败无恢复重试：durable delivery，backlog 既有条目；
- Codex 提出的「更稳妥依赖顺序」六条已吸收进 docs/05 §3.1 总序与 docs/15 §8 重排。

## 第二次零上下文复审（同日 R2）与闭合

首轮修订后，主会话自查修正 15 处残留不一致（C3 语义断裂、"全部兼容式新增"自相矛盾、
E1 引用过时等），随后对**修订后全量文档（含首轮快照未覆盖的 docs/16 §3 输入面）**发起
第二次零上下文复审（同一 reviewer 配置）。R2 结论：**RED**——上轮 13 项中 6 项已修复、
7 项部分修复，另报 3 P0 / 7 P1 / 4 P2 新 findings。主会话逐条独立核实后全部采纳并
同日修订（**闭合状态以下方 R3 节为准**——R3 判定其中 jp 清理与升版措辞仍有残留）。
关键核实与修复：

| R2 finding | 独立核实 | 修复 |
|---|---|---|
| P0-1 共享 join password 即使后置仍无法保持 revoke 语义（device_id 客户端自报、换 ID 绕过） | R5/store UPSERT/handlePairRequest 复核属实 | **彻底移除共享口令自动批**（docs/15 §2/§3.2/§7-2/§7-9/§8；「WiFi 密码」体验由 ticket 短码承担）；§7-9 改写为「自动批凭证必须不可转用」原则 |
| P0-2 裁决回调「L0/L1 直接生效」越过 R5（弱输入永远不得授权审批及副作用）；HMAC 只签 `channel:activityId` 无法证明所选选项 | docs/03 R5 原文与 src/callbacks.ts 复核属实 | docs/16 §3.2 改为**一律 draft 无例外**；签名收紧要求列全（activity_id+action_id+request_id+expires_at+nonce+同组原子作废） |
| P0-3 契约升版范围应为整个 event-envelope（顶层 `$id`/version 与 `source.kind` 约束），非仅 payload | schema 顶层 `urn:...:1.0.0` 复核属实 | docs/15 §6 与 docs/05 措辞改为 event-envelope schema 升版 + hello capability 同一合同 |
| P1 CLI 命令不可执行（`command -v octo` 为空，canonical 为 `pnpm exec tsx src/cli.ts`） | 本会话复核属实 | docs/16 T1/T5/T9 命令形态全改 |
| P1 Shortcut token 经 iCloud 同步 = 可复制凭证非硬件身份；target enum 无合适值 | assertRoleScopes/deviceTargets 复核属实（surface+仅 reply:create 合法；target 复用 web-surface 凑合） | docs/16 §3.1 补凭证语义/轮换/撤销/传输约束与 target 现状 |
| P1 矩阵 blanket 升档（动作组合仅 [存在] 档）；T9/T10 缺前置与判定；验收 3/5 无归属；watch-native 与 docs/11 T0–T3 边界冲突；delegated scope 并非"不动协议语义"；总序缺 owner gate | 逐项复核属实 | docs/16 §2 逐单元格标档、T9/T10 补前置与 Pass/Fail/Inconclusive、§6 三态判定；§7 改「复用 T2/T3 产物的独立后续阶段」；docs/15 §8 留口行标注契约变更；docs/05 §3.1 补 owner choice gate |
| P2 Q8 行与 README 缺 v1.5、C7 深链非 credential 载体、"几乎零改动"含糊、triage 首轮表述过度 | 复核属实 | 均已修（docs/05 Q8 行、README、docs/15 §2 辨析、docs/16 §1、本文件本节即为 triage 修正） |

R2 对 docs/16 §3 输入面的正向核验：`POST /v1/replies` 存在、鉴权 Bearer+`x-octo-device-id`、
无 activity_id 时新建 correlation、202 响应 destination=test-inbox、`reply.received`
source 为该 surface 且 `side_effect_allowed=false`——**全部与实现相符**（B1 节）。

注：R2 指出外部 reviewer 的 exit-code 元数据无仓内 receipt 可独立验证——如实承认，
本文件记录的 reviewer 配置与结论以各轮原始输出为据，不另行主张审计强度。

## 第三次零上下文复审（2026-09-02 R3）与最终状态

R2 修订后发起第三次复审（同一 reviewer 配置，收尾轮）。R3 结论：**RED**——
A2（裁决一律 draft）已闭合；A1 未闭合（jp 在 §6 扩展表/REST/固件行/§7-6 仍是现行
设计残留）；A3 部分闭合（E1 阶段表一处仍写 payload 升版）；另报 1 项新 P0
（ticket「绑定待批请求」与 C6 先生成后扫码的时序不可同时成立）、8 P1、3 P2。
主会话逐条独立核实（jp 残留 grep 全量定位、gateway approve 先 store 后 journal
无共同事务、send/事件日志路径的真实形态）后**全部采纳，2026-09-02 修复落盘**：

- **jp 协议面彻底清除**：§6 `enrollment` kind 只留 `tk`、删 join-password REST 与
  固件输入、§7-6 措辞、§5「接入密码」统一为「接入码」；历史注记保留；
- **ticket 语义定形**：改为 **bearer + 消费即绑定**（首个 `pair.request` 原子占有），
  「不可转用」论证修正为「一次性消费 + 短 TTL ⇒ 旧凭证不可复用；重新接入须 owner
  新发票 = 新授权」；新增 §7-10 事务边界（消费/绑定/批准/journal 同一事务或幂等流程）；
- **「审计天然完整」勘误**：§1 如实标注现实现 store 提交与 journal append 无共同
  事务，E1 合同须定义 outbox/补偿/幂等边界；
- **E1 阶段表升版范围**改为 event-envelope schema/version 整体升版；
- **E1 前置三 OQ 升格为 docs/05 §1 Q9（待决、阻塞 E1）**，进入唯一裁定状态源；
- docs/16：draft 裁决补**持久化契约依赖**（版本化 `decision.drafted`/reply v2）；
  T10 改为**主测 `http` action**（生产形态）+ 约束性 Pass 三态；v1/v1.5a Pass 加
  时间窗（120s/60s）；华为/小米/vivo/OPPO 单元格降为「待核（未达 [存在] 档收录
  标准）」；T1 给出完整可复制命令、T5 标 `$OCTO_EVENT_LOG`；跨不可信网络明确
  HTTPS（非 wss）；**证据脱敏纪律**：原始材料落 gitignored `docs/private/watch-evidence/`，
  可提交文件只留脱敏摘要（token/topic/回调 URL/私网地址/设备 ID 不得出现）；
- docs/05：Q8 行与 §3.1「互不依赖」措辞修正（E1 有 Q9 前置与呈现档位联动）、
  §4 回执改为三轮真实历程、backlog 凭据条目缩窄（revoke/rotate 已实现）。

**最终状态（诚实声明）**：owner 设定的两轮复审预算已用完，R3 findings 的修复
**未再经外部复审**，经会话内逐条自查核验（每处修复对照 R3 建议与真实代码坐标）。
三轮均 RED 的含义是设计文档在评审中持续收敛，不是方向被否——R3 明确
「receiver-first 与弱回调一律 draft 的方向可以保留」。E1/v1.5b 施工前置已收敛为：
Q9 裁决 + 各自契约立项；手表 v1/v1.5a spike 与 E0 不受阻塞、可立即执行。
是否为 R3 后修复追加一轮外部背书，由 owner 决定。

## 附：R1 Codex 原始报告全文

> 以下为 reviewer 最终输出原文，未改动。其中 docs/16 的行号对应评审快照（输入面加入前）。

总体 verdict：**RED**。核心方向可取，但 docs/15 有自动接入安全与契约兼容缺口，docs/16 的 S9 验收包含与当前实现不符的证据断言；这些应先修正文档再推进。

### A–E verdict

| 任务 | Verdict | 结论与证据 |
|---|---|---|
| A · docs/15 | 部分成立 | "发现×传递×批准"和旧客户端不带新字段的兼容思路成立。但当前 `pair.request` 严格拒绝未知字段（gateway.ts:909）；`hello` 没有 enrollment capability（gateway.ts:761）。`approved_via` 也会被现有事件 schema 拒绝（event-envelope.schema.json:623）。自动批还有 P0 安全问题。 |
| B · docs/16 | 部分成立 | 对 Apple Watch S9 和 Wear OS，"手机 app 通知由系统转到手表、无需手表端代码"有官方机制支持。但这只是 `ntfy-mobile` 的系统外延，不是本仓可独立路由、记账的 Watch Surface；跨平台矩阵和 S9 清单均需修。R5 方向成立，R7 概念成立但当前事件断言错误。 |
| C · docs/05 | 部分成立 | Q5 仍缓议、Q6 仍单人、Q7 仍 T0 未验证，未发现直接改判。但 §3.1 的"立即"、当前 docs/10 施工入口、Host Bridge"下一块关键砖"和 historical 流程引用之间没有可执行总序。 |
| D · 四个技术断言 | 成立 | 四项均被当前代码与 schema 直接证实（D1 routing.ts:37/90/171；D2 types.ts:35 + activity.schema.json:7；D3 types.ts:38/123；D4 ntfy.ts:27）。 |
| E · 优先级 | 部分成立 | S9 无代码实测提前是低成本、强证据动作；但 ntfy priority、Activity 属性、E1、Host Bridge 的依赖顺序未收敛。尤其 C5 已经实现，E1 状态过时；priority 也不应由 `away` 代替 Activity 紧急度。 |
| README 索引 | 成立 | 路径和摘要正确；目标文档需先消除 RED。 |

### P0 · 必须先修

1. 共享 join password 自动批可绕过设备 revoke，并且 `jp:proof` 没有安全协议定义（gateway.ts:912 允许已撤销 ID 重新申请；store.ts:542 批准时把 `revoked_at` 重置为 NULL；`fp` 允许为空、mDNS 不可信、hello 无 nonce/PAKE）。建议：E1 不上长期共享自动批；优先 owner 生成、原子一次性消费且绑定设备公钥/待批请求、role/target/scope 的 ticket；若保留密码必须定义 PAKE 或可信带外固定指纹的 wss，并规定已撤销身份不得自动复活、泄露后全局熔断与轮换。
2. "全部兼容式新增"与冻结的事件契约不兼容（pairing_approved_data `additionalProperties:false` 仅 `approved_by`；event_pairing_approved 强制 `source.kind=owner`；events.ts:74 运行时校验）。建议：升级 event payload/schema 版本，为 gateway-on-behalf-of-owner、auto:ticket、auto:jp 定义真实来源与授权依据；WS hello 增加显式 capability。
3. S9 清单要求了当前实现不会产生的 journal 事件，并给出错误查询命令（receiver callback 写 `activity.delivered`、payload status 才是 `acknowledged`；`octo inbox` 只查 Surface 回发；`octo why` 缺必需 Activity ID）。应改为 canonical 命令并在 events.jsonl 检查 `activity.delivered`、`surface_id=ntfy-mobile`、`status=acknowledged`。

### P1 · 应修

- C5 已经实现，而且不是 delegated approval（web/app.js:742/823/128）。应拆成"Web owner approval：已实现"和"真正 `pairing:approve` delegated scope：未来"。
- 通知全文与 docs/11 的隐私裁决冲突（docs/11:144 通知默认最小信息）。应先裁定 v1 永远发通用摘要或先落 sensitivity/presentation tier；S9 spike 只能用非敏感测试文本，并补锁屏预览测试。
- 跨平台矩阵证据档位不规范且覆盖不完整（"公开常识"不是 docs/04 四档；华为不必须华为手机；小米 Mi Fitness 行缺失；vivo/OPPO 应绑定具体型号）。
- S9 验收不可重复（无 N、成功率、时限；T8 未区分断网对象；publish 失败只记 failed 不重试 gateway.ts:379）。
- §3.1 没有可执行总序（docs/10 仍是施工入口；"立即"与 T0 关系不明；引用 historical 流程分级；docs/15 自列 OQ 应为 E1 前置）。
- 自动批策略缺 role/target 与敏感度边界（approve 需 role/scopes/target，gateway.ts:499；`activity:view` 仍返回完整正文）。
- C6 PWA 扫码缺 HTTPS 前置（getUserMedia 为 Secure Context 能力）；docs/15:127 `../../firmware/...` 断链。

### P2 · 建议

- `octoooo://join` 应规定 RFC 3986 percent-encoding、最大长度、重复参数处理；scheme 注册方说明。
- v1 中 ledger 只能证明 `ntfy-mobile`，建议称"系统镜像端点"，Watch 端到端档位只由物理证据升级。
- "Q6 兑现一半"易误读，可改中性的"当前模型差异"。

### 更稳妥的依赖顺序

1. docs/10 保持当前实施主线。2. 修正 docs/16 后先做 S9 零代码、非敏感数据实测；不阻塞 docs/10。3. docs/10 出口后按 docs/11 入口条件推进 Host Bridge T0。4. 单独评审 Activity 的 urgency/sensitivity/presentation tier；这是全文通知、watch priority 和弱设备展示的共同前置。5. 再决定 ntfy priority；ntfy 将 priority 定义为消息紧急度，不应直接用 `away` context 代替。6. Enrollment 先承认 Web owner approval 已完成，再设计绑定设备的一次性 ticket；长期共享 join password 自动批后置。

最终 verdict：**RED**。理由不是手表 receiver-first 方向错误，而是当前文档会让实施者构造一个可绕 revoke、可被 evil twin 捕获的自动接入路径，同时按不存在的 journal 事件执行 S9 验收。修完上述 P0 后，Apple Watch S9 的零手表端代码 spike 可以按证据纪律推进。

本会话未修改任何文件，也未运行产品门禁。

## 附：R3 Codex 原始报告全文（2026-09-02 收尾轮）

> 以下为 R3 reviewer 最终输出原文，未改动。其行号对应 R2 修订后、R3 修复前的文件状态。

结论：**RED**。R2 的 3 个 P0 中，A2 已闭合，A1 未闭合，A3 仅部分闭合；另发现 ticket 安全时序、draft 持久化和验收有效性等遗漏。

## A · R2 三个 P0

| 项目 | Verdict | 证据 |
|---|---|---|
| A1 彻底移除共享 join password 自动批 | **未闭合** | 正文称唯一凭证为 `tk`（[15:45](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:45)），但扩展表仍允许 `kind:"jp"`（[15:127](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:127)）、保留 join-password REST（[15:131](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:131)）、固件 join-password 输入（[15:134](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:134)）和 `jp` 泄露语义（[15:150](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:150)）。这些是现行设计，不是历史注记。 |
| A2 裁决回调一律 draft，签名收紧完整 | **已闭合** | 明确 `side_effect_allowed=false`、强设备确认后才生效、无 L0/L1 例外（[16:108](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:108)）；签名绑定 `activity_id/action_id/request_id/expires_at/nonce` 并原子作废同组选项（[16:113](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:113)）。全文未发现现行“直接生效”残留。 |
| A3 event-envelope 整体升版 | **部分闭合** | §6 已正确写明升级整个 event-envelope `$id`/`schema_version` 及 source 约束（[15:128](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:128)，现契约见 [schema:3](/Users/wangyixiao/WorkSpace/Octoooo/docs/contracts/event-envelope.schema.json:3)）；但 E1 阶段表又退回“`pairing.approved` payload schema 升版”（[15:171](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:171)）。 |

## B · P1/P2 修复复核

| 项目 | Verdict | 结论 |
|---|---|---|
| 矩阵逐格标档 | **部分** | Apple/Wear OS 的基础镜像能力有官方依据（[Apple](https://support.apple.com/en-us/108274)、[Wear OS](https://support.google.com/wearos/answer/6056802?co=GENIE.Platform%3DAndroid&hl=en)），Apple Watch 运行 Shortcut 也成立（[Apple Shortcuts](https://support.apple.com/guide/shortcuts/run-shortcuts-from-apple-watch-apd5888b0858/ios)）。但华为/小米/vivo/OPPO 单元格同时写 `[存在]` 与“待核/NOT_VERIFIED”（[16:54](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:54)），不符合 `[待核]` 与四档的区分；triage 还错误声称华为行已“标待核”（[review:28](/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-09-01-enrollment-watch-codex-review.md:28)）。 |
| CLI canonical 形态与 journal 事件 | **已闭合** | T1、T9 均改成 `pnpm exec tsx src/cli.ts`（[16:140](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:140)、[16:148](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:148)）；T5 正确核对 `activity.delivered/status:"acknowledged"`（[16:144](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:144)）。 |
| Shortcut 凭证、scope 与 target | **已闭合** | 已说明 token 可复制、iCloud 同步、轮换/revoke、`reply:create` 最小 scope 和暂用 `web-surface`（[16:76](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:76)）；与当前 target 枚举和 role/scope 白名单相符（[types:112](/Users/wangyixiao/WorkSpace/Octoooo/src/types.ts:112)、[gateway:1196](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:1196)）。 |
| T9/T10 前置与判定 | **部分** | T9 已有前置和 ≥4/5 判定；T10 也有结果分支，但生产目标是 `http` callback，预研却发送 `view` action（[16:149](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:149)），不能证明未来 HTTP action 可呈现/执行；ntfy 官方也将两者定义为不同 action 类型（[ntfy action buttons](https://docs.ntfy.sh/publish/#action-buttons)）。 |
| 验收三态 | **部分** | 3/5 已归 Inconclusive，二次仍 3/5 归 Stop（[16:169](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:169)）；但没有单次到达时限，T10 的“部分显示/需展开”也未归入三态。 |
| 总序 owner gate | **部分** | owner 三选一 gate 已补（[05:194](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:194)），但同段称三候选“互不依赖”（[05:198](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:198)），与 E1 必须联动呈现档位、默认授权档位的要求冲突（[15:145](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:145)）。 |
| watch-native 与 docs/11 边界 | **已闭合** | 已改成复用 T2/T3 产物的独立后续阶段（[16:185](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:185)），没有把手表原生端塞入 T0–T3。 |
| delegated scope 契约标注 | **已闭合** | 已明确 `pairing:approve` 不在现有枚举/Schema，须版本化契约变更和兼容测试（[15:174](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:174)）。 |
| Q8 与 README | **已闭合** | Q8 已含 v1.5 语音速记和 draft 裁决（[05:62](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:62)）；README 摘要一致（[README:84](/Users/wangyixiao/WorkSpace/Octoooo/README.md:84)）。 |
| C7 非 credential 载体 | **已闭合** | 已明确只是批准页导航、不含凭证（[15:57](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:57)）。 |
| “零改动”边界 | **已闭合** | 已区分 v1.5a 零网关代码、v1.5b 需要 adapter/回调改动（[16:22](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:22)）。 |
| triage 准确性 | **未闭合** | R2 仍宣称“同日修订闭合”（[review:69](/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-09-01-enrollment-watch-codex-review.md:69)），与上述 A1/A3 残留矛盾；docs/05 也重复了该闭合结论（[05:297](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:297)）。 |

## Findings

### P0

1. **旧项未闭合：共享口令仍是可实施协议面。**  
   删除 `jp` kind、join-password REST、固件输入及风险描述；将 [15:115](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:115) 统一为“接入码”，将“ticket 优先于共享密码”改为“共享密码已移除”。明确历史段可保留。

2. **旧项未闭合：阶段合同仍可能只升 payload。**  
   将 [15:171](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:171) 改为“event-envelope schema/version 整体升版”，并包含 `$id`、顶层 version、source/security、生产者/消费者兼容和 hello capability。

3. **新发现：ticket 的安全绑定与 C6 时序不可同时成立。**  
   ticket 被描述为“绑定待批请求”（[15:45](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:45)），但 C6 是 owner 先生成 ticket、新设备后扫码发起请求（[15:79](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:79)），现拟议 `pair.request` 又没有 request ID、设备公钥或稳定身份（[15:127](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:127)）。按现文唯一可实现的是“首次使用时才绑定”的 bearer ticket，无法支撑“不可转用”断言。应明确两阶段 challenge/设备公钥绑定，或承认 bearer 语义并重新评估风险；ticket 消费、请求绑定和批准必须定义同一事务/幂等边界。

### P1

1. **E1 前置没有进入 canonical 决策 SoT。** docs/05 声称 §1 是唯一状态源（[05:3](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:3)），但伪造网关、默认授权档位、URI 规范仍只在 docs/15 的“建议增补”中（[15:176](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:176)）。应建立具名 Q/ADR 及阻塞状态。

2. **“复用现有 approve 流水即可保证审计完整”不成立。** 文档作此断言（[15:28](/Users/wangyixiao/WorkSpace/Octoooo/docs/15-device-enrollment-design.md:28)），但当前代码先提交设备批准，再 append journal（[gateway:510](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:510)、[gateway:518](/Users/wangyixiao/WorkSpace/Octoooo/src/gateway.ts:518)），两者没有共同事务。E1 合同应要求预校验事件并采用 transactional outbox、补偿或可恢复幂等流程。

3. **v1.5b 没有 draft 裁决的持久化契约。** 文档要求记录结构化选择、nonce 和同组选项消费（[16:104](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:104)），但现 `reply.received` 只能存 text/activity_id（[schema:672](/Users/wangyixiao/WorkSpace/Octoooo/docs/contracts/event-envelope.schema.json:672)），`test_inbox` 也只有文本列（[store:369](/Users/wangyixiao/WorkSpace/Octoooo/src/store.ts:369)）。需定义版本化 `decision.drafted` 或 reply v2、消费状态与强确认引用。

4. **T10 验证了错误的 action 类型。** 应测试 2–3 个指向无副作用探针的 `http` action，或同时测试 `view`/`http` 并分别判定，不能用 `view` Pass 直接支持 v1.5b。

5. **矩阵证据档位仍过高且不可追溯。** 华为/小米/vivo/OPPO 应先标 `[待核]`，取得具体型号、手机 OS、管理 app 版本和官方链接后再升档；不要以“未实测”列替代单元格证据档位。

6. **验收无时间窗口。** ≥4/5 没规定每条在多久内到达，理论上无限等待也能 Pass。应给 v1、v1.5a 各自固定超时，并把 T10 部分呈现归入 Inconclusive/约束性 Pass 中的一个明确状态。

7. **证据落点可能泄露凭证。** Shortcut 含 bearer token（[16:71](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:71)），T10 涉及 ntfy token/topic，而原始照片、录屏和 journal 被要求落到可跟踪的 `docs/review/watch-evidence.md`（[16:151](/Users/wangyixiao/WorkSpace/Octoooo/docs/16-watch-surface-plan.md:151)）。应把原始材料放入 gitignored `docs/private/`，公开文档只留脱敏摘要，明确不得出现 token、topic、回调 URL、私网地址或真实设备 ID。

8. **triage 不能继续标“已闭合”。** 修完上述 blocker 后再更新 [review:75](/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-09-01-enrollment-watch-codex-review.md:75) 与 docs/05 回执；当前结论应改为第三轮 RED/待修。

### P2

- docs/05 backlog 仍列“显式 revoke/rotate 及对应审计事件”（[05:325](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:325)），但这些已实现；应只保留陈旧设备清理/保留策略。
- docs/05 仍称输入面章节“未经独立外部复审”（[05:307](/Users/wangyixiao/WorkSpace/Octoooo/docs/05-open-questions-and-next.md:307)），与 R2 明称覆盖完整 §3（[review:71](/Users/wangyixiao/WorkSpace/Octoooo/docs/review/2026-09-01-enrollment-watch-codex-review.md:71)）矛盾。
- T1 的 `send ...` 应换成可复制的完整命令；T5 应写 `$OCTO_EVENT_LOG`（默认 `logs/events.jsonl`）；Shortcut 的 REST 路径跨不可信网络应明确要求 HTTPS，`wss` 与该 POST 无关。

相对 Markdown 文件链接程序化扫描未发现断链；主要问题是上述语义、阶段和事实断裂。本轮只读，未修改文件，也未运行产品门禁。

总体 verdict：**RED**。receiver-first 与弱回调一律 draft 的方向可以保留，但共享 `jp` 协议面、event-envelope 升版范围和 ticket 绑定模型仍存在 P0 级矛盾；当前文档不能作为 E1/v1.5b 的实施依据。