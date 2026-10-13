# 完整织网 v1 最终实施后验收

> 审查对象：`4b8919511f6c00d98e2009f9cab6849d83dd5bc0`
> 结论：**无阻塞性发现，无必须退回实施会话的代码缺陷。代码与可复现工程交付通过；Tab5 实机及 launchd 真实部署继续按外部协作项标为 ⚠️。**

## 审查对象与方法边界

- `git rev-parse HEAD` 确认当前 HEAD 与指定 hash 完全一致。
- `git status --porcelain` 为空，工作树干净；证据行号对应当前 HEAD。
- 已读取全局 `AGENTS.md`；仓库内没有额外 `AGENTS.md`。
- 已读取 `docs/07-IMPL-PROMPT-full-v1.md`、`README.md`、`docs/05-open-questions-and-next.md`，并用 `git log/diff/status`、`rg`、`nl` 定向检查指定源码、测试、脚本、部署、示例、固件和阶段证据。
- 严格静态检查：本验收会话**没有运行** pnpm、build、网络、launchd、浏览器或设备命令。
- 门禁结果来自用户指定的实施会话日志，不是本验收会话重跑。一次尝试将诊断结果重定向到临时文件被只读沙箱拒绝，未创建文件、未改变仓库。

## Findings（按严重度）

### 阻塞 / 高 / 中

无。

### 低 · 文档一致性，不阻塞验收

1. `docs/contracts/README.md:8-15` 的 validator profile 尚未显式列出本轮新增的“信封与 inline data 中的 `correlation_id` 必须一致”规则。当前 reference validator 和正反测试已经正确强制该规则，因此没有运行时缺口；建议后续仅补一条文档说明。实现证据：`src/contracts.ts:132-147`、`tests/contracts.test.ts:47-89`、`tests/contracts.test.ts:120-139`。

2. 历史自检中的两处措辞已落后于当前 canonical 状态：`docs/review/contracts-selfcheck.md:23-24` 仍写引用载荷可用 HTTPS 或 URN，而当前契约只允许不透明 URN；`docs/review/contracts-selfcheck.md:21-22` 的去重义务又与该文件 `:40` 及 canonical backlog `docs/05-open-questions-and-next.md:206-207` 的 deferred 裁定冲突。当前 schema 和 canonical 文档本身一致，故仅属历史证据文档清理项。

## 实施会话门禁摘要

`package.json:13-25` 定义 `pnpm gate` 顺序执行 lint、typecheck、全部测试、E2E 和生产构建。

用户指定的实施会话日志记录：

- Test Files：`8 passed (8)`
- Tests：`43 passed (43)`
- E2E：实时显示 `5ms`、已读收敛 `1ms`
- 离线重连收敛：`true`
- 回程允许副作用：`false`
- 最终生产 TypeScript build：通过

以上均为**实施会话证据**，本验收会话未重跑。

## D1–D9 对账

| 项目 | 状态 | 证据与判断 |
|---|---|---|
| D1 三份核心契约 | ✅ | 三份 Draft 2020-12 schema 均带 `1.0.0` 版本：`docs/contracts/provider-inventory.schema.json:1-14`、`docs/contracts/activity.schema.json:1-31`、`docs/contracts/event-envelope.schema.json:1-22`。reference validator 强制唯一性、subject 对齐及本轮新增的 correlation 对齐：`src/contracts.ts:63-149`。合法事件 fixture 使用相同 correlation 并被统一正例接受：`tests/contracts.test.ts:47-89`；不一致负例检查专用 keyword：`tests/contracts.test.ts:120-139`。**上轮 correlation 发现已修复。** |
| D2 薄网关 | ✅ | HTTP 投递、路由和 WS 广播见 `src/gateway.ts:187-235`、`:683-709`；首连配对、owner 批准、凭据哈希及 role/scope 限制见 `src/gateway.ts:323-375`、`:543-657`、`:737-769`；JSONL 与 SQLite 事件账本见 `src/events.ts:40-80`、`src/store.ts:132-139`、`:368-395`。HTTP/WS 回程均止于 test-inbox：`src/gateway.ts:405-431`、`:510-529`。 |
| D3 Activity 服务 | ✅ | SQLite 模型分离权威 Activity 状态和 per-surface delivery：`src/store.ts:99-120`；read 更新与 delivery acknowledgement 分离：`src/activity-service.ts:82-159`。双 Surface 在线 ≤2s、离线重连补收敛测试见 `tests/convergence.test.ts:118-198`；read/ack 独立持久化见 `tests/core.test.ts:79-112`。 |
| D4 source adapters | ✅ | 鉴权 webhook 与 CLI send 见 `src/gateway.ts:187-199`、`src/cli.ts:61-76`；CLI 测试见 `tests/cli.test.ts:12-41`。Claude Code 示例只交付非活动配置：`examples/claude-code/settings.json.example:1-15`；SessionEnd 脚本只使用事件名和枚举化 reason，发送固定摘要：`examples/claude-code/hooks/session-end.mjs:34-55`；泄露负例覆盖 transcript、cwd 与 session id：`tests/ops.test.ts:89-150`。 |
| D5 surface adapters | ✅ | Web 使用 `textContent` 渲染并支持 read/reply：`web/app.js:40-93`；Mac 通知参数化调用、签名 acknowledgement 与清理见 `src/adapters/mac-notifier.ts:42-97`；ntfy receiver-only 签名 action 见 `src/adapters/ntfy.ts:18-55`。回调只更新 delivery，保持 Activity unread：`src/gateway.ts:239-283`、`tests/adapters.test.ts:132-209`。真实手机收推及回调阶段证据见 `docs/review/2026-08-28-p4-evidence.md:46-66`。 |
| D6 Tab5 adapter | ⚠️ | ESP32-P4 两阶段配置、Tab5 BSP、Wi-Fi remote/ESP-Hosted 和 WSS 根证书配置见 `firmware/tab5/main/Kconfig.projbuild:1-50`、`firmware/tab5/sdkconfig.defaults:15-47`；配对、认证、sync、read/reply 路径见 `firmware/tab5/main/octo_network.c:334-429`、`:563-649`；触摸 UI 见 `firmware/tab5/main/octo_ui.c:37-71`、`:220-260`。阶段证据记录 P4 Stage 1、Stage 2、C6 三套真实构建通过：`docs/review/tab5-evidence.md:41-143`。但无实机，故收显、触摸、刷写和真实 C6 握手仍为 ⚠️：同文件 `:151-165`。 |
| D7 三规则与 Ledger | ✅ | home/away/dnd 候选、约束过滤、偏好排序和安全回落见 `src/routing.ts:37-134`；context 事件、routing.decided 与 why 读取同一 Ledger 见 `src/routing.ts:147-233`。三个 fixture、默认拒绝、跨重启和 HTTP why 测试见 `tests/routing.test.ts:27-203`；阶段证据见 `docs/review/2026-08-28-p5-evidence.md:16-46`。 |
| D8 部署与运维交付物 | ✅ | 在线 SQLite backup API 捕获 WAL、JSONL 完整记录截断、校验和、完整性验证和受限保留见 `scripts/backup.mjs:96-200`；WAL 数据恢复测试见 `tests/ops.test.ts:36-87`。launchd 模板具备 RunAtLoad、KeepAlive、严格 umask 和日志路径：`deploy/launchd/com.octoooo.gateway.plist.template:8-37`；生成、覆盖保护、bootstrap/kickstart 和状态操作见 `scripts/launchd.mjs:89-219`。真实部署属于最终验收 8 的外部 ⚠️，不否定 D8 包本身完成。 |
| D9 工程质量 | ✅ | `package.json:13-25` 提供 lint/typecheck/test/contracts/e2e/build/gate；E2E 脚本覆盖双 Surface、test-inbox、read 和离线重连：`scripts/e2e.ts:119-238`。实施会话日志为 8 个测试文件、43 项测试、E2E 全绿及 build 通过。README 状态和门禁入口见 `README.md:7-25`、`:43-49`。 |

汇总：**8 ✅ / 1 ⚠️ / 0 ❌**。唯一 ⚠️ 是 D6 的物理实机部分。

## 最终验收 1–9

| # | 状态 | 证据与结论 |
|---|---|---|
| 1. 投递后 Web ≤2s 显示 | ✅ | HTTP 投递和 WS 双 Surface 全链见 `scripts/e2e.ts:103-158`；Web 页面处理 activity.created 并渲染见 `web/app.js:128-138`。实施会话记录为 `5ms`。 |
| 2. 双 Surface read ≤2s，含离线重连 | ✅ | 在线广播和离线重新认证后的空 sync 见 `tests/convergence.test.ts:150-198`、`scripts/e2e.ts:184-225`。实施会话记录 read `1ms`、offline convergence 为 true。 |
| 3. 手机推送，ack 不改 read | ✅ | 回调路径只调用 delivery acknowledgement：`src/gateway.ts:239-283`；集成负例确认 Activity 仍 unread、read_at 为空：`tests/adapters.test.ts:188-209`。真实手机证据见 `docs/review/2026-08-28-p4-evidence.md:46-66`。 |
| 4. 三个路由 fixture 与 why | ✅ | 三 fixture 精确目标见 `tests/routing.test.ts:27-46`；运行时投递及 why 理由见 `tests/routing.test.ts:108-203`。 |
| 5. Surface reply 只进 test-inbox，无 shell/agent/tool | ✅ | 两个入口均只调用 `recordReply`：`src/gateway.ts:405-425`、`:510-529`；后者只写 test-inbox 并生成 `side_effect_allowed=false` 的 reply 事件：`src/activity-service.ts:161-198`、`src/store.ts:345-365`。全仓定向 `rg` 找到的进程执行仅属于 Mac 通知与运维脚本，回复调用链与其没有 import 或调用边。 |
| 6. Tab5 实机收显与触摸 | ⚠️ | P4 Stage 1、Stage 2、C6 构建证据完整，但设备尚未到货，未刷写、未上屏、未触摸、未验证真实 C6 握手：`docs/review/tab5-evidence.md:6-16`、`:151-165`。这是外部协作项，不是代码失败。 |
| 7. 一条命令门禁全绿 | ✅ | gate 定义见 `package.json:23`；实施会话日志记录 8/8 文件、43/43 测试、E2E 和 build 通过。明确标注：本验收会话未重跑。 |
| 8. launchd 常驻、kill 拉起、重启持久 | ⚠️ | 模板与工具已完成，静态 plist 测试见 `tests/ops.test.ts:152-165`；真实 install、kill、自动拉起和重启验收尚未执行，runbook 也诚实声明边界：`docs/08-runbook.md:188-235`。这是部署窗口协作项，不是实现失败。 |
| 9. 新设备须 owner 批准 | ✅ | 未认证回复被拒、六位挑战、owner 批准、随后认证与收显的完整测试见 `tests/gateway.test.ts:76-177`；role/scope 组合由网关限制：`src/gateway.ts:761-769`。 |

汇总：**7 ✅ / 2 ⚠️ / 0 ❌**。

## 未决外部协作项

1. Tab5 到货后依次完成 P4 Stage 1、Stage 2、必要时 C6 刷写、真实配对、收显、触摸 read/reply、断网重连及照片/串口证据。
2. 在 owner 选定部署窗口后完成 launchd install、kill 自动拉起和 Mac mini 重启后的状态持久性验证。

## 总体结论

当前 HEAD 的代码、契约、安全边界、自动化门禁和运维交付物通过最终静态 readback。上轮 `correlation_id` 不一致问题已经由 reference validator 强制修复，并具备匹配正例和不匹配负例。

**无阻塞性发现，无需退回实施会话返工。** 完整织网 v1 的“代码与可复现工程收口”验收通过；由于两项明确的物理协作尚未执行，真实设备/部署总验收维持 **⚠️ 有条件通过**。
