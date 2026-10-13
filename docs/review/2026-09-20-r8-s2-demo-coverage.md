# 2026-09-20 r8 · S2 15 形态 Demo 遍历与 17 图对照记录

> 实现侧记录。截图为合成数据概念 Demo（HTML/CSS/JS，无真实服务），不替代真机/人工视觉验收。

## 遍历方式与产物

- 入口：`web/design-demos/octoooo-surfaces/shoot.mjs`（Playwright Chromium，`file://` 加载，无网络）
- 命令：`node shoot.mjs` → `shots/`（含场景导航 rail，自检格式）；`node shoot.mjs --embed` → `shots-clean/`（`?embed=1` 干净画面，供图稿对照）。`--embed` 为本轮新增参数
- 结果：`shots/` 236 张 + `shots-clean/` 239 张（多出的为 index 与新场景），全部 exit 0
- 每页除 r5 场景外，还含 `r6-state.js` 注入的 8 个交互场景（`r6-pair/overview/detail/reading/usage/offline/empty/revoked`，15 页 × 8 = 120 张）

## 17 图 ↔ 形态 ↔ 截图对照

图稿源：`docs/image2code/20260909-2202-octoooo-first-wave/images/`

| 图稿 | 形态 | Demo 页 | 对照截图（shots-clean/） |
|---|---|---|---|
| 10-desktop | 桌面 Web | desktop.html | desktop-overview / desktop-usage-calm / desktop-usage-recovered |
| 11-iphone | iPhone Air | iphone.html | iphone-today / iphone-usage-calm / iphone-usage-recovered |
| 12-harmony | MatePad Mini | matepad.html | matepad-overview / matepad-usage-calm |
| 13-android | Galaxy S25 | galaxy.html | galaxy-today / galaxy-usage-calm |
| 14-android-pad | Android12 Pad | android-pad.html | android-pad-desk / android-pad-handheld |
| 15-watchos | Apple Watch S9 | watch-s9.html | watch-s9-glance / watch-s9-face |
| 16-wearos | Galaxy Watch8 | watch8.html | watch8-glance / watch8-tile |
| 17-gt3 | GT3 46mm | gt3.html | gt3-overview / gt3-bridge |
| 18-tab5 | M5Stack Tab5 | tab5.html | tab5-desk / tab5-list |
| 19-round | 圆屏 1.75C | round.html | round-glance / round-quota |
| 20-boox | BOOX Go7 | boox.html | boox-overview / boox-reading |
| 21-oasis | Oasis1 锁屏 | oasis.html | oasis-lock / oasis-usage-lock |
| 22-scribe | Scribe2 前台 | scribe.html | scribe-overview / scribe-list |
| 23-ipad | iPad Pro 11 | ipad.html | ipad-inbox / ipad-desk |
| 30-usage-personal | 用量·个人 | iphone/desktop | *-usage-calm/run/attn/stale/recovered |
| 31-usage-companions | 用量·伴生表 | watch-s9/watch8/gt3/round | *-usage / *-face / *-tile |
| 32-usage-eink-q10 | 用量·墨水/Q10 | oasis/boox/scribe/q10 | *-usage(-lock) / q10-usage |

## 核心路径覆盖（r6 交互场景，全部 15 页一致）

配对→总览→详情→显式读态/只读翻页→通知·阅读共存→离线（有/无缓存）→空态→撤销：每页 `r6-pair → r6-overview → r6-detail → r6-reading → r6-usage → r6-offline → r6-empty → r6-revoked` 均有截图。

## 用量状态覆盖

| 状态 | 覆盖页 |
|---|---|
| 平静 calm | iphone, desktop, galaxy, matepad, ipad, android-pad, tab5（其余端以单一 usage/usage-lock 场景表达常驻） |
| 运行 run | iphone, desktop |
| 需关注 attn | iphone, desktop, galaxy, matepad, ipad, android-pad, tab5 |
| 过期 stale | iphone, desktop（stale 语义：保留历史值标旧不归零；boox/oasis/q10 有 stale/quiet-stale 场景） |
| 恢复 recovered | iphone, desktop（本轮新增场景；其余形态暂未单独建恢复场景——记录为偏差项，不虚构覆盖） |
| unknown≠0 | iphone/desktop 用量场景内 Kimi 卡「— 未知，从不显示 0%」 |
| 三类单位分列 | iphone/desktop Codex 卡：已用% + Token 已用 + 支出·余额(USD) 分行，不并入百分比（本轮新增） |

## 负例覆盖归属

- Demo 级（截图可见）：离线/无缓存、空态、撤销、unknown≠0、历史值标旧、配对码、通知最小投影（notify 场景只显示「有一项需要查看」）、显式 read 不清任务数（read 场景文案）
- 测试级（vitest 覆盖，demo 不重复伪造）：同名不同身份、重复账号/不同窗口、0/42/100/132/null 值、16/17/100 分页完整性、迟到包/源消失、phone↔Tab5 read 收敛、owner/device/weak 权限、嵌套秘密脱敏、旧绑定/撤销/重连、同刻冲突 409
- 未在 demo 呈现：跨端真实 read 收敛（需真机/多端会话）、外网切换 3 轮、100 事件到达率/P95——属 S5/实机项，保留未完成

## 偏差与说明

- `shots/` 全部截图含场景 rail 浮层（既有自检格式）；`shots-clean/` 为 embed 模式无浮层版，用于图稿对照
- 用量「恢复」场景本轮仅 iphone/desktop 两页；其他形态如后续需要可按同模式补
- index.html 为设备墙入口，shots-clean 含 `index-.png` 一张
- 图稿是生图概念稿（含合成数据），本对照为「图稿↔实现画面」布局级对照；逐像素/字体级对齐与真机显示属人工验收，未做不冒称
