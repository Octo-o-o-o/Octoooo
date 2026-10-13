# WA-M3：离线 shell 内容摘要和升级原子性

状态：方案就绪，未实施。类型：investigation-and-conditional-implementation。

执行前必须阅读 [完整工作包](../web-admin.md) 中 WA-M3 对应章节、[共同基础](../foundation-and-execution.md) 和 [覆盖边界](../coverage-boundaries.md)。证据以交叉复核后的裁决为准；旧审计不证明当前候选仍存在问题。调查项需先完成实验再采用已准备的实施分支，低成本确定收益不受任意百分比门槛排除。

共同约束：在 C:/WorkSpace/Octoooo 对应的独立候选工作，先读 C:/WorkSpace/AGENTS.md、仓库规则与CONTRIBUTING。核HEAD/dirty、实际Node/ABI和workspace realpath；保留原工作区与他人修改。不读取真实凭据、数据库、会话或私人附件，不调用真实Agent，不部署、发布或自动commit/push。使用合成数据，保留授权/一致性/幂等/取消和原生资源所有权。区分mock、浏览器、原生平台和最终制品证据；没有设备不得宣称验收。

以下prompt在实际派发且获得该阶段授权后使用；本轮文档生成没有执行它们。

## 调查或分阶段执行 Prompt

```text
调查 WA-M3，遵循 full-program/web-admin.md，在隔离浏览器profile和本地fixture构建A/B离线shell，只改pcm-capture.js、HTML和hash chunk分别实验，并覆盖安装中断、多tab和离线。当前network-first不能直接称缓存失效，记录真实字节/cache版本和更新触发。若复现才制定包含所有allowlist内容摘要、独立版本cache与原子激活的实施prompt；不得扩大SW白名单或清个人草稿。当前只调查，输出三引擎/宿主未验矩阵，不访问真实服务/用户缓存。
```

## 条件实施 Prompt

```text
依据WA-M3双版本实验，在full-program/web-admin.md与PF-F1/F2最终manifest合同下实施离线shell升级修复。优先内容摘要覆盖所有公开allowlist文件并使用独立版本cache；只有实验支持时再改激活、旧tab兼容和清理策略。完整安装后才切新版本，未完成安装保留旧版可用；按当前版本cache读取，避免跨版本文件拼接。保持Owner离线scope及草稿加密、Authorization/API零缓存。验证只改pcm/HTML/hash chunk、quota失败、断网、多tab和离线冷启动；不清真实用户缓存，不部署。
```
