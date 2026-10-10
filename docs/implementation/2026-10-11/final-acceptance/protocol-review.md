# Fresh 独立只读验收：协议与 Source 融合 v2

结论：本次覆盖的软件协议与 Source 融合范围 PASS，未发现可成立的阻断缺陷。整体交付仍为待主线完整 gate 最终回执；这不是完整产品、真实账号、真人认证、Windows 原生端点或日用观察期验收。没有替用户扩大切换授权。

## 固定候选与只读证据

- Anyvia：`<HOME>/WorkSpace/Anyvia-mac-continuation-20261010`；最终 source-3 manifest 2907 文件，文件 SHA-256 `d8dd77d127b9d49a032f6401523fc917fbc00040b02c8f32ae2b8619622bdc8c`。运行前、运行后逐项验证均零不匹配。
- Source：`<HOME>/WorkSpace/SayDo-anyvia-continuation-20261011`；`e2e/evidence/2026-10-11-source-respond/source-freeze.json` 所列 12 源码/文档及 9 Console bundle 文件，前后均零不匹配。此清单不是 Source 全仓冻结证明。
- 独立复核记录：`final-protocol-v2-freeze-verification.json`。产品、测试和仓内证据未编辑；外置浏览器副本、独立重启 fixture、报告与运行输出均在本 tools 目录。
- 先按 review accept 阅读规则；未读取真实 Keychain、凭据、用户数据库或账号，未运行 Swift 整套测试，未提交、推送或部署。

## 实际覆盖

1. **Source 与 Owner 身份边界**：Source `packages/daemon/src/index.ts:529-530,1024-1027` 实际构造 Business 并传给 session supervisor 和 Owner handler；不是仅存在 schema。Owner handler `packages/daemon/src/api/personalContextOwner.ts:27,43` 在读正文前后鉴权。`business.ts:114-146` 从原 pending 收据、原 Focus 快照和原许可生成 source_suggestion，核对 reviewDigest 后才准备内存 Effect；真实请求须与同进程 held 身份、permission、完整 Effect 和 durable envelope 一致。Anyvia `apps/gateway/src/adapters/sqlite/personal-saydo-business.ts:67,94` 导入和发送独立 v2 建议，不接受伪 owner actor。
2. **不会把建议变成人类批准**：Source `business.ts:149-153` 仅观察原生收据；必须为 consumed/rejected、匹配建议 decision、screen、screen_authenticated/os_biometric 和 decidedAt，才结算。未调用原审批写闸。实际跨服务运行证明提交后 pending，零模型请求；合成的原生强认证终态才 applied。弱认证、错 boundary、Focus/nonce/许可变化、未准备、改写、重复、清理后重放负例通过。真实人脸/指纹/屏幕确认不在这些测试证明内。
3. **v1 与精确协商**：Source v1 personalContext 类型相对当前 Git HEAD 无 diff，v1 合同 4 测试通过，新 Effect 的 v1 parser/permission/journal 入口拒绝由 Source 负例覆盖。Source supervisor `sessionSupervisor.ts:121-136` 与 Anyvia `business-v2-client.ts:9-27` 校验精确 digest、identity、capabilities、queryDigest；旧 v2 digest 只完成一次协商发送后关闭，不发送业务、不降级。当前 digest `sha256:a70250f8658c7d31cca3ba9b3b6a4278d83ffca9c23e92d282c46d1d6b589f9c`。
4. **恢复与回执**：Source `business.ts:139-158` 缺失 held 时不能重新提交；独立新增的真实 SQLite/Registry 重启测试销毁原 Business，再用原数据库创建新 Business，历史返回 unknown/result null，原 Effect request/suggest 被 suggestion_not_prepared 拒绝，原审批仍 pending。Anyvia `personal-schema.ts:536` 隔离恢复的业务、事件映射和事件回执；`personal-saydo-business.ts:52` writer 重查隔离状态、原连接/peer、事项版本与权限，run 在外发前置 unknown 并增 revision，不自动重放。事件历史回执摘要、语义摘要、删除、恢复 quarantine 与连续同步 unknown/撤销终止已运行。
5. **B1 父凭据与受控写出**：生产 composition.ts:205 构造 SaydoB1Model，凭据由私有部署文件闭包读取；model-info 不公开 credentialFile。配置严格字段、凭据摘要变更拒绝已运行。Business `personal-saydo-business.ts:98-110` 检查两份精确披露、原目标和单次预算，通过 Dispatch 消费授权；`b1-model.ts` 在 TLS 建立后最终 writer 再核授权并 end(body)，没有工具、重定向或自动重试。独立跨产品测试使用真实双方 SQLite 和本地 TLS 模型流，证明一次请求、五个 Dispatch 记录、结果只回 Source 内存；临写撤销模型披露则零网络请求、原作业 unknown。供应商账户有效性、实际扣费和在线模型质量未验。
6. **通用 Owner 与成果合同**：运行通用 OwnerClient 对真实隔离 gateway 的读写、严格响应拒绝、HTTP response 合同、artifact HTTP/device 测试。`personal-saydo-business`、`personal-artifacts`、`personal-device-artifacts` 的 docs/contracts 与 protocol/docs/contracts 两份生成 schema 字节一致；Owner schema runtime 和前端 response routing 已接线。此为所选路径的运行验证，不以 schema 一致单独宣称全产品闭环。

## 独立运行回执

全部输出位于本报告同目录：

- `final-protocol-v2-independent-tests-direct.log`：Anyvia 5 文件、11 测试通过，含 Source 跨产品实际服务、B1 TLS、旧 digest、严格 Owner 合同、事件历史。
- `final-protocol-v2-source-tests.log`：Source 2 服务文件、9 测试通过；同次浏览器 1 项因本机默认 chromium 1228 不存在失败，保留该失败，不能把该次运行写为全绿。
- `final-protocol-v2-source-browser-external.log`：外置副本使用现有 Chromium 143.0.7499.4，1 文件、1 测试通过。副本只改 import/source root/证据输出位置，生产 bundle 与真实 Owner HTTP/SQLite 未替换；外层 Owner 身份门和 transport 是公开软件 fixture。`protocol-v2-readonly-browser/evidence/source-owner-handoff.png` 已目检：明确显示 source_suggestion、仍需原审批确认、无确认摘要、unknown。bundle index SHA 与冻结一致。
- `final-protocol-v2-source-restart.log`：自行新增的服务重启负例 1 测试通过，未沿用作者的成功断言作为证据。
- `final-protocol-v2-general-contract-tests.log`：通用 Owner/HTTP/artifact/device/event sync 5 文件、19 测试通过。
- `final-protocol-v2-v1-contract-tests.log`：v1 合同 1 文件、4 测试通过。

## 未决与历史失败

- 首次 pnpm exec 在执行测试前触发 pnpm 11 依赖同步，因无 TTY 拒绝；`final-protocol-v2-independent-tests.log` 保留失败。随后直接使用本地 Node22/vitest 成功，没有执行依赖安装；源码冻结仍完全匹配。
- 主线 fullgate14/15 失败不能当作通过。本报告未收到 fullgate16 最终回执，亦未替主线重新跑完整 gate；整体 required gate 结论须由主线真实最终回执补齐。
- 未将 Windows 管道 fixture 作为原生身份证明，也未将合成强认证字段作为真人认证证明；Source 全仓冻结、供应商账户、真实云与长期日用观察期均非本独立范围 PASS 的含义。

无新增可复现 P0/P1/P2 阻断发现；本次 PASS 只适用于以上精确候选和实际覆盖。
