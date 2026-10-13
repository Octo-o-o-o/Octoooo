# soc-agent 借鉴评估（Octoooo）

> 对方 repo:`https://github.com/llm-net/soc-agent`（本机参考 checkout 路径已省略）
> 对方版本:git `3d0c3237900b57a1764839df4bc58185a6bf6770`（tag `2609052022-4a8e`）
> 对方 license:**MIT**
> 本产品基线:Octoooo `96d2605da609d660dc0d2b5539fb0c8c3f61614a`
> 既有评估:同日初稿把 OTA 状态机标成「以后借」。本文收回。本文不是 `docs/05` 决策，不激活 docs/11 / docs/22 / Q9。

## TL;DR

**没有值得借鉴的点。** 两边都叫 gateway / firmware，不是同一物。Octoooo 是注意力平面（配对 + WS + Activity）；soc-agent 是板上模型代理。docs/11 已禁止另造网关、代存订阅凭据。

初稿把 Linux 应用 A/B 升级记成 Tab5 的未来设计输入，这是硬找。Tab5 未到货，P4 没有 ota 槽；真做 MCU OTA 时，正确来源是 ESP-IDF 的 `otadata` / 回滚启动，不是 soc-agent 的 systemd UDS 引擎。

第一刀：**不借，不施工，不改 docs/05。**

裁决计数:**A×0 / B×0 / C×10**。

## 对方是什么

ARM Linux 单二进制模型网关：兼容 API、按 Key 选路、从设备下发 CLI、`/ui/` 管固件和密钥。无设备登记。

## 借鉴目标（复审后）

只问设备接入、固件、Agent 终端、暴露方式里，有没有 **现在缺、且只有对方机制能补** 的东西。结论：没有。配对、loopback 门、弱认证回程，本仓已经有自己的模型。

## 能力登记表

| # | 描述 | 对方位置 | 本产品现状 | 裁决 | 理由 |
|---|---|---|---|---|---|
| 1 | 应用 OTA：UDS 特权分离、重算 SHA、健康回退 | `firmware/internal/updated/updated.go:1-16` | P4 只有 factory（`firmware/tab5/partitions.csv:1-4`）。更新是 USB `idf.py flash`。C6 的 ota 槽是 ESP-Hosted 默认表，本仓无更新代码 | **C** | 没有这个产品面。MCU 回滚应看 ESP-IDF，不看 Linux 网关升级器 |
| 2 | 升级崩溃按健康裁决 | `firmware/internal/updated/updated.go:494-542` | 无更新状态机 | **C** | 与 1 同包，同属假想未来面 |
| 3 | 高风险写 LANOnly | `firmware/internal/admin/server.go:242,359-362` | 默认 loopback；远程要 `OCTO_ALLOW_REMOTE`。弱认证只进 `test-inbox` | **C** | 已有更贴合的门。为尚未存在的「Web 升级页」预借标签是硬找 |
| 4 | OpenAI 兼容网关 | README:1-9；`firmware/internal/gateway/` | 薄 WS 控制面，无 `/v1/chat` | **C** | 红线 |
| 5 | API Key 当设备接入 | `firmware/internal/admin/keys.go` | 六位码 + token 只存 SHA-256（`src/security.ts:55-57`；`src/gateway.ts:799-871`） | **C** | 已有更好的配对模型 |
| 6 | Cloudflare Tunnel | `firmware/internal/gateway/tunnel.go` | 复用已有 Tailscale（`docs/08-runbook.md:527-537`） | **C** | 不新造隧道产品 |
| 7 | `soc` 引导器 + 封存 Agent 账号 | `firmware/internal/sochelper/`；`admin/agentaccounts.go` | T0 `NOT_VERIFIED`。docs/11：不代存订阅凭据 | **C** | 对方卖点正是本产品拒绝代持的东西 |
| 8 | `/ui/` 设备管理台 | `firmware/web/ui/` | Web 是 inbox/desk/pairing，不是 Agent 仪表盘 | **C** | 抄了会把注意力面做成网关控制台 |
| 9 | 官网无登记/无心跳 | README:7-9 | 不运营设备激活 | **C** | 无可执行增量 |
| 10 | 用量微元账本 | `firmware/internal/usage/` | 无模型计费面 | **C** | 越界 |

## 红线

1. 弱认证回发只进 `test-inbox`。
2. 不自建 tool loop，不另造模型网关。
3. 不代存订阅凭据。
4. 回程不得注入带工具的真实会话。
5. 不得凭 mock 报 live-control。

## 第一刀

不借。OTA 备忘也不从本文进入 backlog——需要时直接读 ESP-IDF OTA，不必绕 soc-agent。

## 不借清单

网关、OTA 状态机、helper、账号封存、Tunnel、用量台、用 API Key 替换配对。初稿 3 条 B 全部收回。
