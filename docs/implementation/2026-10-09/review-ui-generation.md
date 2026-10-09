# UI 代次与验证脚本增量审查

审查者：provider_research；2026-10-09。本轮仅源码审查，不修改生产、测试或根状态文件，不重复执行正在进行的 full。不是最终四路验收。

## 发现与闭环状态

2026-10-09 20:08 后复核：UI-GEN-01、UI-GEN-02 均已修复并有三引擎真实回归证据。以下保留初始发现；不是当前仍未修复的问题。此次仅复核源码和已有证据，没有重跑测试或修改源码。W03 保持 in progress。

### UI-GEN-01：手动刷新可以吸收新水位而保留旧草稿

`apps/web/src/owner/personal.tsx` 的 interval 分支现在比较 nodeId、vaultGeneration、authorityEpoch、restrictionSequence，并在变化时清除明文、重新加载。这能处理轮询看到的变化。

但 `load()` 获得 status 后直接写 `observedVault.current = status`，没有先比较旧水位或清除 draft/editing/deleting/exportConsent。确定的源码路径：页面留有未保存正文，其他 Owner 会话完成 lock/unlock，用户在下一次 interval 前点击“刷新资料”。`run()` 仅清 preview/导出 URL；`load()` 吸收新水位且保留旧草稿。之后 interval 看到同一新水位，不再触发清理。导入完成的 onCommitted 也会进入该 load 路径。

这不是后端权限检查绕过；它破坏了“权限代次变化使旧页面敏感状态失效”的 UI 保证。初始为源码确定路径，已向主线报告。现已复核 `receiveStatus()`：load、interval 和错误后的状态回读统一先比较 nodeId/generation/epoch/restriction，变化或锁定时清理敏感状态，再记录水位；load 变化时也清除旧搜索词。手动刷新不再无条件吸收水位保留草稿。状态清理同时关闭历史详情。

### UI-GEN-02：现有远端锁定测试未保证错过 locked 状态

`UPGRADE.T02.204` 通过真实 Gateway 先 lock、等待 1100ms 冷却、再 unlock，随后等待旧草稿清空。调用与数据是真实的，能够验证这个真实时序下最后清理；但没有控制 8 秒 interval 的相位。轮询可能恰好在 1100ms 锁定窗口看到 locked，旧有 state 检查即可通过。因此，即使该测试通过，也不能单独证明“所有轮询都错过 locked 时，仅凭新 generation 仍能清理”。

现已复核修复测试：分别运行 refresh 与 poll 两个分支；给浏览器 vault GET 设置 gate，在实际 Gateway 完成 lock、冷却、unlock 后才释放并调用 `route.fetch()`，接着返回该真实响应。测试断言收到的 states 非空且全部为 unlocked，并断言旧草稿被清空、当前资料重新显示。故不再依赖偶然观察到 locked，也没有使用 mock 成功响应替代真实操作。

### 正式证据

已读 `test-results/complete-upgrade/20261009T120803814462Z-personal-generation-import-three-engines/result.json` 与 `output.log`：2026-10-09 20:08:03–20:08:48 +08:00，个人资料与导入两旅程各在 Chromium、Firefox、WebKit 执行，6 文件、6 测试通过；exitCode 0、sourceChangedDuringCheck false、artifactChangedDuringCheck false。没有将“6/6”解释为六条独立业务旅程或真实移动设备通过。

同时复核导入修正：仅在目标 spaceId 就绪时挂载 `PersonalImportPanel`；异步文件读取使用独立 fileEpoch，网络预览/提交沿用 request epoch。清文件、隐藏和卸载会递增 fileEpoch，避免已失效文件读取晚到恢复正文；修改用途等预览输入不会误取消仍有效的文件读取。上述正式证据包含三引擎真实导入旅程，但未据此宣称所有任意文件读取时序都已穷举。

## 已确认设计与解释边界

- interval 检查包含节点、vault generation、authority epoch 和 restriction sequence，变化时清理草稿、资料、预览、导出同意并重新读取；读取失败也会清理。它是最终一致的轮询，不是即时远程锁屏。忙碌或隐藏时暂停轮询，不能把“8 秒”解释为严格最大清理延迟。
- 本地锁定先清理敏感状态再发请求；本地 generation 拒绝旧请求回包。现有真实延迟 records 回包测试保留了该覆盖。
- `PersonalImportPanel` 随 spaceId/vaultGeneration 改变重建，并有文件读取/网络请求的 epoch 与中止清理；当前轮询清理空间再重新载入也会使导入状态重建。未发现轮询直接授予新行动权或发送 Agent 请求。
- `vitest.browser.config.ts` 对 Chromium、Firefox、WebKit 都包含 personal-vault-ui 和 personal-import-ui；每个项目设置 OCTO_BROWSER_ENGINE。personal-vault-ui 根据该值选择对应 Playwright 实现，没有无条件 Chromium 的假三引擎路径。截图使用引擎子目录，避免互相覆盖；未安装引擎会导致启动失败，没有降级为跳过。
- 这些是桌面宿主上的浏览器引擎和 390px viewport 验证，不能据此声明真实 iOS/Android、后台系统生命周期或跨物理设备通过。

## source 检查脚本

已读 `scripts/run-upgrade-source-check.py`。full 顺序为 gate、tooling、smoke、native、三引擎 browser、e2e；子命令非零立即退出，未发现吞失败继续报成功的逻辑。Node 22 可执行文件与 SQLite binding 使用 runtime-lock 的 SHA-256，并核验 Node/pnpm 版本；native/full 还核验便携 clang.exe 哈希，指定 CC 和 sanitizer 失败终止选项。

脚本通过显式可执行路径和 shell=False 运行子进程，只对该进程设置 PATH、CI 等；不执行安装、不改全局环境。已有 PLAYWRIGHT_BROWSERS_PATH 会被保留，默认指向仓库浏览器目录；因此解释验证结果时应保留实际运行环境和归档证据。pnpm 仅核验版本，LLVM 周边库/浏览器二进制未在此脚本逐一验哈希，不能把该检查称为整套工具链签名认证。

脚本明确说明这是 Node 22 source profile，不认证提议的 Node 24 发布组合。应通过 run-upgrade-check.py 记录源码、构建产物与输出的哈希；只读审查没有把正在运行的 full 预先标为通过，也没有据此推断真实 provider/设备接入已验收。
