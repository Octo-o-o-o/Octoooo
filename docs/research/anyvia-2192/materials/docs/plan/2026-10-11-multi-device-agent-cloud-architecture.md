# Anyvia 多设备 Agent 统一调度与云端完整架构方案

实施现状另见[2026-10-19执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-19-补充实施证据修复与完整范围复验)；以下设计/研究定稿事实保留，当前完整SLO和真实外部验收尚未完成。

初稿日期：2026-10-11；修订日期：2026-10-12。**状态：完整终态设计正式定稿；两轮交叉复核及末次文字核验已完成。** 本次只设计与文档落盘，未实施、未部署、未 commit/push。

本稿覆盖一个完整终态：个人与团队、多执行节点、多 Agent、固定与自动调度、有界编排、原生人工审批、自部署及云端、托管执行、可靠恢复和运维。**不拆 MVP、产品版本或按版本延期功能。** 施工顺序只表示依赖。上游原生能力不存在时必须明确 unsupported，不能以“完美”承诺不可实现的无缝迁移或分布式副作用恰好一次。

这是[09-22架构](../review/2026-09-22-architecture-consolidated-final.md)和[09-29模块化底座](2026-09-29-modular-open-source-foundation.md)之上的专项定稿方案，当前不替换其生效规则、现行协议或历史验收结论。除§1.1的源码事实与引用的官方规范外，本文全部为拟实施设计。

源码基线：`e47ba3dff0923202bcdbefa6bde1bbc44e5a416a` 与本会话读取的工作树。工作树有其他任务的未提交修改，本次保留。本会话相关4文件58项测试通过，不等于跨公网、真实三机、云端多租户通过。

研究过程：同题双账号首轮已完成；2026-10-12通过修复后的正式恢复入口，在原账号/原会话只读核验并确认提交，随后fetch核模型、Pro档位、终态与输入附件全部通过。此前回执待核问题已关闭，无重发、无新增首轮提交。本文由宿主对照源码融合两份首稿，随后在两个账号各自原会话完成两轮实际候选交叉复核，并完成末次文字对齐核验；两路均支持定稿，不把独立起草算作审查。产品代码与真实设备验收另行进行。

快速阅读：产品体验看§2；架构与实体看§3–4；连接与调度看§5–6；可靠性核心看§7；权限和数据看§8–10；运维与施工看§11–12；验收看§13。

## 1. 推荐结论与现状边界

推荐继续采用单仓 TypeScript 模块化 Gateway，把控制面作为 Gateway 的职责集合，新增可独立安装的 Agent Host；Host 主动连接 Gateway，调度器只负责选择执行位置、资源预留与有界编排，原生发送仍由既有 AgentInput／PersonalDispatch 两条领域链授权。

个人、自部署团队和云端使用同一套领域规则。个人单进程部署使用本地 SQLite；多副本部署采用 PostgreSQL、数据库持久队列和对象存储。连接 hub 可以随 Gateway 同进程运行或独立扩容，不获得业务派发权。托管执行采用现成 IaaS 独立 Linux VM 运行同款 Host，不在本专项自建虚拟化平台。

Anyvia 保持两条产品主线：

人从手机、电脑、手表等 Surface 提问，Anyvia 将工作送到已授权的 Agent。

Agent 回调 Anyvia 获取上下文、资料或决定；Anyvia 在已有授权内回答，必须由本人决定的请求进入人工审批。记忆、授权与沟通记录贯穿两条线。

自动调度不等于让一个新的“总 Agent”接管所有上游工具。确定性调度器根据能力、位置、授权、容量与预算选节点；模型可以建议执行计划，不能决定自己拥有哪些权限。

### 1.1 本轮现状证据索引

源码初读基线为 e47ba3dff0923202bcdbefa6bde1bbc44e5a416a，包含其他任务的 dirty 工作。定稿时HEAD为 f7196890767e3fe377f2c90d6053d22583e8281c；所引用核心文件经逐项哈希核对未漂移。没有把旧方案中的构建、签名、平台记录当作该基线验收。

| 编号 | 源码核对事实 | 证据 |
| --- | --- | --- |
| E1 | 固定 instance/revision/target；随机 RPC requestId；传输失败保留不确定性 | [packages/connector-api/src/http.ts](../../packages/connector-api/src/http.ts) |
| E2 | 启动静态允许列表最多32项；Owner不能提交任意URL/token；来源身份三元组匹配 | [apps/gateway/src/adapters/external-connectors.ts](../../apps/gateway/src/adapters/external-connectors.ts) |
| E3 | Codex限本机stdio/loopback及专用runtime；workspace摘要不等于完整内容摘要 | [apps/gateway/src/adapters/codex-target.ts](../../apps/gateway/src/adapters/codex-target.ts) |
| E4 | 项目/会话输入队列，创建及append失败可能delivery_unknown；原生接受后还须核对终局 | [apps/gateway/src/modules/agent-input/application/dispatcher.ts](../../apps/gateway/src/modules/agent-input/application/dispatcher.ts) |
| E5 | 输入持久表及device/identity正文隔离；构造器全表恢复dispatching；rowid及MAX(position)+1依赖 | [apps/gateway/src/adapters/sqlite/agent-input.ts](../../apps/gateway/src/adapters/sqlite/agent-input.ts) |
| E6 | 授权、预算、一次性permit、unknown/reconcile、1–4个原许可组合写；最终write必须同步 | [apps/gateway/src/adapters/sqlite/personal-dispatch.ts](../../apps/gateway/src/adapters/sqlite/personal-dispatch.ts) |
| E7 | 同机进程写者互斥，不证明不存在旧的非参与写者 | [apps/gateway/src/runtime-writer-lease.ts](../../apps/gateway/src/runtime-writer-lease.ts) |
| E8 | 连接身份及revision/epoch/quarantine反回退约束；不是SaaS租户隔离 | [apps/gateway/src/adapters/sqlite/personal-connections-schema.ts](../../apps/gateway/src/adapters/sqlite/personal-connections-schema.ts) |
| E9 | ACP本地路径和可执行文件pin不证明OS隔离 | [apps/gateway/src/gateway/personal-acp-config.ts](../../apps/gateway/src/gateway/personal-acp-config.ts) |
| E10 | OpenClaw私有配置认证，TLS或literal loopback入口 | [apps/gateway/src/gateway/personal-openclaw-config.ts](../../apps/gateway/src/gateway/personal-openclaw-config.ts) |
| E11 | 进程内start/stop/drain管理，不是分布式worker池 | [apps/gateway/src/gateway/workers.ts](../../apps/gateway/src/gateway/workers.ts) |
| E12 | personal vault固定单机owner身份；同步operationClock作用域不能直接跨await共享 | [apps/gateway/src/adapters/sqlite/personal-vault.ts](../../apps/gateway/src/adapters/sqlite/personal-vault.ts) |

同时参考[Connector API说明](../../packages/connector-api/README.md)、[外部Host说明](../../examples/connector-host/README.md)与[既有架构方案](2026-09-29-modular-open-source-foundation.md)。其中：host文档规定进程内去重、重启换revision；OpenCode试验确认了部分控制接受与真实provider失败，完成输出仍未验证。不能据此称第二真实Agent完整成功。

本会话已运行4个相关测试文件／58项并全部通过；它们只覆盖本地契约／逻辑。附件未提供完整vault、审批接线、所有repository和host服务端实现；也未证实通用节点注册、反向连接、跨节点调度、多租户公网闭环。

### 1.2 对参考建议的裁决

主动出站、设备与执行节点分离、固定与自动选择、会话粘性、本地工作区保留、unknown不跨机重跑，均采纳。补正四点：

Gateway不是只存目录的转发器，还必须拥有业务授权、接收、预算、回执和恢复权威。

“每台机器多个Agent”必须落实为独立实例、账号代理权限、容量及隔离边界，不能按品牌名路由。

单机／云端存储可替换意味着领域事务语义一致，不能机械替换SQLite驱动。

远程执行会增加不可原子化的网络窗口。本文明确其授权排序点与保守恢复规则，不承诺分布式恰好一次副作用。

## 2. 用户体验、协作与完成定义

| 场景 | 用户行为与预期结果 | 完成条件 |
| --- | --- | --- |
| 个人多电脑 | 指定“家中Mac的Codex”，或让系统在授权节点池选择；展示选中节点、Agent、工作区和计费路线 | 输入只进入所选实例；原生结果与产物可追溯；重连不重复执行 |
| 手机续问 | 打开已授权会话、看上一turn、追加问题；原电脑睡眠时显示等待原节点恢复 | 保持同一原生会话绑定，不暗中换机器或伪造连续历史 |
| 远程审批 | 展示真实请求的对象、动作、参数、影响、来源和期限；选择原生支持的决定 | 分清“决定已记录”“已送原生”“原生已确认”；过期卡片不能批准新请求 |
| 多成员多项目 | 个人空间与团队空间并存；显式共享节点、实例账号、checkout与会话 | 成员只使用被授予的资源；并发输入有确定顺序；历史正文不因加入团队公开 |
| 第三方接入 | 安装发布的合同／testkit，在仓外实现Host或connector | 不导入Gateway内部代码；通过声明能力的正反例，真实控制单列验收 |
| 托管工作区 | 用户选择托管位置、资源规格、期限与账单来源 | 独立VM隔离、预算可执行、产物可导出、停止及删除可核对 |
| Agent回调 | 在同一native请求上索取上下文或决定 | 授权内可由Anyvia代表回答；需要本人确认时保留真实人工链 |

managed表示控制归属，isolation表示隔离强度，二者分列。

managed：Host拥有专用runtime／可靠原生控制通道、执行账本及生命周期管理；所有Anyvia写入经过同一受控入口。是否可中断、恢复、硬限制资源仍按实际能力判断。

unmanaged：用户原有交互实例或仅被观察到的会话。默认支持观察与本地handoff，不默认允许远程append、审批或进程接管。

原会话转入控制须同时证明完整sourceIdentity、原生目标及账号归属，取得操作grant，并排除旧写者竞争。原生不支持认领／排他或无法核实政策时，保留unmanaged；可经用户选择创建新managed会话并附可授权的上下文，不称无缝迁移。

对受限设备，E4中的read-only／approval-never／network-disabled与create-receipt证据要求继续有效。新增“支持远程审批”不会自动放宽旧受限设备政策。

新任务默认本人私有，已认证为同一用户的其他设备仍须取得会话read／append grant。旧数据继续保留原device/identity可见性，不能用猜测的账号映射扩大访问。团队会话必须显式选择共享范围；分享前展示历史正文、附件及模型可能引用的上下文。管理租户的角色不自动获得个人会话正文。

同一会话的普通append串行，提交携带预期会话修订及所见turn。两个成员同时提交时原子分配position；基于过期上下文且可能冲突的输入返回CONTEXT_STALE或经明确策略排队，不静默拼接。对正在等待的原生审批，专用决定通道可在该turn内响应，不能被普通append队列堵住。

## 3. 架构、所有权与部署

图中的双向连接通过Host发起的出站通道完成；边缘节点不开放公网端口。Agent回调先经Host认证与规范化，再回到原业务链。

| 组件 | 拥有的职责 | 不拥有的权力 |
| --- | --- | --- |
| Gateway／control plane | ActorContext、tenant/space目录、grant、业务账本、记忆边界、审批和回执 | 不读取任意本机目录，不保管本机Agent账号密钥 |
| Scheduler | 候选过滤、公平队列、placement、容量／checkout预留、有限DAG推进 | 不直接发prompt、不自授权限、不认定原生成功 |
| Hub／relay | 认证连接、会话代际、流控、消息投递、断点续传 | socket ACK不能结算任务；连接目录不能授执行权 |
| Agent Host | 节点身份、持久inbox、单写者、connector监督、工作区与产物边界 | 不改核心数据库、不修改grant、不选择未经授权的计费路线 |
| Connector | 归一化Target/Session/Turn/Receipt，返回真实能力与证据 | 不代替OS隔离、不绕Host写native、不把观察能力变成控制 |
| Surface | 提问、查看、可信人工决定和呈现 | 不相信客户端自报tenant/角色；不以语音识别代替人工授权 |
| 托管资源适配器 | 申请、检查、停止、删除VM并提供资源计量 | 不派发Agent任务，不因创建VM而获得工作区／账号权限 |

**技术选择：**保留仓库既有TS／Node工具链与contracts/client/connector-api边界；新增Host wire合同；WSS为常态、HTTPS长轮询为同语义后备；SQLite使用本地持久盘，云端选PostgreSQL 17受维护补丁线及pg适配器（具体补丁锁定在实施候选中；本方案不称其为最新大版本）；产物通过S3兼容接口／本地文件适配器保存。具体补丁与依赖锁由实施候选验证，不沿用历史文档中的“最新版”结论。

个人部署：一个Gateway进程、SQLite、同机或多台远程Host。团队自部署或云端：同一Gateway核心多副本，共享一个PostgreSQL写主；hub可独立进程扩容。所有写用例仍依赖相同事务端口；单体与多副本不改变授权、unknown、审批或协作语义。

不引入Kafka、Redis业务队列、Temporal、全量event sourcing、跨区域多主、默认Kubernetes或任意npm插件市场。现有规模没有证明这些复杂度的收益；DAG由数据库内有限任务关系表达，通知可以丢，业务状态不能依赖通知保存。托管执行使用现成独立VM，不自研Firecracker调度与镜像平台。

```mermaid
flowchart TB
  UI["Web / 手机 / 桌面 / 弱屏 Surface"] --> API["Gateway：认证、对象授权与业务用例"]
  API --> SCH["Scheduler：选址、容量、公平队列与DAG"]
  SCH --> ORIGIN["AgentInput / PersonalDispatch：唯一派发授权"]
  ORIGIN --> DB[("SQLite 或 PostgreSQL：权威账本")]
  ORIGIN --> HUB["连接 Hub：投递与重连"]
  MAC["Mac Agent Host"] -->|"主动 WSS / HTTPS"| HUB
  WIN["Windows Agent Host"] -->|"主动 WSS / HTTPS"| HUB
  LIN["Linux / 托管 VM Agent Host"] -->|"主动 WSS / HTTPS"| HUB
  MAC --> C1["Connector + 本机 Agent + 工作区"]
  WIN --> C2["Connector + 本机 Agent + 工作区"]
  LIN --> C3["Connector + Agent + 隔离工作区"]
  HUB -->|"身份绑定的回执和审批请求"| ORIGIN
  API --> OBJ[("授权产物存储")]
```

箭头表示连接发起与职责关系；连接内指令与回执是双向的。手机、手表和显示屏默认是 Surface，并非通用代码执行节点；电脑可以同时安装 Surface 和 Host，但二者身份与凭据分开。

## 4. 关键不变量与最小持久模型

### 4.1 必须由合同与数据库共同保证的不变量

一个 execution node 身份只属于一个 tenant。跨租户不得复用同一个 Host 身份或个人账号；同一物理机需要多租户时，运行隔离VM与独立Host，分配不重叠的硬资源配额。物理宿主容量由可信基础设施层控制，不能让多个Host分别把整机容量报给不同tenant而超配。tenant管理员也不能直接读取用户私有正文。

tenant_id是安全及账务归属；space_id是tenant内协作范围，两者不可互换。

发现节点、观察会话、声明能力和连接成功均不授予控制权限。

每次native副作用永久属于AgentInput或PersonalDispatch的一条原链；task/attempt只是编排与执行位置，不产生第三个派发权威。

已固定的node、实例、workspace、原生session不得原地换绑；换位置必须创建新attempt及适用的新原链记录。

至少一次传输依靠持久幂等收敛；不承诺无法幂等的外部Agent恰好执行一次。

unknown是证据不足。超时、断网、租约到期、查不到历史均不能作为未执行证明。

预算、物理容量、checkout写锁分别核对；任何一种释放不自动释放另两种。

已接受原生副作用不能由fencing、撤权、取消或数据库回滚撤销。

终局回执不可覆盖；重复同值幂等，冲突进入隔离核查。

旧备份不得复活grant、permit、审批、cursor或旧派发权威。

### 4.2 逻辑schema

以下是必须持久化的逻辑结构，落实时优先扩展既有表／vault对象，不为每行另造一份同名事实库。租户内实体主键均为(tenant_id,id)；跨表外键必须包含tenant_id。新ID默认随机UUID，原有ID原值迁移。表内还需通用created_at、updated_at及适用的revision。

| 实体 | 最少字段／约束 |
| --- | --- |
| tenant / user | tenant：id、status、home_region、home_generation、policy_revision；user：id、issuer、subject、status，issuer+subject唯一 |
| membership / space | membership：tenant_id、user_id、role、status、revision；space：tenant_id、id、owner、visibility、policy_revision |
| client_device | tenant_id、id、user_id、installation_id、key_thumbprint、trust_profile、credential_generation、revoked_at |
| execution_node | tenant_id、id、owner、enrollment_key、node_generation、host_boot_id、os/arch、trust_profile、approved_manifest_digest、draining/revoked状态 |
| node_connection | node_id、connection_epoch、hub_id、transport、lease_until、最后已持久化的双向cursor；只描述当前连接 |
| agent_instance / capability | node_id、instance_id、provider、connector_id、connector_revision、account_owner、billing_route_ref、manifest_digest；声明／管理员批准／实测能力分开 |
| execution_profile | space_id、可选节点池、允许provider/model／计费路线、workspace规则、隔离要求、默认资源／期限；用于新任务自动选择 |
| workspace_checkout | space_id、node_id、local_root_ref、repo_identity、branch/ref、base_commit、local_fingerprint、dirty_state、checkout_generation、mode、owner |
| task | space_id、actor、device、client_request_id、request_digest、visibility、input_ref、execution_profile、fixed_target、约束、deadline、budget_ref、parent/root、编排状态 |
| attempt | task_id、ordinal、不可变node/instance/revision/checkout、placement_revision、调度claim及fence、资源reservation_ref；一个task最多一个未核清的效果执行attempt |
| origin/effect关联 | effect_id、origin_kind、origin_id、operation、suboperation_index、depends_on_effects、required_for_completion、target_kind及类型化目标、authorization_scope、authorization_refs、binding_digest；原链拥有写入权，不能从task状态自行生成许可 |
| native_session / turn | 原agent_sessions及适配映射扩展node/instance/revision/checkout、managed状态、sourceIdentity；turn包含native_session、native_turn_id、position、origin/effect_ref及结果引用 |
| resource_reservation | owner_kind及原链owner_ref、可选native attempt、allocation_ref、资源向量、session/checkout占用、claim_until、effect_started、released_at；前置资源预留不依赖尚不存在的attempt，native预留才必须绑定attempt；有效写占用具有唯一约束 |
| event / delivery_record | event_id、origin、aggregate_revision、stream_id/seq、payload_ref/hash、有效期、持久ACK；delivery_record只运输原链已产生的消息 |
| receipt | effect、完整目标、native_session/turn/request、phase、outcome、evidence_ref/digest、producer身份、成本证据；终局唯一并防冲突 |
| task_dependency / hosted_allocation | 前者：root、predecessor、successor、dependency_policy；后者：allocation_id、resource_incarnation、独立操作请求ID/effect、云账号／区域／资源ID、镜像／规格／卷、期限、desired/observed状态、计量来源、cleanup_mandate、cleanup_obligation、责任主体及迁移代际 |
| approval | 原生请求完整绑定、request_revision、参数及选项摘要、expires_at、actor_required、decision、decider、delivery_state、native_ack |
| grant | subject、resource、actions、purpose、instance/account/workspace范围、record_revisions、source_refs、disclosure_scope、额度、有效期、revision与撤销边界；沿用现有原链授权 |
| artifact / secret_ref | artifact：tenant/space/task、对象key、bytes/hash、media_type、visibility、source_refs/revisions、disclosure_scope、状态；secret_ref：node／托管信任域、opaque_id、用途、账号归属、revision，不含秘密值 |

恢复资料另持久化 membership/device/grant 的连续变更水位，以及独立于内容TTL的 content_deletion(deletion_id、对象及版本范围、租户关闭边界、确认水位)。授权快照记录 snapshot_id、主体、authority、authorization/projection generation、stream_id、固定base_seq和有界物化页。它们是原业务事实的恢复证据和投影，不是新派发权威。

必要唯一约束包括：

(tenant_id, actor_id, client_request_id)：重复提交必须相同摘要。

(tenant_id, task_id, ordinal)及每task唯一未核清效果attempt。

(tenant_id, origin_kind, origin_id, operation, suboperation_index)：唯一effect。

(tenant_id, stream_id, seq)和(tenant_id, event_id)：传输／事件去重。

原生定位使用完整node+instance+connector_revision+checkout+native_session；native ID或品牌名不能单独作全局键。

session append占用、checkout写占用和所有资源计数在同一事务中校验；普通append与原生审批决定按操作类别协调，不能互相误锁。

origin关联落库时以agent_messages和personal_dispatches作为两个可空主外键，并以CHECK保证恰有一个；AgentInput的steer等动作另带原agent_actions外键，不能只存无约束的字符串引用；authorization_refs使用带tenant外键的关联结构，校验去重与最多4项，不能仅靠一段任意JSON绕过引用完整性。

授权参数摘要使用版本化、无损规范编码：保留字段存在性、类型和数组顺序；新协议金额、累计序号及代际大整数用十进制字符串，域内用BigInt／数据库整型精确运算。旧request_hash和canonical算法保留原版本，不通过重新序列化改写历史身份；超出旧协议安全数值范围的请求明确拒绝。

### 4.3 各类代际的分工

| 标识 | 变化时机 | 防止的问题 |
| --- | --- | --- |
| authority identity／authorityEpoch | 既有权威变更、隔离恢复或迁出切权威 | 旧控制面继续授权；不是每次worker重启都变化 |
| vaultGeneration／restrictionSequence | 沿现有vault恢复、限制及撤销规则推进 | 旧资料／grant／permit继续生效；具体既有触发规则须补读完整实现 |
| node_generation | 节点撤销、重配对、凭据安全重置 | 旧节点身份再次连接 |
| host_boot_id | Host进程启动 | 识别运行期变化，不代表新的业务权限 |
| connector_revision | 原生adapter／实例进程重建 | 把新runtime误认成旧会话控制者 |
| connection_epoch | 服务端接纳新连接 | 旧socket继续控制；网络重连不自动改变原生实例revision |
| claim_fence／resource_fence | 数据库重新授予调度claim或资源占用 | 旧调度worker／Host开始新的交付 |
| record/grant revision | 对象内容或授权变化 | 使用陈旧参数／权限 |

数值大小只能在同一identity及作用域比较。随机revision不作大小比较；不同代际字段不合并。旧连接上的证据可经新认证通道补传，但旧控制指令不能因此重新有效。

PersonalDispatch涉及vault的签名绑定、撤权消息、代际缓存及搜索缓存显式使用(tenant_id, vault_id, authority_id)作用域；vault_id由服务端从原记录解析，不信任客户端任选。AgentInput使用自身authorization_scope及授权修订，不伪造vault字段。

## 5. 节点注册、出站连接与运行生命周期

### 5.1 配对与身份建立

采用OAuth Device Authorization式配对流程，设备码与用户可见验证码分离，遵守到期、轮询间隔及slow_down；依据[RFC 8628](https://www.rfc-editor.org/rfc/rfc8628)，具体Anyvia节点签发合同为本次计划。

Host安装后生成本地非导出优先的enrollment密钥；展示Gateway地址、节点名、验证码与公钥指纹。私钥存OS安全存储；无安全存储的平台使用最小权限受保护文件，并标注信任等级。

用户在可信Owner域登录并完成必要的二次认证，核对指纹，选择已有tenant、节点归属和可加入的space。服务端验证成员资格；请求JSON中的tenant只作为选择值，不能决定认证身份。

服务端创建待启用node绑定，一次性bootstrap凭据仅用于该公钥、该node的注册；设备码最长10分钟、bootstrap最长5分钟，成功即消费。

Host证明持有私钥后获得客户端证书。配对不授Agent执行权：本地先登记可执行文件／版本／workspace／账号引用，管理员再批准manifest及资源共享。

节点证书默认24小时，提前8小时开始抖动续期；换钥必须证明旧密钥或重新配对。证书轮换不改变native session或connector revision。节点长期离线后可用仍有效的enrollment身份完成挑战更新；已撤销身份不能自助恢复。

连接选[TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446)＋客户端证书认证；副作用请求禁用0-RTT。TLS保护端点间通道，不能提供应用幂等或正文E2EE。若入口代理终止mTLS，必须验证客户端证书、清除外部伪造身份头，并经私网受认证链路把结果交给Gateway；业务层从认证结果构造ActorContext。

信任根轮换使用签名的CA集合、有限重叠期与最小允许代际；旧CA、节点证书及活连接同时撤销，不能仅更新配置文件。服务器证书按标准校验，不允许“跳过TLS验证”作为企业网络后备。

### 5.2 握手与消息流

Host主动连接443端口的WSS节点入口。握手携带支持的协议范围、Host版本、boot_id、manifest摘要、资源快照和已持久化双向cursor。服务端查node绑定及撤销状态，CAS更新connection_epoch，返回协议交集、服务端时间、帧／速率限制及待核对effect清单；旧socket不能再申请执行授权。

新的Host wire命名为anyvia.host/1。现有anyvia.connector/1继续供旧HTTP connector使用；跨进程持久effect与原生审批通过显式协商的connector扩展实现，不假装旧六项handler已有这些能力。缺必须能力时返回PROTOCOL_INCOMPATIBLE并显示原因，不能静默降级成无账本控制。

既有Personal的connectionId保留其原业务含义；它不直接映射成此次WSS socket ID。逻辑连接绑定、node identity和传输connection_epoch分开保存。

WSS被企业代理阻止时，使用同一证书认证下的HTTPS长轮询：下行poll最长25秒，上行POST传receipt/ack，使用完全相同的effect、cursor、幂等及授权规则。HTTP CONNECT代理凭据留本机；TLS检查网络须为该入口提供可通过的受批准通道，不取消证书校验。失败时保持离线，不反向开放公网端口。

### 5.3 心跳、背压及断点恢复

以下数值是可配置的计划默认值，不是现有性能事实；放宽需同时验证资源边界。

| 参数 | 默认规则 |
| --- | --- |
| 心跳／陈旧判定 | 25秒心跳，75秒无有效心跳标为不可新调度；心跳丢失不等于原生停止 |
| 重连 | 1–60秒指数退避＋full jitter；稳定连接30秒后重置退避；尊重Retry-After |
| 帧／消息 | 帧64KiB，单条组装JSON最大1MiB；禁用压缩或按解压后大小再限额；组装条数及期限有界 |
| 并发／内存 | 每节点最多16个未确认控制信封，发送缓冲4MiB；流式文本16KiB一块，信用窗口1MiB |
| 速率 | 控制20条/秒、突发60；数据4MiB/秒、突发8MiB；租户另设聚合配额 |
| 大文件 | 走独立HTTPS分块上传，不能阻塞心跳、撤权或审批；控制消息含引用和摘要 |
| 本地journal | 默认1GiB；预留10%给回执、撤权和终局。到高水位停止新任务，不删除未核清effect来腾空间 |
| 断点过期 | 增量事件默认保留30天；cursor过期返回reset_required，重建授权快照，但不清空执行幂等墓碑 |

ACK仅确认接收方已持久化，不以“已写socket”或“已放内存队列”确认。双向stream独立排序；乱序帧暂存有界窗口并要求补缺，不能跳过空洞推进cursor。正文流可以合并展示更新，但审批、授权、原生接受与终局事件不可丢弃或合并成最后一条。

每条stream由服务端分配唯一stream_id，绑定tenant、目标node或可见域、方向及stream_generation；node_commands只是类型，不能用作多节点共享主键。Surface使用当前主体可见域的独立投影序号，不能过滤全局序号后等待不可见事件。原控制流正文因撤权／到期不能再传时，用经认证且绑定原seq/event/digest的非执行标记补齐运输空洞；该标记不含正文，不是native accepted或not_executed证明，也不释放预算／锁。

Host睡眠前尽力发送draining；意外睡眠仍以心跳判断。唤醒后重新握手、核时间和代际、检查旧运行进程与journal，再恢复新任务准入。不承诺手机能远程唤醒任何电脑。

断网时不能获取新的远程执行授权；已经native accepted的任务按原生能力继续，其进度与回执落本地journal。原生若需要后续审批则等待或按真实原生超时结束，不能默认同意。本地操作可通过本地Gateway创建新的本地归属任务，但不能同时接管云端已有任务；两套部署没有隐式多主。

## 6. 固定、自动调度与有界编排

### 6.1 调度与两条原链的结合

新自动任务先提交待选址意图：task记录用户请求、约束、权限范围和幂等键，但尚无native发送许可。该task队列只提供placement候选，不能被hub直接派发。

native前置条件齐备后，Scheduler选定位置并原子预留，在同一事务创建attempt及相应原业务链绑定：

用户向Agent提问，使用AgentInput原队列／命令用例。

个人代表回调、资料回应、原生决定等，使用PersonalDispatch原意图／grant用例。

现有已经固定project或host/connection/session的记录，其绑定直接成为硬约束，不能先入队再改host。

Host完成无副作用准备后，原链再执行最终授权／预算准入；不能在VM尚未准备好时提前消费30秒permit。

任务接受、placement和原生接受是不同状态。对既有固定队列生成task索引属于兼容投影，不重新执行原命令。一次实际write如果需要E6中的多个原许可，保留一个effect与最多4项authorization_refs；全部同scope且均通过验证，只发生一次handoff，不新发一轮permit。

缺少VM或checkout时task进入waiting_prerequisite，尚不建立native attempt。资源配额先按原PersonalDispatch前置意图预留；基础设施Create核实后，Host注册、manifest批准与workspace创建依次完成，才原子建立完整不可变native placement。失败分别核对已成功的前置效果、清理义务及费用，不因未开始append就认为整项任务无副作用。

### 6.2 选择规则

fixed绑定node＋实例＋checkout。不可用时等待、到期或由用户另发新工作，不能自动改为云端。

auto仅对新任务或已确证未发生原生副作用的候选有效。硬约束先于打分：

tenant、space、actor及当前grant交集；

provider/model、账号代理权限、明确允许的计费路线；

node、connector及工作区版本／身份，协议和必要能力；

OS/架构、CPU/RAM/GPU、进程数、磁盘、网络与执行隔离要求；

数据驻留、是否允许云端处理、密钥所在信任域；

会话粘性、checkout写锁、DAG前驱和deadline；

节点在线、未drain／撤销，资源可强制程度满足任务要求；

调用数、任务／成员／租户预算可预留。

候选的健康和能力信息必须有有效时间。Node自报容量只能在管理员批准的上限内减少或更新可用量，不能提高授权额度。

通过硬约束后用确定性评分：40%预计排队时间、30%数据局部性、20%健康可靠性、10%已知成本；归一化范围和策略版本持久化，同分按稳定node ID。未知价格不能当零；用户明确指定账号／模型时不能为低价改route。保存候选排除原因和选择依据，供UI解释“为什么选这台”。

### 6.3 原子预留与锁

候选采样可在事务外；提交时必须重新核对，在一个短事务中完成：

锁定当前task、相关租户／用户配额及资源计数。

CAS确认task尚无其他活跃attempt，原grant及绑定未变。

条件更新node／instance资源：used + requested <= approved_capacity。

取得session append占用和checkout写占用，写入attempt及原链记录／事件。

一次提交；任一步失败整体回滚，不发送native调用。

SQLite使用短BEGIN IMMEDIATE；PG使用行锁、唯一约束和CAS，队列争抢可用[FOR UPDATE SKIP LOCKED](https://www.postgresql.org/docs/17/sql-select.html)。锁按§10.2规定的全系统顺序取得，避免相互倒序；死锁／序列化失败只重试尚无外部副作用的数据库事务。SQLite的单写者和PG的SKIP LOCKED都不会自动实现这里的完整调度不变量。

调度worker claim默认15秒、5秒续约，用于重启后换worker。它不是原生运行租约。短期placement若从未释放执行票据可安全撤销；已释放票据的reservation则必须等待过期且取得足够未执行证据。存在unknown时保留session／checkout风险占用和费用责任，不按lease到期直接复用。

一个checkout默认同时最多一个写任务。 只读并发必须有只读挂载／等效实测证明。Git worktree共享对象库不等于共享写目录安全；Git后台操作、分支切换也纳入锁。用户手动编辑无法由数据库锁强制禁止，检测到并发变更时暂停涉及该目录的自动写入并报告冲突。

### 6.4 公平、成本和DAG

采用持久化分层Deficit Round Robin：先tenant，再space／成员，最后按任务优先级与FIFO选取。权重默认1；按预估slot-seconds计费信用，并以实测有界校正。交互任务优先，后台任务每等待60秒老化一级，最高到交互级；不允许调用方自报系统最高优先级。为审批／取消／receipt保留控制通道容量，不让新任务洪峰饿死正在运行的任务。

大资源任务等待超过5分钟后，若它在空闲节点上本可满足，则为它逐步保留释放的slot，限制backfill，防止小任务无限插队。公平保证以“资源和授权持续可满足、运行任务有期限”为前提；缺GPU、节点离线或原生不可中断时不得承诺有限等待。

预算沿原链grant／mandate账本增加tenant、任务树等限额校验，同一个effect的实际消费只入账一次；各层限额引用同一charge identity，不能重复计费。unknown保留费用预留。金额硬封顶必须具备可强制的调用／token上限及价格上界；原生CLI内部消耗不可限制时，只能声明调用数／运行时限和估算费用，要求硬金额上限的任务不得准入。429、余额不足或provider拒绝不触发未授权付费fallback。

DAG默认最多64个节点、128条边、深度16、同时fan-out 8，创建时检查无环。每个子任务有独立身份、范围和期限，受同一root预算约束；模型提出的扩展不能突破已批准任务树。前驱须有原链已验证的成功执行证据和已提交产物，后继才就绪；费用待核仍占原预算，不能借推进DAG释放预留；前驱unknown则依赖分支blocked。失败策略明示为停止依赖分支或停止全图，独立分支按原授权继续。取消向下传播，但不能承诺回滚已发生副作用；补偿是新显式动作，不是改状态的副作用。

### 6.5 会话迁移边界

已存在native session固定原node／实例／checkout；同一provider在另一台电脑不等于同一会话。create回执丢失也属于unknown，native_id=null不能证明尚未创建。

仅在旧执行已停止并核清、没有pending审批／unknown、原生支持可靠导出恢复、工作区完整性与授权均满足时，允许建立新节点上的新会话绑定，保留来源会话及迁移证据。旧记录不改写。多数原生runtime若不支持完整迁移，就提供“创建新会话并附授权上下文／产物”，明确上下文与执行状态的差别。

自动换节点仅限未产生原生副作用且有可靠未执行证据的任务；新attempt、新effect、新原链记录，沿用root授权范围和总预算，不修改旧dispatch。不因“较便宜／更空闲”迁移正在运行的turn。

## 7. 投递合同、状态机与恢复

### 7.1 身份层次与唯一派发权

task_id标识用户工作；attempt_id标识不可变的native placement；effect_id标识一项由原链授权、目标与operation不可变的效果操作，native、workspace、infrastructure分别遵循其类型化目标合同；message_id/stream_seq标识运输；requestId标识一次RPC。create、append、steer、resume及审批写入按实际副作用分别持久化effect，不能藏在“准备”中。

effect.origin只能引用AgentInput原命令／action，或PersonalDispatch原dispatch；多个原许可仅是同一次write的约束集合。Scheduler不能拿着task直接调用connector。Hub只能运输原链提交的delivery_record；该记录是技术投递日志，不另设授权、预算或业务终局规则。既有attention／通知机制保持原权威，不新增另一套提醒outbox。

目标Host新增持久inbox和receipt journal；当前E1的随机requestId、现有host进程内去重都不能直接充当这些结构。现有connector仍可接入，但没有原生幂等／查询证据时只能保守unknown，不能宣称可靠重跑。

每个效果槽具有数据库唯一键 `(tenant_id, origin_kind, origin_id, operation, suboperation_index)`；消费后的原许可只能关联其原槽，不能换effect_id、operation或正文再签发一张票据。组合许可在同一事务中绑定同一个effect和摘要；任何许可若已经绑定另一个效果则拒绝。transport重传引用同一effect，不再次admit/consume。create成功后再append属于不同效果，不能拿create许可给append。

业务来源决定原链，不能按create/resume等操作动词重分配。AgentInput提问所需的create/resume/append及其action仍属于原输入链；人工申请的Host工作区或托管资源置备在PersonalDispatch新增有界动作。Agent在原生turn内执行的工具动作保留原生控制和审批，不由第二条链再次发出相同动作。所有可能有副作用的操作均不属于无副作用prepare。

目标采用target_kind判别联合：native目标绑定已存在node/instance/revision/checkout及适用的session；workspace目标绑定已存在node、授权root/repo、预分配checkout_id/path及fence；infrastructure目标绑定预注册服务主体、allocation_id、云账号、区域与规格摘要。后两类不填写未来node/session占位值，创建结果不能原地改写其原effect目标。仅native操作适用Host prepare和native状态表；基础设施适配器仍由原PersonalDispatch授权，生命周期记录只保存证据，不成为第二许可账本。

### 7.2 五个不同的生效点

| 点 | 原子事实 | 可以向用户表示什么 |
| --- | --- | --- |
| L1 请求接收 | task／幂等键在领域数据库提交；固定旧链同时保留原命令身份 | “已排队”，还不是native accepted |
| L2 位置预留 | attempt、容量、session／checkout占用及对应原链绑定同事务提交 | “已选节点／等待准备” |
| L3 远程执行授权 | 原链复核当前授权、预算、代际；单次消费原permit或把原输入置dispatching；同事务持久化唯一执行信封 | “已授权交付”，尚不能称执行 |
| L4 原生接受 | Host校验匹配的原生接受回执，持久化native session/turn/request及effect映射 | “原生已接受”；实际工具开始时间仅在原生可观察时另记 |
| L5 业务完成 | 原链在事务中接纳可信终局证据、处理预算；必需产物提交完成 | “完成”；费用证据未齐则另显待核 |

Host的receivedACK位于L3与L4之间，只说明inbox已落盘。Host的handoff_intent说明准备越过外部副作用边界，也不等于原生接受。真正执行发生在外部runtime，Gateway不能为它制造一个不存在的全局事务线性化点。

### 7.3 完整投递过程

Host收到准备请求，验证node／实例／checkout、剩余资源和本地单写者，持久化prepare结果。prepare不得创建原生session、恢复会引发动作的runtime或写用户文件。

原链在L3执行最终授权。Personal的admit、consume及最多4项原许可检查仍只进行各自一次；有效期受原grant、原permit及业务TTL共同限制。新的远程票据最长10秒，不延长现有30秒permit。

同一个权威事务保存原effect和可重传的信封引用。payload仍由原vault／授权对象管理，不在通用消息表另存一份无权限明文。提交后才返回／发送；数据库回滚不会发送。

Host验证签名票据及完整binding，将相同effect＋digest持久化到本地inbox。重复同值返回原状态；同ID不同值拒绝并告警。

Host先检查当前实例、resource_fence、已知撤销与票据期限，以本地CAS并fsync received → handoff_intent。fsync完成后，在真正控制原生I/O的唯一写入口再次检查以上条件及当前期限；最终校验后不得插入异步排队、连接准备或其他阻塞准备，底层SDK不得透明重试副作用请求。校验失效则拒绝write；仅在所有写者及journal连续性可证且已永久封禁同effect时记录not_executed，否则unknown。休眠、重启、fsync超时或无法证明时间仍有效时不得沿用旧检查结果。

原生接受或终局证据先写Host journal，再补传Gateway。Gateway以原effect绑定验真，更新原链并持久ACK；只有确认后的技术传输副本可按保留策略清理。

E6的同步最终write不能直接改成网络await。 本地已有同步handoff边界保留；远程部署新增的L3是原权威允许执行的排序点：撤权事务排在L3前则阻止授权；排在L3后，票据可能已交付，不能保证召回。Host最终校验缩短风险窗口，不把它包装成跨DB／WSS／Agent原子事务。

10秒限制约束受控Host的最终handoff许可，不是原生副作用完成时限。票据同时校验服务端期限与包含睡眠的单调时间估计；时钟回退、时间不确定或恢复后的旧票据均拒绝新handoff。上游不执行自身deadline时，不承诺网络内请求或已接受工具在该时刻自动失效。

同一信封可在新连接上重传，但必须保持effect／原链／目标及payload摘要不变；仅运输层connection_epoch更新。重传不是重新consume许可。 旧实现若没有在L3事务内保存可恢复信封，许可已消费但响应丢失时只能保留unknown，不能事后补造“已持久化”的证据。

重传正文前再次检查当前目标、权限、原期限及恢复隔离状态；观察到撤权或过期后，仅允许发送ID/摘要/核对请求，不再下载或发送正文。信封中的payload由原权威对象解引用，技术投递表不得保存可绕权限长期下载的副本。已进入网络或设备缓存的字节不能保证收回。

传输epoch不参与不可变effect签名摘要；effect签名覆盖所有业务绑定、operation、payload摘要及原始deadline，运输外层单独认证。重连只更新外层connection_epoch，不改签名业务内容、不续票据。新Host启动必须先恢复journal、核对当前authority与实例后才能申请新handoff；休眠后使用旧票据一律拒绝。受控supervisor必须覆盖其所有native写入口，否则不能提供not_executed或一次handoff保证。

### 7.4 状态迁移及原链映射

effect、原消息/action与task三层分别聚合。create成功只结束自身effect，原链事务固化native session并将输入保持／恢复queued；resume成功只更新会话可用性。后续append另建effect并重新校验授权、原生策略、可追加性及期限。只有该输入的append获得匹配native turn，消息才delivered；对应turn终态才completed/failed。steer与审批按各自action/dispatch合同归并。持久化依赖关系和必需效果，task成功还须汇总必需效果及产物；单个子效果成功不能提前完成task。

| task／执行观察状态 | AgentInput映射 | PersonalDispatch映射 | 允许的后续行为 |
| --- | --- | --- | --- |
| waiting_placement | 尚未建立新的原命令；旧固定命令除外 | 尚未建立新的固定派发 | 选址、到期、取消；无native调用 |
| reserved / prepared | queued | pending | 检查准备条件，再由原链授权 |
| authorization_committed / received / handoff_intent | dispatching | admitted且原permit已消费 | 同effect传输／查询；禁止生成替代副作用 |
| session_created / session_resumed | 固定／核对session，提问仍queued | 仅结束对应操作effect | 等待独立append授权，不完成提问 |
| turn_native_accepted / running | 对应append匹配turn后delivered | admitted，另存原生接受证据 | 查询原turn，等待终局／原生请求 |
| awaiting_approval | 原链原状态＋审批关联 | 原链原状态＋审批关联 | 只处理精确原生请求，不自动允许 |
| turn_succeeded | 对应turn成功才completed；task另核L5 | acknowledged；费用未齐时保留原状态及已验证execution_confirmed证据 | 返回结果；billing_pending不得冒充原链已完成结算 |
| native_failed | failed，并保留暂停语义 | failed | 展示真实失败；是否另起任务需原策略授权 |
| unknown | delivery_unknown | unknown | reconcile；禁止自动跨节点或同节点重跑 |
| proven_not_executed | 原链新增受证据保护的原因／恢复用例 | 保留failed＋not_executed原回执 | 仅该effect终局；核所有前置效果及原会话粘性后才判定后续 |
| cancel_requested | 保留原执行状态及取消请求 | 同左 | 请求原生取消，未确认前不宣称已停 |
| cancelled / expired且证明未交付 | 沿原取消／到期合同 | 沿原pending取消合同 | 释放已证实无副作用的预留 |

表中的统一UI状态是投影，不能绕原链写表。原生执行终局可信但费用缺失时，先记录执行证据，释放已确认停止的物理占用；保留费用预留并显示“执行完成，费用待核”。当前Personal reconcile要求actualCostMicros，不能填假零；须扩展同一原链内的执行证据／费用结算分离，不能另建账单事实覆盖它。

create已成功而append的L3尚未提交时，恢复必须找到原session及queued输入，只在原会话继续；append被证明未执行也不能抹去create成功、自动另建session或跨节点重选。只有整项相关效果均已核清并满足§6.5，才允许新的placement；前置资源及费用分别结清。

### 7.5 每个故障窗口的处理

| 故障窗口 | 恢复规则 |
| --- | --- |
| L1未提交／客户端未收响应 | 用同client_request_id查询或同值重试；摘要不同冲突 |
| L1已提交、还没选址 | 从task队列继续选址；没有native副作用 |
| L2后Host离线 | 未释放执行票据时可撤销placement；已绑定旧会话仍不能跨节点 |
| L3提交前崩溃 | 原事务无提交即无执行信封；数据库恢复后核实，不靠超时猜测 |
| L3提交后，信封或ACK丢失 | 重传同一持久信封／查询Host；不新建permit，不重复预算预留 |
| Host已received、未handoff | 在完整单写者及未回退journal前提下，CAS为not_executed并持久拒绝以后同effect，才可作为未执行证据 |
| handoff_intent后、实际write前／中崩溃 | 即使实际可能没发，也按unknown；仅原生幂等或可靠核对可消除歧义 |
| 原生create／append接受、回执丢失 | 只查同原始binding和operation；native_id为空、lookup=null或历史截断均不证明未执行 |
| 原生结束、Gateway尚未落终局 | Host补传同一可信receipt；原链幂等提交终局和适用结算 |
| Hub／Gateway副本重启 | 重建连接目录并扫DB；只重新领取事务工作，不能重做未知native调用 |
| Host重启／connector换revision | 恢复旧journal供核对；新revision不能执行旧binding下未完成信封 |
| 旧fence的迟到回执 | 可在仅证据路径匹配旧effect并核对；不能据此恢复旧执行权或覆盖新attempt |
| 终局回执冲突 | 保留两份证据、原终局不覆写，标记requires_review并隔离相关binding |
| 节点被撤销 | 关闭活连接；通过当前管理员授权的只写核对票据提交历史签名证据，不重授旧node权限 |

not_executed的证明必须包含：所有native写者经过同一本地journal与CAS；没有非参与进程、旧日志回退或旧writer旁路；同effect已永久禁止新handoff。认证Host说“没看见任务”不够。新授权不会消除已存在unknown；人工“接受风险”也不能把未知历史改写为从未执行。

### 7.6 JSON合同示例

以下是拟新增Host协议的示意值；票据签名省略，非可执行凭据。该例为用户提问，由AgentInput原输入链授权append；PersonalDispatch沿相同运输原则使用自身原dispatch、vault_id和许可作用域。

```json
{
  "protocol": "anyvia.host/1",
  "kind": "effect.execute",
  "message_id": "msg_701",
  "stream": {
    "id": "stream_tenant_a_node_mac_down_g4",
    "type": "node_commands",
    "generation": "4",
    "seq": "187"
  },
  "transport": {
    "connection_epoch": "31"
  },
  "tenant_id": "tenant_a",
  "task_id": "task_81",
  "attempt_id": "attempt_81_1",
  "effect_id": "effect_81_append",
  "origin": {
    "kind": "agent_input",
    "id": "message_81"
  },
  "authorization_refs": [
    {
      "id": "message_81",
      "authorization_scope": "agent_input:project_9:actor_a",
      "authorization_revision": "4"
    }
  ],
  "binding": {
    "authority_id": "authority_cloud_a",
    "authority_epoch": "12",
    "target_kind": "native",
    "authorization_scope": "agent_input:project_9:actor_a",
    "authorization_revision": "4",
    "node_id": "node_mac",
    "node_generation": "4",
    "host_id": "host_mac",
    "agent_instance_id": "agent_codex_work",
    "connector_revision": "process_incarnation_c",
    "checkout_id": "checkout_9",
    "checkout_generation": "3",
    "resource_fence": "86",
    "native_session_id": "native_session_42",
    "native_request_id": null,
    "record_revisions": {
      "project_9": "2"
    }
  },
  "operation": "append",
  "payload": {
    "text": "检查此工作区的测试失败原因，只读分析。"
  },
  "payload_digest": "sha256:EXAMPLE_DIGEST",
  "ticket": {
    "id": "ticket_28",
    "issued_at": "2026-10-11T15:00:00Z",
    "expires_at": "2026-10-11T15:00:10Z",
    "key_id": "authority_key_5"
  }
}
```

Host收到后的持久ACK只含phase: received。原生接受后另发：

```json
{
  "protocol": "anyvia.host/1",
  "kind": "effect.receipt",
  "event_id": "event_990",
  "effect_id": "effect_81_append",
  "binding_digest": "sha256:ORIGINAL_BINDING_DIGEST",
  "journal_seq": "901",
  "phase": "native_accepted",
  "native_session_id": "native_session_42",
  "native_turn_id": "native_turn_52",
  "outcome": null,
  "cost": {
    "state": "unknown",
    "unit": "microusd",
    "amount": null
  },
  "evidence_ref": "host_receipt_990"
}
```

实际协议必须携带可验证签名／认证上下文，并在服务端比对完整原绑定。签名票据采用标准签名封装与固定算法允许列表、可信kid解析，不接受消息提供的任意公钥URL；签名原文及摘要编码版本必须固定并持久化，未知算法/编码版本fail closed。不能把同一未验证JSON对象在不同端重新序列化后当作相同签名原文。示例中的native_accepted不允许直接映射为completed或释放费用预算。

### 7.7 错误码与去重保留

| 新Host错误码 | 行为 |
| --- | --- |
| AUTH_REVOKED / TENANT_MISMATCH | 拒绝控制；不能换身份自动重试 |
| PROTOCOL_INCOMPATIBLE / CAPABILITY_UNVERIFIED | 阻止此能力；保留可用的观察／核对路径 |
| TARGET_CHANGED / WORKSPACE_CHANGED / FENCE_STALE | 停止新handoff，核对原绑定 |
| NODE_UNAVAILABLE / CAPACITY_EXHAUSTED | 等待；仅未产生效果的合法placement可重新选择 |
| QUOTA_EXHAUSTED / BUDGET_UNENFORCEABLE | 不准入；不切付费route |
| IDEMPOTENCY_CONFLICT / RECEIPT_CONFLICT | 保留原记录并隔离，不能last-write-wins |
| DELIVERY_UNKNOWN | 查询／reconcile，不能作为retryable failure |
| APPROVAL_EXPIRED / APPROVAL_STALE | 不提交allow；核对原请求的真实状态 |
| CURSOR_EXPIRED / REPLAY_WINDOW_EXPIRED | 重建授权快照或查历史，不把旧请求当新请求执行 |

现有target_mismatch、NativeRejected、UnsupportedCapability等在兼容适配器保留原语义，由transport映射，不无理由改旧错误码。

完整输入／结果默认保留90天，传输增量30天；这些是可由租户缩短的内容保留策略。未核清effect、费用预留及活动会话绑定不按普通TTL删除。终局effect的最小幂等墓碑保留至原authority安全退役；包含ID、摘要、终局、代际及证据引用，不保留正文。空间耗尽时停止准入，不能先删墓碑再接收旧ID。

事件GC与幂等GC独立。清理完整journal前必须已取得Gateway持久终局ACK，且保留本地墓碑／拒绝水位。冷归档只供核对；网关和Host恢复旧备份时，缺项一律不能证明未执行。

## 8. 多租户、授权与真实人工审批

### 8.1 RBAC与细粒度grant

角色采用tenant owner/admin/member/viewer，负责成员、目录与管理职责；实际执行使用细粒度grant，至少区分：

node.use、agent.invoke、account.delegate、workspace.read/write、session.read/append/steer、approval.decide、artifact.read/export、memory.read/write。

grant还要限制purpose、具体实例／账号／checkout、操作、资料修订、有效期、调用数及预算。成员能使用团队space，不等于能消费另一成员电脑上的个人Agent订阅。节点分享、账号代理、工作区访问、正文可见性是独立授权。

有效能力为“实际handler ∩ 本地允许 ∩ 管理员批准 ∩ 用户当前grant ∩ 当前隔离政策”。Node自报root、approve或新workspace不能扩大交集。服务端从登录会话／证书绑定tenant、user和node，JSON字段只作一致性检查。HTTP、WSS、长轮询、后台调度及IM均走相同应用用例；正文读取与产物下载也要检查对象授权。

调用前后有await不允许缓存永久授权。排队、L3授权、审批提交、产物提交等敏感点重新验证membership及grant修订。缓存仅用于展示或明确有界读租约，不决定发起新副作用。

云端用户认证采用OIDC Authorization Code＋PKCE，绑定稳定issuer/subject；Owner敏感动作支持passkey等强认证。浏览器用HttpOnly/Secure/SameSite会话cookie及CSRF保护，原生客户端令牌进OS安全存储；短期访问令牌、刷新轮换、登出撤销与设备撤销各自有明确范围。自部署允许本地passkey/既有Owner引导建立首位用户，不强制外部身份提供方；旧Owner token只保留受限迁移/本机运维用途，不能成为全租户通用管理员token。邀请加入tenant是一次性、到期、有目标身份约束的成员变更，退出/移除同时撤销相关grants与活订阅。

### 8.2 远程人工审批

原生请求必须由已认证connector上报，并绑定：

tenant + node + agent_instance + connector_revision + checkout + native_session + native_turn + native_request_id + request_revision + action + parameter_digest + options_digest + expires_at。

它不是Agent输出里一句“需要授权”。历史sourceIdentity匹配也不能替代当前控制权限和请求真实性。

审批路径：

Host在原生请求仍pending时记录原始结构、准确选项与证据；Gateway按原业务链持久化approval及通知事件。Anyvia的期限取原生期限与本地政策期限的较早值；原生未提供期限时明确标注Anyvia设置的期限。

Surface显示请求发起Agent、节点、工作区、账号、具体动作、参数与风险影响；模型摘要仅辅助，可展开原始结构。低能力屏只能提醒并跳转可信手机／Web，不能用不可见详情的单按钮批准复杂动作。

人工决定来自已认证用户；高风险决定要求最近的强认证／用户在场证明，CSRF、Origin、设备信任域和幂等键同时检查。ASR文本、LLM判断或Agent声称“用户同意”不是human证据。

提交时CAS pending → decision_recorded，复核当前membership、grant、期限和请求revision。重复同决定返回原记录，相反决定冲突。两台手机不能各自成功写不同决定。

决定通过PersonalDispatch原授权链送回同一native请求。Host在write前再核请求仍pending、选项未变、原实例与期限有效，并遵循L3边界；不能把旧决定套给该session“当前那个请求”。

只有原生明确接纳决定，状态才为native_confirmed。中途断网为delivery_unknown，过期为expired/stale；“已记录拒绝”不自动表示原生任务已停止。

新审批接口只映射原生真实选项。按原生真实能力提供的产品按钮是“仅此一次允许／拒绝”；如果provider只有持久允许，不得把它伪装成allow_once。deny拒绝一项请求，cancel取消请求或turn，interrupt中断运行，各自需要真实能力，不能互相替代。

[ACP规范](https://agentclientprotocol.com/protocol/v1/tool-calls)中的session/request_permission返回实际optionId，取消中的pending权限请求须返回cancelled；本方案按这些原生语义适配，但不能据规范存在就宣称现有所有adapter已经实现。

### 8.3 Anyvia代表回答与人的边界

回调分为上下文请求、已授权委托决定、必须本人决定三类。Anyvia可在grant限定的资料、purpose及期限内自动回答前两类，记录使用的record revisions和代理身份；缺信息或越界则找人。

模型不能生成grant、解除硬限制或把代理回答记作人工批准。要求human的请求始终保留human属性；长期偏好不是无限授权。自动记忆更新带来源、修订与可撤销记录，不能用新推断静默覆盖凭据授权、硬政策或尚有争议的事实。

来源读取权不自动包含对外披露权。grant绑定source_refs/revisions、purpose、允许收件人及执行信任域的disclosure_scope；任务visibility不能覆盖来源限制。回调、产物提交、下载、DAG后继取用及扩大共享时均核对当前来源授权与披露范围。派生输出范围最多是所有依赖来源披露范围的交集；混合来源无法可靠拆分时保守收窄，不能凭LLM自称脱敏扩大。用户须明确授权将个人来源披露给团队／指定收件人；团队管理员角色不替代个人所有者同意。来源撤权阻止新披露并失效服务端投影／缓存；已发送字节不能召回。

### 8.4 隔离与云端信任模型

选定可信Gateway正文处理模型：TLS传输＋静态加密，不承诺E2EE。 云端在授权范围内可读任务正文、必要回执、审批详情、上传产物及参与代表回答的记忆；scheduler只读结构化约束，无需遍历完整文件。控制面运维访问使用独立受审计的临时权限。

本地工作区和provider凭据不默认同步。secret_ref是本机不透明引用，由独立credential broker在原授权范围解引用。正常向该provider认证不属于“向Gateway同步密钥”；不得把“协议不带token”夸成任何恶意程序都无法泄密。

能使用broker的adapter不拿长期秘密；必须拿原始凭据的provider仅运行在明确授权的专用信任域，使用独立、可撤销、最小权限的凭据。未知第三方connector不能继承Host或用户的全部环境变量、Keychain、Owner/Source token、Gateway DB、容器socket及宿主管理凭据。

互不信任租户的任意代码执行使用独立VM；仅分OS账号不作为云端租户隔离。自部署明确互信的本机runtime可使用独立账号／进程，但标为owned-runtime而非sandbox。受限设备和要求强隔离的任务只能调度到具备实测强制能力的profile。

托管runner使用用户另行授权到托管信任域的独立凭据；不会为了创建托管工作区暗中上传本机secret。跨信任域复用账号必须是单独明确的产品动作，本轮不执行。

云端加密必须单独重构现有单人vault，不能只给表增加tenant_id。当前`PersonalVault.row()`要求`owner_id === "owner"`；新逻辑每个私有vault绑定(tenant_id,user_id,vault_id)，团队vault绑定明确的共享主体，不能在AEAD不变的情况下改标签当作所有权转移。目标使用独立数据密钥、KMS封装与版本化AAD，至少绑定tenant/vault/object/revision及密钥版本；原记录用旧格式只读迁移，经本人授权解密并在目标信任域重加密。个人与团队密钥授权分开，管理员管理成员不自动获得解密权限；云端服务在已经授权的用例内解密，因此仍不是对运营方不可见的E2EE。

锁定状态、authority、restrictionSequence、时钟水位、搜索缓存和派发服务实例均按tenant/vault隔离，不能继续依赖全局singleton或共享解锁对象。密钥轮换保留必要旧解密版本直至迁移核实，先禁止旧签发/新写再退役旧密钥；删除/恢复不复活旧grant。自部署本机解锁、OS安全存储和loopback专用接口不得因部署云端而开放到公网；云端使用新的强认证与vault授权流程。具体密码算法沿现有已验证格式迁移，并由专门的加密兼容测试冻结，不能凭本文未经实测更换密码方案。

## 9. 工作区、文件与产物

新自动编程任务默认使用专用checkout：本地可在受控repo上建立独立worktree，云端使用独立clone／卷，固定来源commit及目标分支。用户已有dirty工作不自动reset、clean、stash、切分支、提交或复制；需要现有未提交改动时，由用户选择在原目录工作，或显式形成带文件清单的快照。

E3的workspace摘要继续保留为旧身份校验，新增base_commit、dirty摘要、checkout_generation及占用记录。不能把当前branch字符串相同当作内容一致。文件监视只提供变动信号，write前复核也不能消除原生工具内部的检查／写入竞态。强保全模式在隔离checkout或显式快照产生结果；回写原目录是独立受控操作，须实际排除所有其他写者，或所有参与方遵循原子比较写协议，不满足则只交付patch、不自动回写。用户明确选择的原目录共享写仅属尽力模式，显示并发覆盖风险，不能承接要求并发编辑无损保全的任务。

路径限制在Host执行：

只接受授权root内的相对路径；拒绝绝对路径、..、UNC／设备路径逃逸及非法编码。

校验realpath还不足够；通过已打开的安全目录／文件句柄约束后续读取，防止检查后被替换成symlink、junction或reparse point。无法在平台证明边界的profile不承诺强隔离。

越root软链接拒绝；硬链接、挂载点、Windows大小写与备用数据流同列负例。进程挂载和OS权限同时约束，路径检查不能抵御拥有宿主权限的Agent。

Git hooks、submodule、LFS、解压脚本不随导入自动执行；各自有明确网络／执行权限与容量限制。

产物采用“暂存→校验→提交”：

原grant检查通过后生成绑定tenant/task/大小上限的上传会话，默认8MiB分块，单产物默认1GiB、每任务总额由quota限制。

Host从受保护句柄读文件，计算SHA-256、字节数与分块摘要；服务端校验完整性和允许类型，必要解码在隔离进程进行。

对象先进入不可列举的暂存key；校验后数据库事务将artifact置committed并关联原task/receipt。事务失败留下孤儿对象，后台按24小时TTL清理；不提前发布下载链接。

下载走检查当前权限的Gateway代理；撤权后新请求拒绝，活连接尽力关闭。已经发送到设备的字节无法召回；离线敏感缓存使用期限和设备撤销处理。

日志默认无prompt、原始文件、音频、密钥或完整工具参数；诊断包由用户预览后导出。产物HTML按附件／受隔离Origin呈现，不能在Owner域执行脚本。

对象key随机并含租户隔离前缀；跨租户不做可被探测的内容去重。multipart ETag不当作文件SHA-256。云端只接收明确上传内容，不能以“方便调度”为理由同步完整home或repo。

## 10. 存储、异步事务与HA

### 10.1 一套领域规则，两种真实事务适配

当前E5/E6大量依赖better-sqlite3同步事务，E8还依赖触发器及vault对象。禁止把原回调标成async，再包一个Promise作为PG迁移。

推荐在应用层定义任务级事务端口，例如：

```ts
interface ExecutionTransactions {
  submitTask(input: SubmitTask): Promise<Submission>;
  reservePlacement(input: PlacementRequest): Promise<Placement>;
  authorizeAndRecordDelivery(input: DeliveryRequest): Promise<DeliveryRecord>;
  applyNativeEvidence(input: NativeEvidence): Promise<Reconciliation>;
  revokeAccess(input: Revocation): Promise<RevocationResult>;
}
```

以上类型及端口均拟新增。每个方法覆盖完整事务，不允许调用方自己拼接两个repository后期待原子性。共享纯领域函数判断授权、状态迁移、金额与写入要求：

SQLite适配器在方法内部同步读取／判定／写入，使用原同步transaction；提交后返回Promise结果。内部禁止thenable事务回调。

PG适配器按[node-postgres事务合同](https://node-postgres.com/features/transactions)在同一借用连接内BEGIN、加锁、读状态、调用相同纯规则、写入并COMMIT；只在这个适配器内await数据库I/O。

网络、connector、通知、对象上传均不在领域事务中等待。afterCommit失败不能回滚已提交业务或让调用方产生新ID重试；持久日志由恢复worker扫描。

DB故障导致commit结果不明确时，用原幂等身份查询，不能自动重跑整个包含native操作的用例。

金额、NULL/字段缺失、JSON编码、布尔值、时间、唯一键、排序和rowid依赖均要做跨引擎映射。E5的rowid读取改为显式稳定序号；E8的禁止改身份／回退／历史更新规则在PG约束和事务中等价实现，不能遗漏trigger语义。vault加密及现有epoch触发规则须补读完整实现后冻结迁移，不猜测换驱动即兼容。

### 10.2 并发、时间与增量游标的必要修正

这些是从单机SQLite走向PG多副本必须解决的具体问题：

- `InputRepository`当前在构造时把全表dispatching改成unknown。云端副本启动不得改掉其他健康副本的工作；改为独立恢复器按失效owner/claim以及原生证据定向核对。schema迁移由独立迁移角色单次执行，应用副本只验兼容性。
- `COUNT`后入队、`MAX(position)+1`在并发下不能延续单机假设。每session持久位置计数器和额度行在同一事务加锁，显式唯一约束作为最后防线。
- 全系统确定一套锁顺序：调度资源池/公平元数据 → tenant配额 → space/actor/grant → task/session → node/instance → checkout → dispatch/effect → event stream。仅取实际需要的锁，同类按稳定ID排序；所有撤权、派发、恢复用例遵循同一顺序。租户选择器只有最小调度元数据权限，正文仍进入tenant受约束事务读取。
- PersonalDispatch、vault、mandate、dataAccess、预算、审计和同步水位使用同一个TxContext。现有`withObservedTime`的同步调用上下文不能跨异步请求共享；PG实现使用显式不可变事务时间参数或请求隔离上下文，新增并发负例。
- 事务重试仅允许纯数据库工作；savepoint释放不能触发afterCommit或网络发送。数据库COMMIT结果未知时先用原幂等ID查证。
- **不能把BIGSERIAL/sequence当作提交顺序游标。** 事务A先取101但晚提交，事务B的102先提交，跳到102会漏101。方案采用每个tenant/可见域stream的事务计数器行，分配与事件同事务提交；读取只推进已确认连续水位。stream串行热点用合理拆流解决，不用不可靠全局数字掩盖。该风险由[PG事务文档](https://www.postgresql.org/docs/17/transaction-iso.html)说明的sequence语义推导。
- 传输ACK只覆盖durable inbox；Surface同步另绑定授权代际和投影。grant变动、可见范围收紧后旧cursor不能跳过撤销，需要失效与授权快照重建。旧端沿现行同步合同适配。

授权快照与增量必须共享固定切点。snapshot_id绑定tenant、principal、authority、authorization/projection generation、stream_id及base_seq；快照正文和base_seq来自同一一致读视图（SQLite同一读事务；PG使用REPEATABLE READ等可证明的一致快照）。服务端在有界时间内物化分页，不能为客户端长期占住数据库事务；超过大小／时限则失败重建。每页重新核当前授权，代际变化整份失效，客户端不得混页；全页校验后原子替换旧投影并从base_seq之后连续应用增量，单页不获得完整快照cursor。Host reset仅重建投影，不能清空inbox、effect及未核清journal。

### 10.3 权威与隔离

| 数据／机制 | 地位 |
| --- | --- |
| PostgreSQL／SQLite原业务表、vault对象、原链投递记录 | 唯一业务及恢复权威 |
| Host journal | 对本机接收／handoff／原生回执提供持久证据，不授业务权限 |
| node_connection表／hub内存目录 | 当前路由与连接租约；过期可重建 |
| LISTEN/NOTIFY | 提交后的尽力唤醒；无正文，丢失由周期扫库补偿 |
| object store | 文件字节；可见性与归属由数据库artifact记录决定 |
| metrics／搜索索引／UI缓存 | 可重建投影；不能认定授权或原生终局 |

[NOTIFY](https://www.postgresql.org/docs/17/sql-notify.html)只到已监听会话，同事务同payload可合并，通知对数据库用户可见；因此在业务提交后做独立可失败唤醒，并每秒扫描就绪记录。不能让通知拥塞导致已接受任务消失。

云端租户表启用并强制[RLS](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)，应用角色不是表owner、无BYPASSRLS／DDL／TRUNCATE。策略同时覆盖USING和WITH CHECK；主外键带tenant，防止跨tenant引用及侧信道。RLS补强应用授权，不防御已经能任意执行SQL的高权服务身份。

每个PG事务以已认证tenant调用同连接上的[SET LOCAL](https://www.postgresql.org/docs/17/sql-set.html)／等效set_config，再执行领域SQL，事务结束清除上下文。禁止先在连接A设tenant，再通过pool随机取连接B查询。跨租户后台工作逐tenant进入受约束事务；连接池复用、回滚和缺tenant均纳入负例。

### 10.4 部署、故障切换与分片

个人SQLite放本机持久盘，任务与Host journal采用WAL＋FULL目标配置；必须验证实际引擎、fsync及断电行为。[WAL](https://sqlite.org/wal.html)仍单写者且不适合网络文件系统；共享NFS上的SQLite不作为多副本方案。RuntimeWriterLease保留，但不能替代旧进程排除证据。

云端推荐单区域多可用区：至少2个Gateway/hub副本，PostgreSQL单主＋同步备库，受管理的单写主故障切换，S3兼容持久存储及区域外备份。数据库授权事务走写主；副本只服务允许陈旧的读取。丢失同步保护时停止新的执行授权，不能悄悄降异步并继续声称RPO=0。[PG同步复制](https://www.postgresql.org/docs/17/warm-standby.html)的确认强度取决于实际配置，须用故障验证证明。

hub副本通过数据库连接租约找到当前节点；连接迁移时CAS递增epoch。没有全局永久leader的必要；scheduler多副本通过数据库领取工作。数据库主切换必须实际隔离旧主，不能仅靠应用心跳选出“新主”。

不预先业务分片。先测索引、批量写、事件保留、连接池及垂直扩容；若在批准峰值下连续达到DB CPU70%以上、持久写p95超过目标、或单tenant长期占用超过20%，登记容量／隔离决策。资源驻留要求可单独触发租户独立库。真正分片按tenant完整迁移，通过受控路由目录和tenant.home_generation切换唯一写归属；旧归属停止签发执行许可，新归属不能与之并行派发，不按session跨库分散事务。

### 10.5 备份、旧grant与安全恢复

程序回滚不等于数据回滚。正常升级优先兼容schema与向前修复；恢复旧DB前必须隔离、停止派发并保全较新账本。

恢复流程固定为：

冻结入口新控制、停止旧writer及托管执行准入，保全Host journal／较新撤销／费用及原生证据。

在隔离环境恢复DB和对象manifest，核完整性、schema、数据时间、水位及未完成集合。

读取不随业务备份回退的恢复锚点：云端由独立KMS／管理配置中的当前authority指针及撤销记录承载；自部署须有独立安全介质或等效可靠记录。会随整机快照回退的keystore不算此锚点。

实际禁用旧issuer／执行签名能力及旧主，发布新的authority identity／允许代际；Host从既有信任链核验恢复声明。只新建一把key而不废除旧key不合格。

若锚点也丢失，使用新的信任根、重新认证／配对，旧许可全部作废；不得对已回退的epoch简单加一并宣称安全延续。

合并较新原生证据，旧pending按可能已交付处理，unknown保持；重建grant与数据可见性，旧cursor失效并授权快照重建。

authority锚点只证明身份连续性，不证明membership/device/grant的最新撤销完整。恢复须核独立连续变更历史及确认水位；缺失时旧成员角色全部为历史未激活状态，旧owner用新OIDC登录也不能据旧角色签发新grant。由独立、预先登记的租户恢复主体重建权限；旧备份角色或部署管理员不自动成为恢复主体，也不因此获得正文解密权。

内容删除另有独立于普通备份及事件TTL的最小单调墓碑／确认水位。在线删除先撤销可见性并持久化删除意图，再以同deletion_id可靠写入独立恢复资料；只有锚点确认后才标删除完成。恢复发布前先应用已删除对象／版本及租户关闭限制，覆盖对象、manifest、搜索、缓存和授权投影。无法证明已取得最新可信删除水位时隔离相关旧内容；重新登录、换根及新grant都不能绕过。用户明确授权的内容恢复须记录为新的恢复选择且满足可恢复条件，不复活旧派发；已销毁密钥不承诺可恢复。

完成相关reconcile及单写主验证后恢复新准入。旧Host／native可能仍执行，换根不代表它们已经停止。

本地与云端迁入迁出同样遵守该流程；不能把整库复制后同时保留两边活跃派发。正常无数据丢失的PG故障切换不凭空重置业务身份；涉及旧备份或权威不连续时才进入隔离恢复。

## 11. 托管执行、产品运维与开放边界

### 11.1 托管工作区的完整运行合同

托管执行纳入本终态设计。采用现成IaaS独立Linux VM，隔离单位为tenant＋workspace信任组；不同用户私人凭据／不互信项目分VM，不能仅因同tenant就共用home。控制面与runner不共机、不共数据库凭据。

资源适配器只提供Create/Get/HardStop/Delete，保留hosted_allocation记录：tenant、申请ID、云资源ID、镜像摘要、规格、volume、期限、desired/observed状态及计量来源。创建响应丢失先按申请ID核查，不能再次购买一台VM。停止／删除API超时也保留资源与费用责任，由独立控制器按同申请身份核对；未证实停止不能显示回收成功。没有供应商硬限额或可验证费用上界的配置，不承诺基础设施金额绝对封顶。具体商业供应商、区域价格与许可证由owner决定，不阻止该端口与验收合同设计。

VM内运行同一Agent Host；不可挂载宿主控制socket、控制面DB或其他租户卷；限制元数据服务、出站目标和端口。CPU、内存、进程数、磁盘、IO、网络流量均有可强制上限；容量计算预留OS／Host／日志与监控开销，不能把全部VM标称资源给Agent。

默认任务最长30分钟、root任务树最长2小时，profile可在租户政策内明确调整；基础设施回收控制器位于runner外。Agent或Host挂死时控制器仍能停止VM，但“VM停止”只证明此VM不再运行，不证明此前外部API没有副作用。任务结束保留已授权产物和必要卷快照；跨账号复用VM前必须销毁原卷与凭据。默认不做运行中VM内存迁移。

费用分为已预留额度、估算消耗、已证实usage、供应商最终账单。迟到的账单更正通过有来源的调整记录处理，不覆盖原终局receipt。provider调用按effect关联，基础设施按allocation关联，缺数据标unknown／partial。月成本估算为控制面固定费用＋VM时长＋存储＋流量＋provider消耗；本次未报价、未查询账户余额，不承诺任何订阅可共享或“免费无限调用”。

同一allocation的Create、HardStop、Delete各自拥有不同且稳定的请求ID与原授权effect槽；只有同一操作的运输重传复用原ID/槽。云API的accepted不能等同于资源已停止。完成停止、释放卷、删除secret与终止计费分别记录证据。应用预算不替代供应商硬消费限制；无法保证硬金额封顶的配置必须如实拒绝这类任务约束。

Create的原PersonalDispatch事务同时持久化allocation范围的受限cleanup_mandate、cleanup_obligation及当前基础设施责任主体；资源适配器的已预注册服务主体凭独立基础设施凭据和清理预算执行。用户退出、执行grant撤销／到期、私有vault锁定、root预算耗尽或tenant关闭均不阻断停止计费及必要安全清理。此授权只允许既有allocation的HardStop及经政策允许的清理，不能创建、扩容、重启、延长运行或读取用户正文；每次仍由原PersonalDispatch核当前服务主体、清理义务、目标incarnation与操作范围，不能变成旁路或永久通用票据。权威迁移时清理责任随义务单次转移；资源ID被重用时不得删除新incarnation。停止、卷处理、secret清除与终止计费分别保存证据；止费不自动授权任意销毁用户数据，未核清journal／恢复证据保全。

VM内部也须划分控制与任务信任域：Host supervisor、journal、注册密钥及凭据broker由独立OS身份持有，Agent和仓库脚本不可读写其私有目录，不得ptrace／读取敏感proc信息、控制服务、取得sudo或控制socket；broker仅暴露与原操作绑定的最小能力。清空继承环境变量不足以证明隔离。单写者锁覆盖真正I/O整个生命周期；新boot必须证明旧写者已退出／被隔离后才能新handoff。无法强制这些条件的自有runtime profile明确降低信任等级；任务代码可篡改journal时不提供可信not_executed或强一次handoff保证。

### 11.2 安装、升级、回滚与供应链

Host作为独立发行物，支持macOS、Windows、Linux按各自服务管理器安装；注册、健康、drain、日志、升级、撤销和卸载都可在产品中查看。卸载默认保留用户checkout及恢复所需账本，删除须另选。

发行manifest记录Host、connector、协议、OS/CPU、依赖、摘要及最低安全版本；包签名、平台签名／公证、SBOM、构建来源与测试证据分开验证。下载受信根固定，元数据含版本与到期，防止回滚到已撤销制品；平台签名本身不证明无漏洞。

升级先drain、确认未完成集合、保存journal，再切换新二进制。兼容schema和最低安全版本允许时可回滚程序；不能回滚账本使命令复活。升级器仅结束自有进程；不杀用户原有Agent。无法安全停止的任务保留待核，不能以强制升级清空unknown。灰度安装是运维手段，不是把目标能力拆成产品版本。

第三方connector conformance至少验证：声明与handler一致、身份／revision／sourceIdentity、原生接受与完成区别、重复／超时／崩溃、create丢回执、查询保留窗口、资源限制、错误码、取消及真实审批选项。observer、usage、control分别认证；通过mock的connector不自动列为真实控制支持。

### 11.3 可观测性、值守及数据生命周期

日志关联tenant匿名标识、task、attempt、effect、native turn、trace ID；指标采用低基数标签。必须观测队列深度与最老等待、匹配失败原因、资源预留、unknown年龄、费用待核、receipt延迟、重连／证书到期、审计失败、DB锁／复制延迟及journal高水位。

运维角色负责证书、备份、故障恢复及账单核对；领域维护者负责协议／状态机与迁移；各connector维护者负责上游兼容；各Surface维护者负责真实设备交互。具体人员待项目登记，不虚构团队。未知副作用、跨租户命中和重复handoff为最高级事故；有恢复runbook及季度演练。

正文／结果默认90天，流式事件30天，脱敏运维日志30天，安全审计默认365天；租户可选择更短内容保留。在线删除撤销访问并在24小时内清理活动内容，备份默认30天轮换；实际失败要显示删除待完成，不宣称即时全介质清除。最小安全墓碑与未结责任独立保存；必须彻底清除其身份时先永久退役对应授权namespace，使旧请求无法再次执行。

导出包含授权范围内的会话、task／attempt关系、结果、产物manifest、审计摘要及必要协议版本，不包含凭据和其他成员私人内容。执行中的导出标明快照水位，迁移用途的导出必须额外完成停写、撤销及reconcile。导入不激活旧grant／permit，也不自动执行旧pending。

开源核心应包含领域状态机、Host协议、两种存储适配、基础多租户／授权、scheduler、恢复工具和testkit；云端运营提供托管、备份、组织运维、计费接入与SLO承担。安全能力不靠闭源云端补全。许可证及商业分发条款是owner的独立决策，本专项不代选许可。

## 12. 当前仓库改造图与单权威迁移

### 12.1 复用、改造、拟新增

| 当前证据路径／边界 | 处理及必须交付的行为 |
| --- | --- |
| [packages/connector-api/src/http.ts](../../packages/connector-api/src/http.ts) | 保留旧HTTP合同、完整目标校验和明确拒绝语义；新增显式协商的执行上下文／持久effect／reconcile／审批端口，旧随机requestId不冒充持久幂等 |
| [apps/gateway/src/adapters/external-connectors.ts](../../apps/gateway/src/adapters/external-connectors.ts) | 保留静态pin及不接受任意URL/token；远程目标从已注册node／批准manifest解析，不把允许列表放宽成任意公网RPC |
| [apps/gateway/src/adapters/codex-target.ts](../../apps/gateway/src/adapters/codex-target.ts) | 保留本地身份及专用runtime要求；本地路径解析下沉到Host适配，增加checkout内容／锁校验，云Gateway不realpath远端路径 |
| [apps/gateway/src/modules/agent-input/application/dispatcher.ts](../../apps/gateway/src/modules/agent-input/application/dispatcher.ts) | 复用原状态机；补原子claim、稳定effect、远端执行端口及输入链的证据恢复；create／append拆分持久子操作 |
| [apps/gateway/src/adapters/sqlite/agent-input.ts](../../apps/gateway/src/adapters/sqlite/agent-input.ts) | 扩展tenant／actor／可见性、不可变placement关联、稳定序号和幂等唯一键；保留旧消息及unknown，不整体重建为空队列 |
| [apps/gateway/src/adapters/sqlite/personal-dispatch.ts](../../apps/gateway/src/adapters/sqlite/personal-dispatch.ts) | 保留原授权／预算／permit／组合许可／reconcile权威；增加远程L3信封和执行证据，禁止网络await塞进withConsumedDelivery |
| [apps/gateway/src/adapters/sqlite/personal-connections-schema.ts](../../apps/gateway/src/adapters/sqlite/personal-connections-schema.ts) | 保留身份和反回退约束；增加tenant外键和租户化水位，PG逐项映射 |
| [apps/gateway/src/runtime-writer-lease.ts](../../apps/gateway/src/runtime-writer-lease.ts) | 保留单机写者保护；迁移前实证排除旧非参与writer；PG使用其数据库与部署fencing，不复用SQLite文件锁冒充HA |
| apps/gateway/src/gateway/personal-acp-config.ts、personal-openclaw-config.ts | 保留私有软件pin／凭据入口；移动到Host的私有配置适配时旧配置不自动上传，账号授权独立映射 |
| [apps/gateway/src/gateway/workers.ts](../../apps/gateway/src/gateway/workers.ts) | 注册scheduler／delivery／reconcile的start-stop-drain；领域多副本claim仍在数据库，不能仅改worker数量 |
| protocol/、packages/client/ | 沿附件给出的公共边界补Host schema、任务投影和合同向量；保留旧协议名称／头／sync代际 |
| apps/web/、surfaces/、firmware/ | 增加节点／任务／审批投影；按能力呈现，保留full／page／projection同步及Owner／Device信任域隔离 |
| 拟新增 apps/agent-host/ | 独立安装包、本地journal、单写者supervisor、credential broker及各OS适配 |
| 拟新增 apps/gateway/src/modules/execution/ | placement、资源、公平队列、task/DAG及事务端口；只调用原领域用例 |
| 拟新增 apps/gateway/src/adapters/postgres/ | 两条原链及所有受影响共享事务的PG适配，不仅给新task表接PG |
| 拟新增 apps/gateway/src/adapters/host-transport/ | WSS／长轮询同合同、连接注册及证据入站 |
| 拟新增 packages/connector-api/src/execution.ts | 中立执行上下文与证据扩展，不依赖Gateway DB／Device SDK |
| 拟新增 apps/gateway/src/adapters/hosted-execution/ | IaaS资源生命周期与成本证据，不能直接调用原生Agent |

目录边界由附件说明提供；未给出的具体组合根、路由及vault实现须在施工事实冻结时确认，不从旧文档的src/...路径猜写。依赖仍为contracts→中立API→Gateway领域／Host适配；Surface不得导入Host私有实现，connector不得访问Gateway表。

本专项仅修订旧方案“不引入PG”的条件判断：本轮明确新增多人运行、多租户、多副本要求，PG因此成为云形态的必要选型；模块化单体、原授权／unknown／恢复语义仍继承。

### 12.2 兼容与迁移

**已有dirty工作保护：**实施前记录实际HEAD、tracked/untracked清单、已有改动归属及内容快照；研究baseline不是clean HEAD。变更只触及本专项已登记文件，遇到同文件并发修改做合并并保全差异，不reset／stash／覆盖用户工作。

迁移按“扩展schema→转换数据→验证→切换唯一写权→兼容窗口后收缩”推进。旧表不得先删；云端启用后不能让旧agent-input仍写本地SQLite而新scheduler写PG，形成两个最终权威。

旧设备通过兼容投影工作：历史device只映射到明确认领的用户及tenant，不能以设备名推断归属；旧本机project对应一个固定node／checkout。未认领记录只读隔离，权限按原值保守保留。旧客户端不理解的新审批保持不可操作，不能翻译成普通文本“同意”。旧响应错误码、版本头及授权裁剪保持，新增能力通过协商暴露。

SQLite↔PG切换采用受控停写导出：

排空可完成事务，停止新派发；保全unknown、未完成turn、grant撤销和费用预留。

生成schema／版本／内容哈希清单，转换全部同事务领域及vault对象；验证金额、时间、关联、原ID和约束。vault数据按明确授权解密／重新封装到目标信任域，不复制原机器的provider秘密；加密主密钥、恢复材料与业务导出分别管理。

目标先只读校验；允许shadow read比较，禁止shadow执行。

存在未完成的hosted_allocation清理义务或持续资源费用责任时，切换唯一写权威前须逐项确认：原责任主体已按既定政策完成所需清理，或目标责任主体已明确获授对应基础设施API权限、核对resource_incarnation，并完成受限清理义务的独占接管。仅复制cleanup_obligation不构成接管。条件未满足时交接保持未完成，不得先停用唯一合法清理者；目标保持只读，新旧权威不得并行派发。无法转交基础设施权限时先由原主体完成必要清理；费用待核、未决执行证据及数据保全责任继续保留。

撤销源写凭据／发行物执行入口，完成单写主证据后切换连接发现及authority；旧源保持封存。

重新核对Host与native，旧pending不能无条件进入发送。

出现问题优先前向修复；若切回，重复单权威交接，不能直接恢复升级前DB。

迁出后客户可继续使用自部署相同能力；托管凭据、账单账户与VM资源不会随数据导出自动迁移。本专项不实施任何切换。

### 12.3 施工依赖顺序

I0事实冻结与dirty保全 → I1身份模型／不变量／兼容合同 → I2事务端口及SQLite等价改造 → I3原链持久effect与Host journal → I4反向传输及固定节点闭环 → I5 PG/RLS/HA与原子资源调度 → I6公平／DAG／协作／真实审批／文件和托管执行 → I7故障、恢复、迁移、性能及真机验收 → I8退役兼容写入口、更新文档和发行候选。

各无依赖UI／协议样例可并行；不能通过拆包顺序把多租户、恢复、协作或运维排除出完成定义。所有步骤属于同一终态方案，缺条件保留对应未完成，不把模拟通过折算成真实验收。

本文已按项目命名落盘，并在`docs/README.md`登记为正式定稿方案（未实施）。研究原文、账号会话和恢复日志不纳入公开产品文档。

## 13. 完整验收矩阵与SLO目标

### 13.1 可判定验收

验收分为合同／故障注入、真实OS与网络、真实provider、运维恢复四类证据，逐行记录候选SHA、制品hash、环境、输入、预期、实得及证据位置。下面全部是目标，不是本轮结果。

| ID | 场景／注入 | 必须达到的结果 |
| --- | --- | --- |
| A01 | Mac、Windows、Linux各真实安装Host，包含原生路径／服务／权限差异 | 出站配对、升级、drain、卸载恢复分别通过；不能用Linux容器代验Windows或Mac |
| A02 | 三种OS两两跨节点，至少两个不同真实控制provider | create、append、真实输出、lookup与失败核对成功；同品牌多实例及mock不能代替第二provider |
| A03 | 公网/NAT、HTTP CONNECT、WSS被阻断后长轮询 | 同一任务／授权／receipt语义；边缘无公网监听；TLS不降级 |
| A04 | 断网、Wi-Fi切换、睡眠、唤醒、重启 | 旧会话原节点粘性；断网不新授权；恢复不重复handoff |
| A05 | 重复、乱序、ACK丢失、部分帧、旧socket迟到 | 同effect只进入一次本地handoff；cursor不跳洞；旧socket无控制权 |
| A06 | 在L1–L5每一窗口强制退出Gateway／Host | 按§7表收敛，无法证明则unknown；预算与锁不错误释放 增加fsync阻塞跨越10秒期限、SDK透明重试注入；过期不得进入真实I/O。 |
| A07 | create成功但回执丢失、native历史截断、lookup=null | create接受但回执丢失时，不重建会话、不跨机重跑，不把空查询当作未执行证明。create已可靠落库且append尚未取得L3授权时，输入保持queued并等待独立授权；append已取得L3但未核实交付时，按dispatching／unknown及相应恢复规则核对，不退回queued重发。可靠not_executed只终结该effect，后续由原链按当前授权决定，不复用已消费槽，仍受原session粘性约束。 |
| A08 | 两个scheduler／双hub／旧worker失联后返回 | placement、预算、checkout、effect唯一；fence拒绝新旧重复执行 |
| A09 | 新旧Gateway二进制同时启动、旧非参与writer、SQLite文件替换 | 启动／切权被拒或保持隔离，不能仅凭新锁可取得宣布安全 |
| A10 | pending、L3前后、received、native accepted各时刻撤权 | L3前拒绝；之后如已交付准确显示边界；无新许可，历史证据仍能核对 正文禁止重传时发非执行空洞标记；不得当作终局或释放依据。 |
| A11 | 真实原生审批、两设备相反决定、旧卡片、过期、已取消请求 | 精确请求匹配、一次CAS；allow_once不升为永久允许；记录与native确认分列 |
| A12 | Agent伪造“用户已同意”、observer冒充control、node自授权限 | 全部拒绝，保留审计；不因模型置信度改变 |
| A13 | 跨tenant IDs、sourceIdentity混淆、同名native session | 查询／写入／订阅／产物／错误响应均不泄漏或越权 |
| A14 | PG连接池重复复用、回滚、缺tenant、应用角色绕RLS尝试 | 无租户串数据；角色无owner/BYPASSRLS；FK同tenant |
| A15 | 本人多设备续问及团队共享／撤销 | 新授权下正确可见；历史device-private不自动公开；迟到结果不复活缓存 覆盖私有来源进入共享回调及事后扩大共享；读取权不代替披露同意。 |
| A16 | 热门租户洪峰、长任务、大资源任务、持续高优先级输入 | DRR与老化生效，backfill有界；审批／receipt不饿死；不超配 |
| A17 | CPU/RAM/GPU/进程/磁盘/带宽超限，Host和VM控制器故障 | 实际强制边界有效，含runtime开销；不可强制的profile拒绝相应硬约束 任务UID尝试读改Host journal/密钥、ptrace及控制旧writer均被拒。 |
| A18 | 价格缺失、usage迟到、内部调用不受控、429／余额不足 | unknown/partial正确；不伪造零费、不越硬预算、不擅自付费fallback |
| A19 | DAG有环、越深／越宽、子任务无限生成、前驱unknown | 超限准入失败；后继blocked；root调用／预算不被分拆绕过 前驱产物的来源披露范围约束后继收件人及执行信任域。 |
| A20 | dirty checkout、并发人工编辑、symlink/junction/hardlink/解压炸弹 | 强保全模式须保全原改动；注入复核与实际write之间的人工编辑，无可靠排他或全部参与者共同的原子比较写协议时，只交付patch、不自动回写。原目录共享写须明确标为尽力模式，并拒绝无损并发保全硬约束，不得将其记录为强保全通过。两种模式分别验证授权root边界、路径逃逸防护及适用的内容完整性要求。 |
| A21 | 产物分块丢失／哈希错误／权限撤销／对象写成而DB失败 | 不发布残缺内容；孤儿可清理；撤权后下载拒绝 混合私有来源的产物提交和下载重新核披露交集，不凭LLM脱敏扩权。 |
| A22 | journal满、增量cursor过期、墓碑冷存、旧请求重放 | 停止新准入或重建投影；不得删去重记录后重执行 |
| A23 | DB主故障、同步备库失效、双主、通知全部丢失 | 单写主、已提交意图可找回、通知不决定业务存在；unsafe模式停止授权 |
| A24 | 恢复撤权前备份、缺恢复锚点、旧issuer仍可签名 | 执行保持隔离；旧grant/permit不复活；换根也不伪称旧native已停 锚点在但成员移除历史缺失、被移除owner新OIDC登录时仍不能恢复旧角色。 |
| A25 | SQLite↔PG迁移／迁出后故障切回 | 同一时期仅一写权威，原ID／unknown／预算／修订不丢、不重复派发 目标无原云账号清理权限时，不能仅凭导入义务记录完成切权。 |
| A26 | 托管VM创建响应丢失、Agent逃逸尝试、超时回收、跨租户卷 | 不重复创建收费资源；隔离成立；卷／凭据不复用泄漏；停止证据准确 覆盖首次尚无Host的置备、分操作幂等、退出/锁vault/预算耗尽后的受限清理及资源ID重用。 |
| A27 | 签名错误／被撤销旧包／不兼容schema升级／回滚 | 拒绝不可信制品；保留账本，不杀用户无关进程 |
| A28 | 内容删除、备份过期、导出再导入、用户注销 | 访问及时撤销；数据生命周期可核对；旧pending／grant不恢复执行 删除后恢复旧备份并签发新grant，旧内容仍不可见；删除水位缺失则隔离。 |
| A29 | 两tenant/vault并发解锁、时钟作用域、旧owner迁移、密钥轮换 | 解锁/密钥/搜索缓存不串租户；旧AEAD可验证；所有者不能只改标签转移 |
| A30 | 邀请冒用、刷新令牌重放、退出组织、旧本机Owner接口从公网访问 | 身份绑定正确；撤销生效；不存在全租户Owner token或本机解锁接口公网旁路 恢复主体独立于旧owner/部署管理员，不自动取得正文访问。 |
| A31 | PG序号先分配后乱序提交、跨权限cursor、通知丢失 | 连续游标不漏事件；授权变化后快照重建；通知丢失不丢业务 快照正文/水位间并发提交、分页期间撤权、双节点同类型stream及不可见事件均不漏/串流。 |

真实审批必须至少有一个真实provider的请求、决定和确认闭环；其他provider若缺能力则标unsupported或未完成。第二provider必须使用用户明确授权的可用路线完成真实输出；不能用附件中OpenCode的403记录当成功。正式支持的每种能力按provider和OS登记，不要求所有原生工具凭空支持不存在的能力，也不能因此宣称目标验收全部完成。

### 13.2 SLO与压测目标

固定负载目标：100个tenant、10,000条模拟在线Host连接、每秒100次任务提交、每秒2,000个receipt／事件，累计100万任务记录；另做真实三OS与真实多provider长稳，模拟连接数不冒充真实设备数。

| 项目 | 目标及适用范围 |
| --- | --- |
| 控制面可用性 | 月度99.9%；API／授权／查询分别统计。节点离线和provider故障单列，不能从端到端体验中隐去 |
| L1接收 | 服务端p95≤300ms、p99≤1s；含持久事务，不含用户网络 |
| 调度 | 有合法空闲资源时placement p95≤1s；排队等待另算 |
| receipt呈现 | Gateway持久化到在线Surface p95≤2s |
| 断线重连 | 网络恢复后p95≤75s（与1–60秒退避及握手预算相容），保留退避长尾及企业代理差异 |
| 撤权 | 新L3授权立即按最新已提交撤销拒绝；活连接清退p95≤2s；已授权handoff边界按§7说明 |
| 区域内DB故障 | 正确同步复制与单点失效前提下，已确认控制事务RPO目标0，服务恢复目标5分钟 |
| 区域灾难 | 异地备份RPO目标≤5分钟，服务RTO目标≤4小时；原生unknown核对可能更久，不能承诺同RTO内全部恢复执行 |
| 长稳 | 真实72小时混合任务、睡眠／网络波动／轮换；内存、journal与队列持续有界 |

压测前冻结机器、数据库规格、版本、数据分布、网络、provider模式和统计方法；3次稳态重复及峰值／故障测试。指标不达标先查根因，不能通过放宽安全参数、删除unknown或把持久ACK改内存ACK过关。验收记录必须区分目标、mock结果、宿主历史结果和本候选真实结果。

## 14. 风险与明确取舍

| 风险 | 本方案取舍／必须保留的限制 |
| --- | --- |
| 原生API无幂等或完整查询 | 接受保守unknown和人工核对成本，换取不盲目重复执行 |
| 同步本机边界迁为公网 | 明示L3远程授权窗口，保留本地强检查；不承诺可召回已交付动作 |
| 同步SQLite大量隐含事务 | 按完整业务事务迁移PG，不只迁新表；共享规则和双适配合同测试是必需工作 |
| 节点恶意／凭据暴露 | OS／VM隔离、账号代理grant与独立secret域；签名只能证明来源，不能证明恶意Host报告真实 |
| 多租户HA的运维成本 | 云形态承担PG、证书、备份和值守；不把多副本塞进共享SQLite |
| 公平与高优先级冲突 | 有界优先级＋老化＋大任务预留；不以抢占未知native任务改善数字 |
| 托管成本不可准确预估 | 可执行资源预算与清楚的估算／实账区分；缺硬上界不承诺金额封顶 |
| 多设备内容泄漏 | 授权可见性优先；协作显式分享，不从space成员关系推导所有历史公开 |
| 恢复锚点丢失 | 新信任根、重新配对与隔离核对；接受恢复时间变长 |
| 终态范围过宽 | 保留完整范围，通过依赖顺序施工；原生不支持／硬件缺失列未完成，不用“下一版本”销项 |

本方案明确选择：可信云正文处理、严格会话粘性、未知不重跑、云端PG、数据库队列、VM隔离、显式账号代理、人工决定真实性与保守灾备。仍需owner决定的是商业许可证、托管供应商／区域及价目、长期平台维护责任；这些决策不能被文档伪装成已经获批。

## 15. 补充产品合同、取舍与官方依据

### 15.1 UI与管理流程的完整边界

| 页面/操作 | 必需内容与行为 |
| --- | --- |
| 节点目录与详情 | 区分Surface/Host；节点归属、在线/睡眠/排空/撤销、OS、实例、工作区、受批准能力、资源占用、版本、诊断；敏感路径按角色裁剪 |
| Agent实例与账号 | 一机多实例；品牌不等于账号；分别展示观察/续问/审批/取消能力及证据；注册、变更manifest、启停需要当前本地与中心授权 |
| 新任务 | 指定目标或自动；在提交前显示允许节点池、工作区规则、计费路线、预算、数据是否进入云端；使用已有执行profile可简化操作，但不能隐藏真实归属 |
| 任务详情 | 排队原因、选机理由、原生会话、进度、待确认、产物、费用状态；received/accepted/completed分开；unknown显示“结果待核”，不提供伪装成普通重试的按钮 |
| 人工审批 | 原生真实参数、选项、期限与同一请求身份；强认证、冲突决定、过期及native确认反馈；弱端只能提示或做符合其信任等级的决定 |
| 会话共享 | 明确分享历史正文/产物范围、追加权限及撤销；管理员身份不等于私有内容读取许可 |
| 运维与恢复 | 排空、证书轮换、隔离、核对、导出、迁出、取消托管资源；危险操作展示受影响任务和恢复边界；不把删除记录当作停止执行 |

任务取消分为取消等待、请求原生取消、原生已确认停止。存在未知副作用时，用户可以创建**明确为新的工作**并承担已显示的重复风险，但不得把旧unknown改为未执行或绕过共享checkout/额度占用；新工作须独立授权、工作区与资源策略检查。默认产品不建议靠新任务解除unknown。

单机、自部署团队、托管云均具备同样的领域功能和导出能力；SQLite单副本不承担云端HA SLO。开放核心计划包含Host、节点协议、确定性调度、两种存储适配及conformance；云端运营提供基础设施和服务承诺。具体许可证与商业策略由项目所有者另定，不影响技术设计完整性。

### 15.2 明确裁决及不能虚构的条件

| 议题 | 推荐裁决 | 理由/剩余条件 |
| --- | --- | --- |
| 主动连接 | 出站WSS，HTTPS长轮询同合同后备 | NAT友好；不以开放本机公网端口为前提 |
| 自动选机 | 确定性硬约束＋可解释评分 | 不用新“总Agent”任意改账号、预算和权限 |
| 调度权威 | 原AgentInput/PersonalDispatch掌握业务派发；scheduler只选址 | 复用已有授权与unknown，避免第三本派发账 |
| 数据库 | SQLite个人单副本、PG17云/团队多副本 | 相同领域语义，明确同步→异步事务重构工作 |
| 可靠队列 | 数据库持久记录＋可丢唤醒 | 不引入多套业务队列双写，不把Redis/NOTIFY当权威 |
| 云端隐私 | 可信Gateway处理必要正文，TLS＋静态加密 | 不承诺E2EE；本地凭据和完整工作区不默认上传 |
| 会话迁移 | 默认粘原机；证据充分才新建迁移绑定 | 不把同品牌或复制聊天记录称为原生状态迁移 |
| 托管执行 | 独立VM运行同款Host，独立资源控制器 | 不混租户home，不自研虚拟化平台；供应商/地区/价格需选定 |
| 未知结果 | 冻结对应副作用与风险资源，核对原生证据 | 不承诺无幂等上游的exactly-once；不盲重跑 |
| 版本与施工 | 一个完整能力目标，按依赖施工与故障验收 | 任何未验项保持未完成，不能以另一产品版本延期销项 |

### 15.3 关键官方依据

宿主于2026-10-11重新访问以下一手页面，核对关键机制；它们是设计依据，不代表产品已实现。

| 依据 | 用途 |
| --- | --- |
| [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628) | 配对码、期限、轮询及slow_down |
| [RFC 8446](https://www.rfc-editor.org/rfc/rfc8446) | TLS端点安全、客户端证书与0-RTT边界 |
| [ACP Tool Calls](https://agentclientprotocol.com/protocol/v1/tool-calls) | 真实权限选项、optionId及取消语义 |
| [SQLite Transaction](https://sqlite.org/lang_transaction.html) / [WAL](https://sqlite.org/wal.html) | 同机单写者与事务条件 |
| [PG SELECT](https://www.postgresql.org/docs/17/sql-select.html) / [事务隔离](https://www.postgresql.org/docs/17/transaction-iso.html) | 领取队列与sequence不能代表提交顺序 |
| [PG RLS](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) / [SET](https://www.postgresql.org/docs/17/sql-set.html) | tenant约束、数据库角色与事务连接上下文 |
| [PG NOTIFY](https://www.postgresql.org/docs/17/sql-notify.html) / [同步复制](https://www.postgresql.org/docs/17/warm-standby.html) | 非权威唤醒、实际HA配置与故障条件 |
| [node-postgres Transactions](https://node-postgres.com/features/transactions) | 一个事务使用同一client；禁止pool.query拼事务 |

## 16. 研究状态、复核与完成边界

截至2026-10-12，累计使用4/5轮、双账号共8次提交，均在各自原会话内完成；首轮恢复不新增提交。各轮提交身份、输入附件、GPT-6模型选择、Pro档位及回答终态均经正式fetch核验。使用OctoWorkFlow修复提交`8c19816`的项目工具；未全局安装、未手工修改回执、未变更账号策略，本轮无需追加修复或合并工具代码。

| 研究轮次 | 用途 | 实际结论 |
| --- | --- | --- |
| 1 | 双路首稿与源码事实融合 | 首轮待核提交已恢复，原始失败及恢复证据保留 |
| 2 | 对实际完整候选的第一轮交叉审查 | 提出12组设计问题；宿主逐项裁决并修订 |
| 3 | 第二轮交叉复核，实际应用差异核对候选哈希 | 两路均确认12组问题关闭；仅余4处非阻断文字澄清 |
| 4 | 末次小范围文字与验收对齐核验 | 两路均确认全部关闭、可定稿，无新增待修项 |

最后受审正文SHA256为`0d4ccd254b5cb0fe2d9694fdc7ef12ae695d5446534a1ab289d057e4f0d8427f`。两路分别实际应用差异并核对一致；定稿后只更新本文件状态、研究证据元数据及索引，不改受审产品合同。各轮候选、差异、原回答、裁决、附件与工具回执保存在本机研究目录；公开产品文档不包含私人账号会话或恢复日志。

本结论是完整终态设计完成交叉复核，原会话复核不称fresh产品独立验收。文档结构、项目内引用、两个JSON示例及31项验收定义已核对；§13列的是实施验收目标，本研究未执行这些新增能力的真实验收。既有4文件58项测试只证明所选本地逻辑，不证明本方案已实现。完整设计定稿、代码实施、真机/公网/发布验收分别记录。

实现完成须满足§13全部适用验收；上游真实能力缺失标unsupported，未验证项保留未完成。文档检查不能替代产品验收。

### 16.1 两名subagent追加交叉评审与实施交接（2026-10-12）

按用户要求，另由两名fresh、非作者、只读subagent通读同一固定候选，并交叉核对关键反例；两路均确认可定稿，无阻断或必修发现。受审SHA256为`f2da84af5c670b8446710f72cf0685d02a88aca29bb3280ae6d749d5abef95b3`，完整范围及证据见[本次评审记录](../review/2026-10-12-multi-device-cloud-cross-review.md)。§1–15受审产品合同保持不变，不因没有发现而另造改动。

配套[完整实施交接Prompt](2026-10-12-multi-device-agent-cloud-IMPL-PROMPT.md)已落盘，包含I0–I8、A01–A31、门禁、恢复与使用方式。当前授权止于文档交接；没有开始产品施工。


### 2026-10-13 本地实施状态

配套完整实施 Prompt 已由用户明确采纳。候选已实施大量本地能力；按用户随后授权，原有 iOS 改动、AI-native 历史、device-delivery 副本与多设备云候选正在完整提交并整合到本地 main。历史分项 PASS 不等于当前整合源码全量验收。

新增拒绝审计后，最新完整负载 `denial-full-load` 为 FAIL：L1 p95 547.25ms / p99 1429.86ms、placement first_prepare p95 4861.09ms（COMMIT 4808ms）、授权 HTTP receipt p95 2976.52ms；根因尚未确定。`denial-required-full` 因用户要求停止验证以清理磁盘，被中断（exit 143），后续排队检查未启动。此前 placement p95 507.93ms 与 L1 p95 150.93ms / p99 327.32ms 的 PASS 只适用于新增审计之前的源码，不能覆盖最新失败。

当前事实见[同一执行记录](../review/2026-10-12-multi-device-cloud-execution.md)；实际入口见[使用指南](../multi-device-cloud-usage.md)和[运维与恢复](../multi-device-cloud-operations.md)。原架构合同与验收阈值保持不变。真实三 OS/跨设备/provider/公网/IaaS IAM/独立通道、正式签名、同步备库负载、浏览器绘制、区域恢复、72 小时与月度观察仍未完整验收，局部 Linux 内核/broker 与本机 PG 恢复证据不能抵扣。仅本地提交与整合获得授权；未 push、部署或使用真实付费资源，未得到代码独立验收 GREEN。

### 2026-10-14 main 续作结果

当前整合 main 的公共完整门禁与适用本地平台／安装／迁移／HA／崩溃／原生边界检查已通过；基础及实际同步备库完整负载已通过；100 浏览器参与的两组完整组合性能仍 FAIL，不能称完整本地交付。原输入、阈值和安全边界保持，旧 PASS 不覆盖最新失败。当前实际值、证据与真实外部条件见[同一执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-14-当前-main-本地续作公共门禁通过完整组合性能仍-fail)。本轮只有可逆本地施工授权，没有 commit/push/部署／真实付费资源或独立 GREEN。

### 2026-10-15 上一轮本地复验（历史）

从 `7fd9c37e` 保护已有未提交工作继续；前轮触发器 parse-once、共享只读／持久时钟／新快照修复保留。新增四对同库控制明确区分同步提交等待与本地准入，固定图只读请求从两次 SQL 往返减为一次，原时钟、授权、快照及耐久性保留；两项无完整收益的槽位试验已撤回。最新普通主库／同步备库各 11000 tasks／220000 ACK、五窗口 SLO 通过；两组浏览器仍 FAIL，组合组缺完整覆盖及后续故障验收。47 个实际 PG 向量通过，完整门禁与原始失败见[唯一执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-15-同步提交与准入分离对照及只读往返修复)。Actions 预算单列；本轮没有提交、推送、部署或修改日用实例。


### 2026-10-16 浏览器等待分解后的状态（历史）

四轮三组真实 PG 对照区分租户准入、全局准入和跨副本持锁／客户端间隙；三个局部性能试验均未获得完整负载收益，已撤回，原产品安全／耐久路径和前轮固定图只读修复保留。保留显式诊断、同 PG 时钟测试参照及最终异步观测后按原条件分类撤权拒绝的验收修正。最新四组全部完成五窗口、11000 tasks／220000 ACK，两浏览器各 11000 原生 Paint，组合组此前缺失的故障、重连、撤权及全表收敛已补齐；**仅同步备库本地 SLO 通过，普通主库故障窗口及两浏览器仍 FAIL**，尚未确定唯一剩余根因或稳定修复。旧 PASS 不覆盖最新失败。完整 gate、94 Node／47 真实 PG 等 13 项本地检查通过，仅为作者自检；当前数据、被撤回试验及资源收尾见[唯一执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-浏览器等待分解与完整负载复验)。Actions 预算与真实外部条件单列；本轮未提交、推送、部署、修改日用实例或使用真实付费资源。


### 2026-10-16 PG CPU 与 fsync 复验后的状态（历史）

最新四拓扑全部 FAIL；主库／同步各 11000 tasks／220000 ACK，同步全表收敛通过。主库本次故障窗口通过但稳态失败；浏览器少 1 个终局样本，组合在 4000 tasks 停止，故障等后续 NOT_RUN。原规模、五窗口和阈值保持，旧同步 PASS、旧完整 Paint 不覆盖最新失败。PID／cgroup 及交替对照支持持锁、跨副本与准入的放大链，CPU／fsync 唯一主导关系和安全修复未闭合；收紧准入与 CHECK 一次解析试验均撤回，产品字节与本轮开工相同。当前门禁、逐窗口事实及边界见[唯一执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-pg-cpu-与-fsync-主导关系复验)。Actions 预算单列，未提交、推送、部署、修改日用实例或使用真实付费资源，仍未完整交付。

### 2026-10-16 终局缺样与定向投递复验后的状态（历史）

保护原 17 项 dirty 工作，从整合 main 7fd9c37e 继续。四对真实同步 PG 控制证明客户端响应等待会串行挡住同租户其他已就绪节点；保留单一 pump 内每批最多四节点的定向投递修复，原准入、票据时限、权限与耐久链未改。最新组合组 11000 tasks／220000 ACK／11000 原生 Paint，故障、重连、撤权和同步全表收敛覆盖已补齐，延迟仍 FAIL；主库五窗口本地 SLO 本次通过，同步备库和单浏览器仍 FAIL，单浏览器后续故障覆盖 NOT_RUN。CPU／fsync／客户端持锁与准入的共同放大链仍待收敛，不称唯一剩余根因已消除。门禁、证据与剩余项见[唯一执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-终局缺样与定向投递复验)。Actions 预算单列；未提交、推送、部署、修改日用实例或使用真实付费资源，仍未完整交付。

### 2026-10-16 单浏览器覆盖与通知往返复验后的状态（历史）

保护原 21 项未提交工作，从 main 7fd9c37e 继续。提交后的提示事务 BEGIN／NOTIFY／COMMIT 保持原顺序与 local fsync，仅由三次客户端调用合为一次发送；原业务事务、同步 COMMIT、权威、准入、票据和负载门槛保持。最新四组均完成 11000 tasks／220000 ACK，两浏览器各 11000 原生 Paint，单浏览器终局与故障等后续覆盖本轮已补齐；主库／同步备库五窗口本地 SLO 通过，两浏览器仍 FAIL。客户端等待、准入、跨副本持锁、同步提交已用当前真实 PG 控制分别校准，CPU/fsync 的唯一剩余主导关系尚未闭合。完整门禁、各窗口与中断恢复见[唯一执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-单浏览器覆盖与通知往返复验)。Actions 预算单列；未提交、推送、部署、修改日用实例或使用真实付费资源，仍未完整交付。

### 2026-10-16 租约规划与浏览器积压复验后的状态（历史）

保护原21项未提交工作，从main 7fd9c37e继续。租约提示复用同连接SQL计划，每次仍核RLS／quarantine／时钟及原耐久COMMIT；实际SQL错误后的冷连接丢弃和原续租恢复经四对同库控制验证。背景批次8→2虽减少客户端累积持锁，却在四拓扑完整负载失败，已撤回。最新current四组完整11000tasks／220000ACK，两浏览器各11000原生Paint，主库本地SLO通过，同步备库及两浏览器仍FAIL；旧PASS不覆盖最新FAIL。13项本地required及96 Node／49真实PG通过，仅为作者自检；中间WAL同步长停顿、失败及其证据限制保留，不声称唯一剩余根因或整体验收已闭合。见[唯一执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-16-租约规划与浏览器积压复验)。Actions预算及真实外部条件单列；未提交、推送、部署、修改日用实例或使用真实付费资源。


### 2026-10-17 WAL停顿与固定只读组持锁复验后的当前状态

保护原21项未提交工作，从整合main 7fd9c37e继续。四对同同步PG控制证明固定只读组等待已完成客户端响应会阻挡另一副本writer；只将该固定图组的原只读COMMIT／共享解锁附于同一原SQL，业务写、依赖图、RLS／session、水位及全部门槛保持。旧36.64秒WAL空窗与Host FULL journal的不同表现保留，新组合缺样另由原ticket首次poll时已过期证实，不能混作同一根因。最新正式四拓扑各11000tasks／220000ACK、五窗口和两浏览器11000原生Paint均齐，但四组SLO均FAIL，旧主库PASS和诊断阈值满足不覆盖正式失败。13项本地required及96 Node／52真实PG通过，仅作者自检。完整负载收益和CPU／fsync／持锁／准入主导关系仍未闭合，详见[唯一执行记录](../review/2026-10-12-multi-device-cloud-execution.md#2026-10-17-wal-停顿与固定只读组持锁复验)。Actions预算和真实外部条件单列；未提交、推送、部署、修改日用实例或使用真实付费资源，尚未完整交付。

### 2026-10-19 本地续作后的状态

排队WSS心跳仅在原事务确认新epoch后退休旧已认证连接；原帧时间、当前权威证明和关闭结果分开记录，不续租、不改变错误expected规则。局部锁屏障改善未转化为稳定完整负载收益，读写分组和依赖图完成试验均撤回，PG kernel保持开工原字节。最终14项本地required与新本地DMG32项安装走查通过；同候选四拓扑仍全部FAIL，两浏览器后续未跑窗口明确NOT_RUN，SLO主导根因未闭合。见[当前执行记录](../review/2026-10-12-multi-device-cloud-execution.md#local-continuation-20261019)。无提交、推送、部署、日用实例修改或真实付费资源；本次本地目标尚未全部完成。

### 2026-10-19 原阈值等待链续作

冻结候选`1d35643b215586a3629fdd2c58f923531431c145af2d97b5e7badaaf71646955`四组before/after源码及2066构建文件全部一致；14项必需门及当前桌面32项通过。调度提示批次与每租户Hub合并有失败前例/实际PG或屏障后例，但四拓扑仍FAIL，I7/性能主导因果仍未完成。原100租户/10000连接/百万历史/100TPS/20事件、pool128及全部耐久、时限和SLO不变。200条声明原请求等待链只属于4租户诊断，不冒充全量或外部验收。详细局限和下一种有效小型实验见[本轮报告](/Users/wangyixiao/WorkSpace/Octoooo-task-artifacts/multi-device-cloud-20261019/slo-chain-20261019T034439Z-743d46/REPORT.md)。
