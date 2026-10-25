# Anyvia 调查 Agent 的交叉评审

日期：2026-10-22。对象：`research-octodesk.md` 与 `00-INTEGRATION-CONTRACT.md` 本轮候选。方式：独立阅读双方设计，并直接复核 OctoDesk `scheduledTaskFireRunner.ts` 的账本失败后继续、`cliControlPlane/server.ts` 的 human-cli 入口限制、`contracts/agent-runtime.ts` 的 resume unsupported；Anyvia 证据来自本 Agent 的源码调查。只做设计/契约审查，未运行产品测试，因此不是产品 GREEN。

## 必须修正

### P1-01：长期 Loop 与短命令/短任务租约还没有分离写入合同

- **位置**：联合合同 §5 deadline、§6 Loop；OctoDesk 报告 §3.3。
- **触发**：创建要运行一整天的目标 Loop，直接填 Anyvia `TaskSubmission.deadline`；或把首次 start 的 10 秒 ticket 当持续授权直到 Loop 完成。
- **影响**：被现有两小时 task 约束拒绝，或短票据过期后仍以旧权限连续执行；实施者可能删限制来完成“长Loop”。
- **证据**：Anyvia `apps/gateway/src/modules/execution/domain/policy.ts:18` deadline ≤ now+7200000；`protocol/src/host.ts:5` ticketMs=10000。OctoDesk `packages/core/src/contracts/agent-runtime.ts:16` resume unsupported。
- **修正**：独立长寿命 Goal/Loop root 与短命令票据；每次工具/轮次 admission 重验 root lease、scope、预算、revocation；不延长既有 task/ticket 冒充目标授权。native_resume、conversation_continuation、plan_resume 分别列 capability 和证据，续跑新 execution 必须 continuationOf，不伪装同进程恢复。

### P1-02：撤权/卸载没有确定活动运行的收敛语义

- **位置**：联合合同 §4 连接、§9 卸载、J17；OctoDesk 报告 §3.1。
- **触发**：用户撤销连接/删除设备时，一个 Loop 正在工具调用，Host 随后离线或凭据被撤销。
- **影响**：客户端可能立即显示已停止，或原生 Loop 在撤权后继续下一轮；撤销普通凭据后连停止/原回执对账也丢失。
- **证据**：Anyvia `personal-dispatch.ts:302` admitted/unknown 保留预留等待 reconciliation；`supervisor.ts:100-102` 对 unknown 依赖 connector query。OctoDesk 已有 cancel/pause 不等外部副作用可撤回。
- **修正**：断线和撤权分开。撤权立即阻新命令/新轮次，按绑定策略请求安全停止；不可中断在途效果保持 pausing/reconciling 或 stop_unconfirmed。收到原生停止证据才 stopped。保留严格受限的原任务回执/停止对账能力，不能借此继续一般控制；卸载不删除未知操作、已发生效果及删除水位。两端 UI 明示实际状态。

### P1-03：可信事件以 ruleRevision 去重，编辑规则可能重放历史事件

- **位置**：联合合同 §7 “source + eventId + ruleRevision 去重”；OctoDesk §3.4。
- **触发**：source event 已触发一次；连接重放时用户刚改了 ruleRevision，于是同 event 得到第二个去重键。
- **影响**：重复目标 Loop/副作用，违反单一 occurrence 权威，与周期计划“不因普通编辑重跑”不一致。
- **修正**：稳定 ruleId + source identity + eventId 保持默认历史消费边界；ruleRevision 记录为执行绑定而非自动重跑许可。修改规则默认只对提交水位后的事件生效；明确“重新处理历史事件”必须单独经过可审阅 replay 命令、独立授权/causation ID/预算，不能静默发生。补编辑规则+断线replay竞态用例。

### P1-04：跨数据库领域变更不能无条件承诺与 outbox 同事务

- **位置**：联合合同 §5 “OctoDesk 原生变更与 outbox 同事务”；OctoDesk §3.2 同类表述。
- **触发**：现有 RunService、integration inbox、Memory 服务/外部 provider 不在同一事务资源，桥在原生接受后崩溃。
- **影响**：实现者为拼原子事务绕过原治理服务或直接写另一库；也可能返回accepted却丢掉原生run映射，重试又执行。
- **修正**：先确认同库资源，同一领域数据库内使用原生状态+outbox原子写。跨库/进程使用持久 saga、确定性 operation/effect/native mapping、原生查询和幂等消费；原生已接受无法查明时明确 unknown，不重放。合同已有“外部模型不保证exactly-once”的原则，应扩展到全部跨库领域，不让具体 outbox 条款抵消该原则。

## 表述与覆盖修正

### P2-05：Memory“实际影响模型输出”不是可证明完成标准

- **位置**：OctoDesk 报告验收第6项；联合合同 §8 的 used 定义相对准确。
- **触发**：收到 provider-send receipt 或 engine 记录的注入集合后，验收宣称记忆“影响了模型输出”。
- **影响**：把实际交付/注入证据抬升成模型内部因果证明。
- **修正**：验收证明真实 run/iteration 注入了经授权的具体 record/version，并有 send/accepted/consumed 的明确证据类型；可用回答引用作任务效果样例，但不能作为内部认知因果认证。received、injected、provider-accepted、recipient-reported-used 分开。

### P2-06：联合合同必须写出真实 OctoDesk Memory namespace

- **位置**：合同 §8 已禁止新增 Project ownership，但还没有正面枚举现有范围。
- **触发**：实施者从 workspaceId 命令字段自动创建 project namespace ACL。
- **修正（最终枚举消歧）**：原生 ownerKind 为 local_user/account_user/department/organization；local/account/department/org 仅作联合 scope 标签映射，namespaceId 保原权威 opaque identity，不重建其 vault/serviceInstance/tenant/user/dept 身份。workspace/profile/agent/topic 为情境，session为 lineage。projectId 只是原合同保留项，不在此次默认升级成项目ACL。

### P2-07：Forget 验收需要明确旧原生 session 的续问路径

- **位置**：联合合同 §8/J15 已覆盖 summary/compact/artifact，但可进一步明确 session/provider continuation。
- **触发**：桥缓存已删，继续已有原生会话时 provider 携带先前被遗忘记忆或 compact summary。
- **影响**：新一次模型请求仍收到已遗忘内容，界面却显示传播完成。
- **修正**：每次 append/resume/iteration 校验 deletionEpoch 与 lineage；可重建时重建受控上下文，无法证明清洁则要求新会话/暂停该续跑，不能声称历史数据已召回。联合合同的“未来模型发送前重验”应明确包括原生会话隐式上下文。

## 已符合、保持不变的关键设计

- Auth actor/device/principal 必须由认证链派生，而非客户端自报；新的 integration profile 与 scoped credentials 是必做，不把现有 human-cli token当设备授权。
- Anyvia placement 与 OctoDesk Loop 控制单一权威；schedule authority切换先drain/fence、未知不迁移；原生创建的任务与两端操作应收敛到同一对象。
- commandId稳定、同ID异payload冲突、unknown不自动重放；事件cursor/epoch、snapshot watermark、tombstone与GC防复活原则完整。
- Memory联邦无全库镜像、proposals和来源真源审阅、不静默开放remote-minimal；跨组织身份不能靠同名用户归并。
- 两仓独立实施不是两次各自宣布完成。合同§11明确peer未就绪时本仓继续独立工作并标pending joint acceptance，真实联合门禁关闭才INTEGRATION_ACCEPTED，符合用户要求。
- 个人SQLite安装与强认证、Recovery Authority配对/运维缺口必须实际落实到实施prompt；PG不能成为个人前提，loopback代理不能绕过恢复锚保证。

## 对本 Agent 初稿的交叉反馈处理

已采纳 OctoDesk Agent 提出的五项：修正不存在的项目/会话Memory权限说法；明确原生Loop尚需补持久控制；Forget覆盖旧conversation/summary/retry/provider continuation；更正现有socket并无集成强身份；补连接移除后的活动运行状态。修改落在 `research-anyvia.md`，未改另一个Agent的报告。

结论：架构方向可进入实现计划收敛；P1-01至P1-04需进入共享合同与两份prompt，P2项需同步澄清。未把方案审查通过等同任何产品/平台功能已可用。

## 最终方案与 Prompt 交叉审查（2026-10-22）

候选：完整阅读修订后 `00-INTEGRATION-CONTRACT.md`、`01-PROTOCOL-RESEARCH.md`、`20-OCTODESK-PLAN.md`、`21-OCTODESK-IMPL-PROMPT.md`；与本人 `10-ANYVIA-PLAN.md`、`11-ANYVIA-IMPL-PROMPT.md` 对照。本轮只审设计与实施约束，没有运行产品、跨设备或真实模型，也不产生产品 GREEN。

前轮 P1-01～P1-04 已在共同合同和最终实施文档落实：长期 root/lease 与短 task/ticket分离；撤权/卸载依赖范围、stop_unconfirmed和最小查证通道；stable event rule identity而非revision重放；同库outbox与跨资源saga边界。P2-05～P2-07也已落实真实注入证据而非因果保证、Memory无Project ACL、遗忘覆盖旧session/compact/provider continuation。无需另加并行执行权威。

最终审查未发现新增 P1。以下两项 P2 发送给 OctoDesk 作者直接消歧：

1. **21第7项先称“真实local/account/department/org namespace”与后文准确枚举冲突。** 触发：实施者只按工作项读取而忽略末尾澄清，生成与原Memory ownerKind不兼容的wire值或重建namespace。证据：20§6和21后附段已准确引用 `packages/core/src/memory/contract.ts` 的local_user/account_user/department/organization。修正：第7项直接使用正确ownerKind与opaque namespaceId，简写仅映射scope标签。本项纯文档消歧，不要求新Project ACL。
2. **10分钟一次消费的目录picker grant与周期schedule长期范围须区分。** 触发：把20§5/21第5项“每fire复验grant”实现为重复消费创建时的一次性nonce，使第二次定时必失败；反向若把过期nonce永久有效则又扩大授权。影响：完整周期调度在安全与可用性之间实现错误。修正：创建/修改时一次消费picker能力、固化原权威许可的schedule scope引用；每fire重验路径/身份/agent/持久scope的当前有效性，不重新消费旧nonce。若原领域合同不允许持久scope，则先在领域合同明确该授权模型并落实，不能直接绕过TTL。该区别进入原生回归与J07。

**最终复核：上述两项 P2 均已关闭。** 已重新读取 `21` 第7项的准确ownerKind/opaque namespaceId，及 `20` §5、`21` 第5项和补充段的picker nonce→持久scope许可→逐次准入三层说明；共同合同 `00` §7亦已同步三层区分。该闭合确认文档内约束一致，不证明尚未实施的目录授权或Memory代码已通过测试。

已一致的最终跨仓交付：独立schema包及golden vectors/manifest、原生provider-build-manifest与conformance结果、启动/授权/停止指南，不运行时依赖相邻仓；A2A真实Gateway binding与独立客户端，host1/2混合，现代MCP复用/Task TTL与业务receipt分离，原生协议按manifest升级。两仓继续独立开发且随后真实联调，缺peer/设备/授权/72小时窗口不能冒PASS，也不能停掉可独立工程。

覆盖边界：Anyvia `10` §4逐项列J01–J22/P01–P08归属与外部条件；OctoDesk `20` §9承担原生链/平台/长稳和P适用映射。审查确认各门禁有负责侧，未证明任何门禁已运行。既有第三方消费账号未验独立列示，不能偷偷成为OctoDesk主链完成前置；协议代码与权限负例仍必验。正式发布/签名/部署授权不由本设计审查自动授予。

最终结论：本审查提出的设计 P1/P2 已全部闭合，最终两仓方案/Prompt 与共同合同可冻结交付；产品实施、原生运行、跨设备平台及72小时长稳仍属于后续实施验收，不标产品已接通或GREEN。本报告至此停止修改，供父任务冻结校验。
