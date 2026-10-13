# 15 · 设备接入方式全景与可扩展 Enrollment 结构（2026-09-01）

> 地位：设备接入（enrollment/pairing）体验的 canonical 设计记录，承接 owner 2026-09-01
> 的两轮讨论：①「WiFi 式接入」隐喻成立但只落在体验层，底层保持 per-device scoped token；
> ②本文把扫码、近距、可信设备传递、声波等全部信道**一次想完**，裁定每类设备的最合适方式，
> 并把协议扩展口留好——**本文不是施工授权**，分阶段落地见 §8，实施前按惯例另出 IMPL-PROMPT。
>
> 不变量（沿用 docs/03、docs/11 §7、docs/00-inputs §9/§25）：
> - 每设备独立 token（只存 hash）、scoped、可 revoke/rotate；任何引导凭证都不是长期凭证；
> - 配对只证明「这台设备」，不证明「当前是 owner」；弱终端输入仍是 draft / 无工具回程；
> - 回发只进 `test-inbox`；WS 协议 `1.0.0` 语义冻结，扩展优先兼容式新增，
>   触及冻结契约（如事件 payload schema）时必须显式升版并过契约评审（流程分级②）。

## 1. 统一抽象：接入 = 发现 × 传递 × 批准

任何一种「接入方式」都可以分解为三个**正交**维度的组合。新增一种方式 = 换一个维度的实现，
协议与数据流不变。这是整个可扩展结构的骨架：

| 维度 | 回答的问题 | 实现枚举 |
|---|---|---|
| **发现 Discovery** | 设备怎么知道网关在哪 | 预置/手输 URL（现状）· mDNS 广播 · payload 内嵌地址（扫码/声波等自带） |
| **传递 Transfer** | 引导信息怎么从一端到另一端 | 人工输入 · 设备出码 · QR（双向）· BLE · NFC · 声波 · 剪贴板/链接 |
| **批准 Approval** | 谁点头、给什么权限 | owner CLI / owner Web（均已实现，E0）· 已信任设备代批（未来，delegated scope）· 接入凭证自动批（E1，最低权限） |

现有的「Tab5 屏上出六位码 → owner 在 Mac 上 `pair approve`」= 预置 URL × 设备出码 ×
owner CLI 批。它不被替换，只是矩阵里的一格。

关键收敛点：**不论哪个组合，最终都走同一条现有流水**——
`pair.request` → `pairing.requested`（journal，append-only）→ approve → 发放该设备
专属 token → `pairing.approved`。自动批准也不许绕过这条流水，使审计路径统一。
（勘误 2026-09-02 三轮评审：「统一」≠「天然完整」——现实现里 approve 先提交
store 再 append journal，两者**无共同事务**（[src/gateway.ts](../src/gateway.ts)
approvalMatch 分支），崩溃窗口内可能有批准无事件。E1 合同必须定义预校验 +
事务/outbox/可恢复幂等边界，见 §7-10。）

## 2. 统一 Enrollment Payload（扩展口之一）

所有「机器传递」信道传的是**同一个版本化 payload**，信道只是载体（借鉴 Matter 的
setup payload 思路：QR / NFC / 手输码编码同一结构）：

```text
octoooo://join?v=1&gw=<ws-url 或 mDNS 实例名>&fp=<网关指纹|空>&c=<kind>:<proof>&l=<label 建议>
```

- `v`：payload 版本，独立于 WS `protocol_version` 演进；
- `gw`：网关地址；局域网内可为 mDNS 实例名，跨网为 `wss://` URL；
- `fp`：网关身份指纹（v1 允许为空，位置先占住；长期 = 网关公钥/证书指纹，用于
  防伪造网关，见 §7）；
- `c`：凭证种类与证明。**唯一 kind：`tk`（一次性 enrollment ticket）**——owner 在
  管理页生成，短 TTL、**bearer 语义 + 消费即绑定**（生成时尚无配对请求可绑定——
  C6 时序是先生成后扫码——故绑定发生在消费时：首个携带它的 `pair.request` 原子
  占有该 ticket，占有即作废）；role/target/scope 组合在生成时固定于 ticket。
  机器传递与人工输入（短码形式）都可用。**QR/NFC/声波里只放 ticket**，
  拍到二维码 ≠ 拿到长期凭证。「不可转用」的准确论证：一次性消费 + 短 TTL 使旧
  凭证天然不可复用；被撤销者要重新接入必须由 owner **重新生成一张新 ticket**——
  那是 owner 的一次新授权，不是绕过 revoke（共享口令做不到这一点，故被移除）。
  （共享 join password 经 2026-09-01 两轮交叉评审**移除**：客户端自报 device_id +
  approve 复活语义下，共享口令无法保持 revoke——换 ID 即绕过；「WiFi 密码」体验由
  ticket 短码等价承担。若未来重新引入共享口令，须以稳定设备身份绑定 + PAKE 或
  固定指纹 wss 为前提，走契约评审重新立项；）
- `l`：设备命名建议（可空）。

载体映射：QR = URI 的图形编码；NFC = NDEF URI record；声波 = URI 的音频编码
（ggwave 类调制）；剪贴板 / AirDrop / 短信 = 文本本身；BLE 配网 = provisioning
会话中的同名字段。**新增信道不新增语义**。（辨析：C7 的「批准页深链」不是
enrollment credential 载体——它不含任何凭证，只是给已授权批准者的导航，语义上
与本 payload 无关。）

## 3. 信道全景清单与裁定

逐个评估，四档裁定：**基线保留 / 建议做 / 留口不排期 / 明确不做**。

### 3.1 基线保留（已存在）

| # | 信道 | 说明 |
|---|---|---|
| C1 | 预置/手输（menuconfig、`.env`、手输 URL） | Tab5 现路径；一切自动化失效时的兜底，永久保留 |
| C2 | 设备出码 + owner 批准 | 现有六位码流程，批准端已有 CLI 与 Web 两种（E0）；TV/难输入设备的骨干路径 |

### 3.2 建议做（纯软件、复用现有流水、收益直接）

| # | 信道 | 原理 | 最适设备 |
|---|---|---|---|
| C3 | **一次性 enrollment ticket 自动批**（接入体验主路径） | owner 生成短 TTL、**bearer + 消费即绑定**（§2）、生成时固定 role/target/scope 的 ticket；`pair.request` 携带 ticket 证明，网关验证后自动 approve，只授只读最低档；ticket 消费、请求绑定、批准与 journal 必须在**同一事务/幂等边界**内（§7-10）。**共享 join password 自动批已移除**（2026-09-01 评审：口令可转用、无法保持 revoke 语义，见 §2/§7-9）——「WiFi 密码」体验由 ticket 短码承担 | 能打字/能收 payload 的设备快速接入 |
| C4 | **mDNS 发现** | 网关广播 `_octoooo._tcp`（TXT：名称、协议版本、`fp`），设备扫描出「Octoooo · 某某的 AI」；可配置关闭 | 消除「手输 Mac 局域网 IP」这个当前最重的步骤；撑起「像连 WiFi」体验的其实是这一步 |
| C5 | **可信设备代批（delegated approval）** | 现状勘误（2026-09-01 评审）：**「owner token 在 Web 上批准待批配对」已实现**（[web/app.js](../web/app.js) `approvePairingCode` + 待批列表）。C5 的真正增量只剩「给非 owner-token 设备授 `pairing:approve` delegated scope」，属未来项 | TV/Tab5 出码后，owner 在任一已解锁 Web 面点批准（已可用）；手机免 owner token 代批为未来项 |
| C6 | **QR 方向 A：管理页出码、新设备扫** | owner 在管理页生成 ticket → 展示 QR → 新设备用摄像头扫（PWA 走 getUserMedia；**Secure Context 前置：HTTPS 或 localhost，普通局域网 HTTP 页无摄像头权限**），payload 自带 `gw`+`tk`，发现与凭证一步完成 | 有摄像头的手机/平板/车机——最快路径 |
| C7 | **QR 方向 B：新设备出码、已信任手机扫** | 新设备把「pairing code + gw 提示」编成 QR 显示；已信任手机扫码直接跳到该 pairing 的批准页 | C2+C5 的加速糖，TV/Tab5 适用；实现上只是个深链 |

### 3.3 留口不排期（口已在 §2/§6 留好，等真实设备/需求出现再做）

| # | 信道 | 生态位 | 现实约束 | 先例 |
|---|---|---|---|---|
| C8 | **BLE 配网** | **无屏无输入硬件的主路径**（未来音箱型/传感器型/无屏 M5 系）：手机连设备 BLE，把 Wi-Fi 凭据 + enrollment payload 一次推过去 | ESP-IDF `wifi_prov_mgr` 成熟；但 controller 端 Web Bluetooth 在 Safari/iOS 不可用，届时需 native app 或 Android Chrome；当前设备清单里没有无屏设备，Tab5 有屏出码更顺 | Amazon/Espressif 标准配网 |
| C9 | **声波** | 兜底生态位：两端**没有任何无线电共同语言**、但一端有扬声器一端有麦克风（如网页 → 无摄像头无 BLE 的设备）；近场性天然（隔墙衰减） | 速率低（每秒几十字节，恰够 §2 URI）、受环境噪音影响、可被录音重放（必须只传短 TTL 一次性 ticket）；调制解调（ggwave 类 FSK/chirp）工程成本高 | Chromecast Guest Mode 超声波 PIN |
| C10 | **NFC** | 碰一下接入 | Web NFC 仅 Android Chrome；iOS Safari 不支持；当前硬件清单（Tab5/ESP32）无 NFC 芯片 | Matter/HomeKit NFC tag |
| C11 | **近距推送**（iOS「分享 WiFi 密码」模型：新设备进配对模式，旁边已信任手机弹窗「允许 Tab5 接入？」） | 体验最顺滑的形态 | = BLE 发现（C8）+ 代批（C5）的组合糖，依赖两者先落地 | iOS WiFi 分享、AirPods 弹窗 |

### 3.4 明确不做

| 方式 | 理由 |
|---|---|
| 共享密码即长期凭证（真 PSK 模型） | 违反 per-device token 不变量；「一人泄露全网重设」正是 WiFi 模型最痛处，密码换 token 恰好修复它 |
| 同局域网自动信任（同网即入、免凭证） | 串门客人/evil twin 直接进；违反安全基线 |
| UWB / 蓝牙经典 / 自定义射频 | 无硬件、无生态位 |

## 4. 设备形态 × 推荐方式矩阵

「不做特别多种，但每类设备都有最合适的一种」的落点：

| 设备形态 | 现实约束 | 首选 | 备选 | 依赖 |
|---|---|---|---|---|
| 手机/平板浏览器（PWA） | 有摄像头、能打字 | 扫管理页 QR（C6） | 手输 ticket 短码（C3） | C6/C3 |
| 网关同机 Mac 浏览器 | localhost | 现状配对向导 | — | 无 |
| TV / 盒子浏览器 | 遥控输入痛苦、无摄像头 | 出码 + owner 在 Web 批（C2+E0，可加 C7 糖） | 遥控输 ticket 短码（C3） | C3/C7 |
| Tab5（有屏触摸、无摄像头） | 软键盘可用但痛；有屏出码顺 | 出码 + owner 在 Web 批（C2+E0） | ticket 短码（固件 enrollment 支持后，E3） | 固件后续版本 |
| Kindle / e-ink 实验浏览器 | JS 能力受限、输入极弱 | 出码 + owner 在 Web 批（若配对页跑得动）；否则预置 URL（C1） | — | docs/14 已知受限 |
| 无屏无输入新硬件（未来） | 无屏无码可出、无摄像头 | BLE 配网（C8） | 声波（C9） | 留口 |
| 车载 / 其他 Android | 通常有摄像头 | 扫码（C6） | 出码 + owner 在 Web 批（C2+E0） | C6 |

## 5. 「WiFi 隐喻」在 UI 上的落法

- 措辞统一用「网关名称 + 接入码」（接入码 = 一次性 ticket 短码；不存在长期
  「接入密码」概念），视觉做成 WiFi 卡片式（名称、信号≈在线状态、已接入设备数），
  **不用 SSID 字样**，避免用户去系统 WiFi 设置里找；
- `#/devices` 做成路由器风格星型拓扑：中心是网关节点，周围是已接入 surface（名称、
  类型图标、在线态、最后活跃、权限档）。**Terminal 与 Machine 不混**（docs/00-inputs
  §16）：Agent 侧的 Machine/宿主如果将来上图，放网关另一侧分区呈现；
- `#/pairing` 向导按能力分流：检测到摄像头 → 引导扫码；否则 → 手输接入码
  （ticket 短码）/ 显示配对码等 owner 批准。

## 6. 协议与实现的扩展口（对照现有代码；优先兼容式新增，触及冻结契约处已显式标注升版）

| 口 | 现状坐标 | 扩展方式 |
|---|---|---|
| `pair.request` 字段 | [src/gateway.ts](../src/gateway.ts) `handlePairRequest` 用 `assertOnlyKeys(message, ["type","device_id","label"])` 严格拒收多余字段 | allowlist 增加**可选** `enrollment: { kind: "tk", proof }`（唯一 kind，见 §2）；不带 = 现行人批路径，旧客户端零影响。方向性：旧网关会拒收新字段，故 **`hello` 须同时新增 enrollment capability 声明**（现状 hello 无 capability 字段），客户端仅在网关声明后携带 |
| 批准审计 | `POST /v1/pairings/:code/approve`（owner token）；journal `pairing.approved` payload 受**冻结 schema** 约束：`additionalProperties:false`、required 含 `approved_by`、事件强制 `source.kind=owner`（[event-envelope.schema.json](contracts/event-envelope.schema.json) `pairing_approved_data` / `event_pairing_approved`），运行时真实校验（[src/events.ts](../src/events.ts)） | **勘误（2026-09-01 评审 P0-2，二轮修正范围）：`approved_via` 不是冻结 1.0.0 内的兼容式新增**——被锁的不止 payload：event-envelope 的顶层 `$id`/`schema_version 1.0.0` 与 `source.kind=owner` 顶层约束都会被触及，须**升级 event-envelope schema/version**、定义自动批的真实 source/security/授权依据与新旧生产者-消费者兼容，并把 `hello` capability 与版本协商纳入**同一份契约合同**（流程分级②） |
| 自动批准 | 无 | 网关内部在验证 `enrollment` 证明通过后调用**同一条** approve 流水（不绕 journal）；自动批的 role/target/scope 组合固定为只读最低档（具体组合依 `assertRoleScopes` 约束在立项时定死），写死在 policy，不接受请求方自报；**已撤销设备身份不得经自动路径复活**（§7-9） |
| 代批入口 | `GET /v1/pairings` 与 Web 端批准（`approvePairingCode`，owner token）**均已实现** | 剩余增量 = 独立 `pairing:approve` scope 授予非 owner-token 设备——位置留好，暂不实现 |
| enrollment ticket | 无 | 新增 owner REST：`POST /v1/enrollment/tickets`（生成短 TTL 一次性 ticket，返回 URI 与 QR 数据）。E1 合同必须定义 ticket 消费、请求绑定、批准与 journal 的**同一事务/幂等边界**（§7-10） |
| 发现 | 无 | 网关可选启动 mDNS 广播（`_octoooo._tcp`，TXT 含名称/协议版本/`fp`）；默认跟随 `OCTO_HOST` 是否绑定局域网地址，可显式关闭 |
| payload 版本 | 无 | `octoooo://join` URI `v=1`；未来字段只增不改义 |
| 固件 | [firmware/tab5](../firmware/tab5/README.md) 现路径（menuconfig + 出码） | 不动；`enrollment` 字段留在协议层，固件后续版本按需实现 ticket 短码输入或 BLE 配网 |
| 设备 profile（接入时声明） | 配对仅收 `label` | owner 2026-09-01 思考落位：**接入时与使用时是两个不同触发时机**——接入时设备可声明 profile（类型/场合 工作·生活/移动·固定/呈现偏好），供使用时的路由与呈现决策消费；字段留在 enrollment 口内，随「路由与呈现维度」立项（docs/05 §3.1-2）一并定义，本文只留位 |

## 7. 安全基线（信道无关，凡新增信道必须逐条过）

1. **引导凭证短时效**：ticket 一次性 + 短 TTL；pairing code 沿用现有 TTL；
2. **共享口令（已移除项，见 §2）**：本条保留为历史约束记录——若未来重新立项引入
   任何共享口令，除 §2 列出的前提（稳定设备身份绑定 + PAKE / 固定指纹 wss）外，
   仍须：生成式强口令、存 hash、可轮换且轮换不影响已接入设备（token 独立）；
3. **自动批准路径必须限速 + 失败锁定**（如同一来源 5 次失败锁 15 分钟）——自动批没有
   人工兜底，这条是硬前提；
4. **自动批只授只读最低档 role/target/scope 组合**；`reply:create` 及以上一律人批；
   注意在敏感度/摘要字段落地前，`activity:view` 也会取得完整正文（docs/11「通知默认
   最小信息」的裁决尚未反映到 adapter 现状），自动批的开放程度须与呈现档位立项联动；
5. **payload 永不含长期 secret**；token 仍 per-device、只存 hash（现状不变）;
6. **伪造网关（evil twin）**：mDNS 可被局域网内攻击者仿冒，设备把凭证发给假网关即泄露
   （泄露面 = 一张一次性 ticket，而非长期 token——这也是"凭证换 token"的意义）。
   `fp` 字段为此预留；长期解法 = 设备端校验网关指纹（TOFU 或预置）/ PAKE / 跨不可信
   网络强制 `wss`。现阶段承认为已知限制；
7. **代批**：批准动作必须处于 owner 解锁态；配对 ≠ owner 的裁决（docs/11 §7）不因任何
   新信道松动；
8. **声波/QR 的旁观者风险**：能录到音/拍到码的人拿到的只是短 TTL 一次性 ticket，
   且用掉即废——这是 §2 规定「机器信道只传 ticket 不传密码」的原因；
9. **已撤销身份不得经自动路径复活**（2026-09-01 评审 P0-1，三轮定形）：现状 approve 的
   UPSERT 会把 `revoked_at` 重置为 NULL（[src/store.ts](../src/store.ts) devices UPSERT）
   ——人批下合理，叠加任何自动批即成绕过 revoke 的通道，且 `device_id` 由客户端自报、
   换 ID 不可防。因此自动批凭证必须满足**「不可转用」**性质：bearer + 一次性原子消费 +
   短 TTL（§2 论证：旧凭证不可复用，重新接入须 owner 新发 ticket = 新授权），这正是
   共享口令被移除的根因——口令天然可转用；自动批实现同时拒绝曾被撤销的 device_id
   作为纵深防御；
10. **自动批的事务边界**（2026-09-02 三轮评审新增）：ticket 消费、pair.request 绑定、
    approve 提交与 journal append 必须落在同一事务或可恢复的幂等流程内（预校验事件 +
    transactional outbox / 补偿均可），杜绝「票已消费但未批准」「已批准但无审计事件」
    的中间态。

## 8. 分阶段路线（均需另出 IMPL-PROMPT 后施工）

（2026-09-01/02 三轮 Codex 交叉评审后定形：Web owner 批准已实现；共享密码已移除，
ticket 为唯一自动批凭证。）

| 阶段 | 内容 | 性质 |
|---|---|---|
| E0（已存在） | Web owner 批准待批配对（`approvePairingCode`）+ CLI 批准 | 无需施工，README/runbook 如实表述即可 |
| E1 | C3 一次性 enrollment ticket（hello capability + `enrollment` 字段 + 自动批 + 限速锁定 + 拒绝已撤销身份 + §7-10 事务边界）；含 **event-envelope schema/version 整体升版**（顶层 `$id`/version、source/security 约束、生产者-消费者兼容，流程分级②契约评审） | 接入体验主路径；前置 = §9 三项 OQ（已升格 docs/05 Q9）裁决 |
| E2 | C4 mDNS 广播 ＋ C6 扫码接入（ticket REST + 管理页出 QR + PWA 摄像头扫码，HTTPS/Secure Context 前置） | 补全「像连 WiFi」体验的发现半边 |
| E3 | C7 出码 QR 深链糖 ＋ Tab5 固件 enrollment 支持 | 打磨与补全 |
| 留口 | C8 BLE / C9 声波 / C10 NFC / C11 近距推送 / delegated `pairing:approve` scope | 等对应设备形态或需求真实出现。信道类留口复用 §2 payload 与 §6 各口、不动协议语义；**delegated scope 例外**：`pairing:approve` 不在现有 scope 枚举与 JSON Schema 中，届时属版本化 scope/授权契约变更，须连兼容测试一起立项（2026-09-01 二轮评审修正） |

## 9. E1 前置 open questions（2026-09-02 已升格为 docs/05 §1 Q9，状态以彼处为准）

- OQ：伪造网关防护的最终形态（`fp` 校验 vs PAKE vs 强制 wss）选哪条、何时必须做
  ——**E1 的前置**（2026-09-01 评审升级）；
- OQ：自动批的默认 role/target/scope 档位——依 `assertRoleScopes`（role→scope 白名单，
  不校验 target，target 另由 enum 校验）定死只读最低组合，及其与呈现档位立项
  （正文最小化）的联动顺序；
- OQ：`octoooo://join` URI 的规范化（RFC 3986 percent-encoding、最大长度、重复参数处理、
  自定义 scheme 由谁注册——PWA 不能默认接管任意 scheme）——**E1 施工合同的前置交付物**，
  合同前须从 OQ 实体化为规范；
- OQ：无屏硬件形态是否会真实出现（决定 C8/C9 是否从「留口」升级为排期）；
- OQ：`#/devices` 拓扑图里 Agent 宿主/Machine 侧是否上图、如何分区（docs/00-inputs §16 约束）。
