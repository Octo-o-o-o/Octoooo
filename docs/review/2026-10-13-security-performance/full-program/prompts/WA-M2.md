# WA-M2：隐藏 Device 的保活与多标签/同页轮询协作

状态：方案就绪，未实施。类型：investigation-and-conditional-implementation。

执行前必须阅读 [完整工作包](../web-admin.md) 中 WA-M2 对应章节、[共同基础](../foundation-and-execution.md) 和 [覆盖边界](../coverage-boundaries.md)。证据以交叉复核后的裁决为准；旧审计不证明当前候选仍存在问题。调查项需先完成实验再采用已准备的实施分支，低成本确定收益不受任意百分比门槛排除。

共同约束：在 C:/WorkSpace/Octoooo 对应的独立候选工作，先读 C:/WorkSpace/AGENTS.md、仓库规则与CONTRIBUTING。核HEAD/dirty、实际Node/ABI和workspace realpath；保留原工作区与他人修改。不读取真实凭据、数据库、会话或私人附件，不调用真实Agent，不部署、发布或自动commit/push。使用合成数据，保留授权/一致性/幂等/取消和原生资源所有权。区分mock、浏览器、原生平台和最终制品证据；没有设备不得宣称验收。

以下prompt在实际派发且获得该阶段授权后使用；本轮文档生成没有执行它们。

## 调查或分阶段执行 Prompt

```text
调查 WA-M2，依 full-program/web-admin.md 建15分钟虚拟时钟与浏览器fixture，矩阵覆盖Device active/document.hidden、4页面和1/2/5标签。分别计WS保活、附加refresh、Owner只读poll及消费者，验证Owner通知/历史动作，不能直接停Device session。前置W-01/W-02/PF-F3完成后再量。比较暂停无消费者poll、同tab观察单飞、跨tab只传失效提示三种候选；按章节立项条件给收益与权限边界。当前只调查，不广播私有数据/token，不访问真实服务；输出达标候选的实施prompt及独立回退设计。
```

## 条件实施 Prompt

```text
依据WA-M2的消费者/请求矩阵，按full-program/web-admin.md先实施同tab内确定无消费者poll暂停与只读in-flight合并；保留Device session通知/历史动作、恢复单次补查、撤权和身份epoch隔离。仅当本tab方案后仍有明确收益且浏览器支持/故障接管已证时，按批准设计实现跨tab失效提示或调度协调；不广播token/私有响应，不共享mutation expected。每层独立提交，可安全退回独立session。验证1/2/5标签、隐藏/激活、leader关闭、换身份和唯一静默更新；数据回填/重复业务动作必须为0，不接真实账户。
```
