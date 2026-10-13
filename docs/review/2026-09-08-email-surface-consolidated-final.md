# 通知/调度改为邮件服务：两份评估的融合终稿

> 状态：**本文档是该议题的 SoT**。supersedes：2026-09-08 Codex 会话评估（聊天输出，未落盘）、
> 2026-09-08 Fable 会话首轮评估（聊天输出，未落盘）。两者的原始主张已全部登记在 §3 台账。
> 基线：`96d2605da609d660dc0d2b5539fb0c8c3f61614a`（main，工作树另有未跟踪的 docs 文件，与本议题无关）。
> 性质：**评估与建议，不是施工授权**。是否立项按 [docs/05 §3.1](../05-open-questions-and-next.md) 由 owner 裁决。
> 本文所有"确认"均来自本会话对源码/契约/文档的静态阅读；**没有运行任何邮件协议实测**，
> 涉及 IMAP/SMTP/客户端行为的主张一律按 §6 标为未验证。

## 1. 终审结论

**不把现有通知/事件系统"改成"邮件；把邮件做成一个双向 Surface adapter，并明确它能独立完成的基础闭环。**

- 保留的核心不变：Activity 权威状态（`unread/read/dismissed`）、事件信封、路由（事 × 端 × 时）、
  动作授权边界（弱认证回程只进 `test-inbox`，`side_effect_allowed=false`）。
- 邮件通道的定位：**受路由层调度的一个 endpoint**（`channel:email`），而不是替代路由的总线。
  它的强项是覆盖面（任何自带邮件客户端的设备）、持久化和离线；弱项是无法按端裁剪呈现、
  已读信号是启发式的、回程身份弱。
- 两份来源的分歧只在"邮件应占多大权重"（Codex：一等接入方式甚至默认入口；Fable：第 N 个 adapter）。
  仲裁见 §4：**当前阶段按 adapter 立项，产品权重留给日用数据决定**。这与 Codex 结尾
  "如果实际使用证明只需要异步收件箱，再收缩自研核心"一致，也与项目 docs/03 立场一致。
- 先做的不是选库，而是一个 **spike**：同一专用邮箱 + 两个普通邮件客户端 + 现有 Web，
  验证已读同步、回复关联、断线恢复、重标未读与删除的语义（§7）。

## 2. 两份来源各自做了什么调查

### 2.1 Codex 会话（用户转述全文，2026-09-08）

- 读了 `src/types.ts`（事件类型与 Activity 状态）、`src/activity-service.ts` 的回复实现、`src/routing.ts` 的按 context 候选表。
- 核对了 IMAP（RFC 9051）多客户端同步标记、SMTP（RFC 5321 §4.5.4）重试与重复投递的标准文本。
- 提出三种邮件接入形态的对比表（发到已有邮箱 / 专用邮箱多客户端 / 保留核心双向接入）。
- 论证"看过、处理完、批准执行是不同的事"、"哪台设备提醒仍需业务规则"、"投递邮件不能代替任务调度"。
- 建议：保留薄核心，邮件成为一等接入方式，专用界面提供增强；最先验证多客户端同步与语义映射。

### 2.2 Fable 会话首轮（本会话，2026-09-08）

- 读了 README 文档地图与三句话立场、`src/types.ts`、`src/routing.ts`、`src/adapters/ntfy.ts`、`src/callbacks.ts`，
  检索 docs 全库确认此前**从未**讨论过邮件/IMAP/SMTP/JMAP 方案（仅 docs/03 §16 提到 MQTT/WS 并存是规模后的事）。
- 引用 docs/03 R7 与 docs/06 术语表：receiver-only 通道的被动信号只能记 `acknowledged`，不得等同 `read`。
- 指出 IMAP `\Seen` 是标准协议里最接近"已读只记一次"的机制，但由客户端启发式设置。
- 提出"自建 IMAP 服务 + 网关 IMAP APPEND 直投、不走 SMTP 外发"的变体，以及 Matrix、CalDAV/iCalendar 两个对照候选。
- 建议：邮件作为第 N 个 adapter，成本量级对标 ntfy adapter 加一个 IMAP IDLE 监听。

### 2.3 本次融合补做的核验

- `src/gateway.ts:716-760`：回调路由仅接受 `ntfy|mac`，签名校验后调用 `acknowledgeDelivery`，即 ntfy 点击记为 delivery 层 `acknowledged`。
- `src/activity-service.ts:252-291`：`recordReply` 固定 `sourceTrust: "untrusted"`、`sideEffectAllowed: false`、`destination: "test-inbox"`。
- `src/routing.ts:64-110`：`Candidate.target` 是硬编码联合类型（`web-surface | mac-notification | ntfy-mobile | activity-inbox`），
  `away` 只有 `ntfy-mobile`，`dnd` 只有 `activity-inbox`；`channelCap` 给每个 target 固定呈现上限。
- `src/providers.ts` 与 `devices.yaml:54-63`：ntfy 是 `integration_mode: receiver-only` 的 provider 条目，允许列表由 yaml 声明。
- `docs/contracts/provider-inventory.schema.json:65-73`：`integration_mode` 枚举含 `bridge`、`official-api`、`receiver-only`，新增邮件通道**不需要**改枚举。
- `src/` 内 `grep schedule|cron|remind|deadline` 无业务命中（仅配对码过期与 WS 鉴权定时器）：**仓库当前没有任务调度器**。
- `firmware/` 内 `imap` 命中全部是 rapidjson 的 `multimap`；固件网络栈是 `esp_websocket_client` / `esp_http_client`（`esp_mqtt` 为托管组件）。
- docs/16 §1：手表 v1 定义为"手机 app 收到推送 → 系统镜像到手表"，零手表端代码。

## 3. 主张台账与裁决

裁决口径：确认 / 证伪 / 部分成立 / 未验证。

| # | 主张 | 来源 | 裁决 | 依据 |
|---|---|---|---|---|
| 1 | 项目除通知外还保存路由决策、配对、撤销、投递确认等内部事件；不应全部发给用户 | Codex | 确认 | `src/types.ts:70-85` 共 14 种事件类型；只有 activity 与 reply 类面向人 |
| 2 | 当前回复只写入 `test-inbox`，没有执行真实 Agent 操作的链路 | Codex、Fable | 确认 | `src/activity-service.ts:252-291`；README 安全不变量 |
| 3 | 路由按 `home/away/dnd` 与敏感度决定端与呈现，邮件扇出后由客户端配置决定弹通知，不能实现"只在最合适的屏出现" | Codex、Fable | 确认（架构事实）/ 客户端行为部分未验证 | `src/routing.ts:71-110` 硬编码候选与 `channelCap`；客户端通知策略未实测 |
| 4 | IMAP 多客户端可同步标记，覆盖一部分"跨端统一已读" | Codex、Fable | 部分成立 | RFC 9051 `\Seen` 是标准机制；但按 docs/06，被动信号只能记 `acknowledged`，且 `\Seen` 触发时机随客户端启发式而异（未实测） |
| 5 | 仅靠 SMTP 发到已有邮箱，Octoooo 无法知道已读 | Codex | 确认 | 无回读通道；与 docs/03 R7 receiver-only 结论同构 |
| 6 | SMTP 有排队重试与重复投递，不能当准时且只执行一次的命令通道 | Codex | 确认（标准文本）| RFC 5321 §4.5.4；对本仓影响见 #7 |
| 7 | "投递邮件不能代替任务调度" | Codex | 部分成立 | 论点正确，但**仓库当前没有调度器**（§2.3），用户所说"调度"在代码里尚不存在；该点约束的是未来设计，不是现有实现 |
| 8 | 邮件回程身份弱（SPF/DKIM 认域不认设备），信任级最多算 `paired` | Fable | 部分成立 | 现有 `recordReply` 已一律按 `untrusted` 处理，所以邮件回复**不会降低**现有边界；"能否升到 paired"未定义，留待 spike |
| 9 | `critical` 无法穿透系统 DND，iOS Mail 无 time-sensitive 级别；手机侧 IMAP 多为拉取 | Fable | 未验证 | 通用经验，本会话未查证官方文档 |
| 10 | 自建 IMAP 服务（Dovecot）+ 网关 IMAP APPEND 直投，可完全不走 SMTP 外发 | Fable | 未验证 | 协议上成立（APPEND 是 RFC 9051 命令），部署与客户端兼容未实测 |
| 11 | ESP32 侧做 IMAP 客户端比现有 WS 重，ESP-IDF 无一等 IMAP 客户端 | Fable | 部分成立 | 仓库固件只用 WS/HTTP（§2.3）；ESP-IDF 官方是否提供 IMAP 客户端未查证 |
| 12 | 全面邮件化会推翻已落地的 WS 实时、配对、role/scope、1.1.0 契约 | Fable | 确认 | `src/gateway.ts`（2437 行）与三份 schema 均以设备/端点为中心 |
| 13 | 邮件 adapter 让手表 v1"通知镜像面"免费获得 | Fable | 部分成立 | docs/16 v1 本就是系统镜像；iPhone Mail 通知镜像到 Watch 的实际表现未实测 |
| 14 | 邮件 adapter 成本量级对标 ntfy adapter + IMAP IDLE 监听 | Fable | 部分成立 | 改动面见 §5，比 ntfy 多出回读监听、`Candidate` 联合类型扩展与语义映射；不是"一个文件" |
| 15 | 邮件应成为一等接入方式，甚至默认入口；硬件变成可选体验 | Codex | 未验证（产品判断）| 与 README 铁律"每个里程碑含真实设备可见行为"存在张力，见 §4 |
| 16 | Matrix 的 `m.read` 是每用户跨设备同步的真实已读回执，比 IMAP 更贴合 | Fable | 未验证 | 未查证规范；且自建成本更高，本轮不作候选 |
| 17 | CalDAV/iCalendar 更适合定时提醒 | Fable | 未验证 | 仓库无调度需求实现（#7），暂无对照对象 |
| 18 | 此前 docs 从未讨论邮件方案 | Fable | 确认 | 全库 grep 仅命中私有层 Codex app-server 抓取文本中的无关 email 字段 |

## 4. 硬矛盾仲裁

### 4.1 邮件的权重：一等入口 vs 第 N 个 adapter

- Codex：邮件做成一等接入方式，甚至默认入口，硬件可选。
- Fable：邮件是受路由调度的一个 adapter，与 ntfy 同级。
- **终审：当前阶段按 adapter 立项，但把"仅用邮箱可完成的基础闭环"写成显式验收，而不是顺带能力。**
  理由：
  1. README 三句话立场与 docs/05 都要求里程碑含真实设备可见行为，产品主轴是"输出出现在最合适的屏"，
     邮件在架构上做不到按端裁剪（#3 确认），把它设为默认入口等于换主轴，这是 owner 级产品裁决，不是评估能定的。
  2. 两份来源都承认要保留路由和状态核心；保留了核心，邮件在技术上就只能是 endpoint。
  3. Codex 自己的收敛条件是"实际使用证明只需要异步收件箱"，这需要先有可用的邮件通道产生使用数据。
     所以 adapter 是两条路线的公共前缀，不必现在二选一。
- 产品权重的判据留给 spike 与日用：若一个月内 owner 的实际阅读与回复主要发生在邮件客户端，
  再按 Codex 方向收缩专用端；反之保持现状。

### 4.2 邮箱形态：发到已有邮箱 / 专用邮箱 / 自建服务

- Codex 给出三方案表，倾向"专用邮箱 + 多客户端 + 双向"，并说"不必自己实现邮件服务器"。
- Fable 提出自建 Dovecot + APPEND 直投，理由是敏感内容不经第三方且免 SMTP 投递信誉问题。
- **终审：两者不冲突，是同一方案在"邮箱托管在哪"上的两个部署选项。** spike 用托管邮箱起步成本最低；
  `sensitivity=high` 的事项是否允许进托管邮箱，是路由层的 allowlist 问题（`devices.yaml` 的 provider 条目与
  `routing.ts` 的敏感度约束），不是邮件方案本身的问题。自建服务作为 P2 选项记录，不在首轮。

### 4.3 已读语义：`\Seen` 记 `acknowledged` 还是 `read`

- Codex：邮件标记"可以参与映射"，但不能默认解释为批准；要验证重标未读与删除的语义。
- Fable：按 docs/06 记 `acknowledged`；是否允许 owner 升格为 `read` 留作 owner choice。
- **终审：首轮固定记 delivery 层 `acknowledged`，与 ntfy 回调一致（`gateway.ts:747`），不引入新状态。**
  "邮件已读 = Activity read"若要成立，需要改 Activity 权威状态的 producer 规则，属契约变更，走 docs/05 §0 流程分级②。
  重标未读与删除首轮**不回写** Activity，只记事件；Codex 提出的这两个语义问题保留为 spike 观察项。

### 4.4 "调度"是否在讨论范围

- 用户原话是"通知调度这一类的事件"；Codex 用一段论证邮件不能代替任务调度。
- **终审：论证正确但对象暂不存在。** 仓库没有调度器（§2.3），路由决策是同步即时的。
  本文不为调度设计邮件方案；若将来引入定时/到期/升级逻辑，Codex 的"不能把 SMTP 当准时且幂等的命令通道"作为约束继承。

## 5. 若立项，源码层面的改动面（估算，未实施）

| 层 | 需要动的地方 | 说明 |
|---|---|---|
| Provider 清单 | `devices.yaml` 新增 `email-*` 条目 | `integration_mode` 可用现有枚举（发送侧 `receiver-only`，若有 IMAP 回读可标 `bridge`），schema 不改 |
| 路由 | `src/routing.ts` 的 `Candidate.target` 联合类型、`candidatesByContext`、`channelCap` | 需决定邮件进入哪些 context（建议首轮仅 `away` 与 `dnd` 的 storage 补充，`home` 不进） |
| 投递 | 新增 `src/adapters/email.ts` | 对标 `ntfy.ts` 结构；SMTP 或 IMAP APPEND 二选一实现 |
| 回读 | 新增 IMAP IDLE/轮询监听 | 将 `\Seen` 映射到 `acknowledgeDelivery`；回复邮件解析为 `recordReply`，沿用 `untrusted` / `test-inbox` |
| 回调 | `src/callbacks.ts` 的 `CallbackChannel` 与 `gateway.ts:717` 正则 | 若邮件正文放签名确认链接，需加 `email` 通道；若只靠 IMAP 回读则不必 |
| 契约 | 三份 schema **不需要**改 | endpoint id 已支持 `channel:*`；Activity 与事件信封不新增字段 |
| 门禁 | `pnpm gate` 内加 adapter 单测 | 邮件服务用 mock 或隔离容器，不在门禁内连真实邮箱 |

不做项：不新增 Activity 状态；不做 SMTP 收信服务器；不把邮件回复接到任何有副作用的执行路径；不动 Tab5 固件。

## 6. 未验证项

1. 各主流客户端（iOS Mail、Gmail、Apple Mail、Outlook）设置 `\Seen` 的触发时机与预览行为。
2. iPhone 侧新邮件到达延迟（IDLE vs 拉取）与是否能镜像到 Apple Watch。
3. 邮件通知在系统 DND / 专注模式下的表现；是否存在 time-sensitive 等级。
4. IMAP APPEND 直投的客户端兼容性与自建 Dovecot 的运维成本。
5. 回复邮件的线程关联可靠性（`In-Reply-To` / `References` 与 `correlation_id` 的映射）。
6. ESP-IDF 是否提供 IMAP 客户端组件（本轮不需要，仅为完整性）。
7. Matrix `m.read` 语义与自建成本（仅作对照，不在候选）。
8. Codex 引用的 `activity-service.ts:249` 与本会话读到的 `recordReply` 起始行 252 有小偏差，不影响结论。

## 7. 建议的下一步（需 owner 裁决后执行）

**Spike E-mail-0（零契约变更、可丢弃）**：

- 输入：一个专用托管邮箱；两个普通邮件客户端（建议 iPhone Mail + Mac Apple Mail 或 Gmail Web）；现有 Web Surface。
- 步骤：网关以脚本方式对同一条 Activity 发一封邮件；分别在两个客户端阅读、回复、重标未读、删除；断网 10 分钟后恢复。
- 记录：`\Seen` 在两端与网关侧回读的时间与顺序；回复能否按 `correlation_id` 关联；是否产生重复事项；删除/重标未读时网关应如何解释。
- 通过条件：三端对同一事项的阅读状态可在网关侧收敛为一条 `acknowledged` 记录；回复进入 `test-inbox` 且无副作用；无重复 Activity。
- 通过后再决定是否按 §5 立项 adapter；未通过则记录原因，邮件方案降为"仅单向 digest"或搁置。

不建议做的：现在改写事件系统为邮件、在 spike 前动 `routing.ts`、把邮件已读直接写成 Activity `read`。

## 8. 索引与归档

- 本文未登记到根 `README.md` 文档地图（仓库没有 `docs/README.md`），是否入表随立项一起处理。
- 本文未 commit。
