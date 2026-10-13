# Anyvia IM 入口前置核查与最小修复：新会话实施 Prompt（Astra）

> 推荐：Codex 项目会话，GPT-6 Astra / High / 普通速度。当前宿主直接执行，不启用外派。
> 本文件是用户后续复制采纳的实施说明；创建文件本身不启动执行。
> 对应唯一方案：[融合终稿](2026-09-22-im-entry-consolidated-final-Astra.md)。范围仅 C0，不是一次实施 C0–C5。

复制以下完整内容：

```text
请在 /Users/wangyixiao/WorkSpace/Octoooo 中完成 Anyvia IM 入口方案的 C0：
核查现有控制链路、补有价值的行为证据，并仅对证实的问题做最小修复。
这是一轮实施任务，不只输出计划；范围内持续完成，不逐步询问是否继续。

先完整阅读：
1. docs/README.md
2. docs/review/2026-09-22-im-entry-consolidated-final-Astra.md
3. docs/review/2026-09-22-architecture-consolidated-final.md 中调用方、控制、P2/P4、验收边界
4. 本仓库适用 AGENTS.md 与相关现行合同；历史方案只在需要溯源时读。
不要把被 supersede 的 Fable/Pro/旧 Astra prompt 叠加执行。

工作树保护：
- 本次方案基线 HEAD 为 251f7134dd29623b29090979e996958b108d069f，实际状态须重查。
- 基线含 agent-input.ts、tests/agent-input.test.ts、tests/codex-control.test.ts、
  Linux 显示端及文档的未提交修改；它们不是可清理垃圾。
- 先列当前分支/HEAD/status，读取相关 diff，确认已有可靠性候选和当前任务边界。
- 不 reset/clean/stash 覆盖用户工作，不擅自 commit/push/merge。
- 若需隔离 worktree，必须安全带入本任务依赖的未提交候选和上述两份交接文件；
  从干净 HEAD 新开但漏掉依赖不算同一候选。不要复制或提交私人凭据。
- 已有相同测试/修复则复用验证，不为了体现工作量制造变更。

必须核实的源码：
- src/gateway.ts：initializePersistence、start/stop、startAudioSweep，agent-input/control 路由。
- src/agent-input.ts 全文及本地差异：定时推进、幂等、busy、派发、unknown、reconcile、结果过滤。
- src/adapters/codex-control.ts、codex-read-transport.ts。
- tests/agent-input.test.ts、tests/codex-control.test.ts，Gateway 相关测试和 fixture。
- authorization、presentation 相关合同，package.json 的真实脚本。

已查明的两处反证，实施时复查但不要照疑点直接改：
A. Gateway.start() 已经通过 startAudioSweep() 调 AgentInput.start()，stop 也停止它。
   因此“漏接启动链”不是已确认 bug。start() 无局部幂等保护、stop 后状态等是需验证的契约问题。
B. 本机当时 codex-cli 0.153.3 的 stable schema 含 thread/turns/list。
   在临时 CODEX_HOME 中用 stdio，分别不声明/声明 experimentalApi 后查不存在 UUID，
   两次初始化成功，查询均返回 -32600 / thread not loaded，未发生能力门禁拒绝。
   官方网站仍标该方法 experimental。该探针不是完整线程成功，也不是项目 WS 路径验收。
   不得仅凭网站或报告强行启用全部实验能力或添加全历史读取回退。

本轮完整交付目标：
1. Gateway 自主推进：启动真实 Gateway + 临时 SQLite + 有状态原生协议 fixture。
   第一条已接受、第二条 queued 后关闭所有客户端，不再调用任何查询或手动 tick，
   模拟第一轮结束，第二条必须由网关自身派发。
2. 恢复与停机：只 queued 时重启能继续；dispatching 时重启变 unknown 且不重发；
   重复 start/stop、初始化错误、关闭时未决 RPC 的资源生命周期行为可判定。
   生命周期应先明确“同对象允许何种重启”，不要为了测试发明生产不支持的约定。
3. 严格协议边界：fixture 区分 initialize/initialized、response/notification/server request，
   能拒绝实际目标版本不允许的调用。覆盖完整分页、full/summary、循环 cursor、错误阶段。
   记录实际 CLI 路径/版本和导出的 schema；用受控样本验证兼容，不把 mock 行为当真实协议。
4. 保留与复核：同 request 同正文幂等、不同正文冲突、忙时 queue、promote 不打断、
   steer 单独授权+revision+expectedTurnId、create 期间撤权、unknown 不盲重放、
   reconcile 没原生证据不能 apply、观察与控制分离、反向请求不静默批准、
   device_id+identity 过滤不移除。
5. adopt/resume 策略：确认当前能证明什么，不能以 create 的 read-only 默认推断旧会话。
   若发现可证实的安全/协议缺陷，作范围内最小修复与负例；若缺原生策略证据，
   明确记录阻塞 C3 的条件，不凭猜测自动接管、改策略或写一个假的 runtime 身份。
6. 输出一份精简 C0 实施结果记录，加入现行文档索引：实际候选、反证或复现、修改理由、
   运行命令/退出结果、未验项、是否具备开始 C1 的条件，以及尚不能打开的 C3 写能力。

测试与运行边界：
- 允许使用临时目录、临时数据库、本地模拟 WS 服务、无模型调用的 CLI 版本/schema/握手检查。
- 先跑真正受影响的定向测试，再 lint/typecheck；候选完成后跑项目当前 required gate。
  检查 gate 脚本实际行为与环境，不能悄悄跳过 required 项后称全绿。
- 不为了文案或纯移动添加复刻实现的测试；已有覆盖只补真实缺口。
- 不默认运行 scripts/voice-project-native-proof.ts：它会向真实模型提问。
  没有当次真实模型/账户/设备测试授权时，完成其余工作，明确原生实测未执行。
- 不启动生产网关，不接真实飞书、不发送消息给任何人，不触碰用户私人会话或配置。
- 不全局安装、不改 ~/.codex 或 ~/.claude。依赖不匹配时先核对项目要求，隔离处理。

本轮不做：
- 完整 Feishu adapter、身份迁移、订阅推送、卡片回调、附件、群聊、第二后端。
- 完整原生事件流/Activity 桥接、全库中立化重构、全部客户端同步改造。
- 自动审批、interrupt_then_send、UserShell、自动续跑、托管外部 Agent 或 IDE shim。
- 新 queue、微服务、Redis/Kafka、分布式锁或独立模型网关。
- 直接复制许可未确认的参考项目代码/文档/fixture。
- 多 Agent、监督交付、独立 review 会话；自检只能称自检。

完成条件：
- 对生命周期与协议风险给出当前候选的复现或反证；不能只 grep 得出线上结论。
- 没有未知送达自动重放、跨目标串线或权限退化。
- 必要修复及验证完成；若没有缺陷，保留验证成果而不制造代码修改。
- 实际通过、失败、未运行分别列明；mock、协议探针、真实原生、真机不混算。
- 交付未提交候选及可点击路径，最多一段说明下一批 C1；不自动继续 C1–C5。
```

C0 完成后，C1 的任务终点应是“真实飞书私聊绑定→授权查询→撤销”的最小闭环，包含禁用开关、显式 grant、durable inbox/outbox、SDK ACK 核验和健康诊断。不要先做第二后端或附件，也不要把只读查询阶段混入 submit/steer。
