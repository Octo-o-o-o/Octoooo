# 飞书首版连续收尾 Prompt（Astra）

建议粘贴至刚才实施 C1–C3 的会话，沿用 GPT-6 Astra / High / 普通速度。原会话不可用时，本文件也可用于新会话。以下整段可直接使用。

---

请在 `/Users/wangyixiao/WorkSpace/Octoooo` 继续完成飞书入口首版收尾。先核对当前源码与未提交差异，吸收最新 review 修复，再连续完成能可靠实施的工作；不要每阶段要求我回复“继续”。不能把关闭功能称为已完成，也不能把本地测试冒充真实验收。

先读：

- `docs/README.md`
- `docs/review/2026-09-22-im-entry-consolidated-final-Astra.md`（唯一方案入口）
- `docs/review/2026-09-22-im-entry-C1-C3-review-Astra.md`（本次修复及最终证据）
- `docs/profiles/feishu-private-channel.md`（当前运行合同）
- `docs/review/2026-09-22-im-entry-C1-C3-result-Astra.md`（修复前历史结果）
- `src/channels/feishu/`、`src/agent-control/contract.ts`、`src/agent-input.ts`、Gateway、相关测试。

当前事实：C1/C2 与受限 C3 新会话子集有本地候选；真实平台和原生模型验收未完成；既有会话 append/adopt/resume/steer 关闭。最新修复包括 control grant 撤销/到期后的出站抑制、满 outbox 仍出队、缺码响应 unknown、持久一次性新会话额度。最后完整 gate exit 0：1343 默认测试、48 Chromium，另含 lint/typecheck/e2e/build。不可用早期 1339 记录代表当前候选。

## 工作目标与范围

1. 保留最新修复和全部无关 dirty 工作。直接修复后续发现的真实问题，不另建 Agent 队列，不为完成数量引入新服务。当前宿主直接实施与自检，不擅自派发其他模型。
2. 先核对完整 C3 的剩余实现条件：以当前安装原生运行时及其协议源码/官方资料核验既有会话的有效策略、MCP/外部工具约束、排他控制和 exact thread/turn。能以现有最小架构提供可靠证据才补齐 append、忙时 queue、promote/cancel、独立 steer grant 和短期显式确认；优先限定 Anyvia 自己创建并受控的会话。不要猜策略、依赖历史 create 回执永久放行或通过 resume 擅自扩大权限。
3. 若底层协议无法证明这些条件，保留关闭，并输出具体缺失字段/原生能力/实验结论；将“新会话子集可验收”与“完整 C3 未完成”分开。不要为了表面全功能绕过策略门禁，不自动换另一 Agent 来扩大范围。
4. C4/C5 不在本轮范围。无需实现群聊、附件、工具审批、第二 IM、Claude 写入等。

## 一次性收集真实验收所需输入

先完成可代办的代码、配置模板、最小测试步骤与临时环境准备，再一次性列出确实缺少的输入；已有明确授权不重复询问。不在聊天中索取或打印 secret，不自动启用真实渠道。

需要我明确：

- 飞书 app_id、tenant_key、该应用下测试账号 open_id、精确 p2p chat_id；测试者是否就是我。
- app_secret 的本机受控路径与读取授权；应用权限及长连接事件订阅是否就绪。
- 允许外发的来源/任务/用量范围；允许发送哪些查询回复和主动订阅通知；read/dismiss 仅作用于哪些合成测试事项。
- 专用原生实例的受控工作目录、项目、模型和最大模型调用次数/金额预算；不使用正在工作的共享 runtime。验证文本预先固定，无真实业务写入。
- 隔离 gateway 监听端口与数据目录；手机飞书实测由本人操作还是我已明确授权使用当前登录客户端。

这些信息与外发/付费操作授权不足时，继续完成不依赖它们的工作，最后给一张精确阻塞表；不要将“希望安全完成全部”当作任意收件人、付费调用、部署或更改真实事项的授权。

## 连续验收顺序

A. 在临时数据库/隔离环境检查升级：保留 unknown 和核心请求；新指纹使旧 pending 保守失效；新额度表创建与重启恢复可靠。不得直接改生产数据库或删除未知记录。

B. 获得上述具体授权后，验证真实 C1/C2：手机私聊申请配对 → owner 核对身份并给空 grant → 查询无泄露 → 显式最小 grant → `/tasks`、`/attention`、`/usage`、`/unread` → 订阅合成状态变化 → 明确 read/dismiss → 取消订阅/撤权 → 旧输入及待发内容拒绝。核对平台 connection、真实 message ID 和手机实际内容，HTTP 成功不算闭环。

C. 检查持久恢复：SDK ACK 与 SQLite 提交顺序、重复事件、平台拒绝/429、畸形响应、超时、发送成功但 receipt 落库失败、停用及重启、outbox 满载、control grant 撤销与到期。可在 fixture 安全制造的故障先验证；真实平台不具备可控条件时明确未观察，不污染生产去伪造事故。unknown 不能自动重发或重做 Agent。

D. 完成专用原生实例安全核验：只读/网络限制、外部工具与 MCP 清单、排他 writer 边界、PID 出生时间与精确监听、workspace_revision。放行文件属于 owner 审阅真实证据的声明，不是模型自行填写 true 的万能开关。测试本身不得生成生产放行文件。

E. 在明确授权与预算内进行一次真实新会话：手机飞书 `/new` → inbox/business UUID → 核心 request/session → exact native thread/turn → 原消息锚点结果。凭据摘要只允许一个新业务请求，重复事件不重复执行，第二条新请求应被拒绝；重启/unknown 不返还额度。续验需要 owner 重新核对和签发，不能自动刷新凭据。验证原锚点删除、长中文分页以及撤权窗口；本地 fixture 与真实观察分别记录。

F. 只有第 2 项成功补齐且另有对应明确调用额度，才验收既有会话续问和 steer：路由快照、忙时 FIFO、promote 不打断、cancel 仅队列项、错误 expectedTurnId 拒绝、steer ACK 丢失冻结、手机和 IM 不共享未授权正文。若仍关闭，实际验证拒绝行为，并保留完整 C3 未完成结论。

G. 按约定结束真实测试：停用测试渠道、撤销临时 grant、处理本任务创建的专用实例；保留数据库和 unknown 证据供核对，不删除或影响他人运行态。列出实际保留状态，不能口头声称回滚而没检查。

## 门禁与交付

- 修复用必要的回归负例证明；有代码变化后在最终候选执行 `python3 scripts/r6-isolated.py pnpm gate`，使用有超时/清理/日志的 runner。若只有真实验收和文档且源码未变，可复用核对过的候选门禁，不为次数空跑。
- 有 UI 变化时验证实际 owner 界面；手机飞书实际验收不能由 Chromium 390px 截图替代。
- 记录当前 HEAD、受审差异、执行命令、退出码、测试发现/执行/跳过与实际证据路径。默认测试和 Chromium 分别计数。
- 更新同一 canonical 和 runbook，不新增互相冲突的方案。真实结果记录保存为 Astra 后缀 md；列清本地通过、真实已验、阻塞、延期和未授权事项。
- 不 commit/push/deploy/替换现网；这些操作需要后续明确授权。自检不得称正式独立 GREEN。
- 最终明确回答：首版实际可以做什么；完整 C3 是否完成；剩余阻塞及所需最少输入；测试环境是否已恢复。连续完成全部已授权工作，但不要承诺绝对无漏洞或将未验内容标绿。
