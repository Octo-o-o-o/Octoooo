# Anyvia 飞书正式首版：连续实施 C1–C3 Prompt（Astra）

推荐继续完成 C0 的原会话，GPT-6 Astra / High / 普通速度。下文可整体复制。方案依据是[融合终稿](2026-09-22-im-entry-consolidated-final-Astra.md)，交接依据是[C0 复核](2026-09-22-im-entry-C0-review-Astra.md)。

```text
继续在 /Users/wangyixiao/WorkSpace/Octoooo 实施 Anyvia 飞书正式首版。
我希望你一次性连续完成可靠、安全、可使用的完整闭环，不再仅做 C1 就结束。
本轮授权范围是融合终稿 C1–C3 以及它们真正必需的最小基础完善、测试、配置界面、
运行手册和恢复能力；各阶段内部可分小步，但不要每步停下来问是否继续。

先读：
- docs/README.md
- docs/review/2026-09-22-im-entry-consolidated-final-Astra.md
- docs/review/2026-09-22-im-entry-C0-result-Astra.md
- docs/review/2026-09-22-im-entry-C0-review-Astra.md
- 架构终稿中调用方、P1/P2/P4 和验收约束。
源码与当前实际状态优先；旧方案和其 prompt 不叠加执行。

已知基线：
- HEAD 曾为 251f7134dd29623b29090979e996958b108d069f，但当前须重查。
- C0 已修 timer 幂等、Gateway 停止后假重启和 observer 反向请求隔离。
- 后续 review 复跑 8 files / 133 tests 通过，核验了原 gate 的 1311 + Chromium 47
  及 e2e/build 原日志，但没有重复全量 gate；未发现 C0 必须追加修复项。
- 这些修改未提交；保留原有 AgentInput 候选、Linux/Harmony 和其它任务改动。
- 不 reset/clean 或覆盖用户工作。隔离 worktree 时安全带入必需未提交候选和本交接；
  不以干净 HEAD 漏掉 C0 修复，不自动 commit/push/merge。

完成的产品目标：
1. owner 配置并启用指定飞书应用；私聊用户发起配对，owner 批准精确操作者/受众，
   绑定后能查询授权任务、需处理事项和用量，撤权后旧操作立即失效。
2. 用户明确选择订阅后收到必要的任务状态/完成/失败提醒；有限 Activity read/dismiss
   复用现有用例与统一读态。飞书投递成功不等于用户已读。
3. 有独立项目控制授权的私聊可选项目/精确会话、新建提问、续问、查队列、
   promote/cancel、明确确认后的 steer；结果回到原请求锚点。
4. 未配对、跨 tenant/app/actor/chat、旧卡、重绑、撤权、重投、网络中断、重启、
   权限缺失、限流、存储失败和 unknown 均有可解释且不会重复执行的处理。
5. 配置、禁用、健康诊断、升级迁移、回滚限制及真实验证有可操作说明。

架构与权限约束：
- 保持 Node/TS/SQLite 单网关。Feishu transport、Surface bridge、已有查询用例、
  AgentInput、AgentControl 和投影有清楚边界；不新增第二套队列/任务中心。
- 新 IM 安装复用 Device 调用语义，但单独保存并验证平台 actor、audience、
  installation、binding generation。chat_id 不是人，也不是自动授权。
- 配对需复用可抽出的既有用例，不假装六位码本来就支持 IM、不自调 HTTP/WS。
  新安装在同一批准事务内获得显式 grant，绝不短暂落入 legacy 广权限。
- 不在聊天传设备 token/owner token/App Secret。SDK 连接信任与用户授权分开。
  不把 IM 配对标成已验证强认证，不伪装 mobile 绕过 NativePush 限制。
- 闭集 schema 必须按现有版本规则扩展，保持旧设备和原配对路径兼容。
- IM 内容投递不能直接塞入手机 NativePush 唤醒 notice；复用路由和权限，
  做必要的内容出站端口。不让 SDK 进入 AgentInput。
- 手机与 IM 可继续同一授权原生会话，但不因此移除 device_id+identity 的正文隔离。
  当前不实现跨端共享历史正文，不伪装已共享。

可靠性要求：
- 锁定官方 Node SDK 实际制品与依赖，核对当前许可、最小权限、区域端点。
  不复制许可未确认的 codex-remote-feishu 代码。
- 验证 SDK 真正的 ACK/handler/异常/重投关系：持久 inbox 后才可靠受理。
  收到事件到持久化、核心 submit 到 inbox 完成、发送成功到 message ID 落库等
  崩溃窗口均覆盖。稳定 UUID 在 worker 重试时不变，不能每次随机再提交。
- outbox 的 confirmed/rejected/unknown 与 Agent 执行状态分开；投递失败不重新执行。
  平台幂等未验证时不声称 exactly-once，不无限重发创建消息。
- 关键状态与通知意图同事务或有可证明可重放来源；复用架构 P4 所需最小机制，
  不在内存事件回调插表就宣称可靠通知，不建立通用 event-sourcing 平台。
- 卡片 token 绑定 actor、受众、target、generation/revision、expiry 和必要 turn ID；
  消费及重复回调可恢复。旧 picker 拒绝，旧锚点不作用于当前新目标。
- 普通文字/reply 默认 queue；reaction 不产生控制副作用；steer 明示正文并确认。
  cancel 只取消 queued，不用撤回消息假装撤销原生执行；不开放未实现的 /stop。
- 限制正文、inbox/outbox、patch 频率、积压、重试和保留；限额有明确错误和恢复。
  终态不被进度淹没，不因过期清理使旧事件再次产生副作用。
- stop/禁用先停新入站，处理有界在途任务，再关 DB；unknown 保留。
  关闭渠道/缺 SDK/凭据失效不得拖垮已有设备网关。

C3 原生策略门禁不能绕过：
- C0 已确认 create/resume 的有效 sandbox/approval 字段在顶层，当前 adapter 丢弃；
  thread/read 不提供等价策略证据。新建请求的默认值不证明旧会话实际策略。
- 做最小中立控制合同、有效策略与能力证据的归一化；不是只移动接口文件。
  不支持/未知的能力不得开放；connection epoch 不冒充 provider 身份或 writer 锁。
- 明确专用受管实例的工具/MCP/网络边界；文件 read-only 不代表所有工具无副作用。
  不通过自动 resume 改旧策略或以 approvalPolicy never 伪装安全证明。
- 可以先完成能够严格证明安全的专用新会话路径；无法证明兼容的 adopt/resume
  必须拒绝且展示原因，不为满足“全部按钮可点”降低门禁。
- 事件增强只做首版有价值的状态/终态和连接变化；统一事件与查询归并，保留精确
  thread/turn 分页补偿。不是为了架构完整先做全部 token/工具/计划流式输出。
- 保留未知冻结、授权再验、workspace 绑定、promote/steer 区分、反向请求默认拒绝。

执行与验收：
- 当前会话直接实施，不自动外派或开启监督模式。
- 按依赖连续完成，不因阶段名停止；先完成所有不依赖真实凭据/设备的工作。
- 需要用户配置时早些集中列出最小缺失项（指定 app/tenant、测试私聊与测试账号等），
  secret 只通过受控本地配置，不要求贴聊天；等待期间继续独立实现和模拟验收。
- 真实飞书发送/订阅权限、指定测试私聊、真实原生模型调用与额度，需明确具体范围；
  原 C0 和文档中的授权不能推导成向任意聊天发消息或接管生产 Agent 的许可。
  未获得具体范围前准备可审阅实现与测试脚本，不连接真实私人来源或发送消息。
- 真实验证条件具备后，在隔离状态目录/专用实例执行一次完整查询、控制、撤权、
  重启恢复与 unknown 场景；不得把 mock/不存在 UUID 的 probe 算成真实任务成功。
- 无法满足真实验收时不得宣称“全部完成”：对应能力默认关闭，提供准确的待验项和
  最小收尾步骤。真实条件不是靠加测试数量可以消除的。
- 扩充现有 fixture/临时 SQLite/真实 HTTP-WS 测试，优先行为与故障窗口。
  每批跑定向检查，完成最终候选后运行当前完整 required gate；失败修好再收尾。
  真飞书/原生/安装生命周期与全量 gate 分开报告，测试数字不相加冒充唯一用例数。
- 不无故反复全量跑、不每步询问继续、不为闭环顺手做全项目重构。

范围终点：
- 交付首版 C1–C3 必需实现、owner 配置与健康管理、负例与恢复、版本/权限合同、
  runbook、迁移/回滚及真实证据；清楚标记关闭或未验能力。
- 不自动做 C4/C5 的文件/图片/语音输入、产物外链、群聊、第二 IM、第二 Agent、
  工具审批、问题回程；它们是独立条件性功能，不是完成文字首版的前置条件。
- 不加入自动催促/自动继续、UserShell、公开隧道、IDE shim、历史修补或通用进程池。
- 不部署生产、不改全局配置、不替换现网、不 commit/push，除非我随后明确要求。

最终交付：
1. 首版可用行为与明确不可用行为；不能只列新增文件。
2. 身份、权限、派发、投递、撤销及恢复如何形成完整闭环。
3. 实际候选、测试/运行证据、失败与未验项目；不称自检为独立 GREEN。
4. 配置和启动方法、最小权限、停用/回滚方法、真实验证路径。
5. 简短剩余清单；除确有外部条件缺失，不把已授权且能完成的内容再甩给下一会话。
```
