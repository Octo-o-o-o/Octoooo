# Desktop fix acceptance

候选：`23e370e4512779f47f60ad04257f2d3a0397d8da`；桌面修复：`46e67e61d332985a68dc1fd3a24e0164bcf4d0a8`。2026-10-13 fresh 独立只读复评。已读取 review skill、正文及工作区规则。仅新增本报告，未编辑源码、启动 UI、连接远程机器、改硬件或推送。工作区原有 `scripts/tab5-screenshot.py` 修改未触碰。46e67e6→HEAD 只改 Linux 文件，桌面源码相同。

结论：**RED（Windows 残留生命周期缺陷及失败恢复缺陷） / INCOMPLETE（真实原生交互）**。旧报告两条具体缺陷的修复在源码层成立；不能据此宣称全部桌面生命周期验收通过。

## 旧 P1 的独立复核

1. **Windows 小窗关闭后的成功保存回调：源码路径已修复。** `OwnerPanel.cs:123-148` 保留已接收队列，先等 previous、再保存，即使窗口已销毁也执行 SaveState；成功后 IsDisposed 直接返回，UpdateBootstrap 期间销毁也由过滤 catch 处理。下一个已接收消息继续保存，不再因成功后的 disposed UI 访问而误置 failed。关闭后的桥消息入口受 IsDisposed 限制。`Program.cs:83,90` 对 intentPanel 的小窗→完整/再开小窗路径等待 CloseAndDrain。此结论限定于应用仍存活、队列已接收且磁盘操作成功；不包含尚未送达的 JS 消息或退出应用。
2. **macOS 双窗口身份副本覆盖：源码路径已修复。** `AnyviaApp.swift:88-89,103-109` 使已有完整面板优先复用；创建完整面板前同步关闭小窗。`OwnerPanel.swift:141-146` MainActor 消息处理内同步写文件并更新 identity，中间无 await；`:118,200-208` 的 closed guard/移除处理器阻断关闭后的旧面板消息。先读同一文件、随后交替写回的两个活跃面板路径已不存在。完整面板红色关闭钮保留对象，后续入口呈现该对象，不新增第二身份缓存。尚在 WebKit 队列中未收到的消息没有 flush/ack 保证，不能称全部浏览器修改已保存。

## 仍成立的发现

### P1（遗留路径，非本补丁新引入）：Windows 已关闭完整面板未排空，重新打开可反序覆盖身份文件

定位：`surfaces/desktop/windows/Anyvia/Program.cs:83-91`；`OwnerPanel.cs:14,115,123-141`；`GatewayHost.cs:48-64,82`；`apps/gateway/src/installer.ts:119-133`。

触发：完整面板 A 收到持久消息并启动 SaveState 子进程，随后用户关闭 A。用户再次打开完整面板或当前事项 B。Program 对 disposed 的完整面板没有 CloseAndDrain，直接创建 B；B 收到新偏好/重置消息并开始自己的保存。A/B 的 persistence 是各自实例字段。SaveState 在启动异步工具前将 host.State 序列化为独立字符串，因此共享 host.State 不保证两个磁盘快照相同。若 B 新快照先 rename、A 旧快照后 rename，磁盘退回旧偏好或旧 id/token，下次启动读取旧身份。

证伪：Run 的 busy 只串行化打开操作，不涵盖 WebMessageReceived→PersistAfter；旧面板 IsDisposed guard 位于磁盘保存之后；installer 随机临时文件保证单次替换完整，但没有版本校验或跨进程写入次序。源码中没有把完整面板的保存队列接到新窗口。完整→完整路径已存在于父提交，此处作为修复声称单写者/生命周期范围内的遗留缺口报告，不伪称新增回归。证据为确定的可并发路径与条件化反序结果，未在原生 UI 注入延迟复现；已送主持方请求另一 fresh 只读核验。

### P2（本修复新增）：小窗一次保存失败后，两个打开入口持续失败

定位：`surfaces/desktop/windows/Anyvia/OwnerPanel.cs:21,145-147`；`Program.cs:83,90`。

触发：小窗的 SaveState 因临时存储/子进程故障失败，failed 置 true。小窗关闭后，打开完整面板或再次打开小窗都先 await CloseAndDrain；该方法看到 failed 永久抛错。赋 `intentPanel = null` 在 await 之后，抛错时从不执行。即使存储故障已经排除，后续入口仍对同一个 disposed、failed 对象重复抛错，无法通过提示的“关闭面板后重试”恢复。

证伪：Program.Run 捕获异常并清 busy，但不清 intentPanel；failed 没有重置。Gateway unavailable 或重启可以释放引用，但不是正常面板重试路径。错误已传播到提示，问题是恢复状态没有出口，不能仅吞错继续。该结论不依赖 UI 调度或磁盘竞争，可从异常控制流确定。

## 其余核对与边界

- Windows 小窗→完整的失败会阻止新窗口出现，避免不知情地继续；但触发上述失败锁定。小窗自然失焦后保存失败时 UI 已销毁，无当场通知，下次打开才由 CloseAndDrain 呈现错误。
- macOS 写失败在落盘前不更新内存 identity，设置 persistenceFailure 与 host.message 并显示 sheet；没有异步磁盘写需要 drain。失败后的浏览器内存状态与持久状态一致性及恢复提示未做 UI 验收。
- Mac Escape 监听使用 weak self，限定所属窗口及 keyCode 53，close 时移除；close 先设置 closed，再移除处理器，重复关闭 guard 有效。
- Windows 退出和 host.Unavailable 仍没有统一等待所有面板持久队列的屏障；不把此次小窗→完整局部 drain 解读为应用退出保障。本次没有为该旧范围扩大另立高影响断言。
- 完整面板、小窗反复打开、保存中失焦、加载中关闭、文件选择/下载 sheet、快捷键冲突/退出清理均未进行原生 UI 回归。新增代码未修改导航源/token注入许可；此为源码差异核对，不替代信任边界运行测试。

## 构建与证据等级

直接读取 WSL `/tmp/anyvia-windows-46e67e6.json` / `.log`：completed、exit_code=0，日志 Windows 构建 0 warning / 0 error，输出路径为当前 checkout 的 test-results/ai-native-delivery/windows-build。回执本身不含源码 hash；未重跑构建。

直接读取 `/tmp/anyvia-desktop-fix-46e67e6.json` / `.log`：外层 completed、exit_code=0；日志报 macos exit=0，并含 commit=46e67e61d332985a68dc1fd3a24e0164bcf4d0a8、passed=true。Mac 远程编译日志路径为 `/Users/wangyixiao/WorkSpace/Anyvia-ai-native-20261013/test-results/native-desktop-46e67e6/macos.log`，本 reviewer 没有连接机器重读原日志。此为已有构建回执核验，不是 UI 测试。

未运行模拟队列测试来冒充真实 WinForms/WebView2 或 AppKit/WebKit 生命周期验收；未执行新的原生测试。旧报告保留，旧两条 P1 按上述明确路径完成源码复核，其余缺口继续保留。
