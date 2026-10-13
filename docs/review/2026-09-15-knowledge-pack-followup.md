# 2026-09-15 资料包 r6 后复核、方案与实施

本次重新完整阅读 `Octoooo_Session_Knowledge_Pack_2026-09-11`（19 份主指南、24 份模块摘录、2 份原始报告、Demo README/验证 JSON、概念图说明，以及 2 份 HTML 与 7 张图），并与当前工作树核对。上一次逐项裁决是 [09-12 对照](2026-09-12-knowledge-pack-reconciliation.md)；此后 [r6 主线整合](2026-09-13-main-reconciliation.md) 已落地来源观测、对象授权、一致快照/增量、备份净化与 Passport/Tab5 固件，09-14 起另有语音助手（未提交）在途。本文只记录 **r6 之后仍成立的缺口**、本次实施的最小增量与验证，不重复 09-12 已裁决且已实现的部分。

状态：**软件候选自检通过；owner 授权后连同工作树中其他会话的在途工作一并 commit 并 push 到 GitHub（见 §4.2）；未部署，运行中的 8788 网关未重启；独立验收未做。** 本文作者同时是实施者，自检不能称为独立 GREEN。

## 1. 基线与在途工作

- 主仓 `main`，HEAD `16f1856`（r6 整合提交）。工作树在开始前已有 110 个未提交路径，属于语音助手、Passport/Tab5 固件与 STT 云回落等其他会话的在途工作；本次没有覆盖或回退它们。
- 本机 8788 网关（`tsx src/index.ts`）与一个 Cursor agent worker 在同一目录运行；本次只改源码/测试/文档，没有重启网关、改生产配置、刷机或接真实来源。
- 资料包原件未修改；仓库副本 `web/design-demos/approved-demo/` 保留 09-12 的计数修正版。

## 2. 资料包建议在 r6 之后的落点

按 24 环节复核，只列相对 09-12 有变化或仍待处理的项；其余维持 09-12 裁决。

| 环节 | r6 之后状态 | 本次判断 |
|---|---|---|
| M01 来源接入 | 已有 Codex `thread/read` 只读、Claude/Codex/Cursor hook 观测、`observe/official-handoff/live-control` 分档 | 无新增；真实活会话接管仍按 T0 边界 |
| M02 用量 | provider/account/window/metric 去重、来源优先级、stale/未来样本已实现 | 无新增；ccusage 仍不接 |
| M03 生命周期 | 来源健康与最后事实分离、stop 后不写健康 | 无新增 |
| M04 合同 | 1.2.0 四份 schema、golden fixture 可离线重放 | 无新增；quicktype 仍不引入 |
| M05 状态 | Activity/Delivery/SourceObservation 各自权威；同步变更由 SQLite 触发器在同一事务写入 `sync_changes` | 已等价于“事务内待发布记录”，不另建 outbox |
| M06 同步 | 快照/游标/缺口/授权世代全部实现；**合同自述“变更日志未实现自动保留期裁剪”** | **本次实施**：按存活 cursor/快照水位裁剪 |
| M07 注意力 | 路由可解释、DND 只抑制提醒、每次采样不生成事项（hook 只写观测） | 缺“来源进入 needs_attention 时生成一条事项”的桥接；**本次按 owner 决定实施**（§3.4） |
| M08 渠道 | ntfy/Mac/原生推送 attempt 持久化、重启记 unknown、重连不重播 | ntfy 无稳定消息身份与跨端已读撤回，ntfy 协议本身不支持编辑消息；保留为已知边界 |
| M09 信任 | 配对/撤销/轮换/父子绑定/备份净化已实现 | E1 网关真实性仍待 Q9 决策 |
| M10 授权 | 单一对象授权入口覆盖 REST/WS/快照/通知/弱端标题 | 无新增 |
| M11 外网 | 设备 TLS 监听已实现、默认关闭 | 需 C2，本次不动 |
| M12–M14 原生 | AI_Monitor/Android/Harmony/GT3 在各自仓库 | 本仓不涉及 |
| M15 Web | 用量入口（09-12）已接；**正式 Web 仍未消费 `/v2/source-observations`**，Demo 首页“正在运行 N 个任务（只依据来源状态）”与“需要关注 N 项”分离的故事只在 Tab5/Passport 语音助手中成立 | **本次实施**：Web 来源任务视图与仪表盘组件 |
| M16–M17 固件/墨水屏 | 其他会话在途 | 不碰 |
| M18–M20 输入/交接 | 语音草稿、助手确认执行（`confirmation_id` 单次、执行前重验授权）已实现，来源任务只观测不可执行 | 与资料包“草稿→确认→回执”边界一致；真实 Agent 交接仍不在范围 |
| M21 诊断 | correlation_id、health、voice.turn 日志 | OTel/Kuma 仍不引入 |
| M22 测试 | fast-check 已有 routing/契约/签名/安全属性；sync 有确定性用例 | 本次为裁剪补确定性回归；属性测试留作后续 |
| M23 更新 | 各平台自有 | 无新增 |
| M24 备份 | `prepare-restore` 净化旧凭据并强制重配对（09-13） | 资料包 I10/T24B 已满足 |

Demo 九处简化（10 §3）的现状：D01 任务/事项分离 → r6 已用 SourceObservation 与 Activity 两类对象承载，本次让 Web 也按此分开计数；D02 `work` 只是 Demo 场景名，真实 context 仍是 `home/away/dnd`；D03/D04 由服务端授权与投影决定（弱认证设备只见通用标题，本次浏览器测试再次验证）；D05 未知与过期分开（`availability` 与 `status` 两维）；D06/D07/D08/D09 维持 09-12 裁决。

## 3. 本次实施的四项最小增量

### 3.1 Web「来源任务」视图与仪表盘组件（M15 / Demo 工作总览）

- 新增导航项、`#/sources` 视图、命令面板页面项与仪表盘 `sources` 组件；只读，不提供任何改变来源状态的操作。
- 数据来自 `GET /v2/source-observations`（设备 token，`activity:view`），每 60 秒在视图可见时重读，刷新按钮读取网关最近观测；不写 localStorage，撤销/授权变更即清屏，晚到响应按请求序号丢弃（与用量页相同模式）。
- 口径与语音助手一致：`availability=healthy` 才按 `status` 计数（进行中 / 等待处理）；过期或失联单列“无法确认”，显示最后一次状态与原因，不推断为已停止；空列表分三种情况：未授权（`granted:false`）、已授权但来源从未上报、已授权且确实没有任务。
- 网关 `GET /v2/source-observations` 设备响应增加 `granted` 布尔字段（owner 响应不变），对应 `sourceTasksGranted`；[1.2.0 合同](../contracts/1.2.0/README.md) 已同步注明。
- Service Worker 外壳缓存版本 v4 → v5，避免旧壳继续使用没有该视图的 `app.js`。

### 3.2 一致同步变更日志裁剪（M06）

`ConsistentSync.prune` 在删除过期快照/cursor 后，删除序号不超过 `min(存活 delta cursor 的 position, 存活快照的 watermark)` 的 `sync_changes`；没有存活对象时清空到当前水位。`sqlite_sequence` 保持序号单调，存活 cursor 不会出现缺口；已过期 cursor 本来就以 `expired`/`cursor_invalid` 拒绝。日志因此最多保留 7 天变更。合同文本已由“未实现裁剪”改为实际规则。

### 3.4 来源 needs_attention → 事项桥接（M07，owner 当日决定实施）

`POST /v2/source-observations` 入库后，若当前事实从非 `needs_attention`（含首次出现）变为 `needs_attention`，网关走与 `/v1/events` 完全相同的 create → route → broadcast → 原生推送 → ntfy 路径创建一条事项：标题“<Codex/Claude Code/Cursor> 任务等待你处理”（通用，`sensitivity:low`，弱端也能看懂），正文含线程名、主机与会话 ID（summary 呈现不携带正文），`urgency:high`，`source.id=webhook`（`ai-codex`/`ai-claude` 在 inventory 中仍是 `allowlisted:false`，未经认证不提升）。幂等规则：`changed:false`（重复/乱序）与持续 `needs_attention` 不创建；离开后再次进入是新问题，再建一条。事项 read/dismiss 不回写来源观测。两步不在同一事务：中间崩溃最多漏一条，不会重复。回归见 [attention-bridge.test.ts](../../tests/attention-bridge.test.ts)。

对正在运行的 8788 网关的影响：重启后，Codex/Claude/Cursor 的 hook 触发等待批准时会按当前 context 路由通知（home → Web/Mac，away → ntfy，dnd → 只入收件箱）。

### 3.3 文档

本文件、`docs/README.md` 入口（补 09-12 对照与本文链接）、1.2.0 合同两处措辞。

## 4. 验收与证据

| 检查 | 结果 |
|---|---|
| `eslint .` | exit 0 |
| `tsc --noEmit` | exit 0 |
| `vitest run tests/sync.test.ts`（含 2 条新裁剪回归） | 11/11 |
| `vitest run tests/r6-contract.test.ts tests/voice-assistant.test.ts` | 通过（`granted:false` 断言已更新） |
| Chromium `browser-ui`：来源任务页新用例 + 命令面板 + 视图导航 + 用量 | 见 §4.1 |
| 三引擎 `browser-ui` 新用例 | 见 §4.1 |
| 完整 `vitest run`、`test:browser`、e2e、build | 见 §4.1 |

### 4.1 运行记录

本机 shell 没有 `pnpm` 可执行文件（login shell 亦无），改用 `node_modules/.bin/*` 直接运行，`preflight` 用 `corepack pnpm` 临时垫片；这是环境事实，不是本次改动引起。所有命令在当前含在途脏工作的工作树上执行，因此是候选自检而非独立验收。

| 命令 | 退出码 | 结果 |
|---|---|---|
| `eslint .` | 0 | — |
| `tsc --noEmit` | 0 | — |
| `vitest run`（默认全量，含 Chromium UI 文件） | 0 | 54 文件、1178/1178 |
| `vitest run --config vitest.browser.config.ts --project chromium` | 0 | 45/45（`browser.test.ts` + `browser-ui.test.ts`） |
| 同上 `--project firefox --project webkit -t "来源任务页"` | 0 | 每引擎 1 项通过 |
| 同上 `--project firefox --project webkit -t "搜索事项与页面"` | 0 | 每引擎 1 项通过（命令面板新增页面项） |
| `tsx scripts/e2e.ts` | 0 | `status:"passed"`，含 quota sync/REST、合成音频识别、`reply_side_effect_allowed:false` |
| `tsc -p tsconfig.build.json` | 0 | — |
| `git diff --check` | 0 | — |
| 加入注意力桥接后最终一轮：`eslint` / `tsc --noEmit` / `vitest run` / Chromium 套件 / Firefox+WebKit（来源任务页、命令面板）/ e2e / build / `git diff --check` | 全部 0 | 1179/1179、45/45、每引擎 2 项；桥接回归 `tests/attention-bridge.test.ts` 1/1 |
| 中途一轮失败 | — | 桥接生效后“等待处理”观测本身生成一条事项，收件箱为 2 条而非 1 条；属测试断言错误，已修正并重跑 |
| 首轮 `vitest run` 在无 pnpm 的 PATH 下 `tests/preflight.test.ts` 5 项失败 | — | 加垫片后 50/50 通过；失败原因是 spawn 不到 `pnpm` |

截图：`test-results/knowledge-sources-chromium.png`（390px、控制台皮肤，三张卡片按 等待处理 → 进行中 → 无法确认 排列，标题为通用“来源任务”）。

独立审查：由一个独立上下文的代码审查子代理只读复核上述区域，未报告高置信缺陷；其提示“仪表盘组件在 render 内触发请求缺在途保护”已按建议加 `sourcesPending` 标志并重跑 Chromium 相关用例通过。该审查与实施同属本会话，不等同 OctoWorkFlow 的独立 GREEN。

新用例覆盖的反例：未授权说明不为零；三条观测（active、waitingOnApproval、10 分钟前的 active）分别计入进行中 / 等待处理 / 无法确认；新建并浏览事项不改变来源计数；默认 surface 设备（弱认证）看不到私有线程名；390px 无横向溢出；localStorage 不含来源数据；撤销后清屏且网关侧观测仍在。

### 4.2 提交与推送

owner 明确要求“推送完整的更新”。提交内容包含本次四项增量，以及工作树中其他会话已完成但未提交的语音助手、STT 云回落、Passport/Tab5 固件与文档；上述门禁在同一工作树上通过。仓库为私有；提交前扫描了密钥模式，`.env`、`data/`、`build*/` 均在 ignore 内。具体 SHA 见 Git 记录。

## 5. 未采纳与建议下一步

- **来源身份作为事项 `source.id`**：桥接事项暂用 `webhook`；把 `ai-codex`/`ai-claude` 提升为 allowlisted provider 需先有真实来源认证证据，届时 query grant 可按来源精确授权。
- **ntfy 通知身份**：ntfy 不支持编辑/撤回已发布消息，跨端已读后手机通知仍在；只能靠 `clear` 动作或原生推送。保留为已知边界。
- **sync 属性测试**：可用 fast-check 生成 create/read/dismiss/授权变更与分页交错序列，断言 `SyncCache` 收敛到服务端投影；现有确定性用例已覆盖主要竞态，本次未加。
- 其余（外网、真机、原生端、真实来源、七天使用）按 C2 与 r6-surfaces 边界，不在本次范围。
