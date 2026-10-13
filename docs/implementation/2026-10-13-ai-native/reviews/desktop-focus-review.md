# Desktop focus candidate review

候选：6945956ec4ee0c1d486b412ed20d3c796e42ece0。2026-10-13 独立只读验收；仅写本报告，未修改源码、连接设备或推送。已读取 review skill 及其正文、工作区规则；本 reviewer 为独立子会话。

结论：**RED（源码缺陷） / INCOMPLETE（原生交互验收）**。不能把构建通过作为生命周期和信任边界的运行验收。

## 实质发现

### P1 Windows：失焦销毁 WebView 后，保存队列仍访问它并可丢弃后续保存

定位：`surfaces/desktop/windows/Anyvia/OwnerPanel.cs:58,64,122-141,146,175`；`GatewayHost.cs:48-60,82`。

触发：桥接消息 A 已进入 PersistAfter，正在 await host.SaveState（实际为异步子进程）；消息 B 已接收，排在 A 后面。此时用户切换窗口，新增 Deactivate 立即 Close，FormClosed Dispose WebView。A 完成磁盘保存后仍执行 UpdateBootstrap，访问已释放的 CoreWebView2；异常路径又无条件访问 `view.CoreWebView2.Stop()`。错误处理自身也会失败，使 A task fault；B 的 `await previous` 随即进入同样的错误路径，跳过 B 的状态处理和 SaveState。因此已接收消息并不保证落盘，也违反“晚回调不操作 disposed”。即使只有 A，成功的文件保存仍被错误归为保存失败。

证伪检查：LoadPanel 的新 IsDisposed 检查只保护初始化；NavigateAfterSave 检查只保护导航。均不覆盖 PersistAfter、UpdateBootstrap 或其 catch。关闭流程没有等待 persistence，也没有把磁盘保存与存活窗口更新分开。普通面板手动关闭原来也有这一潜在路径，本提交把它放到每次正常小窗失焦这一高频交互上。

证据等级：源码确定存在未保护的异步释放路径；尚未在原生 UI 延迟磁盘回执下注入复现。已请求主持方另一 fresh reviewer 独立核验高影响结论。

### P1 macOS：新旧面板各持身份副本，会以过期快照覆盖同一个身份文件

定位：`surfaces/desktop/macos/AnyviaApp.swift:84-88,98-108`；`OwnerPanel.swift:33-40,117-139`。

新增 intentPanel 和原 panel 可以同时存在。每个 OwnerPanel 在构造时读取相同 `desktop-device.json`，随后只保留自己的 PanelIdentity；每次 preference / identity / reset 消息都把这个实例的整份身份写回。

确定的复现序列：打开完整面板 A → 打开小窗 B（两者读相同快照）→ B 更新某个持久偏好或重置身份 → 关闭 B、回 A 修改另一个偏好。A 的 nextIdentity 来自旧 identity，整文件写回会覆盖 B 的偏好，且若 B 已重置身份，A 会恢复旧 id/token。该问题无需并行线程或原子写失败；串行 MainActor 和原子文件替换不能解决过期快照覆盖。完整面板不会因打开/关闭小窗而重建或重新读取文件。

证伪检查：两面板没有共享 identity store、版本合并或互相失效机制。窗口失焦只关闭 focused 面板；完整面板保留。故新双面板模式引入了旧单面板没有的持久状态冲突。

证据等级：源码可确定的数据覆盖路径；未执行 macOS UI。已请求主持方另一 fresh reviewer 独立核验高影响结论。

## 覆盖与边界

- 快捷键：源码核对 Win Ctrl+Alt+Space / Mac Shift+Cmd+Space 仅在用户点击启用后注册；失败不标记启用且提供菜单入口；关闭开关释放注册，Mac 终止主动 stop，Win Dispose 有释放路径。未实际验证占用冲突、重复按键、退出后的重注册和系统保留组合键行为。
- 导航/Owner token：Win focused 仅接受相同 authority、`/owner`、精确 `?experience=focus`，普通面板仍要求空 query；iframe、新窗口、外源资源过滤未放宽。Mac trusted 保持原有 scheme/host/port/path/user/password 检查，原先即不限制 query；本提交未新增外源许可。两端 bootstrap 仍只注入同源顶层 owner 页面、一次性取 Owner token。未发现本提交扩大 Owner 信任边界的源码证据；未运行 focus 模式导航/重定向/令牌泄漏测试，旧普通面板 walkthrough 不替代它。
- macOS 身份消息落盘在主线程同步完成，已处理的单条消息没有 await 间隙；但失焦时尚在 WebKit 消息队列中的消息没有 flush/ack 证据，不能宣称全部处理完毕。
- 常规面板：默认 focused=false 保持入口和按钮形态，但上述双面板快照冲突影响它。没有进行打开完整面板、切换小窗、反复关闭、文件选择器/下载对话框的原生交互回归。
- Android：MainActivity.kt:446 仅将 TextButton 改为大尺寸 Button 并加 testTag，enabled 条件、显式点击、权限分支、本机识别以及确认插入草稿流程未变。未发现该行引入自动录音/自动发送。布局、无本机识别能力、拒绝权限和真实录音未在设备上验收。

## 构建证据

已直接读取 WSL `/tmp/anyvia-windows-6945956.json` 和 `.log`：status=completed、exit_code=0；日志为目标 checkout 构建到 test-results/ai-native-delivery/windows-build，0 warning / 0 error。回执本身不含源码 hash；本次另行核对 checkout HEAD 为候选，未重新构建。

macOS/Android 远程 `/Users/wangyixiao/WorkSpace/Anyvia-ai-native-20261013/test-results/native-desktop-6945956/results.json` 的成功仅由主持方转述，本 reviewer 未连接远程复查，记为作者记录，不是本 reviewer 独立运行证据。

关键未验：两条缺陷修复后的原生回归；开启/冲突/关闭/退出快捷键；载入中与持久写入中失焦；focus→完整面板；双面板偏好/身份一致性；focus 信任边界；Android 原生语音按钮交互。不得标 GREEN。
