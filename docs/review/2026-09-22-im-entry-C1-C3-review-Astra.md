# 飞书 C1–C3 复核与修复（Astra）

2026-09-22。结论：发现并修复四项实际问题；修复后完整 required gate 通过。C1/C2 与 C3 新会话子集仍为本地候选，真实首版未验收。完整 C3 的既有会话续问、adopt/resume、steer 仍关闭，不能把安全拒绝等同于功能完成。

本轮由当前宿主直接核查源码、修复与自检；不是正式双角色独立 GREEN。未 commit、push、部署、重启现网、发送真实飞书消息或调用真实模型。没有扩展 C4/C5。

## 核查范围与事实

- 完整阅读本轮实施结果、飞书运行手册、`src/channels/feishu/` 全部五个模块、中立控制合同；对照 Gateway/config/AgentInput/Codex transport 与 owner Web 接入差异、新增飞书测试及相关回归。
- 检查锁定 SDK 1.74.0 的 EventDispatcher、WebSocket ACK、发送与启动/关闭实现；确认 handler 异常进入 500 ACK，业务落库成功才返回。SDK `start` 启动连接过程，返回不等于平台已连接；诊断中的实际 connection 状态才是连接证据。
- 复核显式 QueryGrant、独立 control grant、私有 request 身份隔离、generation、原锚点、核心 submit 同事务及重启 unknown 不重放。没有发现需另建队列或引入新服务的依据。
- 历史完整门禁记录确实存在：1339 默认测试、48 Chromium，runner exit 0；日志 SHA256 与原报告一致：`66c9291ff3f1f4b66d92eb06e7dd6f5a182cee7c4e62a8b1ce6ff2efb0c21c4e`。该记录属于修复前候选。
- 基线 HEAD：`251f7134dd29623b29090979e996958b108d069f`。工作区同时含 C0、IM、Linux/Harmony 等未提交修改，本轮未覆盖或清理无关改动。

## 确认的问题与对应修复

| 问题 | 影响与处理 | 验证 |
|---|---|---|
| P1：出站仅复核查询权限指纹 | 已生成的项目结果/目录在 control grant 被撤销或到期后仍可发出。AgentInput 提供有效控制授权快照摘要，IM 指纹加入此摘要，发送前重新计算；变化则抑制并清正文。核心 AgentInput 的原身份语义保持不变。 | 撤销、到期两个负例修复前均失败，修复后通过。 |
| P1：回复容量满时 worker 无法排空 | consume/notifications 在 2000 条未决回复上限处抛错，原流程提前结束，既有 pending 永远不发送。出队放入 finally，生产失败时仍尝试投递已有一条；未完成 inbox 留待有界退避后恢复。 | 真实临时 SQLite 填满 2000 pending，修复前不出队；修复后释放容量并完成原 inbox。 |
| P2：畸形平台响应被标记 rejected | 缺失有效业务码不证明未送达。只有有效整数且非零业务码归明确拒绝，其余归 unknown，保持不自动重发。 | 锁定 SDK 的 HTTP adapter 返回缺码响应，修复前错误分类，修复后 unknown。 |
| P1：一次真实验证缺少次数约束 | 原文件只限制最长一小时，期间可创建多个新会话。新增 `feishu_control_trials`：规范化凭据内容摘要只准一个业务 UUID；额度预占与 submit/命令锚点同事务，同 UUID 恢复幂等，失败/重启/unknown 不返还。 | 第二条真实 SDK→本机 WS fixture 的 `/new` 被拒绝且无第二个 Agent 请求；事务回滚、重新构造 store、相同请求恢复及旧额度不可复用均通过。 |

前三项先运行新增负例：4 failed / 17 passed，exit 1，日志保留。之后定向 7 files / 79 tests 通过；再补一项额度事务/恢复测试，由最终完整门禁覆盖。

帮助文本也标明 `/use`、普通续问、steer 当前关闭，并补充 `/result` 用法。没有借帮助文本修改开启能力。

## 最终验证与证据

命令：`python3 scripts/r6-isolated.py pnpm gate`。

- runner exit **0**，101.344 秒；lint、typecheck、e2e、build 均通过。
- 默认 Vitest：72 files / **1343 tests** 全部通过。
- Chromium：2 files / **48 tests** 全部通过。两组计数不合并为唯一用例数；Firefox/WebKit 未运行。
- `git diff --check` 退出 0；受审源码/测试/依赖的门禁前后 SHA256 一致。
- 查看最终生成的 390px owner UI 截图，配置、停用状态、绑定与投递诊断可见；这是浏览器 fixture，不能替代手机飞书实测。

本地 ignored 证据目录：`artifacts/im-entry-c1-c3-review-20260922/`，包含 `regression-red.log`、`focused.log`、`candidate.json`、`gate.log`、`gate-summary.json`。最终 gate 日志 SHA256：`bf981a5d515e3b24151e95a55836b7424a96186872db8882b313586090be882d`。`candidate.json` 列明受审文件摘要，不代表无关 Linux/Harmony 候选已验收。

## 升级、边界与剩余工作

1. 新指纹保守失效旧 pending 与旧命令的自动终态投递。升级前停用并核对积压，升级后在当前授权下主动 `/result` 查询；不删除或重放核心请求与 unknown。新增额度表由现有初始化事务创建。
2. 一次性额度限制新会话请求数量，不是 token/金额上限。真实原生实例、模型、调用额度和操作范围仍须用户明确指定；owner 不能自动刷新凭据绕过额度。
3. 只读文件系统、approval=never、network disabled 的原生回执不证明 MCP/外部工具关闭，也不证明没有外部 writer。真实放行仍需专用实例、配置/工具清单、PID/出生时间/监听绑定及真实证据。未创建真实放行文件。
4. 完整 C3 尚有产品缺口：既有会话续问、resume/adopt/steer 的当前有效策略不可可靠核验，因此保持关闭。若要交付完整 C3，需单独完成该最小策略证据链及对应真实验收；不能仅将 feature gate 改为 true。
5. C1/C2 与新会话子集仍需真实 app/tenant/actor/chat、精确数据范围和发送授权、受控本机凭据、模型额度及手机实测。真实平台无法安全制造的故障继续注明 fixture 已测 / 平台未观察，不制造全部通过。
6. C4/C5（附件、审批/问题回程、第二 Agent/IM 等）仍是条件性扩展，不用它们延误首版，也不算本次完成。

建议继续刚才的实施会话，沿用 GPT-6 Astra / High / 普通速度。该会话应先读取本次增量，避免覆盖修复；不需要重新开工。若原会话不可用，新会话可直接采用同一份自包含[收尾 prompt](2026-09-22-im-entry-C1-C3-CLOSURE-PROMPT-Astra.md)。
