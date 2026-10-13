# 助手用量查询方案（2026-09-16）

> 状态：本会话定稿并实施。叠加在已落地的 [Siri / 快捷指令](2026-09-16-siri-shortcuts-plan.md) 与 [语音助手契约](../contracts/voice-assistant.md) 上，不另开入口。

## 0. 结论

Siri 已能问任务和事项，但手机首页第一屏是**用量**，助手意图表里没有它。对「用量怎么样」会落到 `unknown`。本轮只补只读用量查询，沿用现有设备身份、`quota:view`、用量 key 授权和 `speech` 口径；不重置额度、不新开 HTTP 路径。

## 1. 还缺什么（本轮取舍）

| 缺口 | 本轮 | 理由 |
|---|---|---|
| 问用量 / 额度 / 某家 provider | 做 | 与用量页同一事实，Siri 高频 |
| 列出后说「第 N 条」看窗口详情 | 做 | 复用 `item.detail`，kind=`usage` |
| 帮助语提到用量 | 做 | 否则学会问了也引导不到 |
| Briefing / App Shortcut「查看用量」 | 做 | 不依赖自由文本识别 |
| HTTP 入口只认 `activity:view` | 做 | 有 `quota:view` 才能进用量轮；确认仍要 `activity:view` |
| 用量写入、重置、购买 | 不做 | 助手只读 |
| 「隧道」第 4 个别名、S8 空模板、S10 控件 | 不做 | 系统别名上限 3；S8 已有「问 Anyvia」；S10 仍可选 |
| 本轮重装 / 重启网关 | 已做 | owner 授权后已按原地址重启，并装 1.0.3 到 iPhone Air |

## 2. 意图与口径

新增 `usage.overview`。确定性规则优先匹配「用量 / 额度 / 配额 / 已用比例 / 订阅窗口 / 用了多少 / 还剩多少」；话语里的 Codex / Claude / Cursor / OpenAI / Devin / Grok / Grok Build 只过滤标题，不放宽授权。LLM 分类器增加同一意图，失败回落规则。

回复三种情况，不能互相替代：

| 情况 | 回复 |
|---|---|
| 无 `quota:view` | 说明没有用量查看权限，不泄露任何窗口 |
| 有权限但授权范围内 0 条 | 「授权范围内暂无用量采样」——空 grant 与尚无观测说同一句，不暗示别处有数据 |
| 有可见事实 | 列出 provider、窗口、已用比例；`value=null` 说「未知」；`stale` 标明旧采样；弱认证/穿戴账号说「受限账号」不念 hash |

`speech` ≤ 300 字节，最多念 3 条，余数「还有 N 项没念」。列表写入 `lastList`（`kind=usage`）。其后「第 N 条」走详情；对用量条目做已读/忽略 → `unsupported_target`。查询不改变采样、不写库。

## 3. 鉴权

- `POST /v1/assistant/turns` 与写回前身份：`activity:view` **或** `quota:view`。
- `POST /v1/assistant/confirmations` 仍只要 `activity:view`（副作用只对事项）。
- 任务/事项意图仍要 `activity:view`；用量意图要 `quota:view`。可见窗口继续走 `UsageFacts.forDevice`（legacy 全量，explicit 按用量 key）。

## 4. 验收

- 规则把「查看用量」「Codex 额度怎么样」判成 `usage.overview`；「查看未读事项」不变。
- 有 `quota:view` 且 grant 含该用量 key：HTTP turns 200，`speech` 含已用比例，不出现明文不该出现的账号。
- 仅 `reply:create`：turns 403 `forbidden`。
- 仅 `quota:view`：用量问得完；问未读事项 `forbidden`，不返回事项标题。
- `item.detail` 能念刚才列出的窗口；对其 mark_read 失败且不改状态。
- 现有 HTTP / 身份 / 意图回归绿。

## 5. 红线

不改 `firmware/`、`web/`、`.env*`、`data/`、Funnel、bundle id、显示名 Anyvia；不 commit / push / 安装 / 重启现网，除非 owner 另授。
