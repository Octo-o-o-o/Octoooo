# Anyvia C0 复核与后续交付决定（Astra）

日期：2026-09-22。结论：**本次未发现必须追加修复的 C0 阻断问题，保留现有候选；可以继续实施首版 C1–C3。C3 的真实策略和写入验收仍是必须满足的条件，不因 C0 测试通过而解除。**

本次是用户要求的当前宿主源码 review 与定向复验，不是独立 GREEN、生产验收或全仓安全认证。没有为了制造改动追加生产代码；没有 commit、部署、创建新会话、启动真实模型或发送 IM 消息。

## 1. 范围与基线

- HEAD：`251f7134dd29623b29090979e996958b108d069f`，工作树未提交。
- 全文读取 [C0 结果](2026-09-22-im-entry-C0-result-Astra.md)、新增 `tests/agent-input-gateway.test.ts`、`tests/codex-protocol-lifecycle.test.ts`、`tests/helpers/codex-runtime.ts`。
- 核对 `src/gateway.ts`、`src/agent-input.ts`、`src/adapters/codex-read-transport.ts` 的全部相关 diff、上下文、启动入口与调用关系；核对既有控制适配器、授权/队列关键路径、相关新增/既有测试。
- 对照 C0 开工前后描述，区别原有到期检查、既有 CodexControl 反向请求测试与 C0 新增修改，不把全部相对 HEAD 的 diff 都归给 C0。
- 检查本机 gate 日志与 summary、协议 probe JSON、其引用的 7 份参数 schema 与 3 份响应 schema。没有重新运行真实 CLI probe，本轮仅复核其原始记录及 schema 完整性。
- Linux、Harmony、其它方案与既有用户改动未修改。当前工作树仍含多个任务，不建议为后续实施 reset、清理或只从干净 HEAD 丢弃候选。

## 2. Review 裁决

| 项目 | 复核结果 | 理由 |
|---|---|---|
| AgentInput 重复 start | 保留修复 | timer 幂等、stop 清引用、停止后 start 明确拒绝；测试验证真实 interval 数，不将局部风险夸大成线上重复执行 |
| Gateway 停止后重启 | 保留修复 | WebSocketServer 已关闭，原对象不能假装可重启；当前生产入口创建一次实例并在退出时 stop，不依赖同对象重启 |
| 并发 start/stop | 保留实现 | starting/stopping 归并在途操作，停止等待自身初始化；运行中重复 start 返回现地址，终态不再启动 |
| 初始化失败清理 | 本范围成立 | 失败后停止 AgentInput，再关闭持久化；测试包括已存在数据库重试、worker 已启动后的异常、初始化期间 stop |
| observer 反向请求 | 保留修复 | 先按 method 分流，数字/字符串 server request 拒绝；不消费同 ID 的客户端 pending。方法白名单未扩大 |
| 自主出队 | 实际行为覆盖成立 | 测试启动真实 Gateway 与 SQLite，通过真实 WS 连有状态 fixture；客户端关闭后不调用 query/tick，后台推进第二条 |
| 重启 unknown | 实际软件覆盖成立 | 测试注入持久 dispatching，重启变 unknown，不重放；这是持久状态故障注入，不是 OS 强杀验收 |
| 停机未决 RPC | 实际行为覆盖成立 | 关闭 adapter、拒绝等待、等待 dispatcher 保存 unknown，再关闭数据库；复开数据库检查终态 |
| 协议 fixture | 可用但有范围 | 是项目实际消费子集，不是完整官方响应 conformance；报告已明确其只读/字段限制是本项目约束 |
| 测试及验收表述 | 基本准确 | 定向测试与完整 gate 的重叠没有相加，真实 Agent/飞书/设备未验单列；不把不存在线程探针当真实任务执行 |

本轮没有新增“已确认但不修复”的 C0 缺陷。这个结论不证明任意异常、全平台或所有未来控制功能无缺陷。

## 3. 本轮证据

执行：

```bash
python3 scripts/r6-isolated.py pnpm exec vitest run \
  tests/agent-input.test.ts tests/codex-control.test.ts \
  tests/codex-protocol-lifecycle.test.ts tests/agent-input-gateway.test.ts \
  tests/gateway.test.ts tests/assistant-http.test.ts \
  tests/query-authorization.test.ts tests/presentation.test.ts
```

通过限时 runner 执行，退出码 **0**，**8 files / 133 tests passed**。结果保存在 [focused.log](../../artifacts/im-entry-c0-review-20260922/focused.log) 与 [focused-summary.json](../../artifacts/im-entry-c0-review-20260922/focused-summary.json)。runner 记录耗时 11.038 秒，日志 SHA-256 `35790abdda4ee761aa171a1a7da6857a266386ab149daffd10b7160dfd7a13c1`。

原 C0 完整 gate：摘要为退出码 0；[原日志](../../artifacts/im-entry-c0-20260922/gate.log)含 69 files / 1311 tests、Chromium 2 files / 47 tests、e2e passed 与 build，日志 hash 与其 summary 的 `d4593fd6eb01eb57b49810f078f9621722303e960f9f505d30093a2fc0860dbc` 一致。协议 probe 引用的 10 份 schema hash 全部匹配。

**本轮没有重跑完整 gate**：未修改生产或测试代码，已检查历史全量证据并重新执行相关测试，不重复消耗完整门禁。未运行项不写成本轮通过。ignored artifacts 只在本机有效，不替代版本化源码和可携带交付物。

## 4. 首版仍须解决的边界

以下属于下一轮范围，不是 C0 已完成的能力：

1. **IM 身份与显式权限**：actor、tenant/app、chat audience、安装和授权 generation 分开；不能把飞书账号/群当设备权限本身，不能先落 legacy 宽权限再补 grant。
2. **耐久受理与投递**：SDK 的实际 ACK 边界、重投、inbox 与核心 submit 的双事务、outbox unknown、旧卡片消费，需生产解析链路与故障注入证明。
3. **原生实际策略**：create/resume 的顶层有效策略当前被 adapter 丢弃；adopt 的 read 结果没有等价策略证据。不能只加 UI 警告后开放控制。对读到的 sandbox/approval/MCP 等应记录能力边界，不把文件只读解释成所有工具无副作用。
4. **真实闭环**：真实飞书 ACK/私聊查询/撤权，C3 精确原生会话与结果回传、unknown 恢复，需要独立于 mock 的运行证据。
5. **运行证据与配置**：禁用 SDK 时原网关可用；权限/凭据异常局部降级；升级/停用不复活权限或丢未决记录。

终稿中的 C4/C5 是按实际需求开启的附件、产物、群聊、第二 IM、问题/审批回程，不是首版飞书文字闭环的隐含必选项。此次用户希望“一次性可靠安全完成”，建议将**所有首版必要内容**连贯授权给同一实施会话；不能把没有真实需求和原生能力证明的扩展也标成必须默认开启。

## 5. 下一步：继续原实施会话

推荐**继续刚才完成 C0 的会话**，保留 GPT-6 Astra / High / 普通速度。它已有当前候选、测试环境和恢复上下文；本轮 review 未改变生产代码，不需要另开会话重新推导 C0。

使用[连续完成 C1–C3 的完整 Prompt](2026-09-22-im-entry-C1-C3-IMPL-PROMPT-Astra.md)。它替代旧 C0 prompt 的“完成 C0 就停”，授权实施线在范围内持续工作，并把真实服务、凭据、部署边界一次写清。

仅在原会话不可恢复、工作目录不一致或其候选已被其它任务改写时，新开项目会话并使用同一 prompt；不要仅因内容复杂就换会话或启用多 Agent。该 prompt 是后续采用的任务，不在本 review 中启动实施。
