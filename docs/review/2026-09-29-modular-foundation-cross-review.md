# Anyvia 架构最终方案与实施Prompt交叉审查

日期：2026-09-29。范围：[最终方案](../plan/2026-09-29-modular-open-source-foundation.md)及[完整实施Prompt](../plan/2026-09-29-modular-open-source-foundation-IMPL-PROMPT.md)。基线：HEAD `9defe0da9949c5a8b67e0b58d9fffae57a597754` 加当前dirty工作树。

按用户当次要求只调用1个subagent：`/root/architecture_cross_review`。该agent独立只读核对方案、文档入口、开发/发行指南、package/workspace/tsconfig、CI、控制端口及交付脚本，随后同一agent补核Prompt；未派发其他agent、未新调Pro、未修改产品或运行产品门禁。下面是意见与宿主裁决，不是产品独立验收。

## 审查发现与修正

| 编号 | 级别 | 发现与源码依据 | 宿主裁决 |
|---|---|---|---|
| F1 | P1 | AF06要求第二真实控制源，原DoD却允许声明单源代替；`src/agent-input.ts:19-28`生产只装配Codex，`src/adapters/source-connectors.ts:5-8`其它来源为observe/usage | 采纳。AF06-A扩展接口/host与AF06-B真实第二control分别验收。单源声明仅限制发行范围；缺第二源证据不能关闭整体目标 |
| F2 | P1 | 公开许可、历史发布、维护承诺仍需owner决定，原总DoD混合了本地实施和正式发行；发行指南仍有Windows/Mac联合发布约定 | 采纳。源码/工程候选、设备/真实服务验收、正式发行三面独立计数。许可候选留docs，不将根LICENSE当已批准；不捏造CODEOWNERS。本Prompt不授权commit/push/公开发布，缺条件继续独立工作 |
| F3 | P2 | domain/application允许依赖列遗漏connector-api；`service.ts:6`、`dispatcher.ts:2`消费中立控制对象，`port.ts:1,40-44`却耦合ClientError | 采纳。domain与application/ports分行；后者可依赖中立connector-api，HTTP状态在transport映射，不复制接口绕禁边 |
| F4 | P2 | spike没有退出范围，性能目标缺少无需确认的冻结程序 | 采纳。首候选前登记workload/环境/采样/阈值，继承旧预算；无预算依重复基线及噪声自主冻结。每技术一个真实切片、至多两次有根因修复验证，按预定回退；不借此跳过必需工程或调松RED |
| O1 | 建议 | AF07“两消费者”可能被套到单产品BSP | 采纳。只对实际共享模块适用，不造第二消费者 |
| O2 | 建议 | 合同迁移可能遗漏已有exports | 采纳。显式保留`./r6`、`./browser`、`./schemas/*`、`./fixtures/*`兼容 |
| O3 | 建议 | 旧文案仅建议AF00–AF02，可能提前结束 | 采纳。最终方案与Prompt统一AF00–AF08全程，首段仅为依赖顺序 |
| S1 | Prompt补核 | 初稿将取消列为第二provider必需；当前`ControlHandlers`没有cancel（`port.ts:31-38`） | 采纳。区分排队取消与provider可选interrupt；不支持时明确拒绝，不伪造成功也不排除可靠第二源 |
| S2 | Prompt补核 | Prompt须同样明确性能/spike自主冻结规则 | 采纳。同步到Prompt的AF00和阶段规则 |

宿主再次读取了生产组合、ControlHandlers、错误类型和application导入，确认F1/F3/S1的源码依据。文档链接、代码围栏、空白及diff检查在收尾验证；没有运行新产品测试。所有审查指出的文字缺口已纳入，收尾文本由宿主核对，未另开新review轮次。

## 交接结论

主路线保留：5单元workspace、模块化Gateway、独立设备/管理Web、共享契约与原生产品家族。新会话提交配套Prompt后连续完成全部授权工程，不逐阶段确认；外部依赖缺失明确保留未完成，并继续不受影响工作。不能用本方案审查或既往Pro意见替代未来固定代码候选的required gates。

本轮交付仅为文档；没有启动新实施会话，没有commit/push/部署。原有dirty/untracked工作保留。
