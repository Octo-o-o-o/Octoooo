# W1 准备清单（W0 交付，未授权实施）

地位：可审阅材料。**不授权**真实来源、真机、配对、上架或审批。软件原型 GREEN 不自动进入 W1。
检索日期：2026-09-05（官方页以检索当日快照为准；未做真机或原会话实测）。

## 1. 首个 Aindle 来源候选

**推荐：一台常开来源主机上的一份 Claude 本地订阅限额 + 同一主机的 wait/needs_input 任务状态。**

理由（来自固化参考，不是新采集）：

- Aindle agent 已能在本机采集 Claude 限额窗口；wait-scan 把 `AskUserQuestion` 标为待输入，**不是权限批准**。
- 只选一个来源、一个账号、一台主机，避免跨账号加总。
- Codex 作为备选第二来源：官方有多 bucket / 实际窗口长度，但当前 Aindle collector 会把分钟数映射成 5h/7d，且 Pro 计划会改名窗口。W1 若选 Codex，必须按安装版本核对外文档，禁止沿用该强换。

明确不选为 W1 首发：Sub2API 多账号、跨主机合并、计费对账。

## 2. 原字段方向 / 时间证据缺口

`aindle.snapshot.v2`（参考 `packages/core/src/schema.ts`）现有：

| 需要 | v2 是否具备 | W0 做法 | W1 拟议 |
| --- | --- | --- | --- |
| 限额方向（已用 / 剩余） | 无；只有 `pct` | 仅当合成证据给出 `direction` 才显示 | Hub 投影出口增加显式方向；不得猜测 |
| 实际窗口长度 | 无可靠字段；`key` 可能已被 collector 改写 | 用 `windowDurationMs` 派生单位，禁止 90m→5h/7d | 传递上游实际秒/分钟，保留原始 key |
| 源采样时间 | 无；`generatedAt` 是快照生成，`host.seenAt` 是主机可见 | 二者不得当 fresh；无合成证据则未知 | 采集侧记录源响应时间，与 generatedAt 分列 |
| 最后有效值 + confidence | 部分：`confidence` + 窗口；quota-last 失败时标 stale | 保留 lastValidPct/At；错误输入不得称 live | 沿用，禁止用抓取成功覆盖源年龄 |
| wait 语义 | `wait` + `needs_input` + direct/derived | 展示为待输入，标注不是批准 | 不得映射为 permission approval |

W0 的 fresh 演示使用 `synthetic: true, notInSnapshotV2: true` 的旁路证据。**这不是当前 Hub 字段。** 演示成功不能掩盖此缺口。

## 3. 拟归属的跨仓文件与只读鉴权边界

优先由 **Aindle Hub 增加受限只读投影出口**，Watch Lite 只消费投影。不另建第三个后端，不把现有 Octoooo Gateway 无 token Hub 直接挂上手表。

| 仓 | 拟文件 / 面 | W1 才做 | W0 已做 |
| --- | --- | --- | --- |
| Aindle Hub | 新路径如 `/api/watch-lite.json`（名称待合同冻结）：只输出投影 schema，不转发整份 Snapshot | 鉴权、TLS、字段 | 无 |
| Aindle agent | 可选：在 ingest 增加 sampledAt / direction / 实际窗口；**不**把 Claude OAuth 刷新链搬到手表 | 源证据 | 无；明确不复制 `claude.ts` collector |
| Octoooo | 消费投影的 watch 客户端；不把限额写入 Activity/Event 日志 | 配对设备记录 | 本实验目录纯演示 |
| 禁止 | 把 Hub 现有读写共用 token（`server.ts` `checkAuth`：token 空则全放行）发给手表 | — | — |

鉴权边界：

- 手表只持有 **独立只读凭证**（可撤销、短寿命、scope 仅投影读取）。
- 不得复用 Hub ingest token、Octoooo owner token、ntfy token、上游 OAuth。
- 配对：来源主机侧一次性批准；撤销：主机使该凭证失效并停用本次 helper。
- 配置步骤（拟，未实施）：① 来源主机已有 Aindle agent+Hub；② 生成只读设备；③ 手表输入配对码或扫描（手机可辅助）；④ 用 HTTPS 拉投影；⑤ 撤销即卸凭证。

## 4. 网络：Apple HTTPS 为主，手机只辅助

| 路径 | W1 建议 | 限制 |
| --- | --- | --- |
| 手表 App → 已认证 HTTPS 投影端 | **默认应用层路径** | 源主机须可达；Wi‑Fi / 蜂窝 / 电量 / 后台刷新均有限 |
| 系统借用配对 iPhone 代理 | 系统行为，**不是**本项目开发的手机常驻转发服务 | 不等于 WatchConnectivity 可靠同步 |
| 手机 companion + WatchConnectivity | 仅配置 / 机会同步 | 手机挂起则旧；W1 不强制做完整 iOS App |
| 托管云中继 | 后置 | 长期成本、隔离、滥用；不混进 W1 |

私网 vs 跨网：

- 首轮只承诺已验证的**私网 / 同源 LAN 或用户自备的点对点隧道**。
- localhost、NAT、家用电脑休眠不会因为 eSIM 或 WatchConnectivity 变成公网服务。
- 不能假设手表继承手机 VPN。离开已验证网络时展示上次有效值并标离线/过期。
- 若产品定位外出使用，须另验一种用户能完成的跨网方案并明确谁付费；否则只能如实宣传局域网。

官方（检索 2026-09-05，未实测）：

- [Keeping your watchOS app’s content up to date](https://developer.apple.com/documentation/watchos-apps/keeping-your-watchos-app-s-content-up-to-date)
- [Keeping a widget up to date](https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date)（2026-09-03 文档页）
- [Creating accessory widgets and watch complications](https://developer.apple.com/documentation/widgetkit/creating-accessory-widgets-and-watch-complications)
- [Migrating ClockKit complications to WidgetKit](https://developer.apple.com/documentation/widgetkit/converting-a-clockkit-app)

系统刷新有预算，不能承诺抬腕即最新。W0/W1 都不做每秒轮询、永久 WebSocket、或借音频/运动后台保活。

## 5. 设备 / 手机 OS / 地区 / 安装渠道 / 网络矩阵

| 维 | 当前状态 | 备注 |
| --- | --- | --- |
| Watch | Apple Watch S9 41mm 为第一候选 | **真机未测**。本会话仅 watchOS Simulator 26.5（UDID `D4F30E3B-76D5-4B3E-B285-E1778FEEF305`）软件构建 |
| Watch OS | 目标 runtime 26.5；deployment 10.0 | 模拟器 ≠ 真机电量/蓝牙/蜂窝 |
| 配对 iPhone 型号 / iOS | **未记录** | W1 执行时补 |
| 是否蜂窝表 | **未记录** | W1 执行时补 |
| 地区 / Apple ID | **未记录** | 影响商店与推送，W3 才需要 |
| 安装渠道 | W0：Xcode / simctl 侧载 Demo | W1：开发者侧载或 TestFlight；不是商店 |
| 网络 | W0：无网络层 | W1：先私网 HTTPS |
| 华为手表 | **型号未知，保持待定** | 不按品牌一概而论；官方对 WATCH 与 GT/FIT 安装渠道分别说明 |
| Wear OS 其他家 | 不在 W1 首发 | 逐型号立证 |

华为官方（检索 2026-09-05，未用具体型号核验）：

- [华为智能手表应用分类](https://consumer.huawei.com/cn/support/content/zh-cn15876333/)
- [GT 系列应用支持](https://consumer.huawei.com/cn/support/content/zh-cn15878302/)
- [Wear Engine iOS 通信](https://developer.huawei.com/consumer/en/doc/connectivity-guides/phone-send-message-ios-0000001875158886)（文档写明不能由表端 ping 拉起手机 App；消息大小有限）

未指定华为型号前，不阻断 Apple 隔离原型，也不写“华为+iPhone 一律不能装”。

## 6. 官方原请求控制候选（W2 才验证，W1 只记录）

| 候选 | 官方声明（检索 2026-09-05） | 未验证 |
| --- | --- | --- |
| Claude Code channels permission relay | [Channels reference](https://code.claude.com/docs/en/channels-reference)（2026-08-27）：可转发 tool approval，关联 request ID；research preview；需 session opt-in / 组织控制；项目信任对话框不转发 | **原会话连续性未验证**。不能证明任意已开 Claude 会话可被手表接管 |
| Claude Hooks / PermissionRequest | [Hooks](https://code.claude.com/docs/en/hooks) | 有界等待是否服务目标会话：未测 |
| `Notification permission_prompt` | 通知能力 | **不是**审批 RPC |
| Codex app-server `requestApproval` | [app-server](https://learn.chatgpt.com/docs/app-server#approvals) | 另起 app-server ≠ 接管 Desktop/CLI 原 thread/turn/item。**连续性未验证** |

Aindle 日志里的问答等待只支持“观察到需输入”。缺少权威生命周期时：不合成审批、不模拟键盘 yes、不改日志、不打开 bypass-permissions。

**R5 保持：** 通知 ack / read / draft **不冒充批准或拒绝**。弱 Watch 回调只能形成 draft。原生 App 与一次本地解锁也不自动得到 strong 身份。所有真实操作继续后置到 W2 合同。

## 7. App 与表盘发行区别

- **产品是 watchOS App**；**表盘 complication 是入口**。
- Apple：WidgetKit complication + 可分享配置了该 complication 的系统表盘。分享表盘的 userInfo / 预览图不放账号、token、任务、主机路径。
- 官方：[Watch faces HIG](https://developer.apple.com/design/human-interface-guidelines/watch-faces)、[Sharing an Apple Watch face](https://developer.apple.com/documentation/clockkit/sharing-an-apple-watch-face)、[WidgetKit 迁移](https://developer.apple.com/documentation/widgetkit/converting-a-clockkit-app)。
- 华为：手表应用发行 ≠ 主题/表盘发行。无证据表明目标型号第三方表盘可读取任意业务数据或执行审批。
- 商店审核：[App Review](https://developer.apple.com/app-store/review/)、[Guidelines](https://developer.apple.com/app-store/review/guidelines/)。内置 Demo 不能假设替代审核账号。W0/W1 不上架。

## 8. 来源主机依赖与持续成本

| 项 | 说明 |
| --- | --- |
| 主机 | 来源机需运行 Aindle agent；Hub 需可达。主机休眠 → 手表只显示上次有效值 |
| 用户成本 | 一次配对、源账号重认证、网络、电量。限额查询本身无新增 LLM 费用 |
| 维护者 | 上游窗口字段变化、误报、凭证轮换 |
| 不做 | 计费墙、多租户云、两套完整手机 App、预承诺免费云 |

## 9. 最小试用模板与退出（W1 才执行）

试用记录（脱敏）：首次看到真实数据的耗时/卡点、是否减少看手机、是否理解已用/剩余/过期/待输入、漏提醒或重复提醒、每日维护、是否自愿继续。样本建议 3–5 人，不是统计证明。

退出：

1. 撤销 Lite 只读设备凭证  
2. 手表删除 App / 表盘 complication  
3. 停用本次 helper  
4. **不**注销原 AI 账号、**不**改原会话、**不**删原历史  

安装不得变成工作流锁定。

## 10. W1 最少上手步骤（拟，未跑）

1. 来源主机安装并运行已有 Aindle agent（用户已有则跳过采集安装）。  
2. Hub 打开只读投影出口 + TLS。  
3. 生成只读配对码；手机可选辅助输入，手表保存只读凭证。  
4. 手表打开 App，私网 HTTPS 拉一份投影。  
5. 断网 / 主机休眠：确认显示历史值而非 0 或假新鲜。  
6. 撤销凭证后手表只能看 Demo 或未知。  

精确 ID 与私网地址留私有层，本文只列脱敏步骤。
