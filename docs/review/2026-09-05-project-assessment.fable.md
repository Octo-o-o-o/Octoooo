# 2026-09-05 · Octoooo 项目全景评估与建议（Fable）

> 地位：独立评估意见，不是施工授权，不改任何 canonical 裁定；裁定状态仍以
> [docs/05 §1](../05-open-questions-and-next.md) 为唯一源。
> 作者：Claude（Fable 5.1），零上下文通读本仓后撰写；本文所有事实断言均附本会话实际读到的
> 坐标或实际命令输出，没做的事明确写「没做」。
> 评估基线：分支 `feat/contract-1.1.0`，HEAD `7e02e1ec643f302c1c4b6b256accb2dbbd3cbe4d`
> （本会话 `git rev-parse HEAD`），开始评估时工作树 clean（`git status --short` 为空）。
> 同一时刻另有会话正在执行真实库 1.1 cutover（`docs/private/plan/real-data-1.1-cutover-s2-c4/`，
> 私有层，本文只引用其存在与公开可观测的结果，不复述内容）。

## 0. 本会话做了什么、没做什么

| 项 | 实际情况 |
|---|---|
| 通读 | README、docs/01–06、08、10、11、13–16、19（§0–2、§6.5、§7、§9–10）、20（§0B–0D）、contracts/README 与三份 schema、review 目录中 2026-09-02 两份 readback/triage、`src/` 24 个 .ts 文件的导出骨架与 gateway/routing/activity-service/events/config/security/callbacks/adapters/types 全文、`web/app.js` 连接与渲染段、固件 `octo_network.c`/`octo_ui.c`/Kconfig、`devices.yaml`、测试目录与 fixture 清单、launchd 模板、Claude Code hook 示例 |
| 跑过的门禁 | `pnpm typecheck` exit 0；`pnpm test`（vitest）两次：第一次 **61 failed / 1471 passed**（全部失败来自 `.claude/worktrees/**`，见 §3 A2）；第二次加 `--exclude '**/.claude/**'` 后 **18 files / 812 tests 全部通过** |
| 没跑 | `pnpm lint`、`pnpm test:browser*`、`pnpm e2e`、`pnpm build`、固件构建。本文不声称完整 `pnpm gate` 绿 |
| 真实数据 | 只以 `better-sqlite3 { readonly: true }` 读取 `data/octoooo.sqlite` 的表结构与计数（§2.3）；未写入、未启动网关、未改 `.env`、未碰 `docs/private/` 以外的任何运行产物 |
| 未验证 | 所有实机项（Tab5、Mac mini launchd、iPad/Windows/Harmony、Apple Watch）与本仓文档一致，仍为 ⚠️ |

## 1. 价值判断：值得做，但价值兑现被「零日用」卡住

### 1.1 命题成立的部分

- **Activity 权威已读态**（一条事项在所有设备上只有一个 read/dismissed 状态）仍是本仓最独特、
  最高杠杆的自建件。生态里没有现成实现，且它是「注意力记账基元」，能承载 docs/11 的
  Agent 终端、docs/16 的手表面、未来音箱/车机的所有呈现。这点与 docs/03 §4 分歧一的判断一致，
  通读后没有找到反证。
- **三份带版本的机器契约 + reference validator** 是通用性的真实来源。1.1.0 升版做到了
  双版本校验、REST/WS 协商、1.0 下投影、fail-closed 迁移、回滚 bundle
  （[contracts/README.md](../contracts/README.md)、[src/contracts.ts](../../src/contracts.ts)、
  [src/store.ts](../../src/store.ts) L715–830、[src/backup.ts](../../src/backup.ts) L34–52）。
  这套东西一旦公开，别人拿三份文件就能接入，这正是 docs/03 §5 要的通用性。
- **安全不变量在代码里是真的**：弱认证 Surface 只能写 `test-inbox`、`side_effect_allowed=false`
  （[src/activity-service.ts](../../src/activity-service.ts) L249–288）；`source`/`security`
  由网关构造、客户端自报无效（[src/gateway.ts](../../src/gateway.ts) L630–632）；owner 批准
  路径 token 只存 hash。审计到的实现与 docs/03 R5 一致。

### 1.2 价值尚未兑现的证据

| 事实 | 坐标 |
|---|---|
| 网关**从未安装**到 Mac mini，owner 没有一天把 Octoooo 当日用工具 | docs/05 §0「Mac mini 的真实 launchd 注册仍等待 owner 选择部署窗口」；`launchctl list` 无 `com.octoooo.gateway`（本会话实测） |
| 真实库 60 条 Activity（33 unread / 14 read / 13 dismissed）、73 台 device、0 条回发；device 中 71 台是门禁生成的 `s2gate-*`（全部未撤销，scopes 含 `activity:view / activity:read / reply:create`），另 2 台 `probe-*` | 本会话 readonly 计数；`docs/private/plan/real-data-1.1-cutover-s2-c4/` 的 review prompt 自述「门禁反复运行会累积 s2gate-* 设备与验收 activity」 |
| 唯一真实来源是 `webhook`（CLI `send` 与 SessionEnd hook 都走它），真实库 60 条 Activity 的 `source_id` 全部为 `webhook` | [src/gateway.ts](../../src/gateway.ts) L653 `sourceId: "webhook"` 写死；本会话 readonly `GROUP BY source_id` 只有一行；[examples/claude-code/settings.json.example](../../examples/claude-code/settings.json.example) 只有 `SessionEnd` |
| 8 天 30 个 commit；约 1.4 万行产品代码（src/web/scripts）、1.9 万行测试、1.3 千行固件 C、6.8 千行文档；20 份编号方案文档、33 份评审记录（不含本文） | `git log`、`wc -l`、`ls docs/review` |
| 1.1.0 升版是本仓流程最重的一次施工（S0–S6 七阶段、每阶段零上下文评审、唯一 final P2 sweep），但**没有任何真实 Surface 消费 1.1**：Web 显式「合法降级」只发 1.0 键，固件 `pair.request`/`auth` 不带 `protocol_version`。Web 详情层已加的「来源」展示（app.js L460–467）因此永远收不到 `source` 字段——1.0 投影会剥掉它 | [web/app.js](../../web/app.js) L206–208 注释「即使 hello 已升版也只发 1.0 pair/auth 键」；[firmware/tab5/main/octo_network.c](../../firmware/tab5/main/octo_network.c) L342–357；[src/contracts.ts](../../src/contracts.ts) L348–363 `projectActivityTo10` 删除全部 1.1 键 |

**结论**：docs/03 R1 的铁律是「每个里程碑必须包含真实设备上肉眼可见的端到端行为」。
契约 1.1.0 这个里程碑的可见行为只有通知类通道被封顶为 `summary`：Mac 通知正文从 body 变成重复标题、
ntfy 只剩标题（[src/adapters/mac-notifier.ts](../../src/adapters/mac-notifier.ts) L57–66、
[src/adapters/ntfy.ts](../../src/adapters/ntfy.ts) L34–56），
其余 source / urgency / sensitivity / actions 对 owner 全部不可见。这不是实施质量问题
（实施质量很高），而是**投入方向**：输出面与契约面已经跑到输入面与日用前面很远。
项目最可能的死法仍是 R1 说的「死于脚手架」，只是脚手架换成了契约与评审流程。

### 1.3 一句话建议

**下一阶段的唯一验收指标应当是「owner 连续 7 天有非测试 Activity 流经，并至少在两块屏上
发生过一次真实已读收敛」**；所有候选合同（docs/11 T0、docs/15 E1、维度扩展后续）按
「离这个指标更近」排序，而不是按契约完备度排序。

## 2. 现状事实（与文档不一致处已标出）

### 2.1 代码

- 三份 schema、`devices.yaml`、`src/` 全部为 1.1.0；Activity 权威状态 `unread|read|dismissed`；
  delivery 增加 `read|dismissed` 吸收终态；`decision.drafted` 事件类型已定义但无 producer
  （[src/types.ts](../../src/types.ts) L1–13、L72–87）。
- 路由为纯函数 `routeActivity(activity, devices, context, providers)`，输出 endpoint 级
  `presentation_by_target` / `action_policy_by_target`，ledger 与 `why` 可回放
  （[src/routing.ts](../../src/routing.ts) L284–503）。
- 协议协商：REST 头 / versioned Accept / Device 持久化 / 缺省 1.0.0；WS 首包 grammar；
  1.1→1.0 出站投影统一走 `projectOutbound`（[src/gateway.ts](../../src/gateway.ts) L1863–1969）。
- 消费端：Web 与固件均按 1.0 协商；Mac surface 走 WS 1.0；ntfy 只在 `POST /v1/events`
  路径 publish，失败记 `failed` 不重试（L684–697）。

### 2.2 文档漂移（P1，见 §3 A1）

| 文档 | 写的是 | 实际 |
|---|---|---|
| [README.md](../../README.md) L7、L14–15、L97 | 「契约升版施工尚未派发，三份 schema、devices.yaml 与代码仍为 1.0.0」 | 已在 `d492d04` 实施、`7e02e1e` 收口 |
| [docs/05](../05-open-questions-and-next.md) L48、L239 | 同上「尚未派发」「待 owner 派发」 | 同上 |
| [docs/11 §2](../11-existing-agent-terminals-plan.md) L38、L40 | 「Activity 只覆盖 unread / read / acknowledged / dismissed」「WS `protocol_version` 为 `1.0.0`」 | 四态已收窄为三态；协议闭集 `{1.0.0, 1.1.0}` |
| [docs/contracts/README.md](../contracts/README.md) | 已与 1.1 对齐 | ✅ |
| [docs/06](../06-glossary.md) | 已与 1.1 对齐 | ✅ |

### 2.3 真实运行数据（readonly 观察，2026-09-05 15:29）

- `activities` 已含 `source_id / urgency / sensitivity / presentation_request / actions_json`，
  `devices` 已含 profile 五列与 `protocol_version / capabilities`——即真实库**已经**完成 1.1 迁移。
  这与本仓 memory 中「真实库阻塞 1.1 迁移」的记录相比已推进一步（cutover 由另一会话进行中）。
- 计数：activities 60、events 348、devices 73、test_inbox 0。
- `logs/events.jsonl` 末三条为 15:27:09 的 `pairing.approved`(1.0.0) / `activity.created`(1.1.0) /
  `routing.decided`(1.1.0)，与另一会话的 S2 门禁时间吻合；本会话的 vitest 第二次运行
  （15:28:08 起）后两文件 mtime 未变，可排除本会话测试写真实库。

### 2.4 本机环境

- 默认端口 `8787` 当前被 owner 另一服务 `~/.yousage-relay/bin/server.js --host 0.0.0.0 --port 8787`
  占用（`lsof` 实测，PID 7834，已运行 1 天 15 小时）。`.env.example` 与 runbook 默认值都指向 8787。
  `preflight` 会检测端口可绑定，所以不会静默出错，但首次 install 一定撞上。
- `.claude/worktrees/friendly-mccarthy-c5cb1f` 是另一会话的 worktree，停在 `91abbe0`（1.0.0 代码）。

## 3. 缺口、不足与错误（按严重度）

严重度口径：P1 = 阻塞正式入口、误导 owner 决策或让已交付能力失去意义；P2 = 日用后会变成
真实问题，或 E1/T0 前必须补；P3 = 卫生与可读性。每条给「最小动作」，不给大方案。

### A. 工程流程与门禁

| # | 级 | 发现 | 证据 | 最小动作 |
|---|---|---|---|---|
| A1 | P1 | README 与 docs/05 仍说 1.0.0 / 待派发（§2.2）。README 是仓库唯一入口，新会话按它会重复派发或误判阶段 | README L7/L14–15/L97；docs/05 L48/L239；docs/11 L38/L40 | 一个 docs 小提交同步三处；docs/11 §2 加「2026-09-05 已升 1.1」注记而不重写原文 |
| A2 | P1 | `vitest run` 会把 `.claude/worktrees/**` 下另一会话的旧测试一并执行，导致 `pnpm test` / `pnpm gate` 假红 | [vitest.config.ts](../../vitest.config.ts) L13–17 exclude 只有 `node_modules`、`dist`；本会话首跑 61 failed 全部来自该目录，排除后 812/812 | exclude 追加 `"**/.claude/**"`（一行）。同理检查 `tsconfig.json` include 是否只限根目录（当前是，无需改） |
| A3 | P1 | 验收门禁直接对真实库跑，累积 71 台未撤销的 `s2gate-*` device（scopes 含 `activity:view / activity:read / reply:create`，即长期有效的读写凭证）与测试 Activity；真实 Decision Ledger 与 history 被门禁数据污染 | 真实库 readonly 计数（§2.3）；runbook §12 自己要求「跨设备预演必须使用隔离数据」 | cutover 收口后：revoke 全部 `s2gate-*` 设备、dismiss 测试 Activity（保留 journal 不改写）；把「真实库门禁 = 一次性 + 事后清理清单」写进该任务的验收 |
| A4 | P2 | 评审预算错配：契约与文档拿到 3 轮零上下文对抗评审，而「owner 日用」零次；docs/03 R1 的可见行为条款在 1.1 里程碑上实际未满足 | §1.2 表 | 不降低标准，改投向：下一份合同的 A 项必须含「owner 在真实设备上用 ≥7 天」的证据要求；纯文档/契约类改动的评审轮数上限降为 1 轮（P0/P1 才复审） |
| A5 | P2 | `docs/05` 已 434 行、一文五职（决策表 / spike / 路线 / 回执 / backlog），backlog 里混着 9 条「已完成」项 | docs/05 L409–413、L432–433 | 只做减法：已完成项移到回执段一行带过；不拆文件、不建 ADR 目录（单人项目不值得） |
| A6 | P3 | 33 份 review 记录无索引，命名混用日期/主题/轮次 | `ls docs/review` | 在 `docs/review/README.md` 放一张按任务分组的索引表；不改文件名 |

### B. 产品与架构

| # | 级 | 发现 | 证据 | 最小动作 |
|---|---|---|---|---|
| B1 | P1 | **`source` 无区分度**：所有入站都写死 `webhook`，D1 花大代价补的 `Activity.source` 字段在真实数据里恒为同一值（60/60）；来源显示、按源静音（docs/05 backlog）都没有信息量 | [src/gateway.ts](../../src/gateway.ts) L653；[devices.yaml](../../devices.yaml) allowlisted 行中能作为 Activity 来源的只有 `webhook`；§2.3 计数 | 给 `POST /v1/events` 增加可选头 `X-Octo-Source-Id`，值必须是 inventory 中 `allowlisted: true` 且 `input` 含 `webhook`/`cli` 的 Provider id，否则 400；缺省仍 `webhook`。这是兼容式新增，不动 schema，不动 token 模型；`devices.yaml` 为 Claude Code / Codex 各加一个 allowlisted source 行。**不**做多 source token（那是 E1/T0 的事） |
| B2 | P1 | 输入侧饥饿：唯一真实 source 事件是 Claude Code `SessionEnd`（每会话一次），承载不了「要不要我」这类注意力信号；docs/11 说的价值主张（等待批准、会话结束、刚做完什么）目前一条都进不来 | [examples/claude-code/hooks/session-end.mjs](../../examples/claude-code/hooks/session-end.mjs)；docs/11 §1 | 在 T0 `observe` 档内扩展示例：Claude Code 官方 hooks 参考里的 `Notification`（等待权限/空闲）与 `Stop`（回合结束）事件各一份示例脚本，仍只发固定标题 + 枚举原因，不读 transcript/cwd/session id（与现示例同纪律）。这不需要 Host Bridge，不触碰 T1–T3；按 docs/11 §5 纪律先在 T0 记录版本与实测再写成已支持。Codex 侧同样有配置级完成通知（`notify`），归同一批「待核」 |
| B3 | P1 | 1.1 无真实消费者（§1.2）：Web 显式降级，固件不协商；`presentation_tiers` 的可见效果只剩通知摘要；Web 已写好的「来源」展示是收不到数据的死 UI | web/app.js L206–208、L460–467；octo_network.c L342–357；contracts.ts L348–363 | 让 Web 成为第一个 1.1 消费者：`pair.request`/`auth` 带 `protocol_version:"1.1.0"`，让既有「来源」展示真正出现，并在收件箱卡片加紧急度徽标（`urgency ≥ high` 才显示，避免噪音）。固件保持 1.0（Tab5 未到货，改了也验不了） |
| B4 | P2 | 通道候选写死在代码：`candidatesByContext` 与 `channelCap` 是四个字符串常量，`deviceTargets` enum 只有两项；任何新 Surface（手表 target、Tab5 独立 target）都要改 `routing.ts`/`types.ts`/schema enum 三处 | [src/routing.ts](../../src/routing.ts) L71–93、L105–110；[src/types.ts](../../src/types.ts) L135 | **现在不抽象**（演进式正规化：第三块真实屏亮起前不动）。只做一件事：把「新增 target 要改的三处」写进 contracts/README 的扩展清单，避免下次遗漏 |
| B5 | P2 | 无 retention / 分页：`listActivities` 全表、history 全量、`syncDevice` 对每条未读调用 `why()` 再各自 `listEvents(correlation_id)`；`sendPairingRequired` 重放时全表扫描 events | [src/store.ts](../../src/store.ts) L1415–1421；[src/gateway.ts](../../src/gateway.ts) L1529–1561、L2221–2232 | 日用前不做。日用 30 天后若 sync 可感知变慢再加 `?limit=&before=`；journal 永不删。现在只在 backlog 记一条含触发条件 |
| B6 | P2 | durable delivery 缺口在 `away` 场景是真实风险：ntfy publish 失败即 `failed` 永不重试，owner 在外时不会知道漏了一条 | gateway.ts L684–697；docs/16 T8 已如实记录 | 不建队列。最小动作：Web `#/devices` 或 desk widget 显示「失败投递数」（`deliveries[].status==='failed'` 已在数据里，`renderDeliveries` 已能渲染），让漏投至少可见 |
| B7 | P2 | 回调 HMAC 只绑 `channel:activityId`，无过期、无 nonce；对当前「确认收到」无副作用可接受，但 v1.5b 裁决按钮前必须收紧 | [src/callbacks.ts](../../src/callbacks.ts) L5–12；docs/16 §3.2 已列 | 维持 docs/16 的裁决：随 v1.5b 立项一起改，不抢跑 |
| B8 | P2 | `pair.request` 无限速：能到 `/ws` 的任何人可无限制生成待批配对，刷屏 owner 的待批列表 | gateway.ts L1255–1376 无计数/退避 | LAN-only 阶段可接受。E1 自动批（docs/15 §7-3 已要求限速锁定）前补：同一 device_id 未过期待批只保留一条（已有）、每连接每分钟 ≤ N 次 pair.request（新增） |
| B9 | P2 | Tab5 双重身份：inventory 有 `tab5-desk` Provider（`allowlisted: false`，路由永不消费），而固件配对后的 Device `tab5-desk` 走 `target=web-surface`，被当作 `screen-large / full` 呈现；16 行容量与 `full` 档不匹配 | devices.yaml `tab5-desk` 段；Kconfig `OCTO_DEVICE_ID` 默认 `tab5-desk`；octo_network.c L31 `OCTO_ACTIVITY_CAPACITY 16` | 到货前只补文档：在 devices.yaml 该行注释写明「Provider 行仅盘点投影，路由身份是配对 Device」。到货后在 E0 批准时用 owner override `presentation_cap=summary` 实测是否更合适，再决定是否需要独立 target |
| B10 | P2 | `applyOwnerProfileOverride` 与 `persistDeviceProtocol` 在 gateway 层直接 `store.database.prepare(...)`，绕过 Store 封装；Store 的不变量断言与迁移语义对这两条写路径不生效 | gateway.ts L2315–2330、L2343–2345 | 下次触碰 gateway.ts 时搬进 Store 两个方法；不单独立项 |
| B11 | P3 | `GET /health` 返回 `version: "1.0.0"` 写死，与 `package.json` 0.1.0、协议 1.1.0 都不对应 | gateway.ts L608 | 改为 `package.json` 版本，并另加 `protocol_versions: ["1.0.0","1.1.0"]` |
| B12 | P3 | CSP `connect-src 'self' ws: wss:` 允许页面连任意 ws 主机 | gateway.ts L618 | 收窄为 `'self'`（同源 ws/wss 已被 `'self'` 覆盖）；三引擎浏览器测试验证后再合 |

### C. 运维与部署

| # | 级 | 发现 | 证据 | 最小动作 |
|---|---|---|---|---|
| C1 | P1 | 网关从未 install；这是 §1.3 指标的前置，也是 docs/05 §0 列了 8 天的「剩余协作点」 | `launchctl list` 无 octoooo 项 | cutover 收口 → A3 清理 → `node scripts/launchd.mjs install`。这是 owner 检查点，本文只排序不代做 |
| C2 | P1 | 默认端口 8787 被本机另一服务占用（§2.4） | `lsof` 实测 | `.env` 改用空闲端口（preflight 会验证）；`.env.example` 注释加「8787 可能与其他本机服务冲突，install 前跑 `pnpm preflight`」 |
| C3 | P2 | 备份无定时：launchd 只有网关一项，runbook §7 只给手工命令 | [deploy/launchd/](../../deploy/launchd/) 只有一个 plist；runbook 无 cron/StartCalendarInterval | 加一个 `com.octoooo.backup.plist.template`（`StartCalendarInterval` 每日一次调 `pnpm backup`），复用现有 `scripts/launchd.mjs` 渲染逻辑；备份保留数已有 `OCTO_BACKUP_KEEP` |
| C4 | P3 | launchd stdout/stderr 日志无轮转 | plist 模板 `StandardOutPath` 固定文件 | 日用后看增长速度再决定；`newsyslog` 一条规则即可，不进代码 |

### D. 方案层（docs/11、15、16、19）

| # | 级 | 发现 | 建议 |
|---|---|---|---|
| D1 | P2 | docs/11 T2「iOS + Android 同期原生 App」是全仓最大的成本项，且其价值完全依赖 T1 投影是否真的有用；T0 至今 `NOT_VERIFIED` | 维持 owner 裁定，但把 T1 的出口改为「owner 在 Web 上用投影 ≥14 天并愿意继续」，T2 只在该出口后开工。这条 docs/11 §10 已有雏形（T2 进入条件 = T1 Pass），建议把「日用天数」写成可判定数字 |
| D2 | P2 | docs/15 E1 三个前置 OQ（Q9）中「`octoooo://join` URI 规范」与「伪造网关形态」都是为未来设备准备的；owner 当前设备清单里能扫码的只有手机/平板，它们已经能走 E0 | E1 排在 T0 与 B1–B3 之后；Q9 三问不必现在答 |
| D3 | P3 | docs/16 手表 v1 是零代码 spike，只等 owner 实测 | 与 C1 同一个窗口做：网关一装好就跑 T1–T6，成本半小时，能立刻给 §1.3 指标贡献第二块屏 |
| D4 | P3 | docs/19 §2.6 `privacy_input_to_strong_auth` 槽与 Device `auth_class` 已实现但全库 `weak`、无 producer 写 `strong` | 保持关闭；不补 producer，直到出现第一条真实高敏 Activity |

## 4. 建议的推进顺序（推荐，不排期）

1. **收口 + 上线**：另一会话的 cutover 完成 → A3 清理 → C2 换端口 → C1 install → D3 手表 spike。
   出口：§1.3 指标开始计数。
2. **一个 chore/docs 小提交**：A1 文档同步 + A2 vitest exclude + B11 health 版本。半小时，零风险。
3. **输入侧补给（B1 + B2）**：source id 头 + Claude Code `Notification`/`Stop` 示例。
   这是让 Octoooo 第一次承载真实注意力信号的最短路径，且全部在 T0 `observe` 档内。
4. **Web 消费 1.1（B3）**：来源与紧急度徽标。让 1.1 升版产生 R1 要求的肉眼可见行为。
5. 之后按 docs/05 §3.1 三候选由 owner 裁决；本文建议序：docs/11 T0 真实会话探测 > 维度扩展的
   下游（v1.5b）> E1。理由见 D1/D2。

## 5. 明确不建议做的事（防过度设计）

- 不建 durable queue / 重放引擎、不做 Web Push、不做 mDNS、不做 Session 引擎——全部已在
  docs/05 backlog，本文没有发现把它们提前的理由。
- 不重构 `routing.ts` 成插件式候选表（B4）；不引入 ORM、DI 框架或前端构建链。
- 不拆 docs/05、不建 ADR 目录、不改 review 文件名（A5/A6 只做索引与减法）。
- 不为 `source` 做多 token 体系（B1 用一个可选头解决）。
- 不在 Tab5 到货前改固件协议（B3/B9）。
- 不为 `auth_class=strong` 补 producer（D4）。

## 6. 自审记录（第二遍复核后对初稿的修改）

按「合理、标准、有价值、无疏漏、无错误、不过度设计」六项逐条复核本文，结果：

| 初稿内容 | 复核结论 | 处置 |
|---|---|---|
| 「本会话测试写了真实库」 | **错误**。对比两次 vitest 的 mtime 证明写入来自另一会话的门禁 | 改为 §2.3 的排除性陈述 |
| 「拆 docs/05 为决策表 + backlog 两文件」 | 过度设计：单人项目、唯一裁定源拆开反而增加漂移面 | 降为 A5 的「只做减法」 |
| 「给 ntfy 失败加一次自动重试」 | 属 durable delivery 范围，docs/05 已显式 deferred，且单次重试不解决语义 | 改为 B6 的「让失败可见」 |
| 「把 candidatesByContext 迁到 devices.yaml」 | 违反演进式正规化（docs/03 §4 分歧三）；第三块真实屏未亮 | 改为 B4 的「只补扩展清单」 |
| 「评审轮数太多」 | 与 owner「慢而正」基调冲突，且不是标准问题 | 改为 A4 的「不降标准、改投向」 |
| 「多 source token」 | 触及 token 模型与 E1，超出最小动作 | B1 改为可选头 + inventory allowlist |
| 「Codex `notify` 已支持」 | 本会话未核实上游文档 | 按仓库证据档位纪律改为「待核」 |
| 「CSP 可立即收窄」 | 未跑三引擎测试，不能断言无副作用 | B12 加「验证后再合」 |
| 「Tab5 应有独立 target」 | 到货前无法验证，属预建 | B9 改为文档注记 + 到货后实测 |
| A2 严重度 P2 | 复核：它让文档化的正式门禁在本机假红，且另一会话 worktree 随时存在 | 升为 P1 |
| 基线 HEAD 全 hash | **错误**：初稿凭记忆拼写，与 `d492d04` 的后缀混淆 | 改为 `git rev-parse HEAD` 实际输出 |
| 「1.1 是本仓最重的一次施工」 | 不准确：按 insertions，`d5b6f7e`（2.3 万行）大于 `d492d04`（9.2 千行） | 改为「流程最重」并写明依据 |
| 「约 4.3 万行代码与测试」 | 不准确：该数含文档与固件 | 拆成产品代码 / 测试 / 固件 / 文档四个数 |
| 「Mac/ntfy 从标题+正文变成标题+有更新」 | 不准确：Mac summary 的 message 是重复标题（mac-notifier L66），ntfy summary 不带 message（ntfy.ts L55 仅 full 才发） | 改为逐通道描述 |
| routing.ts / types.ts / activity-service.ts / mac-notifier.ts 六处行号 | 初稿行号来自阅读时估算，`grep -n` 复核后有 5–20 行偏差 | 全部改为实测行号 |
| A3 「s2gate-* 设备持有 activity:view」 | 初稿为推断；readonly 查询证实 71 台全部未撤销且 scopes 含 view/read/reply | 改为实测数字 |
| B3 「Web 无 1.1 可见效果」 | 复核发现更强的事实：Web 已写来源展示但因 1.0 投影永远收不到 | 补进 §1.2 与 B3 |

复核后保留的每条建议都满足：有本会话实读坐标或实测输出；动作可在一次小合同内完成；
与 docs/05 §1 裁定和 docs/03 红线无冲突；不预建第二个用例出现前的抽象。

本文件结束。
