> [存档标注] 本文件为外部评审报告**原文存档**（仅将本机绝对路径规范化为仓库相对路径）。
> 其中引用的问题文本（如 ~ 路径）是评审定位所需的引文，对应问题已按 triage 记录修复；
> 公开快照时本文件随隐私探针过滤。triage 与落档记录见 2026-08-28-codex-cross-review.md。

结论先行：当前文档方向清楚，但还不能作为后续开发会话的可靠基线。主要阻断点是裁定状态不唯一、验收门禁不足、弱认证输入存在安全漏洞，以及两套 ESP 组件被混为一谈。以下未审查输入存档本身的观点，只用它核对 canonical 的引用与裁决；未修改仓库。

## A｜必修

- **A1｜一致性、治理状态不唯一**  
  定位：[README L7](README.md:7)、[03 L4](docs/03-assessment.md:4)、[05 L3](docs/05-open-questions-and-next.md:3)、[05 L60](docs/05-open-questions-and-next.md:60)、[05 L64](docs/05-open-questions-and-next.md:64)、[05 L95](docs/05-open-questions-and-next.md:95)。  
  问题：README 把所有文件统称 canonical，但 03 自称“评审意见”、05 自称“讨论稿”，同时又授权 S3 立即开工。05 顶部称 Q1–Q6 全部待拍板，正文却是 Q5 已裁定缓议、Q6 已有 owner 裁定，L95 又把 Q6 写回待决。未来会话无法判断“建议、临时约束、正式裁定”谁有规范效力。  
  修改：在 05 顶部增加唯一决策表：`Q1 pending→阻塞 M0`、`Q2 pending→阻塞 M0`、`Q3 pending→阻塞 S3/M0（或明确批准临时 spike 栈）`、`Q4 pending→仅阻塞公开发布`、`Q5 deferred→M1 后重开`、`Q6 decided`。README 文档地图增加“规范地位”列；03 中 owner 已采纳的条目应指向 05 的裁定记录。

- **A2｜完备性、现有工作项不满足开工门槛**  
  定位：[05 §0 L13](docs/05-open-questions-and-next.md:13)、[05 §2 L68](docs/05-open-questions-and-next.md:68)、[05 §3 L78](docs/05-open-questions-and-next.md:78)、[README L28](README.md:28)。  
  问题：S0–S3 只有“问题/做法/产出”，没有可判定的 Pass、Fail/停止条件、证据位置和门禁命令；因此“当前即可开工”不成立。“验收 = 肉眼可见行为”还会把认证拒绝、schema 校验、权限门禁等不可见但必需的验证排除在完成定义之外。  
  修改：每个 spike/M0 增加 `Pass criteria / Fail-or-stop / Evidence / Gate command or manual checklist / Decision consumer`。将铁律直接替换为：  
  > 每个里程碑必须至少包含一个真实设备上肉眼可见的端到端行为；同时必须通过预先列明的自动化、契约与安全门禁。可见行为是必要条件，不是充分条件。  
  在这些字段补齐前，删除“S3 当前即可开工”。

- **A3｜完备性、阶段实体和依赖图不闭合**  
  定位：[05 L10](docs/05-open-questions-and-next.md:10)、[05 L66](docs/05-open-questions-and-next.md:66)、[05 L97](docs/05-open-questions-and-next.md:97)。  
  问题：文档称“S0–S3 四个 spike”，实际有 S0、S1、S1.5、S2、S3 五项；也没说明阶段出口要求全部完成、允许豁免还是走 fallback。  
  修改：二选一：把 S1.5 降为 S1 的子验收；或统一写成“五个 spike”。补明依赖与出口：`S0→S1→S1.5`，S2/S3 可并行；`S1+S2→Q1`；`Q1+Q2+Q3 已裁定→M0`；任何跳过项必须有 owner 的显式 waiver，阶段出口为“必需项完成或获 waiver + M0 通过”。

- **A4｜一致性、M0 的测试对象和 fallback 相互冲突**  
  定位：[05 Q2 L35](docs/05-open-questions-and-next.md:35)、[05 S1.5 L72](docs/05-open-questions-and-next.md:72)、[05 M0 L82](docs/05-open-questions-and-next.md:82)、[05 M4+ L86](docs/05-open-questions-and-next.md:86)。  
  问题：Q2 要“任何 AI 会话/任务”，M0 内容只有“一个 AI 会话源”，验收又固定 Claude；Q2/M0 要触摸或语音，当前 spike 只验证触摸，语音却在 M4+ 再次出现。Android/Mac fallback 也没有对应的 M0 替代验收，因此 Tab5 受阻时阶段出口不明确。  
  修改：把 M0 收敛为：  
  > 一个明确命名并固定版本的 source adapter 发出一条带 `message_id` 的文本事件；Tab5 精确显示；一次固定触摸动作生成回程事件并到达指定的安全测试端。语音不属于 M0。  
  Q2 必须在 M0 前裁定 primary 或明确命名的 fallback；fallback 获裁定后，须同步替换 M0 行，而不是仅留在推荐段落。“任何 AI 会话”改成“任何实现 source-adapter 契约的来源”，避免承诺自动接管所有现有会话。

- **A5｜安全、R5 的权限模型自相矛盾且 M0 会绕过它**  
  定位：[03 §3 L54](docs/03-assessment.md:54)、[03 R5 L121](docs/03-assessment.md:121)、[01 §4 L40](docs/01-background.md:40)、[05 M0 L82](docs/05-open-questions-and-next.md:82)。  
  问题：GPT 原表中 L0=查询、L1=显示，R5 却写成“L1（显示/查询）”；同一处又引用仓外不可见的 SayDo S0–S3，且与本项目 spike S0–S3 重名。更严重的是，“把文字送进聊天窗”并不安全：工具型 agent 可以把文字当指令执行；查询也可能泄露私密数据。设备配对只能证明“这台设备”，不能证明“当前操作者”。  
  修改：在本仓写死最小、服务端强制的安全不变量：  
  > `source_trust` 与 `action_risk` 正交。Tab5 的语音、触摸、键盘输入一律视为弱认证、不可信输入；只能访问明确允许的低敏查询，或生成待强认证设备确认的 draft。弱输入永远不能授权工具调用、审批或其他副作用；设备配对不等于用户认证。  
  M0 回程端必须是无工具测试端或“待确认 draft”，不得直接注入可执行的真实 agent 会话。01 的“无需账号/RBAC”也应补成“不做多人账号体系，但设备身份、最小权限和强确认仍是必需品”。

- **A6｜安全、研究硬红线不可执行且泄露敏感关系**  
  定位：[03 L125](docs/03-assessment.md:125)。  
  问题：“物理隔离、不碰 VPS/数据库/仓库”没有定义云账号、凭据、网络信任、DNS/CDN、日志、备份和部署流水线是否允许共享；同时公开文档披露了一个具名域名承载进行中的人类被试研究，形成不必要的攻击面信息。  
  修改：公开 canonical 改成：  
  > 所有人类被试研究系统属于永久排除的独立 trust domain；Octoooo 不得读取其数据、凭据或代码，也不得与其共享计算、存储、数据库、网络信任、日志/备份或部署权限。所有 source/target adapter 默认拒绝，只有显式 allowlist 的个人来源可接入。  
  具体域名和资产映射放到仓外私有 runbook；若确需共享 DNS 或云组织，应在私有边界清单中逐项裁定，不能用“物理隔离”笼统代替。

- **A7｜可开源卫生、文档已经违反自己的公开标准**  
  定位：[README L9](README.md:9)、[01 L55](docs/01-background.md:55)、[01 L75](docs/01-background.md:75)、[02 §2–§6 L24](docs/02-inventory.md:24)。  
  问题：canonical 内已有 `~/WorkSpace/SayDo`、`~/Hopper`，与 README“不入库本机路径”直接冲突；还公开了 7×24 家中主机、云服务器、设备构成、历史部署和其他项目名。02 自称“真实盘点”，因此无法同时作为未来公开仓的安全文档。  
  修改：将公开部分保留为字段模型、虚构示例和必要的聚合约束；真实清单移入 gitignored 的私有配置，如 `inventory.local.yaml`。删掉 `~/` 路径、Hopper 内其他项目名和研究域名；SayDo 若需引用，使用公开仓链接与固定版本，不使用本机位置。

- **A8｜技术可靠性、ESP-Claw 与 esp-openclaw-node 被误当成同一种能力**  
  定位：[README L24](README.md:24)、[03 L17](docs/03-assessment.md:17)、[04 §2 L25](docs/04-landscape.md:25)、[05 S1 L71](docs/05-open-questions-and-next.md:71)。  
  问题：`esp-openclaw-node` 是实现 OpenClaw challenge、签名握手和 node 调用协议的 ESP-IDF 组件，并非可连接任意裸 WS server 的通用客户端；[官方组件说明](https://components.espressif.com/components/espressif/esp-openclaw-node/versions/1.0.0/readme)明确列出这些协议职责。`ESP-Claw` 则是受 OpenClaw 启发、在芯片本地运行的 agent 框架，不是同一个 gateway-node adapter，[上游说明](https://github.com/espressif/esp-claw/blob/master/README.md)也如此定义。当前 S1 的替代路线因此不能回答同一个问题。  
  修改：拆成两条严格同构的实验：

  - Q1-A：裸 ESP-IDF WebSocket client 对 Octoooo 测试 server。
  - Q1-B：`esp-openclaw-node` 对固定版本的真实 OpenClaw Gateway 或协议兼容 harness。

  ESP-Claw 仅作为本地 agent/设备能力参考，除非另有证据证明其实现 node 协议。README/03 的“Espressif/M5Stack 已有 ESP32 node 组件”改成单数并明确仅指 `esp-openclaw-node`。

- **A9｜技术可靠性、MCP 被放错了协议层**  
  定位：[04 L60](docs/04-landscape.md:60)、[03 L17](docs/03-assessment.md:17)、[02 §5 L55](docs/02-inventory.md:55)。  
  问题：MCP 标准化的是 AI host 与提供 tools/resources/prompts 的 server 之间的连接，不是通用模型供应商推理 API；[MCP 官方架构](https://modelcontextprotocol.io/specification/2025-06-18/architecture)对此边界很明确。02 实际又把 AI 服务接入写成 CLI/API，形成口径冲突。  
  修改：04 对应行改为：  
  > MCP：AI host 接入工具、数据与可调用能力的优先协议；模型推理由各 provider 的 API/SDK/CLI 或兼容 API 承担。  
  “MCP 是事实标准”应限定为“AI 工具/上下文接入领域的广泛采用协议”，不能据此直接裁定 AI Provider 接入。

- **A10｜一致性、02 并不是它宣称的 7 字段 Provider 实例**  
  定位：[02 §1 L7](docs/02-inventory.md:7)、[02 §2 L26](docs/02-inventory.md:26)、[02 §5 L55](docs/02-inventory.md:55)、[03 L56](docs/03-assessment.md:56)。  
  问题：设备表缺少七字段中的 `kind`，增加了未定义的设备名/备注；AI 表则完全采用另一套字段。`integration` 声称同时记录方式和可靠度，但实际只有 mode，且出现 `native/official-api` 这类未定义的复合值；L22 使用的 `best-effort` 也不在字段取值中。03 因而不能声称 §25 已进入 02。  
  修改：最小修法是先把这些表改称“人读盘点投影”，不要宣称已是 schema 实例；同时明确唯一规范字段。若继续作为契约雏形，则必须统一补齐 `kind`，把 `integration_mode` 与 `integration_reliability` 分开，并定义多路径表示、`none` 与未知值语义；AI-specific 属性放入类型化扩展而不是另造隐式 schema。

- **A11｜闭合性、已裁定核心能力有的没有路线归宿**  
  定位：[03 L46](docs/03-assessment.md:46)、[03 L48](docs/03-assessment.md:48)、[03 L51](docs/03-assessment.md:51)、[03 L55](docs/03-assessment.md:55)、[03 L77](docs/03-assessment.md:77)、[05 §3 L80](docs/05-open-questions-and-next.md:80)。  
  问题：三个自建核心中的 Activity 有 M1、Provider+路由有 M2，但 Decision Ledger 没有任何里程碑或验收；Session v0、Durable Task 又被写成“采纳/必须有”，却既未安排也未明确后置。04 还把“真空”缩成 Activity+路由两项。  
  修改：在 05 加一张唯一追踪表：`事件信封→M0`、`Activity→M1`、`Provider+规则路由→M2`、`Decision Ledger→M2 路由审计`；`Session/Durable Task→明确 deferred/backlog`。若不准备在 M2 做 Ledger，就把它从“v1 三大核心”降级，而不是悬空。

## B｜应修

- **B1｜一致性、SayDo 边界同时被写成草案、写死和缓议**  
  定位：[01 L60](docs/01-background.md:60)、[03 R2 L118](docs/03-assessment.md:118)、[05 Q5 L53](docs/05-open-questions-and-next.md:53)。  
  问题：三个状态不能同时成立。  
  修改：统一成“截至 M1 的项目内临时边界已生效；跨仓接口及双方 ADR 延至 M1 后裁定”。03 R2 不再称“边界写死”，改称“临时范围护栏”；安全规则必须本仓自足，不能只写“继承 SayDo”。

- **B2｜引用忠实性、存在明确计数与裁决错误**  
  定位：[01 L13](docs/01-background.md:13)、[03 L16](docs/03-assessment.md:16)、[03 L67](docs/03-assessment.md:67)、[02 L48](docs/02-inventory.md:48)。  
  问题：输入存档的顶级编号从 [§0](docs/00-inputs/gpt-pcf-v1.1.md:13) 到 [§47](docs/00-inputs/gpt-pcf-v1.1.md:1630)，不是“46 节”。03 称 §42–44“全盘采纳”，但输入 §43 要求 Day-1 tenant/household/user 字段，而 01/05 只允许单人、Q6 只留 `owner`。02 的“官方生态见 04 §3”也指到了硬件章节，组件生态实际在 §2。  
  修改：改为“编号 0–47 的方案”；03 改成“采纳 §42、§44；§43 仅采纳 Single User First，拒绝 Day-1 多租户字段”；02 引用改为“04 §2–§3”。

- **B3｜技术证据、OpenClaw 历史与能力描述过满**  
  定位：[04 §1 L8](docs/04-landscape.md:8)。  
  问题：官方历史是前身 Clawd 于 2025-11 出现，OpenClaw 名称在 2026-01 发布，[官方介绍](https://github.com/openclaw/openclaw.ai/blob/main/src/content/blog/introducing-openclaw.md)可核对；“统一格式后经 pub/sub、任一渠道进另一渠道出”也没有当前文档所列来源的直接证据。官方资料能确认单 Gateway 管理渠道、WS client/node 和设备配对，但不等于该抽象描述全部成立，[官方架构](https://docs.openclaw.ai/architecture)更适合作为来源。  
  修改：修正历史表述；将未经直接核实的 pub/sub/跨渠道结论降为“拟借鉴的抽象”。删除 Wikipedia 作为主要证据，记录所核版本或 commit。

- **B4｜技术证据、`[核实]` 把“存在”误写成“可用于 Tab5”**  
  定位：[04 L3](docs/04-landscape.md:3)、[04 L39](docs/04-landscape.md:39)、[05 S0/S1 L70](docs/05-open-questions-and-next.md:70)。  
  问题：组件注册表虽声明 `esp-openclaw-node` 支持全部 target，但这不证明它与 Tab5 BSP、屏幕栈和 C6 网络协处理器能共同工作。ESP32-P4 没有原生 Wi‑Fi，需要 Wi‑Fi expansion/remote 组件，[Espressif 官方说明](https://docs.espressif.com/projects/esp-idf/en/stable/esp32p4/api-guides/wifi-expansion.html)表明这不是可以先验忽略的细节。Tab5 还经历过显示/触摸驱动修订，[M5Stack 官方页](https://docs.m5stack.com/en/core/Tab5)已有版本记录。  
  修改：证据等级改成 `[存在] / [上游声明支持] / [本项目实机构建通过] / [端到端通过]`。S0 证据记录硬件批次、面板 IC、BSP/ESP-IDF/C6 固件版本；S1 才能把“Tab5 可用”升级为实测结论。“通常不构成阻碍”删除。

- **B5｜技术可靠性、R7 结论方向对但措辞过于绝对**  
  定位：[03 R7 L123](docs/03-assessment.md:123)、[05 M1 L83](docs/05-open-questions-and-next.md:83)。  
  问题：APNs provider 响应不是已读回执，但原生 app 能收到用户点击/关闭等 response；ntfy 支持显式 HTTP action，[官方文档](https://docs.ntfy.sh/publish/#action-buttons)可见。Bark 也支持点击 URL。它们提供的是显式交互信号，而非被动、权威的“已读”。  
  修改：替换为：  
  > receiver-only 默认通道不能向 Octoooo 提供被动且权威的已读回执；点击、action callback 可记录为 `acknowledged`，不得等同 `read`；无回调时状态为 unknown。

- **B6｜技术可靠性、WS spike 证明不了可靠消息网关**  
  定位：[04 L12](docs/04-landscape.md:12)、[05 S1/S3 L71](docs/05-open-questions-and-next.md:71)、[05 M0 L82](docs/05-open-questions-and-next.md:82)。  
  问题：WebSocket 只提供传输和最小 framing；确认、重放、去重和应用语义须自行定义，[RFC 6455](https://www.rfc-editor.org/rfc/rfc6455.html)如此定位。连 OpenClaw 自身的事件也明确“不重放，gap 后刷新状态”，见[官方架构](https://docs.openclaw.ai/architecture)。  
  修改：S3 产出明确写成“仅证明双方在线时的 live delivery；不证明 durable delivery、重放、排序或去重”。M0 计划再明确哪些进入验收、哪些有意后置。“Tab5 adapter 只是替换端点”改为“是候选复用路径，须由 S1 量化适配差异”。

- **B7｜完备性、M1–M3 验收仍不可判定**  
  定位：[05 L83](docs/05-open-questions-and-next.md:83)。  
  问题：M1 的“随即”、M2 的“人在屏前/离开”、M3 的“最合适设备”均没有测试输入、期望输出或时间边界。  
  修改：M1 在方案批准前固定在线收敛上限及离线重连语义；M2 使用人工注入的三个 context fixture，避免顺手建设感知系统；M3 给出固定 fixture，例如“在家+Mac 活跃+勿扰关闭→Mac”，验收规则命中而不是主观判断“最合适”。

- **B8｜事实可靠性、02 把计划和推断写成了事实**  
  定位：[02 L28](docs/02-inventory.md:28)、[02 L48](docs/02-inventory.md:48)、[02 §7 L76](docs/02-inventory.md:76)。  
  问题：Tab5 尚在途却标 `always_on=yes/native`；云服务器用途和网络均 TBD，却据此推出“总有一个大脑在线”；清单没有任何电子墨水设备，却称 Surface 光谱完整。  
  修改：增加 `evidence_status = owner-declared / observed / planned / TBD`；Tab5 当前标 planned，S0 后再升级；“三个事实”改成“当前假设/机会”，删除“完整”和“前提成立”。

- **B9｜范围纪律、泄压阀仍允许“必要前置”无限膨胀**  
  定位：[03 §3 L46](docs/03-assessment.md:46)、[05 L18](docs/05-open-questions-and-next.md:18)、[05 Backlog L100](docs/05-open-questions-and-next.md:100)。  
  问题：03 已列出许多 deferred/“必须有”内容，05 又列 M1–M4，但 backlog 仍为空；未来会话可把任意工作解释为 M0 的“必要基础”。spike 代码允许丢弃，S3 却又被叙述成 M0 基础，存在无评审晋升路径。`v0/v1/Day 1/M0` 也没有映射。  
  修改：加入规则：  
  > 只有直接通过既定 Pass criteria 或 gate 所必需的工作才属于当前范围；新发现的 blocker 必须暂停并由 owner 修订计划，非 blocker 直接入 backlog。Spike 代码不得直接晋升为 M0 留存代码，只有证据可以转移。  
  同时标注 M1+ 只是非授权路线图，并将现有 deferred 项集中登记或明确它们不构成待办。

- **B10｜技术断言、封闭生态“做不到 native”是事实错误**  
  定位：[03 R4 L120](docs/03-assessment.md:120)、[02 L37](docs/02-inventory.md:37)。  
  问题：iOS/iPadOS/watchOS/tvOS 都能开发 native app，只是后台执行、分发和系统能力受限；Apple 的[后台执行文档](https://developer.apple.com/documentation/Xcode/configuring-background-execution-modes)说明的是约束而非“不可能”。  
  修改：改为“native 集成技术上可行，但当前成本和后台约束高；本项目现阶段主动选择 receiver-only/automation，不把 native app 纳入当前范围”。Apple TV 的 AirPlay 也应标为候选输出路径，而非已确认的任意内容通路。

- **B11｜核心语义、`read` 与 `dismissed` 被混成同一行为**  
  定位：[README L3](README.md:3)、[03 L55](docs/03-assessment.md:55)、[05 M1 L83](docs/05-open-questions-and-next.md:83)。  
  问题：“一个已读状态”可理解为全局 boolean，但输入方案还有 `acknowledged/dismissed/resolved`；M1 又用“另一处消失”定义 read。阅读、确认和隐藏不是天然同义。  
  修改：在 Activity 契约前先锁定一句：  
  > Activity 有一个权威生命周期状态；每个 Surface 另有 delivery/presentation 状态。`read` 是否导致隐藏属于 presentation policy，不属于 read 的定义。  
  随后明确 M1 测的是状态收敛还是 UI 隐藏，两者不要互相替代。

- **B12｜技术与论证、生态真空和历史结论缺少可复核证据**  
  定位：[03 §2 L21](docs/03-assessment.md:21)、[04 L5](docs/04-landscape.md:5)、[04 §5 L69](docs/04-landscape.md:69)。  
  问题：“凡是先建……全死了”“适配从人月降到人时”“真空只在两层”“未发现直接同类”都超出了当前提供的证据；04 的“真空只在 Activity/路由”还遗漏了 03 的 Ledger。  
  修改：这些改标为 `[评估判断]` 或 `[待验证假设]`；同类扫描记录日期、查询词、纳入标准和结果清单。结论改成“本轮有限扫描未找到同时覆盖三项能力的直接同类，不构成不存在性证明”。

## C｜可选

- **C1｜术语卫生**  
  定位：全族文档。  
  建议增加一页短术语表，固定 `Provider / source adapter / surface adapter / Activity / Session / read / ack / M0 / v0 / Spike S*`，尤其消除 SayDo 风险级别与本项目 spike 编号重名。

- **C2｜来源可维护性**  
  定位：[04 全文](docs/04-landscape.md:1)。  
  建议把裸 URL 改为带标题的链接，并对时效性项目记录“核实日期 + version/commit + 被该来源支持的具体断言”；社区 demo 单独标明“参考实现，不代表官方支持”。

## Backlog 候选

无。本报告只要求修正文档中已经声明的范围、能力和安全义务，没有提出新功能。

## 总体结论

项目愿景、单人尺度、Tab5-first 和“薄核心 + adapter”的主轴已经足够清楚。  
但当前 canonical 仍存在会让零上下文开发会话误开工、误选技术路线或绕过安全边界的红灯。  
至少完成 A1–A11 后，才适合作为 S3/M0 的施工基线；在此之前应维持文档修订阶段。  
B 项可按相关里程碑前置修复，C 项不影响正确性。