# A2A / MCP / ACP 标准适配与升级研究

核实日期：2026-10-22（Asia/Shanghai）。仅官方规范、官方仓库和本地源码。区分规范事实与本项目设计建议；未运行协议兼容性测试。本文承接用户新增要求：需要的旧协议升级必须入完整实施范围。

## 1. 本日可核的版本基线

| 协议 | 官方状态 | 方案采用 |
| --- | --- | --- |
| A2A | 官方仓库规格页标 Latest Released Version **1.0.0**；官方站提供固定v1.0.0规范 | 对外任务/会话/产物标准语义以1.0.0为基线，不用早期message/send等0.x名字冒充1.0 |
| Agent Client Protocol（ACP） | 官网导航 **v1 Latest**、**v2 Draft**；不是另一同名Agent Communication Protocol | 现有runtime默认稳定v1；v2仅隔离兼容实验，不成为用户完整接入的必需前提 |
| MCP | 官网Versioning明确Current **2026-07-28** | 新接入使用该稳定版本，旧供应商入口按需保明确legacy兼容 |
| MCP Tasks extension | 官方ext-tasks仓库列 **2026-07-28 Stable**，draft=Development | 需要长耗时MCP工具时实现此版本，不能照搬2025实验Tasks接口 |

来源：[A2A官方规格入口](https://github.com/a2aproject/A2A/blob/main/docs/specification.md)、[A2A 1.0.0](https://a2a-protocol.org/v1.0.0/specification/)、[ACP v1](https://agentclientprotocol.com/protocol/v1/overview)、[ACP v2草案](https://agentclientprotocol.com/protocol/v2/overview)、[MCP当前版本](https://modelcontextprotocol.io/docs/2026-07-28/learn/versioning)、[Tasks官方版本表](https://github.com/modelcontextprotocol/ext-tasks/blob/main/README.md)。

## 2. 为什么采用“标准外观 + 受控内部桥”

**设计建议：比全私有更合适，但不把任一标准当完整业务运行时。** A2A负责独立Agent之间的任务委派、发现、消息、状态和产物；MCP适合工具和上下文；ACP适合客户端控制原生Agent会话。官方A2A也将其与MCP定位为互补。[官方A2A/MCP定位](https://a2a-protocol.org/v1.0.0/topics/a2a-and-mcp/)

建议新协议包不再重复发明Task/Message/Artifact这些已有公共结构：以A2A1.0标准外观承载通用任务能力，以明确命名空间扩展承载Anyvia/OctoDesk专有强保证；Memory查询/packet/proposal作为受控MCP工具/资源；执行到外部编码Agent仍走当前ACP/native adapter。三种协议映射同一领域对象、同一command inbox、同一RunLedger，禁止每个协议启动一个独立执行。

Host出站mTLS、Anyvia effect/journal、OctoDesk本机socket仍保留。标准HTTP/JSON-RPC facade可挂现有受鉴权Gateway/代理入口，把授权的调用送同一Host→OctoDesk服务；OctoDesk无需新增公网端口。若socket只是内部承载A2A对象，不应宣传其为标准HTTP binding；真正对外兼容性由标准binding和独立client实测证明。代理不得把拥有管理权的Gateway身份当全部下游调用者，仍保actor/device/tenant/audience/scope和撤权。

这意味着两仓方案应新增实际A2A标准入口、MCP Memory工具实现与conformance；不是只写“以后可以兼容”。部署可继续私有，公开标准不等于公开互联网访问。

## 3. A2A能复用什么、不能承诺什么

A2A1.0通用操作含SendMessage/SendStreamingMessage、GetTask/ListTasks、CancelTask、SubscribeToTask，AgentCard用于发现；Task关联context、状态、消息及artifact。SendMessage幂等仅MAY，SubscribeToTask给当前Task快照和后续事件；规范要求活动流有序，但未提供本项目所需持久历史cursor/replay保证。已终态任务不能再Subscribe，应GetTask。不能把订阅重连当丢失事件已全部恢复。[A2A规范§3.1、3.3、3.5](https://a2a-protocol.org/v1.0.0/specification/)

因此必须保业务operationId/payloadDigest、持久去重、unknown reconciliation、event cursor/retention/snapshot协议。A2A的messageId可参与去重，但本集成更强保证要扩展声明与测试；不能因基础A2A兼容而声称强幂等。

A2A允许通过声明的扩展添加结构化语义，必需扩展需协商，双方不能默默忽略。扩展URI和版本由本项目控制的持久标识定义，最终schema冻结后给出精确值，不臆造已获官方注册。[官方扩展机制](https://a2a-protocol.org/v1.0.0/topics/extensions/)

建议必要扩展组：

- `control-authority`：actor/device/grant/authority epoch、payload digest、expected revision、native operation receipt与强幂等。
- `durable-events`：stream epoch/sequence、cursor、水位、快照与删除代次、恢复查证；不依赖A2A SSE把内部完整日志自动补齐。
- `loop-schedule`：目标、safe checkpoint、pause/resume/stepOnce、budget、schedule authority/occurrence/misfire/transfer。MCP Tasks与A2A Task都不内建这些完整语义。
- `memory-governance`：origin namespace、版本、来源ACL、purpose/recipient/egress、packet lineage、使用证据、proposal与forget/revocation。
- `approval-evidence`：原生request ID、exact digest、revision、expiry、可选择项与决定消费回执，不能把A2A普通Message自动译为批准。

标准Task状态只投影真正适配的状态。内部paused/pausing/reconciling不得硬造A2A枚举；扩展提供detail，标准状态根据实际是等待输入还是仍working映射，终态只在OctoDesk确认后给出。持续loop的轮次和run保子对象关联，不拿Task历史消息当完整执行账本。

## 4. MCP 2026-07-28 的实际升级影响

新版是stateless、逐请求版本/能力，新增server/discover；移除initialize握手与Mcp-Session-Id。HTTP还移除Last-Event-ID/SSE重投，断流需新RPC请求ID重发。业务operationId必须保持，RPC request ID变化不应导致重复业务动作。订阅改subscriptions/listen，结果有resultType；旧header/initialize/cache语义需按入口协商而非全局混用。[官方变更表](https://modelcontextprotocol.io/specification/2026-07-28/changelog)

Tasks现在是可协商官方extension；本版本只增强tools/call。支持方逐请求声明扩展能力，server决定返回普通结果还是异步handle；这是能力声明，不是客户端请求“请创建task”。接口为tasks/get/update/cancel，没有tasks/list/result。cancel返回空ACK，规范甚至允许工作未真正取消；本产品必须保“已请求停止”并继续查原生事实，不能只按ACK涂cancelled。[Tasks规范](https://modelcontextprotocol.github.io/ext-tasks/specification/2026-07-28/tasks.html)

本项目MCP工具必须参数化、最小scope、schema严格校验。Memory资源可读不等许可发给任意模型；工具注解不代授权，Task handle也不代读取权限。自有operation/approval/memory authority在业务层保持。长任务MCP工具调用映射同一个原生run；禁止Tasks controller再实现一次目标循环。

新版变更表与概要页面个别摘要用语可能让人混淆（例如“unsolicited”与逐请求能力）。实现以固定版本schema和具体Tasks规范为准：没有当前请求extension capability不能返回Task结果，不能凭此前一次握手推能力。

## 5. ACP稳定面及草案边界

ACP v1提供initialize、session/new、session/prompt、session/update、session/cancel、request_permission；session/load依赖loadSession能力。它适合本机客户端/Agent subprocess会话，不提供跨设备schedule、Memory联邦或本项目durable命令治理。[ACP v1概要](https://agentclientprotocol.com/protocol/v1/overview)

v2 Draft改变prompt生命周期：prompt响应表示已接受，后续state_update到idle才表示前台轮次结束；并有session/resume等新会话面。因此升级不能只改版本号，旧“prompt返回即完成”处理必须独立适配。草案本轮只留隔离适配设计/兼容测试，不要求所有供应商同时支持v2。[ACP v2概要](https://agentclientprotocol.com/protocol/v2/overview)

取消是协作能力，通用请求取消也可能不被实现；不能用发送通知证明子进程/工具已经停止。[ACP取消规范](https://agentclientprotocol.com/protocol/v1/cancellation)

实际runtime manifest应报告native_resume、load_session、plan_resume、checkpoint_continuation、steer、queued_append各自支持度/证据；不能一个resume boolean掩盖语义差异。没有对应能力时保旧原生会话身份并明确new continuation，或等待人工，不偷偷换账号/Agent。

## 6. 当前仓库证据与升级范围

OctoDesk已经不是纯旧MCP：`electron/services/mcp/protocol/versionPolicy.ts:3`=2026-07-28，HTTP auto，stdio默认legacy避免有副作用命令的额外探测，显式pin不回退；root package MCP client/core/server=2.2.0,node=2.1.0。因而不能重复起一场全量“旧MCP迁移”。应补新集成入口与Tasks能力映射、逐入口现代/legacy测试矩阵和实际稳定SDK兼容核验；本轮搜索未发现ext-tasks生产接线，不能宣称已有。

`server/src/services/federation/adapters/stub.ts:21`中的a2aAdapter仍明确未验证stub。它是对外部provider的联邦消费角色，不等新OctoDesk对外A2A facade。此次实现共享domain→A2A标准服务映射即可，不顺带复活所有冻结联邦功能；若Anyvia消费需要该既有位置，就真正接线或明确路由复用，不能给stub改名成功。

Anyvia当前root有ACP SDK1.7.0、MCP client2.3.1和legacy SDK1.32.1；同时存在版本是事实，不能单看包号判不兼容。Anyvia调查agent另核其server2.3.1及stdio→HTTP已使用2026逐请求header/_meta，旧2025-11-25是兼容入口，详见同目录 `research-existing-protocols.md`。每个client/server/transport列支持版本、握手/discover、Tasks、subscriptions、authorization、cancel/unknown行为后升级必要入口。保必要旧消费者兼容，新增标准面直接稳定版；两仓都不能把已有现代MCP说成全旧后重复重构。

## 7. 两仓实施必须追加的工作与验收

1. Anyvia维护标准版本锁表、共享扩展schemas/URI/fixtures；OctoDesk消费同一artifact+hash。标准类型从官方固定schema/SDK转换，不私自写一套近似A2A/MCP。
2. OctoDesk把A2A service和MCP Memory facade接同一治理层；Anyvia建立相应标准client映射，继续走唯一execution effect链；本机socket新增profile认证不能省。
3. 保native IDs、A2A context/task/message/artifact IDs、MCP taskId、业务operationId的稳定映射，不把协议ID当授权凭据或数据库主键自动合并。
4. 标准client真实调用+官方TCK/合约验证（适用范围），分别测A2A1.0、MCP2026 Tasks、必要legacy、ACP v1；v2草案不算正式稳定验收。
5. 故障验收专门覆盖A2A终态订阅拒绝后GetTask、SSE断线漏事件由内部replay修复、SendMessage重复；MCP断流新RPC ID但同operation不重做、Tasks空cancel ACK仍运行、Task过期查原生receipt；ACP prompt/cancel权限清理和真实停止确认。
6. 一个native task分别从UI、A2A、MCP授权工具看到同一事实；任意入口批准/停止后另端收敛且不会再创建第二run。无相应grant的标准第三方client不能因AgentCard/工具列表可见就执行。

这组升级属于完整接入必需工作，不放到“后续标准化阶段”。标准并不消除原22项领域/故障/真实设备验收，也不为增加公共端口、生产发布或真实外发授予额外许可。
