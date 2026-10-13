# WA-M4：长列表、图片与媒体缓存的 trace 驱动立项

状态：方案就绪，未实施。类型：investigation-and-conditional-implementation。

执行前必须阅读 [完整工作包](../web-admin.md) 中 WA-M4 对应章节、[共同基础](../foundation-and-execution.md) 和 [覆盖边界](../coverage-boundaries.md)。证据以交叉复核后的裁决为准；旧审计不证明当前候选仍存在问题。调查项需先完成实验再采用已准备的实施分支，低成本确定收益不受任意百分比门槛排除。

共同约束：在 C:/WorkSpace/Octoooo 对应的独立候选工作，先读 C:/WorkSpace/AGENTS.md、仓库规则与CONTRIBUTING。核HEAD/dirty、实际Node/ABI和workspace realpath；保留原工作区与他人修改。不读取真实凭据、数据库、会话或私人附件，不调用真实Agent，不部署、发布或自动commit/push。使用合成数据，保留授权/一致性/幂等/取消和原生资源所有权。区分mock、浏览器、原生平台和最终制品证据；没有设备不得宣称验收。

以下prompt在实际派发且获得该阶段授权后使用；本轮文档生成没有执行它们。

## 调查或分阶段执行 Prompt

```text
调查 WA-M4，按 full-program/web-admin.md 用合成1k/5k/10k列表和20次媒体/预览生命周期记录真实浏览器trace、DOM/commit/长任务、下载解码及回收。先归因再比较selector/memo、列表windowing、缩略解码、epoch+id+version有界缓存；根据真实热点、收益和复杂度判断；数值仅为复杂改造比较目标，不排除低成本的确定收益。PDF已lazy，不重复立项；私有媒体不能公共缓存。必须说明键盘/读屏/搜索/滚动锚点与撤权验证方法，输出候选量化收益/资源预算/回滚。当前只调查，不访问真实服务或用户附件。
```

## 条件实施 Prompt

```text
根据WA-M4中能归因的trace选择一个最小热点实施：先selector/memo去重复，再考虑列表windowing；图片按展示尺寸缩略解码，媒体仅在同授权epoch/id/version做有界复用。用full-program/web-admin.md的候选设计，不因未达50%试验目标排除低成本的确定收益，也不为目标改业务可见数据或削弱校验。缓存条目/字节/并发上限必须明确并测溢出清理；撤权/离页/换身份无旧内容回填。列表保留键盘、读屏、搜索和滚动锚点。分提交并复测工作量、交互和内存回落，不访问真实附件或生产服务。
```
