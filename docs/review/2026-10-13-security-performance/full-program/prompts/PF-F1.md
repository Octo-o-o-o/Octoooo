# PF-F1：合同生成拆分和页面按需加载

状态：方案就绪，未实施。类型：formal。

执行前必须阅读 [完整工作包](../web-admin.md) 中 PF-F1 对应章节、[共同基础](../foundation-and-execution.md) 和 [覆盖边界](../coverage-boundaries.md)。证据以交叉复核后的裁决为准；旧审计不证明当前候选仍存在问题。调查项需先完成实验再采用已准备的实施分支，低成本确定收益不受任意百分比门槛排除。

共同约束：在 C:/WorkSpace/Octoooo 对应的独立候选工作，先读 C:/WorkSpace/AGENTS.md、仓库规则与CONTRIBUTING。核HEAD/dirty、实际Node/ABI和workspace realpath；保留原工作区与他人修改。不读取真实凭据、数据库、会话或私人附件，不调用真实Agent，不部署、发布或自动commit/push。使用合成数据，保留授权/一致性/幂等/取消和原生资源所有权。区分mock、浏览器、原生平台和最终制品证据；没有设备不得宣称验收。

以下prompt在实际派发且获得该阶段授权后使用；本轮文档生成没有执行它们。

## 执行 Prompt

```text
实施 PF-F1，先执行 full-program/web-admin.md 的 WA-00，重新建立真实候选基线。分析 schema依赖、入口可达与index/r6重复，生成共享ESM验证器及兼容re-export，按合同族拆registry；完整保持有效/非法payload判定。Owner页面lazy须同步处理其响应registry、加载错误和离线，Device保留同步关键校验。PDF已经lazy，不当新增优化。分提交交付生成器、路由、测量证据；列初始递归静态/按需/worker/CSS字节及交互时间，对照Owner30%和Device15%的试验目标，收益未达如实解释而不删校验。禁止访问真实服务或用户数据。
```
