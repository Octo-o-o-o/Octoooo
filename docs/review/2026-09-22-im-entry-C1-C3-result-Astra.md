# 飞书 C1–C3 本地候选实施结果（Astra）

2026-09-22；当前会话直接实施/自检，不是独立 GREEN。用户授权连续完成 C1–C3，未扩展 C4/C5。真实账号/私聊/原生调用额度尚未给定，未连接真实飞书，未调用真实模型；默认关闭渠道，原生写入另有 fail-closed 门禁。

## 交付行为

- C1：锁定官方 SDK，SDK handler 提交 inbox 后 ACK；精确 app/tenant/actor/chat 白名单；私聊配对，owner 同事务显式 grant，summary/weak 逻辑 Device，查询、撤权、重绑；旧普通配对路径不能绕过授权。owner UI 提供启用、配对审批、撤权和健康诊断。
- C2：opt-in 提醒，Activity/source/Agent 状态事务内持久意图，原子转 outbox；必要状态循环、原请求终态与订阅分离；read/dismiss 复用原有用例，送达不等于已读。原生状态事件仅合并唤醒精确查询，保留分页补偿。
- C3：项目控制权独立授予，目录、目标快照、稳定业务 UUID、原消息锚点、队列/结果分页、promote/cancel 和确认合同；只支持有当前真实证据及有效策略的新会话派发。既有会话 append/adopt/resume/steer 无可靠当前策略证据，实际拒绝，不为了按钮可用而放宽。
- 恢复：confirmed/rejected/unknown 独立于 Agent 状态；SDK 返回丢失或落库失败冻结；停用先停入站再等待有界在途，owner 可核对后放弃未知投递/丢弃待处理消息，不能重做 Agent；提醒意图溢出自动关闭、显式承认缺口并重置订阅。
- 运维：配置错误不阻止普通网关启动；secret 不进聊天/诊断；SDK 依赖锁定，资源/保留/频率有界；迁移、停用、回滚限制与真实收尾见[合同与运行手册](../profiles/feishu-private-channel.md)。

没有取消 device_id + identity 正文隔离，没有第二套 Agent 队列，没有手机 NativePush 内容投递，没有工具审批、附件、群聊或第二 IM/Agent。

## 候选与证据

基线 HEAD `251f7134dd29623b29090979e996958b108d069f`，main 上未提交候选；C0、原有 AgentInput、Linux/Harmony 等改动保留。工作期间检测到其他任务继续修改 Linux 文件，未覆盖或回滚它们。没有 commit/push/merge、部署、现网重启或全局配置修改。

最终与起始 38 个 dirty 文件逐项比较：没有文件丢失，28 个内容 hash 未变；6 个在本任务中必要增量修改，另 4 个 Linux/相关方案文件由并行任务更新，未改写它们。

起始 dirty 快照在 `artifacts/im-entry-c1-c3-20260922/before.diff` 与 `before-sha256.json`；这些是本地 ignored 证据，不当作已提交制品。实现目录 `src/channels/feishu/`、中立合同 `src/agent-control/contract.ts`，与既有 config/Gateway/AgentInput/owner Web 接入。新增 SDK 固定 1.74.0；首次安装因 pnpm 的未批准 protobufjs 提示脚本退出 1，检查后显式禁用该非构建脚本，frozen-lockfile 安装退出 0。

定向最终日志 `focused-final.log`：7 files / 74 tests 通过，退出 0（最终门禁前又补充了动作恢复和资源边界，完整门禁覆盖最终候选）。UI 定向 `browser-fourth.log`：1 项通过、26 项因筛选未运行；不能报 27 项全过。截图 `test-results/feishu/chromium-owner.png` 已人工查看；手机宽度截图由最终 gate 生成。

最终完整 required gate：`python3 scripts/r6-isolated.py pnpm gate`，退出码 **0**，102.301 秒。`gate-confirmed.log` / `gate-confirmed.summary.json` 保存终态与日志摘要：

| 检查 | 最终结果 |
|---|---|
| lint / typecheck | 退出 0 |
| Vitest 默认集合 | 72 files / 1339 tests，全部通过 |
| Chromium 浏览器集合 | 2 files / 48 tests，全部通过 |
| e2e | status=passed，离线恢复与统一 read/dismiss 收敛通过 |
| build | 退出 0 |

两组测试存在重叠，不相加当作唯一用例数；Firefox/WebKit 本轮未选，不是通过。最终移动宽度截图 `test-results/feishu/chromium-owner-mobile.png` 已查看，390px 布局及无横向溢出断言通过，**不是手机飞书真机证据**。最终日志 SHA256：`66c9291ff3f1f4b66d92eb06e7dd6f5a182cee7c4e62a8b1ce6ff2efb0c21c4e`。

此前 `gate-final.log` 也退出 0（1337 + Chromium 48），随后实际本机检查发现 lsof 参数组合问题及 fresh-create/notLoaded 的隐式 resume 边界，修复并增加两个回归后才重跑上述最终门禁；旧日志不冒充最终候选。

## 发现与修复

- 首轮健康统计 SQL 的歧义列名、axios 类型适配和 lint 问题均修复；失败日志保留，不隐藏失败历史。
- 原生派发在 create 等 await 之后重新验证渠道与真实放行证据，避免关闭后继续 turn/start。
- 核心 submit 与飞书命令锚点同事务，事务外才唤醒执行；inbox 完成失败重试同一 UUID，不再执行一次。动作 revision 在调用前冻结，避免重试读到变化后的 revision。
- 真实锁定 SDK 的私聊入站展平、200/500 ACK 和出站请求序列化已用合成数据验证；发送 API 不自动重试 429/权限拒绝/未知响应。未声称平台 exactly-once。
- Browser 验证暴露旧协议 `pairings` 投影丢失新 binding 字段；owner 飞书合同改用独立 `pending_pairings` 字段，批准表单及恢复流程通过。
- 实际 loopback 监听检查发现 `lsof -t` 与 `-F` 互斥，修正后以真实临时本机 TCP listener/PID 验证匹配与关闭后失效；此测试不启动原生 Agent。fresh create 意外返回 notLoaded 时也明确拒绝自动 resume。
- 现有会话 read 不提供有效策略；create/resume 顶层策略已归一化，但 externalTools 保持 unverified。放行文件是 owner 真实证据审阅声明，不是程序证明 MCP 安全；本机未创建真实放行文件。

## 仍未验收

1. 真实平台 app/tenant/actor/chat 安装权限、消息重投、429/凭据失效、私聊显示和真实发送回执窗口。
2. 专用原生实例的实际工具/MCP/网络边界、外部 writer 排除与一次明确额度内的真实精确任务。
3. 手机飞书上的查询→订阅→结果→撤权→重启/unknown 恢复完整旅程。

缺少这些外部条件，因此结论是 **C1–C3 本地受限候选已交付，真实首版尚未验收/发布**。append/steer 等无法证明兼容的旧会话能力明确关闭。收尾只需提供手册列出的真实应用、测试受众与调用范围，再执行真实验收；不需要重做已完成的本地实现。
