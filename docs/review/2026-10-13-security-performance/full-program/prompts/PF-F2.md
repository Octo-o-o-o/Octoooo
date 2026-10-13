# PF-F2：公开构建资产的缓存、预压缩和异步交付

状态：方案就绪，未实施。类型：formal。

执行前必须阅读 [完整工作包](../backend.md) 中 PF-F2 对应章节、[共同基础](../foundation-and-execution.md) 和 [覆盖边界](../coverage-boundaries.md)。证据以交叉复核后的裁决为准；旧审计不证明当前候选仍存在问题。调查项需先完成实验再采用已准备的实施分支，低成本确定收益不受任意百分比门槛排除。

共同约束：在 C:/WorkSpace/Octoooo 对应的独立候选工作，先读 C:/WorkSpace/AGENTS.md、仓库规则与CONTRIBUTING。核HEAD/dirty、实际Node/ABI和workspace realpath；保留原工作区与他人修改。不读取真实凭据、数据库、会话或私人附件，不调用真实Agent，不部署、发布或自动commit/push。使用合成数据，保留授权/一致性/幂等/取消和原生资源所有权。区分mock、浏览器、原生平台和最终制品证据；没有设备不得宣称验收。

以下prompt在实际派发且获得该阶段授权后使用；本轮文档生成没有执行它们。

## 执行 Prompt

```text
在 Anyvia/Octoooo 实施 PF-F2 后端部分，先读 C:/WorkSpace/AGENTS.md、CONTRIBUTING.md、docs/review/2026-10-13-security-performance/full-program/backend.md 边界/PF-F2 及 performance-followup/raw/frontend-packaging-cross.md。固定隔离候选。当前 protocol-adapter 全局 no-store 涵盖静态，static.ts 每次同步整读，允许文件名regex不证明内容hash。以构建manifest精确识别公开hash JS/CSS，提供br/gzip协商、Vary、编码正确ETag/304，异步流或有界缓存；保留API/附件no-store、CSP与白名单。HTML注入后的字节决定验证器，SW/legacy重验证，Owner主HTML可保守no-store。测q=0/identity/406、304、完整解压、路径穿越、并发释放及最终包资产。协调Web构建/打包，不扩大SW范围，不触真实服务、不部署、不自动提交；给响应矩阵、传输计数和安全回退。
```
