# Web 端实施 Prompt

请在当前 Anyvia/Octoooo checkout 实施 `docs/review/2026-10-13-security-performance/plans/web.md`，修复 W-01/W-02/W-03 的客户端部分。先读适用 AGENTS.md、CONTRIBUTING、`02-findings-and-decisions.md` 和 `raw/web-cross-review.md`，再核 SDK 与 React 的实际调用链。

候选审计基线为 HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加 dirty 工作区；先检查当前版本是否已修，保留用户所有改动。实现权威在 packages/client/src，src facade 和 web/client.js 不手工改；应按生成流程同步派生产物。本任务不重写正在设计的 anyvia-site 官网。

顺序实施：

1. W-01：普通 JSON 请求合并调用者 signal、总期限和身份生命周期 abort，覆盖等响应头与等 body。停止/换身份取消旧传输，保留代次栅栏。写操作超时必须保留原 request/turn ID 和未知结果查询，禁止换新 ID 自动重发。
2. W-02：在单飞同步期间记住后续更新，完成后从当前 cursor 补 delta；有界串行合并、可停止、无事件风暴无限并发。暂停 snapshot、发唯一更新、释放旧响应后必须自动收敛；覆盖 delta 末页窗口和授权代次变化。
3. W-03：pending snapshot 内增量维护去重 Set，异常/失效/提交时正确释放。跨页重复、offset、完整快照原子提交不能退化；1k/5k/10k 对象访问计数近线性。服务端 snapshot/cursor 优化归后端任务，不在此并行改 Gateway。

用自建可控 fetch/WS/时钟夹具先证明旧行为，再验证修复；不访问实际网关、私有数据或模型。运行定向 SDK 测试、受影响 Web 浏览器验证、包构建/生成漂移检查；shared contract 若变化按 CONTRIBUTING 跑对应消费者验证。不要为局部改动无依据重复全量重建。

交付每项实际差异、命令/退出码、同步收敛和取消证据、算法计数与对应环境、未验三引擎/真机及回退方案。性能不许把一次 Node 计时写成真实浏览器收益；未运行检查单列。不得自动 commit/push、签名、安装、部署或发布。需要独立复评时采用 fresh 只读 reviewer，作者不自审。
