# 双 agent 交叉审查与设计问题闭合

日期：2026-10-22。审查类型：源码事实、方案一致性、协议适配与实施交接审查。**不是实施后的独立代码验收，不是产品 GREEN。**

## 分工和过程

按用户要求调用两个子 agent：Anyvia agent 调查当前仓库及已有 Codex/Claude/ACP/消费产品接入；OctoDesk agent 调查原生控制、Loop、Scheduler、Memory、审批和标准适配。两者互读对方调查及共享合同并提出反例，主 agent 复核官方规范与共同决策、修订联合合同。随后各自生成分仓方案/Prompt，再交换进行最终交叉审查。

原始审查意见保留于 [Anyvia agent 审查](review-by-anyvia-agent.md)和 [OctoDesk agent 审查](review-by-octodesk-agent.md)，旧候选原文引用是问题证据，不应覆盖已经修订的正式合同。下表聚合重复意见，保留所有关键风险。

## 已纳入最终设计的修订

| 发现与来源 | 最终设计处理 | 实施验证 |
|---|---|---|
| 长 Loop 不能沿用 10 秒票据/两小时 task（P1-01、R-O-03） | 独立 root lease、短命令与 attempt；每轮及副作用前重新准入；恢复能力细分 | J10、J11、J18；A09/O04 |
| 撤权/卸载可能遗留仍运行任务（P1-02、R-O-05） | 生命周期矩阵；阻未来工作、持久停止意图、原生未证停止标 stop_unconfirmed；最小旧 operation 对账通道 | J17；A12/O02/O10 |
| 事件规则 revision 进入去重键会重放旧事件（P1-03） | stable ruleId + source identity + eventId；编辑生效水位；明确 replayIntent 独立授权 | J09；A08/O05 |
| 不同数据库不能承诺同事务 outbox（P1-04、R-O-01） | 同库原子，跨库/进程用持久 saga、领域回执和原生映射；unknown 禁止盲重试 | J05、J06；A07/O02 |
| 调度 authority 迁移没有唯一 epoch 真源（R-O-02） | Anyvia transfer registry 协调，旧端 fence/watermark 与 unknown 清理后 CAS，再激活新端 | J08；A08/O05 |
| Memory 注入不能证明模型认知因果（P2-05、R-O-06） | 区分 prepared/actual injected/provider sent/receiver reported；used 只表示可证的实际请求注入 | J13；A11/O07 |
| Memory 所有权不能虚构 Project ACL（P2-06） | 原生 ownerKind 为 local_user/account_user/department/organization；scope 标签显式映射，保留原 opaque namespaceId | J14；A02/A11/O01/O07 |
| Forget 后旧 session/summary/continuation 仍可能带入内容（P2-07、R-O-04） | 续问/恢复前检查 lineage；无法清除则重建受控上下文或拒绝，旧备份核最新删除水位 | J15；A11/O07 |
| Forget 不等于删除原文件/邮件/用户产物（R-O-04） | 清理 Memory 及桥控派生副本；原件遵其生命周期，不自动扩大删除授权 | J15、J16；A11/O07/O08 |
| 72 小时可能引入无界费用/外发（R-O-07） | 隔离确定性负载、明确预算/窗口、可恢复 runner/停止阈值；真实时间证据，缺条件明示阻塞 | J20；A14/O10 |
| 现 socket 只有 human-cli，不能假设已有集成强身份 | 新 integration profile 和独立 scoped credential；认证派生 actor，不允许自报 | J01、J12；A06/O01 |
| 个人版与生产恢复锚不可仅靠配置说明 | SQLite 组合安装、同源 UI/强身份链接、可安装独立 Recovery Authority；禁止测试锚改名 | J01、J15、J21；A04/A05 |
| MCP 已现代，原生/消费协议不可混为一种 | 补差额而非虚构迁移；Codex/Claude 保留原生；Muse/Muse Code 与 Grok Bot/Build 分开 | P03–P06；A13/O09 |
| 标准 transport/Task 不提供全部业务保证 | 实际 A2A binding；RPC ID 与 operationId 分开；终态 GetTask；业务 cursor/收据保留不受协议 Task TTL 误删 | P01–P03、P08；A02/A03/A07/O02/O09 |
| 一次性目录 picker nonce 不能每次周期触发重消费（最终互审） | nonce 用于初次/修改绑定，持久 schedule scope 保存获准范围，逐次准入复验当前许可与真实路径 | J07；A08/O05 |

对应规范以 [00 联合合同](00-INTEGRATION-CONTRACT.md)各节、[01 协议裁决](01-PROTOCOL-RESEARCH.md)为准。工作包引用用于快速定位，不能替代完整 J/P 场景。

## 设计验收与产品验收的界限

设计包含两仓全部必需工作、共同协议来源、独立制品交换、错误和恢复语义、产品 UI、迁移运维和联合验收终点。方案中的接口/扩展名及制品目录是实施约定，不代表已有可用 API、现成 SDK 或已生成的制品 hash；实施先冻结机器 schema 和兼容向量。

这轮完成的是设计问题闭合。没有运行真实模型、72 小时长稳、跨平台安装或两仓互操作测试；没有证据可以把这些写为 PASS。现存 Anyvia full SLO FAIL 与第三方消费账户未验证状态保持可见。未来实施的代码审查、原生运行、目标平台验收和正式发布分别记录，不能继承本文件的设计结论充当产品通过。

最终分仓方案/Prompt 已完成互审：Anyvia agent 复核 OctoDesk 最终方案与 Prompt，关闭其提出的全部设计 P1/P2；OctoDesk agent 复核 Anyvia 最终方案与 Prompt，确认 R-O-01～R-O-07 均已纳入设计且无新增 P1。最后两项 Memory ownerKind 与 picker nonce 寿命的 P2 澄清已直接修正文稿并复核。两份原始评审文件保留最终复核段落。

主 agent 复读共同合同、协议裁决和四份分仓文件，核对22项联合场景、8项协议门禁、Anyvia 14个工作包与OctoDesk 10个工作包，检查资料包内相对Markdown链接。交付附 `bundle-manifest.json`，逐文件SHA-256用于确认两仓持有相同设计；这不是未来实现包的schemaDigest、运行制品签名或测试证明。
