# ACP 持久历史与首次设置布局独立增量验收

结论：**GREEN，仅针对本次固定增量范围**。旧 `report-final-product-v2.md` 原稿保留；其中 ACP 已保存回复暂停后失去读取入口的 P2，在当前候选已闭合。旧 Firefox/WebKit 首次设置标题位置门禁也已用独立首屏测量通过。本报告不代表全仓门禁、发布或真实供应商全旅程验收。

## 固定候选与独立边界

- 候选 `<HOME>/WorkSpace/Anyvia-mac-continuation-20261010`，source-6 manifest SHA256 `bc7a56d1f8bd20d597af1c4f9eaee8c5f514d6ac53d0e7af9d18b00b9035eebd`。
- 开始与结束均逐项核验 2909 文件，0 差异。结束结果 `reviewer-history-layout/end-freeze-verification.json`。
- 使用 review accept 轻量单次、fresh 只读；未修改候选源码、测试或作者证据，未提交，未读取真实凭据、未调用真实模型、未运行整个 Swift suite。
- 浏览器使用独占 `reviewer-history-layout/frozen-dist/`，35 文件复制前后哈希一致，结束也无变更；避免与主持重建竞争。
- 自建 fixture、配置、日志、截图和报告均在外置 tools 目录。读取作者 README 仅用于理解声明，不把作者 PASS 作为独立证据。

## 实际覆盖与证据

1. **服务与独立反例：3 文件 8/8 PASS**，`reviewer-history-layout/node.log` 和 `node-summary.json`，真实退出 0。
   - 原候选 `acp-history.test.ts` 3 项及 `acp-artifact-expiry.test.ts` 3 项独立执行。
   - 新增外置 `independent.test.ts` 2 项：复用公开构造 fixture，但独立编写验收断言，调用真实 SQLite 服务、连接 lifecycle 和 backup/restore 实现。
   - 完整回复保存后关闭模拟原生运行时，实际 `pause → remove → readd`：每个阶段都可重新 list/history 读原请求和完整回复；history 不调用 native binding；旧 cursor 每次失效；observe 与旧 pending enqueue 拒绝；可导入成果列表为空；累计 send 仍为最初 1 次。
   - 实际 `createBackup → prepareRestore → Store 重开 → Vault unlock`：锁定时拒绝历史；解锁后旧 Owner 边界和旧 cursor 拒绝，新当前 Owner 边界可读取 2 条隔离历史及原完整回复；observe/artifactObservation 拒绝；模拟原生访问总计 0 次。这不是直接修改 quarantine flag 的替代测试。
   - 覆盖跨空间、跨连接、Owner authorityEpoch/vaultGeneration/restrictionSequence 不符、锁库、回复 hash 损坏拒绝；原测试另覆盖 HMAC cursor 篡改、上限 51 拒绝、分页正常、连接 revision/epoch 变化及 restrictionSequence 使 cursor 失效、body await 后 Owner 失效、未知/截断状态、严格 HTTP response contract。
2. **实际 Chromium / Firefox / WebKit：6 文件 18/18 PASS**，`browser.log` / `browser-summary.json`，真实退出 0。
   - 每引擎执行当前首次设置 UI 的 5 项与 ACP history UI 的 1 项。连接与 ACP 响应为公开 HTTP fixture，Owner production bundle、Gateway 与 Vault 初始化为实际实现；不冒称真实供应商调用。
   - 暂停状态可列出并打开原请求/回复；页面 reload 及重新 Owner 解锁后，移除/隔离状态仍可读，执行按钮 disabled；重新添加 configured revision 刷新后仍可读；ACP 网络动作仅 list/history；文本中的 `<script>` 按文字呈现；未知和截断明确标示。
   - 首次设置持久暂停/恢复、跨页面 CAS、真实往返证据呈现与连接入口等原用例在三引擎均通过。
3. **额外独立真实首屏布局：三引擎 3/3 PASS**，`layout.log` / `layout-summary.json`。
   - 原 y<400 断言可受初始化后自动滚动影响而得到负 y，因此另写 `review independent top-of-document narrow onboarding heading layout`，等字体加载并显式 scrollTop=0，要求 0≤y<400，且页面 scrollWidth≤390。
   - 冷启动和初始化后标题 y 均为：Chromium **246.78125**，Firefox **246.80000**，WebKit **246.78125**；三者 scrollY=0、scrollWidth=innerWidth=390。
   - `evidence/personal-onboarding-ui/<engine>/<run>/review-{cold,initialized}-layout.json` 和对应 viewport 截图保留。人工查看 Firefox 冷启动首屏：标题、说明、三个节点入口清楚，无横向溢出或遮挡。
   - 补测按名称筛选，18 项非目标测试 skipped；这些 18 项已在上一独立运行全部通过，不将本次 skipped 写成通过。

## 源码核对

- `apps/web/src/owner/personal-acp-invocation.tsx:14`：持久 list/history 与临时 preview 无依赖；历史 fieldset 仅受 busy/外层 disabled 限制，执行 fieldset 另受 executionDisabled 限制。
- `apps/web/src/owner/personal-connections.tsx:31`：ACP 历史组件保留于 paused/removed 和恢复隔离卡片；权限代次/revision 重挂载后仍有可发现的持久列表入口。
- `apps/gateway/src/gateway/personal-acp-http.ts:6-8`：body await 后再次核验 Owner；list/history 都解析并传入当前 expected；没有绕开 API 鉴权。
- `apps/gateway/src/adapters/sqlite/personal-acp-invocations.ts:46-47`：本地解密历史要求当前解锁空间，详情精确 connectionId，校验输出 hash；分页连接存在性与 revision/epoch 绑定。原 storedBoundary/current/observe 与制品来源守卫未放宽。
- `apps/gateway/src/adapters/sqlite/personal-invocation-list.ts:9-15`：cursor 签名和 table/node/space/connection/authorityEpoch/vaultGeneration/restrictionSequence/connectionScope 绑定；分页 1–50。
- `apps/web/src/owner/main.tsx:42`：首次设置标题与说明移至节点选择之前；`personal-onboarding.tsx` 内不重复主标题。实际三引擎首屏证据与这一结构一致。

## 限制与旧证据处理

- 本报告只覆盖当前 source-6 的 ACP 持久历史和首次设置布局增量；旧产品报告其他证据及未验项目原样保留，不通过改名抹除旧失败记录。
- HTTP fixture 浏览器层与真实 SQLite/备份恢复服务层分别验证；没有在同一浏览器旅程连接真实 ACP 供应商再完整备份恢复，也未使用真实账号、原生文件或模型。
- 主全仓 required gates、已安装应用、真机/语音/推送、真人多日、发布、提交推送均不由本 lane 声称完成。后续源文件变化需要按新候选重新评估。
