# WA-M1：官网访问、样式与资产预算

状态：方案就绪，未实施。类型：investigation-and-conditional-implementation。

执行前必须阅读 [完整工作包](../web-admin.md) 中 WA-M1 对应章节、[共同基础](../foundation-and-execution.md) 和 [覆盖边界](../coverage-boundaries.md)。证据以交叉复核后的裁决为准；旧审计不证明当前候选仍存在问题。调查项需先完成实验再采用已准备的实施分支，低成本确定收益不受任意百分比门槛排除。

共同约束：在 C:/WorkSpace/Octoooo 对应的独立候选工作，先读 C:/WorkSpace/AGENTS.md、仓库规则与CONTRIBUTING。核HEAD/dirty、实际Node/ABI和workspace realpath；保留原工作区与他人修改。不读取真实凭据、数据库、会话或私人附件，不调用真实Agent，不部署、发布或自动commit/push。使用合成数据，保留授权/一致性/幂等/取消和原生资源所有权。区分mock、浏览器、原生平台和最终制品证据；没有设备不得宣称验收。

以下prompt在实际派发且获得该阶段授权后使用；本轮文档生成没有执行它们。

## 调查或分阶段执行 Prompt

```text
调查 WA-M1，读 full-program/web-admin.md 对应章节，只用当前官网源码和隔离本地服务器。固定dirty摘要，测首页/guide、亮暗/移动桌面、冷暖、CPU节流的waterfall、CSS coverage、LCP/CLS和解码，不把未引用PNG或目录字节算首屏，不机械defer主题脚本。提交可复现脚本、分类型预算及候选方法对照；以10KiB/15% CSS、20%关键图占比与10%改善作复杂优化比较目标，小而确定的无效工作另按成本/风险评估，不因未达数值而排除。当前只调查，不改官网设计、不访问线上CDN/真实数据；若成立生成可复制的最小实施prompt与回滚点。
```

## 条件实施 Prompt

```text
根据已完成WA-M1的waterfall、CSS覆盖/级联、主题断点和资源预算，在独立候选实施证据支持的最小官网优化。使用full-program/web-admin.md的方案，已确认无效的较小重复也可低风险移除；不要为达到固定百分比引入复杂拆分。分别提交样式去重、实际热点图片尺寸/加载策略或按页资源改动；只选调查支持的分支。保留主题防闪、视觉/语言/锚点/可访问性。复测相同冷暖场景和全部主题断点，记录收益及回退点；不得改动未冻结的设计工作、删除未引用资产库或部署网站。
```
