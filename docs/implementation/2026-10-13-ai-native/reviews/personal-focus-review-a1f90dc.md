# Personal Focus 增量验收 — a1f90dc

结论：**RED（本增量有 2 个 P2 问题）；整体 AI Native / PLAN.md 验收仍为 INCOMPLETE。**

固定候选：`a1f90dc0e59790d7fdae2efcb5413aaefdacc1e2`。2026-10-13，Windows，本轮 fresh 只读 reviewer；不参与产品实施。作者继续修改工作区，本报告所有产品代码由 `git show a1f90dc:<path>` 读取，不把未提交修改算作候选。允许写入的仅为本验收报告及独立复现产物。

## 覆盖与证据

审阅范围：`apps/web/src/device/personal-focus.tsx`、`personal-outbox.ts`、`shared/encrypted-drafts.ts` 设备身份扩展、`packages/client/src/personal-input.ts`、对应浏览器与客户端测试。为证伪替代路径，另只读追踪 Device 挂载、DeviceClient HTTP 校验、后端 permission catalog 和 Microphone 生命周期。

已核实所提供日志文件的 SHA-256：

- WSL `/tmp/anyvia-personal-focus-check-04.log`：`69c7a659485072b22c9f4de37de649fc6289e61fa64c79322a0602f79c5c21e7`。记录 TypeScript checks 和 1 个浏览器测试通过。
- WSL `/tmp/anyvia-device-drafts-04.log`：`e50a72afc2d19c6d22296fe45f338e6f8dbae1b5539ad1d035926a23748d4f03`。记录 1 个 storage integration 测试通过。
- 日志位于 WSL，但正文 test root 为 `C:/WorkSpace/Octoooo-ai-native-delivery`，不将日志所在路径解释为 Linux 运行验收。日志本身没有完整 commit 或浏览器绑定信息；按提供上下文只能记为 Chromium 证据，不能外推 Firefox/WebKit。
- 已查看 `test-results/ai-native-delivery/personal-focus-chromium/320.png`：回执语义写明“已确认接收 · 尚无执行完成证明”，320 宽布局未见横向溢出。其余 390/768/1440 文件存在；没有逐张视觉检查。
- 本轮独立 Chromium 动态反例：`node test-results/ai-native-delivery/personal-focus-review-repro-a1f90dc.cjs`，退出码 0。脚本通过 Git blob 加载固定候选 TS/TSX/CSS，使用真实 React/WebCrypto/IndexedDB/browser，HTTP 服务为受控测试夹具；不声称真实节点/Agent 验收。

原始复现输出：

```text
REPRO F1: persisted unknown survives storage, but empty current catalog exposes no unlock/history/status entry.
REPRO F2: lock during held submit leaves enabled unlock inert; guard remains held by network promise.
```

## F1 [P2] 当前许可目录阻断已持久化原请求恢复

位置：`apps/web/src/device/personal-focus.tsx:24-32`，尤其第 32 行；跨许可恢复拒绝在第 92 行。

触发：在当前许可下发送，请求已落入加密 outbox、网络丢回执而保留 unknown。之后许可过期/撤销、目标不再可用导致当前 catalog 不含它，用户刷新页面。页面仅提供当前许可选择，只有选中许可才挂载 PersonalComposer；解锁、本机列表、status 操作全部在 Composer 内。即使同空间还有另一个许可，旧项也被第 92 行的 permission ID 比较拒绝。

后果：本机仍保存着原话和原 requestId，但用户没有 UI 路径查看/核对；重新授权得到新许可也不能恢复原许可项。目录故障同样封住本机内容入口。此处不是授权允许重发的问题，应该保留设备绑定范围内的本机恢复，并让原请求按原边界查询、诚实呈现服务端拒绝结果。

证伪与独立验证：

- 后端 `apps/gateway/src/adapters/sqlite/personal-device-input-permissions.ts:60` 只列 active、非 quarantined 且 assertCurrent 成功的许可，403/404/409 会跳过；不是服务端承诺永久返回已用许可。
- `packages/client/src/personal-input.ts:61-63` 的 status 刻意允许使用已过期许可的原 boundary；恢复不需要创建新 submission。
- legacy 按钮进入旧 Tasks，与这个 v3 加密 outbox 无恢复连接。
- 固定候选 Chromium 复现先真实持久化 unknown，再把 catalog 改为合法空数组后 reload，验证无解锁表单、无原请求列表。submits 仍为 1。

建议验收补项：未知请求刷新后许可过期、撤销、catalog 空/失败、同空间换许可，均仍能在正确设备身份下查看本机原请求，并只发原 status，不创建新 submit。

## F2 [P2] 悬而未决的网络操作使锁定后的解锁按钮失效

位置：`apps/web/src/device/personal-focus.tsx:47` 与 `55-59`，入口 `81-85`。

触发：确认发送或核对原回执后网络一直未结束；用户点“锁定”（或隐藏页面触发锁定）。clear 增加 generation，清正文并置 busy=false，但是 guard.current 仍为 true；随后解锁表单按钮看起来可点击，却在 act 第 56 行直接 return。

后果：用户无法按 UI 正常解锁自己的本机草稿，只能等网络结束，或离开/重载并重新选许可。网络一直挂起时等待无界。明文确实已清除，本问题是恢复交互失效，不是泄密。

证伪与独立验证：

- `personal-outbox.ts` submit/status 调用没有提供取消信号。
- `packages/client/src/personal-input.ts:40` 仅转发可选 signal；`packages/client/src/client.ts:60-80` 通用 request 没有默认 timeout，因此不能依赖底层有限等待解除 guard。
- 固定候选 Chromium 服务端保留第二次 submit 的响应不结束，确认 submit 已开始，然后锁定；填写口令，assert 解锁按钮 enabled，点击后仍只有锁定表单、无正文编辑区。夹具清理时才结束 held response。

建议按 generation 管理操作/取消网络等待，避免旧 finally 清除新操作 guard。验收需覆盖锁定后立即重新解锁，晚到响应不回填正文、不写入错误身份、不自动重发。

## 已确认的正向边界

- `personal-outbox.ts:35-48` 先 prepare 固定 submission，再 await 加密 store.save，确认 saved、read/status 后才调用 input.submit。持久化冲突会阻断 dispatch。加密存储 readwrite 事务使用 strict durability，等待事务完成；源码结构支持发送前持久化。现有 UI 测试本身并没有在接收 submit 瞬间检查 IDB，不能把它单独称为严格持久化顺序的动态证明。
- unknown 恢复和 reconcile 复用存储的 submission/requestId/permission.expected，调用 status 而非 submit。原测试覆盖有效许可下 reload、原 ID 查询、双击只有一次 submit。
- DeviceClient 校验 v3 response contract，PersonalInputClient 进一步绑定 requestId/submissionId/permissionId/dispatchId，执行状态不虚报完成。
- 设备 scope 与 Owner scope 使用不同 namespace，deviceBindingId 为 binding 的 SHA-256；Owner principal/AAD 保持原字节结构。checkedScope 拒绝混合身份，重新配对隔离新 binding。storage 测试含隔离、重载恢复、密文篡改、冲突、锁定证据。
- store 内 revision 检查使并发落为冲突分支；UI 普通冲突草稿只读，需明确另存。对未知/已发原请求禁止直接 submit，保存时也拒绝改写非 draft 正文。
- 锁定会清 key/generation 并通知 UI 清 text/phrase/row/list；异步 UI 更新有 generation 检查。没有观察到本范围新增跨身份明文回填路径。

## 未验及范围限制

本轮没有完成 Firefox/WebKit、设备真实前后台/锁屏、真实 ASR/录音、真实节点 v3 撤权/预算/执行、跨设备接续、目标 Linux、Apple、Android 或 HarmonyOS 真机；没有把 Chromium 夹具或 TypeScript checks 代替这些验收。未做完整 concurrent submit/reconcile UI 矩阵或电源/进程崩溃测试。个人输入完整 UI、成果/回听/语义寻址等 PLAN.md 后续范围不在本增量通过声明内。

即使后续修复上述两项，也必须在新的固定候选上重验，不能直接将本报告改写为整体 GREEN。
