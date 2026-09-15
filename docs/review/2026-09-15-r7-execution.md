# 2026-09-15 r7 真实闭环执行记录

依据 [r7 方案](../plan/2026-09-15-real-loop-r7-plan.md) 与 [交接 prompt](../plan/2026-09-15-real-loop-r7-plan-IMPL-PROMPT.md)。实施者是同一会话，本文是候选自检记录，不是独立验收。逐条命令、退出码、日志与设备标识保存在仓库外的私有证据目录（gitignored `artifacts/r7/`），本文不公开 token、topic、账号、设备序列号与入口域名。

## 1. 开工坐标与漂移

用真实命令逐行重核了交接 prompt 的坐标。与 prompt 不一致、以实测为准的项：

- HEAD 比 prompt 多一个纯文档提交（r7 方案本身），src 与 `50b1534` 相同。
- 运行中网关使用独立 env 文件（Agent hook 也指向它），其端点与监听一致；只有默认 `.env` 过期。
- Passport、Tab5 当时已是显式 grant；三台真实设备中只有 Web 缺 `quota:view`。`octo devices list` 走 legacy 投影，会隐藏 `quota:view`，不能用它判断 scope。
- CodexBar 用量采样已配置并健康。
- 手表实物是 Apple Watch Series 10（方案写 S9），配对手机不是用于安装 App 的那台 iPhone。

## 2. 实施与代码变更

| 变更 | 原因 | 验证 |
|---|---|---|
| `POST /v2/source-observations` 成为当前事实时写入实例健康 | hook 走 REST，此前从不写 `source_health`，线上健康恒为 unknown | `tests/source-health-rest.test.ts` |
| `setHealth` 仅在投影状态变化时写同步变更 | 每次推进健康水位会为该来源全部任务追加增量 | `tests/source-observations.test.ts` |
| `needs_attention` 新鲜期 30 分钟，其余 5 分钟 | 等待批准常超过 5 分钟且 hook 无心跳，“等待处理”计数会中途消失 | 同上；Web 文案按状态显示，SW 外壳 v6 |
| `scripts/callback-proxy.mjs` | ntfy 签名回调需要手机可达的 HTTPS 地址，不能暴露网关 HTTP 监听 | `tests/callback-proxy.test.ts` |
| `src/device-relay.ts` | 原生 App 只接受 HTTPS Core；网关设备 TLS 入口要求 owner 监听只绑 loopback，会切断 Tab5/Passport 局域网 HTTP。改由本机中继复用设备入口白名单并承载签名回调；iOS 以二进制帧发送 JSON，中继两类帧都解析（首次实机配对时发现并修复） | `tests/device-relay.test.ts` |
| 合同与文档 | 1.2.0 合同、语音助手查询口径、runbook（常驻进程与端点对齐、签名回调入口、设备入口中继）、r6 设备矩阵、docs/05 增量 | — |

完整门禁（含设备中继）：eslint、`tsc --noEmit`、vitest 1190、Chromium 45、Firefox+WebKit 48、e2e、build、`git diff --check`、`scripts/verify-r6.py`（contracts 54、三引擎浏览器、surface-lab）全部 exit 0。每次提交后在干净 HEAD 上重跑同一门禁再推送。

## 3. 运维与实体动作（均经 owner 当次确认）

- 默认 `.env` 三项端点对齐；网关四次重启（新代码、来源健康修复、回调地址与新鲜期、ntfy 主题轮换），每次重启前备份并 `verified`，Tab5/Passport 均自动回连。
- 按冻结清单撤销 128 台历史测试设备（先在备份副本隔离演练），active 只剩真实设备。
- 三台设备显式 query grant；Web 按 owner 选择以新身份重新配对（含 `quota:view`）并撤销旧 Web 身份。
- 签名回调 HTTPS 入口：Tailscale Funnel 独立端口 → 本机回调代理 → 网关；既有 serve/funnel 配置未改。
- iPhone Air：以 owner 选定 Team 构建签名 Debug 制品，记录树哈希后安装；经 HTTPS 设备入口中继配对为独立设备并显式 grant；为验证撤销先撤销再重新配对为新身份。
- 设备入口中继替换回调代理挂在同一 HTTPS 入口；公网探针见 D9。
- 真实通知测量期间临时切换 context away，结束恢复 home；测试事项与 09-05 门禁遗留测试未读均在核对“只含测试项”后标为已读。
- 应用内浏览器面板关闭后本地存储丢失，Web 再次以新身份配对并撤销失效身份。
- 发现 ntfy 公开主题可被第三方发布与订阅后，按 owner 决定轮换为随机主题并重启网关。

## 4. 完成定义（D1–D11）

| 编号 | 状态 | 证据摘要 |
|---|---|---|
| D1 | 通过 | 网关运行新代码；默认 `.env` 下 `context`/`devices list`/`sources list` exit 0 |
| D2 | 通过 | active 只剩真实设备（Web、Passport、Tab5、iPhone）；每台显式 grant（来源身份 key、webhook、用量 key，需要处有 `quota:view`）；撤销前备份 verified 且隔离恢复成功；失效 Web 身份按 owner 选择替换 |
| D3 | 通过 | claude-code、cursor、codex 三个来源 `healthy`（codex 由 owner 授权的一次真实 Codex CLI 会话触发 hook）；Web 来源任务页真实显示“进行中 1 / 等待处理 1”，过期观测列“无法确认”不计入 |
| D4 | 通过 | 真实 Claude Code 权限等待 → 恰 1 条“Claude Code 任务等待你处理”；Web 打开详情不自动读；显式已读后三台投递均 read，来源任务仍 needs_attention；Tab5/Passport 由 owner 目视确认；两次触发均 1 条 |
| D5 | 部分 | Web 用量页显示真实账号窗口、不相加；停采账号保留原值并标“历史采样”；线上无 null 值，“未知不为 0”仅软件测试覆盖 |
| D6 | 通过 | dnd 下新事项路由只到收件箱、无外部投递；Web 主动打开可见，Tab5 由 owner 目视确认；切回 home 未补发 |
| D7 | 部分 | iPhone Air 已安装 AI_Monitor Apple 签名制品，经 HTTPS 设备入口配对为独立设备（无回发 scope）并显式 grant，owner 确认事项/来源/用量三页正常；撤销后 App 显示“授权已失效，请重新配对”、用量清空，重新配对为新身份并恢复 grant。Apple Watch Series 10 未完成（未被 Xcode 发现，owner 改期） |
| D8 | 通过 | context away 下经 ntfy.sh 发 100 条：网关接受 100、订阅端到达 100/100、重复 0、P50 486 ms / P95 597 ms / max 1229 ms；owner 手机显示 100 条、无重复；手机点“确认收到”经 HTTPS 入口回调 13 条均 acknowledged。另发现第三方向该公开主题发布消息，已轮换为随机主题；轮换后 1 条测试通知由手机“确认收到”回调证实到达 |
| D9 | 通过（实现偏离） | 未启用网关 `OCTO_DEVICE_TLS_ENABLED`（会切断 Tab5/Passport 局域网 HTTP），改为 owner HTTPS 入口 → 本机设备入口中继（与设备 TLS 入口同一白名单）；经公网 HTTPS 探针 owner/source/test-inbox/事件写入/配对批准均 404、无凭据设备路由 401、WS 助手/音频/回发消息被拒；iPhone 经该入口撤销后清屏、重新配对后恢复 |
| D10 | 通过 | 撤销后备份 → 隔离副本内轮换得到有效 token → 备份 → `prepare-restore` → 同一 token 401、全部设备撤销、事项数不变 |
| D11 | 未开始 | 七天记录于 2026-09-15 开始，pending |

## 5. 其他形态与来源

- AI_Monitor：Apple 模拟器 PASS；Android 完整（含 Android 12 大字体）PASS；watches（watchOS、Wear）PASS，GT3 按既定暂缓。缺失的候选自有 AVD、Android 12/Wear 镜像在候选目录内重建或下载（依赖下载经本机代理）。
- Harmony：借用 owner 自有 DevEco 模拟器实例，手机与平板 network/UI verdict PASS、原生合同 5/5，结束时卸载测试 App 并停机。
- Aindle `npm run check`、Q10 单测 44/44、微雪 `gate-full.sh`（排除旧构建缓存的副本）通过。
- Codex app-server：在会话隔离的 Codex home 起本机 WebSocket 服务，测试驱动开 thread 并请求一条需审批命令（审批一律拒绝），只读适配器另开连接只做 `thread/read(includeTurns:false)`。前两轮因账号额度用尽（`usageLimitExceeded`）以 systemError 结束；额度重置后第三轮真实映射 idle → running → needs_attention（`waitingOnApproval`）→ running → idle，进入等待时桥接恰 1 条“Codex 任务等待你处理”，持续等待不重复。这是新开的测试 thread，`docs/agent-connection-matrix.json` 关于既有会话连续性的 NOT_VERIFIED 不变。

## 6. 仍待完成

1. Apple Watch Series 10：解决 Xcode 发现（疑本机代理 TUN）后开启开发者模式、安装、独立受限身份，确认不继承手机 grant。
2. Aindle Oasis/Scribe 真实投影、Q10 与圆屏接入 HTTPS 设备入口。
3. 七天日用记录（D11）。
4. Web 日用改由 owner 自有浏览器配对（应用内浏览器面板关闭即丢失本地存储）。
5. 独立只读验收未做。

## 7. 未越界

未改运行中网关的数据库文件（只经 CLI/REST、备份与 `prepare-restore` 副本）；`.env`、备份、`data/`、`artifacts/` 不入库；未改 `$HOME` 全局配置（hook 配置只读）；未对候选执行 `git reset/clean`；未刷写 Tab5/Passport；未写推送密钥；未 resume/fork 用户既有 Codex 会话，未读取 transcript/Cookie/凭据；未撤销 Passport、Tab5；Web 身份两次按 owner 选择替换（其中一次因本地存储丢失）；iPhone 按 D7 要求撤销后重新配对。
