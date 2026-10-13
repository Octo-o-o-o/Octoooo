# Personal Canvas / 原请求恢复增量验收 — 2fd63f4

结论：**本次限定增量验收 PASS，无新增阻塞发现；a1f90dc 的 F1/F2 已在固定候选独立复验关闭。整体 AI Native / PLAN.md 仍为 INCOMPLETE，不构成整体验收 GREEN。**

候选：`2fd63f43389532dce7d09d47ecaecc19c9bf8b70`。日期：2026-10-13。fresh reviewer，未参与实施；产品源码只读。作者仍在工作，所有被审产品源码均用 `git show 2fd63f4:<path>` 读取，浏览器打包也通过 esbuild onLoad 从该 commit 加载相关 TS/TSX/CSS。未将作者后续工作算入候选。唯一写入文件为本报告；独立测试脚本经 node stdin 运行。

## 实际覆盖与证据

范围：Web `personal-focus.tsx`、`personal-outbox.ts`、`personal-canvas.tsx`；client `personal-input.ts`、`personal-artifacts.ts`、DeviceClient v3 白名单；Gateway device ingress 成果 GET；contracts 注册和成果 schema。为证伪另只读追踪设备界面挂载、成果 HTTP 和 SQLite 精确版本授权服务。

提供证据 `/tmp/anyvia-personal-canvas-check-03.log` 的 SHA256 已实读核对：`62045632f1ebed4977af9c04b12c730b8212fb55bb333634e17f72bf603a2b37`，匹配 JSON。JSON 为 completed / exit_code 0。日志记录 packages build、typecheck、5 个 client tests、ingress 筛选 1 passed / 2 skipped、device/owner 生产构建、2 个浏览器测试通过。实际 executable 为 pwsh.exe，测试 root 为 `C:/WorkSpace/Octoooo-ai-native-delivery`，所以这是 Windows 运行证据，不是 Linux 平台通过。日志未打印完整 commit，不能单靠它证明候选绑定；源码绑定由本轮 git show 和独立检查补充。真实隔离 Gateway 配对—授权—读取—撤销测试源码已核对；该真实 Gateway 测试采用提供的运行证据，本轮没有重跑 Gateway 全套。

本轮独立运行三组，均退出码 0：

1. 将上一轮独立 Chromium 反例脚本的产品 source pin 改为 2fd63f4，并将断言改为期望修复行为。真实 React/WebCrypto/IndexedDB，受控 HTTP 夹具。
2. 固定候选的 personal-focus UI 测试，使用固定 Git blob 打包，在 Chromium 重跑；去掉写截图动作。验证空目录恢复、原 requestId status、只一次 submit、两个固定版本并排、320/390/768/1440 无横向溢出、held status 锁定再解锁。
3. 独立 DeviceClient / PersonalArtifactClient 负向矩阵：读取后 grantRevision/versionId/artifactId/hash/spaceId/caseId/expiresAt 改变，损坏 bytes，过期，已取消 signal，读取中设备身份替换，以及非精确 v3 路径。全部拒绝；正向固定 bytes 一致。

独立测试运行使用现有 node_modules 与已生成 contracts/browser 依赖；产品 TS/TSX/CSS 固定到候选，不声称完全隔离、从零构建。client CJS 夹具有 import.meta 编译警告，测试未使用相应资源 URL 分支，断言均完成。

原始独立输出：

```text
PASS F1: empty catalog recovers original local request without resubmit.
PASS F2: held submit lock aborts operation and immediate unlock succeeds.
PASS fixed candidate Chromium: original status recovery, two exact versions, responsive widths, held status lock/unlock.
PASS fixed candidate client: grant/version/hash/scope/expiry mutation, corrupt bytes, aborted signal, obsolete device identity, exact path rejection.
```

## 旧 RED 闭环

- F1：`personal-focus.tsx:27-36` 新增不依赖当前 permission catalog 的设备绑定本机恢复入口。按 binding SHA256 过滤 profile，恢复 Composer 以 profile node/space 读取；历史选择恢复原 permission，不再强制等于当前选中许可。`personal-input.ts` status 仍使用原 requestId/expected，过期许可只阻断新 submit。独立反例确证 catalog 空时可解锁和看到原请求，submit 次数保持 1；UI 重跑确证 status 使用原 requestId。catalog 请求失败也不隐藏恢复按钮（源码覆盖）。
- F2：`personal-focus.tsx:50-67` guard 改为具体 AbortController；锁定递增 generation、abort 并清 guard，旧 finally 只能清自己的 controller。`personal-outbox.ts` 将 signal 传至 submit/status；`personal-input.ts:40` 合成 20 秒 timeout。独立 held submit 与 held status 两种场景都能锁定后立即解锁；没有因恢复自动重发。旧报告保留，其结论只针对旧候选，不改写旧证据。

## 成果画布边界

- `personal-artifacts.ts:9-33` 将 grant/revision、space/case、artifact/version、SHA256、长度、MIME、来源及期限一起绑定；先读精确授权，再取 bytes，校验长度和 SHA256，最后重读授权。任何变化不返回可渲染 Blob。已取消或过期在检查处拒绝。
- DeviceClient `request` 只开放精确 input POST、成果 GET 目录/单 grant；media 仅允许 grantId + content=1，限制 16 MiB、类型、无重定向、无 cookie/cache。request/media 保留 generation 检查，晚到旧身份响应拒绝。独立矩阵已验证旧身份响应及越界路径。设备界面 `device.tsx:83` 用 binding 为 PersonalFocus key，换绑卸载旧组件。
- Gateway `device-ingress.ts:22` 只新增 `/v3/device/personal/artifacts` GET。HTTP 层拒绝未知/重复 query 与错误 content 参数，调用独立设备身份验证；metadata beforeWrite 重验，download 分块 guard 重验。服务绑定设备 fingerprint/binding/generation、原授权边界、固定 artifact/version/hash/attachment，并拒绝撤销、过期或换绑。输入事项许可不授予成果 bytes。
- schema `$id` 为 `urn:octoooo:schema:personal-device-artifacts:1`；新 contract 注册特意不加 `http-`，与 schema 一致。response 强校验必要字段、UUID、SHA256、容量与 additionalProperties。
- `personal-canvas.tsx:33-47,57-61` 文本作为 React `<pre>` 文本渲染，无 HTML 注入、脚本执行、文件运行或外链导航；只展示 plain/markdown/csv/json 文本和 png/jpeg/webp 图片，文本展开限制 1 MiB。其他格式明确拒绝。比较仅在同 artifact、不同固定 version 时成立，界面不推断最新版本。
- `personal-canvas.tsx:12-23` 收起/隐藏/授权失败清 previews、refs 和对象 URL，取消请求并递增 epoch；异步结果以 epoch、abort、document.hidden 阻止晚到回填，卸载释放 URL。到期每秒检查已显示版本并清空。这部分清理/到期机制做了源码核对；本轮未额外做真实浏览器冻结/恢复及图片 URL 内存释放测试，不将源码检查写成这些动态场景已验。

## 保留限制

未完成 Firefox/WebKit、物理设备前后台/锁屏、真实录音/ASR、目标 Linux、Apple/Android/HarmonyOS、真实 Agent 执行及整份 PLAN 的其他要求。本轮 Chromium 是受控夹具；提供的真实 Gateway 是隔离测试节点，不是生产/物理设备验收。未重做完整跨身份并发矩阵、浏览器崩溃持久化矩阵或离线撤销推送验收。服务端撤销后已读到浏览器的内容不会凭空消失；本画布在后续授权失败、隐藏/收起、到期时清除，没有实时撤销推送的证明。以上均不扩大本次局部 PASS 为产品整体 GREEN。

