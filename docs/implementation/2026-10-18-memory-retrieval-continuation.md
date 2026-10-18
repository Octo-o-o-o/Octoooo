# 记忆检索续作：ACK 时序门禁与冻结证据覆盖

2026-10-18。承接[19组与资源修复](2026-10-18-memory-retrieval-stability-performance.md)，保留该轮全仓失败、公开标注失败与所有unknown。本轮定位并修正全仓唯一失败的测试同步条件；不修改生产Host、Gateway、Vault、检索或编译行为。需求/收益门槛仍未成立，P1未启动。

## 先复现 ACK 时序，再修测试

旧`multi-device-opencode-host.test.ts`等待Gateway任务completed后，立即要求Host本地journal无待确认回执。实际合同为：Gateway `applyNativeEvidence`提交completed→服务端发`receipt.acks`→Host接收并持久标记acknowledged。前者可早于后者，完成状态不是回执已抵达Host的同步屏障。

新增真实本地TLS反例，调用原事务完成后才阻止服务端发送终态ACK；此时Gateway确已completed，但journal仍有terminal回执。保留旧立即空队列断言的红例确定失败，与上一轮全仓错误一致；红例原稿、SHA、退出1和原日志保留。随后回归明确验证ACK前`acknowledged=0`、放行后通过真实Host变为1、待确认队列清空，原create/append各一条不重复。失败清理也始终释放ACK，不手工清journal或替Host确认。

原OpenCode测试将completed且journal为空放在同一轮等待中；仍为原30秒、100ms间隔，原45秒测试总期限、结果/调用数/凭据边界/create+append/最终空队列断言全部保留。failed仍直接进入原错误诊断。不是延长截止、跳过用例、扩大SLO容忍或改变生产回执协议。

## 冻结结果的条件性覆盖诊断

不重新推理、不修改查询、来源、排名、标签、历史允许集或2000token/16KiB预算。本地核验前轮实际编译结果及计划的SHA、原授权manifest、保留期限，然后只统计原双遍来源自一致的grade2在已冻结B1/B2实际完整包中的覆盖。

若仅假设样本审计问题均已解决，其他已完成来源结论与编译结果不变：B1、B2各只覆盖任务1，合并仍为1个任务/1个家族，少于要求3/3。该任务两条来源不能冒充两个独立任务。任务4有自一致直接支持候选但未完整装入预算；原18,350字节正文不切片。

这是“只修审计、其他结果不变”的条件性诊断，**不是所有未知标签的理论上界**。来源等级分歧、未判与原19失败仍unknown；它们将来的可靠标注或新的真实来源可以改变结果。现有标签、可审计任务3、实际完整预算直接支持缺口0、6题答案未知均未更改。既定public48/private20诊断请求不因续作重置；本轮新增模型调用0，未应用两轮失败的分类校准。

## 验证与边界

红例退出1（预期复现），修正后的原生OpenCode/ACK顺序/跨Hub专项3项通过。最终`pnpm gate`退出0：2603项通过/59项跳过，391文件通过/13跳过；完整构建、lint、typecheck、边界与Node门禁通过。旧全仓FAIL和红例仍是原失败记录；本次PASS来自修改后的固定候选，不是把隔离通过抵扣旧失败。固定候选非作者只读R2复评未发现阻塞问题，未独立重跑或读取私文；审查见[审查记录](../review/2026-10-18-memory-retrieval-continuation-review.md)。

本轮不重跑未变的词法/预算资源benchmark，其前轮8组warm PASS、冷136.97ms及迁移高峰值继续按原候选SHA保留，不冒充新测量。没有新UI/Discover/原子编译命令、产品开关或关闭P1候选。§6.5、P1权限/失效/Owner到一次领取仍NOT_STARTED/NOT_RUN；旧四拓扑SLO FAIL、browser环境失败、真实日用/180题/14天20任务条件未关闭。P2/P3不扩展。

未外发私人资料、提交、推送、部署、下载模型或修改日用实例；本轮起点61个未提交文件受SHA保护，生产Host等已有dirty不覆盖。沿用原密钥与2026-11-01 03:06:26.916 UTC到期时间，不扩额或自动清理。

证据根：`/Users/wangyixiao/.octoworkflow/local/evidence/anyvia-memory-implementation-20261017/continuation-20261018T102118Z-797ac088/`。`red-ack-order.log`、`ack-focused.log`、`archived-bounds-v2.json`、`REPORT.md`及独立原稿记录代码、命令、失败与方法边界；私人标识派生只在`archived-bounds-v2.enc`。
