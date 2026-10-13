# PF-F3：Owner 周期刷新不抢占仍有效的本轮

状态：方案就绪，未实施。类型：formal。

执行前必须阅读 [完整工作包](../web-admin.md) 中 PF-F3 对应章节、[共同基础](../foundation-and-execution.md) 和 [覆盖边界](../coverage-boundaries.md)。证据以交叉复核后的裁决为准；旧审计不证明当前候选仍存在问题。调查项需先完成实验再采用已准备的实施分支，低成本确定收益不受任意百分比门槛排除。

共同约束：在 C:/WorkSpace/Octoooo 对应的独立候选工作，先读 C:/WorkSpace/AGENTS.md、仓库规则与CONTRIBUTING。核HEAD/dirty、实际Node/ABI和workspace realpath；保留原工作区与他人修改。不读取真实凭据、数据库、会话或私人附件，不调用真实Agent，不部署、发布或自动commit/push。使用合成数据，保留授权/一致性/幂等/取消和原生资源所有权。区分mock、浏览器、原生平台和最终制品证据；没有设备不得宣称验收。

以下prompt在实际派发且获得该阶段授权后使用；本轮文档生成没有执行它们。

## 执行 Prompt

```text
实施 PF-F3，按 full-program/web-admin.md 的 WA-00/PF-F3 修 PersonalWorkspaceProvider：周期tick合并/跳过in-flight，保留15秒总期限，显式区分manual/mutation失效与周期刷新。保留vault→spaces→vault权限lifetime、generation、hidden/锁定/unmount取消及内存清空。虚拟时钟验10秒周期能提交、20秒挂起15秒终态、周期abort0、并发周期1、hidden请求0、旧代次提交0；再补真实React浏览器fixture。快网1350请求/小时是原静态推算，不伪称已节省。禁止真实服务/用户数据。
```
