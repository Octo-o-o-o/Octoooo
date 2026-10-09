# 本节点便利解锁与可读导出 UI 实施证据

2026-10-09；这是 W03 增量，不是完整 W03 或完整 Anyvia 验收。

## 正式接线

- `apps/web/src/owner/personal-local-unlock.tsx`：Owner 设置读取、本人知情同意启用、显式使用、锁态可撤销、revision/generation CAS、失败只 GET 核对且不自动重试动作、节点/权限/锁态/隔离/后台/解绑清理。留存状态支持 none/retained/unknown 和受管目录数量，不假称离线副本已擦除。Windows 账户便利不等于每次 Hello 或本人在场；Owner 凭据持有者可调用解锁的是 Gateway 节点。默认配置关闭的 unavailable 页面保留口令路径。
- `apps/web/src/owner/personal-export.tsx`：当前空间 JSON / Markdown 敏感明文显式同意，非恢复包说明，32 MiB 普通下载上限，实际 picker 可用时的直接流写入，EOF/结束标记与 writer.close 完成检查，reader/writer 取消及缓冲清理。普通下载只声称完整文件交给浏览器，未声称磁盘已确认保存。
- 主线负责 `personal.tsx` mount、OwnerClient 两条严格 binary route、DTO/HTTP/config/service/原生 DPAPI。便利解锁面板在父页末尾，位于手机恢复口令卡片之后；导出位于 unlocked 当前空间，节点/代次/权限/限制/空间 key 使旧组件卸载。
- 迁移 `tests/personal-vault-ui.test.ts` 原导出旅程：继续读取实际下载文件、检查非恢复包/unified/两条资料，增加精确两条正文和同意清除断言，没有删掉原旅程。

## 真实失败及修正

1. `20261009T143820315437Z-local-unlock-export-vault-three-engines`：中止运行，退出 `4294967295`，source/artifact 均稳定。Chromium 已发现两个解锁等待失败与三个导出代理超时。主线明确要求停止后，只终止经命令核验的 Vitest PID 31356，保留 Python wrapper 完整落盘。此记录不算完整三引擎结果。
2. `20261009T144357715623Z-local-unlock-export-chromium-diagnostics`：3 失败、4 未选中跳过；source/artifact 均稳定。真实 HTTP 诊断证明口令解锁和 DPAPI use 都返回 `429 {error: 请稍后重试解锁}`，因为 fixture 初始化占用了生产 1 秒节流窗口。修正测试在初始化响应后等待真实 1100 ms 窗口；不使用假时钟、不自动重试 mutation、不修改生产节流。
3. 同一诊断记录中，真实 HTTP 日志显示 `/export-content` 的 OPTIONS 204 被测试延迟代理拦住，没有发出 GET，首字节 barrier 因此永不到达。修正代理只延迟 GET，透传 OPTIONS，并用有界 5 秒 barrier 输出诊断；没有改变服务导出行为或制造正文。
4. 红色 DOM/390 px 页面截图保存在 `test-results/personal-local-unlock-ui/diagnostic-red-144357715623Z`，不被后续成功覆盖。

## 修后验证

`20261009T144515495897Z-local-unlock-export-vault-chromium-fixed`：Chromium 3 文件、8/8 通过，source/artifact 均稳定。真实 Gateway、真实 Windows DPAPI、真实浏览器下载；未 mock provider 或 OS 密钥服务。

覆盖默认未开放、口令可用、键盘同意启用、锁定后显式 use、锁态确认 revoke、真实另处 revision 冲突无自动重试；JSON 精确资料、Markdown 六连反引号正文的七连围栏、来源/用途/状态/结束 footer、跨空间；实际响应延迟下 lock / space / cancel 不生成下载或成功。原 vault 完整旅程通过。

已目视核查 Chromium 390 px `T02.961.png` 全页：口令卡片在便利解锁说明前；长节点标识和段落换行，面板、输入和按钮未出现横向溢出。页面仍使用当前 Owner Console 产品壳，不把此截图宣称为完整移动产品验收。

随后加入导出 390 px 面板截图输出，`20261009T144617887250Z-personal-ui-integrated-three-engines` 跑完六文件三引擎：**41 通过 / 1 失败**，17 文件通过 / 1 文件失败，source/artifact 均稳定。不是全绿。

唯一失败是 Firefox T02.960：锁定后恢复口令输入框已出现，但 fill 时被卸载，页面变成 Owner Console 登录，实际捕获的 HTTP ≥400 列表为空。因此是 Owner 身份失效而非解锁节流。红 DOM/截图另存 `test-results/personal-local-unlock-ui/firefox-red-144617887250Z`。代码审查发现既有 OwnerClient.request 在 JSON body 读取 catch 中会清凭据，即使调用方主动 abort。

主线随后报告实际 HTTP 边界红绿：`145008640821Z` 两个确定性用例均复现 headers 后主动中止 body 读取会清 Owner 凭据；窄修后 `145037971695Z` 四文件 14/14 稳定通过，包含 Owner contracts / HTTP。这部分是主线提供的验证结果；本 UI agent 等待新 web 构建后复验原 Firefox 旅程，不用边界单测替代浏览器回归。

主线重建后，`20261009T150036035133Z-personal-ui-cancellation-fixed-three-engines` 实际六文件三引擎回归 **18 文件、42/42 全部通过**，source/artifact 均稳定。原 Firefox T02.960 已在真实浏览器重新通过。使用生产 `145928079568Z` 完整构建，本轮没有热改制品或源文件。

这轮实际通过的是其他 41 例，包括三引擎附件/history/import/vault、JSON/Markdown、lock/space/cancel 流中断以及便利解锁其他两例。Firefox 390 px 导出面板截图已目视核查：文本、同意框、格式选择、按钮无裁剪；原生 picker 不可用有明确说明。截图不证明原生直接保存成功。

## 仍未验证

真实大文件 `showSaveFilePicker` / OS 对话框、32 MiB 浏览器超限大 fixture、真实手机/平板、Mac Keychain/Linux Secret Service、跨账户/跨机器 DPAPI 都未由这些 UI 测试覆盖。没有将 mock picker 算真机通过。Windows 三浏览器不等于三操作系统。

真实 Chromium T02.984 运行 `20261009T150238727372Z-personal-export-large-chromium` **失败**，source/artifact 均稳定。275 条经真实 HTTP 写入的公开合成资料，JSON 记录累计 `36,120,645 bytes`，实际浏览器下载数 0，网络记录 `failed:net::ERR_ABORTED`。页面实际提示 `BodyStreamBuffer was aborted`，没有用户所需的 32 MiB 上限与替代路径说明。定位组件超限分支先 await reader.cancel，底层拒绝导致原本的明确上限错误被覆盖；待主线协调后修复并重新构建。失败 result/DOM 已另存 `test-results/personal-export-large-ui/chromium-red-150238727372Z`，不是通过。

修正两处超限取消分支：仍调用实际 cancel，清理拒绝不再覆盖明确上限提示。`20261009T150840842447Z-personal-export-limit-web-build` 构建通过（source 稳定，artifact 预期变化）；随后 `20261009T150855104975Z-personal-export-large-chromium-limit-fixed` **Chromium T02.984 1/1 通过**，source/artifact 均稳定。fixture 改为公开引号/反斜杠正文，仍经真实 HTTP 写入 275 条且 JSON 累计 `36,120,645 bytes`；实际 0 下载、`net::ERR_ABORTED`、同意清空、无成功提示，390 px 截图明确显示 32 MiB 上限及直接保存/按空间分别导出路径。两处修改相关文件 ESLint 退出 0。未扩大到 Firefox/WebKit 大 fixture，未验证 native picker；之前 42/42 证据属于修正前制品，不能改写为修正后全套通过。

该例没有与六文件组或搜索性能测试并行。初始 fixture 使用合法制表符/换行，现有列表完整 `pre-wrap` 渲染可能形成很高布局，需单独优化；这不是此次已证实失败的原因。后续可改公开引号/反斜杠文本减少无关布局压力，同时维持真实 JSON >32 MiB，但保留初始失败而不热改。
