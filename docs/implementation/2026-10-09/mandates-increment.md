# W04 Mandate 与主持交接增量

2026-10-10，状态in_progress。前一Obligation/closure检查点为 `0c414047c56df6585260114398c4243943c3965b`，不是RC。此次34文件已生产合入，原始文件及哈希恢复点在 `artifacts/w04-mandate-final-stage/applied-20261010T005309`。完整W04和真实外部代理未完成。

## 接线与授权边界

Mandate复用唯一DispatchGrant，并在其创建、入队、准入、最终消费、真实回执对账的事务中附加限制；不建立第二套可独立发动作的Grant。跨多个绑定Grant共用行动/追问/费用/工作量/期限/冷却账本；unknown保留预留。实际回执成本可以超出估算，记录真实花费并停止超额后续动作，不改写为预算内。

加密保存原话、候选理解、行动范围与历史。激活时固定完整受信编译描述符的AEAD快照和摘要；后续参数、效果schema、compiler版本、原生来源、因果/触发、目标会话或授权身份变化必须重新修订激活。历史active不是当前可执行授权，恢复代次与quarantine阻断旧授权。

当前真实动作compiler、主持来源registry与独立processor-read/recipient-disclosure授权账本尚未接通；默认compiler/registry拒绝执行。非空隐私授权ID或recordIds也明确拒绝，不能拿合成ID集合代替真实授权。测试注入的合成compiler只验证本地确定性算法，不作为provider证据。原隐私ID预算fixture改为明确无私人资料，另有专门原非空ID拒绝测试。

Case仍是唯一沟通主持权威。交接分两步：先提交暂停并收紧旧Grant，再提交受信registry的目标；admitted/unknown必须对账后才可确认交接。确认后仍暂停，不自动恢复旧Mandate或Grant。根修正容量预留策略：保留事项既有完整控制理由容量，在实际添加/完成主持交接时再检查新增字段，不因尚未选择交接而缩减普通事项可保存容量；任何后续失败不能回滚此前的可靠暂停或截断原文。

## 数据与集成审查

正文和历史引用变化推进水位，异常erased委托不能被活跃Case的新读取/执行忽略。删除覆盖current/history/activation及丢引用后的固定命名孤立对象，严格验证数字修订后缀与完整AEAD身份，避免含冒号/下划线ID的前缀误删。预算、预留和回执只按对账目的保留，不声称外部副本删除。新增activation引用纳入唯一备份对象登记。

根三方合并保留了Obligation密文水位、孤立删除、覆盖索引、Owner identity和HTTP取消修复。静态检查发现隔离修复包把review迁移放在Mandate表建立之前，已移到表建立之后；未虚构运行红测。Dispatch使用窄structural participant接口，避免仅类型引用也形成依赖环。

## 首轮真实验证

- 165311063363Z API索引生成通过；165338256939Z协议/client/connector-api包构建通过，103schemas镜像一致。两个命令曾短暂重叠，之后165610591497Z `check:api-index`单独通过且源码/制品稳定，未把重叠过程当冻结证明。
- 165423705697Z 首轮5文件53pass/3fail，源码/制品稳定。两项旧Case容量oracle暴露过度预留；一项legacy交接fixture登记ID与目标不一致，尚未到容量断言。实际红证据保留。
- 165423717595Z首轮typecheck失败：never箭头函数控制流未收窄，以及UUID默认参数过窄。已改命名never函数与明确string类型，不加非空断言隐藏检查。
- 165610576485Z 修复后5文件56/56通过，包含服务、独立review、HTTP及既有Case/Dispatch。165610577552Z typecheck、165610591497Z API一致性、165610605547Z依赖边界均通过；四次源码/制品稳定。尚未执行此次Mandate后的完整gate或正式Mandate UI旅程。

接下来仍需完整UI、受信compiler与两类隐私授权、原生HumanRequest/消费闭环、真实provider、完整回归及最终四角度审查。支持矩阵与原需求不因这些阻塞删除。
