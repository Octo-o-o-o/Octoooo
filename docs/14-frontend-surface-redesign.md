# 14 · Web Surface 重设计与多端适配（2026-09-01）

> 地位：本轮前端重设计的 canonical 记录。owner 2026-09-01 裁定：三设计方向不做单选，
> **做成可切换皮肤**；owner 管理面全部进 Web；适配响应式 Web + PWA + Tab5 固件，
> 并新增「仪表盘（Desk 形态）」视图与 Widget 开关；本轮不做 Web Push。
> 安全不变量照旧：回发只进 `test-inbox`、WS 协议 `1.0.0` 语义冻结、仓库可开源卫生标准。

## 1. 信息架构

单页应用（hash 路由，vanilla ES modules，无构建），视图：

| 视图 | 路由 | 可见性 | 内容 |
|---|---|---|---|
| 收件箱 | `#/inbox` | 所有已配对设备 | 未读卡片（标已读/关闭/回发）、独立回发 composer、context 指示（owner） |
| 仪表盘 | `#/desk` | 所有 | Desk 形态常亮扫视图，Widget 网格 |
| 历史 | `#/history` | 所有 | 已读/已关闭记录按日分组（`GET /v1/activities?scope=history`） |
| 回发记录 | `#/replies` | owner | `GET /v1/test-inbox` |
| 设备 | `#/devices` | owner | 设备 list/revoke/rotate + 待批准配对（`GET /v1/pairings`） |
| 设置 | `#/settings` | 所有 | 皮肤/e-ink/Widget 开关、诊断、owner 解锁、重置身份 |
| 配对向导 | `#/pairing` | 未配对强制进入 | 设备命名、大配对码+倒计时、批准命令复制、owner 待批准列表 |

详情浮层：点卡片标题打开，展示全文、deliveries、correlation_id 复制、owner 的
「为什么推给我」（`GET /v1/activities/:id/why`）。

## 2. 皮肤系统（三皮肤 + e-ink 叠加层）

`html[data-skin]` 切换三套纯 CSS 变量皮肤，设置页即时生效，localStorage 持久化：

- **console 控制台**（默认）：深色工具感，等宽元数据，状态徽标；
- **paper 纸墨**：暖纸底 + 衬线排版 + 朱砂点缀，浅色；
- **phosphor 磷光终端**：等宽磷光绿 + 扫描线 + 辉光，硬件/摆件气质。

`html[data-eink]` 是正交叠加层：任何皮肤下强制纯黑白、撤光效/动画/阴影、
提升对比——为 Kindle/墨水屏 Android/老 iPad 摆件等低功耗设备设计。
真 Kindle 实验浏览器（无 ES modules）不在承诺范围，记入 docs/05 backlog。
三方向的原始视觉稿保留在 [web/design-demos/](../web/design-demos/)（direction-a/b/c 与
terminals-mock），仅作设计参考：不在网关静态白名单内、不进产品页面、不受 §7 的无 `innerHTML`
约束覆盖。

## 3. 形态矩阵（owner 点名的适配重点）

| 形态 | 断点/条件 | 布局策略 |
|---|---|---|
| Pocket 小屏 | ≤480px | 单列、底部拇指导航（4 项）、≥44px 触控目标、safe-area |
| 手持 | ≤820px | 单列、底部导航 |
| 平板 | ≤1280px | 侧边导航单列内容 |
| 桌面 | >1280px | 侧边导航 + 最大 1240px 内容宽 |
| 大屏/电视 | ≥1920px | clamp 流体排版自然放大（未单独验证，列为预演） |
| e-ink/低功耗 | `data-eink` 开关 | 黑白高对比、无动画、分钟级时钟 |
| 横竖屏/折叠 | 随断点回退 | 窄栏即 Pocket 布局 |

环境查询（2026-09-02 对账收窄）：已实现 `prefers-reduced-motion` 与安全区
`env(safe-area-inset-*)`；`prefers-color-scheme` 与 `pointer: coarse` **未实现**——皮肤由用户
在设置页选择，触摸目标按断点固定 ≥44px。

## 4. 仪表盘（Desk 形态）与 Widget 架构

Dashboard 不是手机/桌面主界面，而是 **Desk 形态本体**（常亮屏扫视：餐桌 Pad、
Kindle 底座、老 iPad 摆件），与 docs/11 的 Terminal profile 思想对齐。

Widget 注册表（app.js 内 `WIDGETS`），设置页可逐个开关（localStorage），
CSS grid auto-fit 自动布局，时钟在宽屏跨两列。v1 五个组件**全部有真实数据源、
不做伪造**：

| Widget | 数据源 |
|---|---|
| 时钟 / 日期 | 本地时间（e-ink 下分钟级） |
| 未读摘要 | WS 状态（计数 + 最新 3 条） |
| 网关状态 | `/health` + 连接态 + 设备 ID（owner 解锁后含 context） |
| 今日动态 | history API 统计今日收到/已读/关闭 |

参考图中的天气/日历/TODO/Agent 状态/服务状态/用量/电量**不做**：无数据源或属于
docs/11 明确后置的能力（Agent 状态与用量待 T1 投影；未知不填 0）。Widget 架构为
它们预留注册位置，接数据源后即为一等组件；拖拽排序留 backlog。

## 5. 后端扩展（M1，协议 1.0.0 兼容式新增）

- `GET /v1/activities?scope=history`（设备 `activity:view`，按路由 target 过滤）；
- `POST /v1/activities/:id/dismiss` + WS `activity.dismiss {activity_id}`
  （设备 `activity:read`，广播复用 `activity.updated`，事件类型 `activity.dismissed`）;
- `GET /v1/pairings`（owner token，未过期且未批准）；
- 静态白名单增加：`/manifest.webmanifest`、`/sw.js`、`/offline.html`、
  `/favicon.svg`、`/icons/*`（SVG + PNG 192/512/maskable）。

WS 协议版本不变；context 仍只走 HTTP（前端在视图进入/回前台时轮询刷新）。

## 6. PWA 安装壳（不做 Web Push）

- `manifest.webmanifest`：standalone、SVG+PNG 图标、maskable、收件箱/仪表盘快捷方式；
- `sw.js`：仅缓存应用壳（Cache API 显式存储，`no-store` 响应亦可缓存）；
  `/v1/*` 与 `/health` 永不缓存、永远网络优先；离线导航回退 `offline.html`；
- iOS meta（apple-mobile-web-app-capable 等）；前台 Web 仍不承诺后台 push，
  离屏通知继续由 ntfy/Mac 通知通道承担。

## 7. 安全与卫生约束（本轮保持）

- 无 `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`
  （tests/web-device-id.test.ts 静态断言）；CSP 未放松；
- owner token 只存 sessionStorage，不写日志；页面永不渲染任何 token；
- 回发路径不变：只进 `test-inbox`，`side_effect_allowed=false`；
- 三引擎浏览器测试 + 移动/平板形态测试 + 网关单测/e2e 全绿（`pnpm gate`、
  `pnpm test:browser:all`）；2026-09-02 复核的真实门禁输出见
  [review/2026-09-02-docs-vs-implementation-readback.fable.md](review/2026-09-02-docs-vs-implementation-readback.fable.md)。

## 8. Tab5 固件（并列交付，实机仍 ⚠️）

列表式 UI + 横屏旋转修正 + 触摸关闭 + 第二条预置回复，见
[firmware/tab5/README.md](../firmware/tab5/README.md) 与
[docs/review/tab5-evidence.md](review/tab5-evidence.md) 的 2026-09-01 段。
